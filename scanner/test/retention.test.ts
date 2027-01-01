// What the scan deletes of its own history, and what it must not (#365).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { careersPageText } from '../src/api.ts';
import { companyHistory } from '../src/intel.ts';
import { runScan, scanDay } from '../src/scan.ts';
import { keepDays, prune } from '../src/retention.ts';
import type { Pool } from '../src/types.ts';

test('the number of days: a default, 0 to keep everything, never less than a week', () => {
  assert.deepEqual([undefined, '', '0', '45', '3', '-4', 'x', '1.5'].map((v) => keepDays(v, 30)), [30, 30, 0, 45, 7, 30, 30, 30]);
});

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_retentiontest_${process.pid}`;
let admin: pg.Client, db: Pool, boardId: number;
const D = (n: number) => new Date(Date.parse('2026-12-01') - n * 86_400_000).toISOString().slice(0, 10);
const run = async (day: string) => (await db.query(`INSERT INTO scan_runs (day, status, finished_at, stats) VALUES ($1, 'done', now(), '{}') RETURNING id`, [day])).rows[0].id as number;
const read = async (day: string, status: string) => db.query('INSERT INTO board_reads (board_id, run_id, day, status) VALUES ($1, $2, $3, $4)', [boardId, await run(day), day, status]);
const snap = (company: string, day: string, hash: string) => db.query('INSERT INTO page_snapshots (company_id, day, content_hash, text) VALUES ($1, $2, $3, $4)', [company, day, hash, `text ${hash}`]);
const snaps = async (company: string) => (await db.query('SELECT content_hash AS h FROM page_snapshots WHERE company_id = $1 ORDER BY id', [company])).rows.map((r) => r.h);
const good = { day: D(0), boards: 10, board_errors: 1 }, keep = { rawDays: 30, pageTextDays: 180 };

before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  const co = (id: string) => ({ id, name: id, website: `https://${id}.test`, careers: {}, worldwide_hiring: {} });
  const page = { boards: [], careers_page: { url: 'https://p.test/jobs' } };
  await syncCatalog(db, [co('acme'), co('paged'), co('broken'), co('left')], { acme: { boards: [{ platform: 'lever', token: 'acme' }] }, paged: page, broken: page });
  boardId = (await db.query('SELECT id FROM boards')).rows[0].id;
});
after(async () => {
  if (skip) return;
  await db.end();
  await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
});

test('old board reads become one a day, and the history says the same; page texts go, the current one stays', { skip }, async () => {
  const p = (await db.query(`INSERT INTO postings (board_id, external_id, title, content_hash, first_seen, last_seen, closed_on) VALUES ($1, 'x', 'Old', 'h', $2, $2, $3) RETURNING id`, [boardId, D(300), D(290)])).rows[0].id;
  await db.query(`INSERT INTO posting_events (posting_id, day, kind) VALUES ($1, $2, 'opened'), ($1, $3, 'closed')`, [p, D(300), D(290)]);
  await db.query('UPDATE boards SET baselined_at = $1', [D(300)]);
  for (const s of ['ok', 'error', 'ok', 'error']) await read(D(40), s);
  for (const s of ['error', 'error']) await read(D(41), s);
  for (const s of ['error', 'truncated', 'suspect_empty']) await read(D(42), s);
  for (const s of ['ok', 'error']) await read(D(10), s);
  await snap('paged', D(400), 'current'); await snap('paged', D(200), 'ancient');
  await snap('paged', D(50), 'a1'); await snap('paged', D(50), 'a2'); await snap('paged', D(5), 'n1'); await snap('paged', D(5), 'n2');
  await db.query(`UPDATE careers_pages SET current_hash = 'current', last_status = 'ok' WHERE company_id = 'paged'`);
  await snap('broken', D(200), 'kept'); await db.query(`UPDATE careers_pages SET current_hash = 'other', last_status = 'error' WHERE company_id = 'broken'`);
  await snap('left', D(200), 'orphan'); await snap('left', D(60), 'late');
  const id = await run(D(0));
  const history = () => companyHistory(db, 'acme', { days: 365 }), before = await history();
  const rows = async () => (await db.query('SELECT count(*)::int AS n FROM board_reads')).rows[0].n;

  // Not when much failed, nor when everything is to be kept.
  const all = await rows();
  const said: string[] = [];
  assert.equal(await prune(db, { runId: id, stats: { ...good, board_errors: 3 }, ...keep, log: (m) => { said.push(m); } }), null);
  assert.match(said.join(), /not deleted: 3 of/, 'and the scan log says why');
  assert.equal(await prune(db, { runId: id, stats: { ...good, boards: 0 }, ...keep }), null);
  assert.equal(await prune(db, { runId: id, stats: good, rawDays: 0, pageTextDays: 0 }), null);
  // Out of time: nothing is marked as done, so the next scan goes on.
  await prune(db, { runId: id, stats: good, ...keep, budgetMs: -1 });
  assert.equal(await rows(), all);

  assert.deepEqual(await prune(db, { runId: id, stats: good, ...keep }), { reads: 6, pages: 3 });
  const { rows: left } = await db.query(`SELECT day::text, status FROM board_reads WHERE day < $1 ORDER BY day`, [D(30)]);
  assert.deepEqual(left.map((r) => [r.day, r.status]), [[D(42), 'truncated'], [D(41), 'error'], [D(40), 'ok']]);
  assert.equal(await rows(), 5, 'the last days keep every read');
  assert.deepEqual(await history(), before, 'the page shows the same');
  assert.deepEqual(await snaps('paged'), ['current', 'a2', 'n1', 'n2']);
  assert.equal((await careersPageText(db, 'paged'))!.text, 'text current');
  assert.deepEqual(await snaps('broken'), ['kept']);
  assert.deepEqual(await snaps('left'), ['late']);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM posting_events')).rows[0].n, 2);
  // Once a day.
  assert.equal(await prune(db, { runId: id, stats: good, ...keep }), null);
  assert.deepEqual(await prune(db, { runId: await run('2026-12-02'), stats: { ...good, day: '2026-12-02' }, ...keep }), { reads: 0, pages: 0 });
});

test('a full scan deletes after itself, a scan of one company does not', { skip }, async () => {
  await db.query("DELETE FROM careers_pages"); await db.query('DELETE FROM page_snapshots'); await db.query('DELETE FROM board_reads');
  const old = new Date(Date.parse(scanDay()) - 90 * 86_400_000).toISOString().slice(0, 10);
  await read(old, 'ok'); await read(old, 'ok');
  const quiet = { log: () => {}, read: async () => Object.assign([], { total: 0, truncated: false }) };
  assert.equal((await runScan(db, { ...quiet, only: ['acme'] })).pruned, undefined);
  assert.deepEqual((await runScan(db, quiet)).pruned, { reads: 1, pages: 0 });
  assert.deepEqual((await db.query('SELECT status, stats FROM scan_runs ORDER BY id DESC LIMIT 1')).rows.map((r) => [r.status, r.stats.pruned, r.stats.boards]), [['done', { reads: 1, pages: 0 }, 1]]);
  assert.equal((await runScan(db, quiet)).pruned, undefined, 'once a day');
});
