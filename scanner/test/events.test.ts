// One event policy across Pulse, company detail and New jobs (issue #131), coverage that keeps
// unread sources apart from confirmed zeros (#132), and paging New jobs by event mark (#130).
// Needs DATABASE_URL (a throwaway database is made and dropped).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import pg from 'pg';
import { connect, migrate, tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan, recordBoardError } from '../src/scan.ts';
import { pulseCache, companyDetail, listPostings, newPostings, openCache } from '../src/api.ts';
import { unpackAsks } from '../../web/asks.ts';
import type { BoardPosting, Pool } from '../src/types.ts';

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_eventstest_${process.pid}`;
let admin: pg.Client, db: Pool, boardId: number, otherBoard: number;

const job = (id: string): BoardPosting => ({ externalId: id, title: `Engineer ${id}`, url: `https://x/${id}`, location: 'Remote', departments: [], workplace: 'remote', description: `About ${id}`, postedAt: null, raw: {} });
async function scan(day: string, jobs: BoardPosting[], board = boardId, { finish = true } = {}) {
  const { rows: [r] } = await db.query(`INSERT INTO scan_runs (day) VALUES ($1) RETURNING id`, [day]);
  await tx(db, (c) => applyBoardScan(c, { boardId: board, jobs, day, runId: r.id }));
  if (finish) await db.query(`UPDATE scan_runs SET status = 'done', finished_at = now() WHERE id = $1`, [r.id]);
  return r.id;
}
const pulse = async () => JSON.parse((await pulseCache()(db)).body);
const company = async (id: string) => (await pulse()).companies.find((c: any) => c.id === id);

before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  await syncCatalog(db,
    [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: {} },
     { id: 'beta', name: 'Beta', website: 'https://beta.test', careers: {}, worldwide_hiring: {} }],
    { acme: { boards: [{ platform: 'greenhouse', token: 'acme' }] }, beta: { boards: [{ platform: 'lever', token: 'beta' }] } },
  );
  boardId = (await db.query(`SELECT id FROM boards WHERE token = 'acme'`)).rows[0].id;
  otherBoard = (await db.query(`SELECT id FROM boards WHERE token = 'beta'`)).rows[0].id;
});

after(async () => {
  if (skip) return;
  await db.end();
  await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
});

test('an unchecked board reads as unknown, not zero', { skip }, async () => {
  const b = await company('beta');
  assert.equal(b.coverage.state, 'unchecked');
  assert.equal(b.open, null);
  assert.equal(b.new30, null);
});

let mark0: number;
test('a 09:00 baseline adds no openings; a 10:00 opening the same day is new everywhere', { skip }, async () => {
  mark0 = (await newPostings(db)).latest;
  await scan('2026-12-17', [job('a'), job('b')]);
  let acme = await company('acme');
  assert.equal(acme.new7, 0);
  assert.equal((await newPostings(db, { since: mark0 })).total, 0, 'initial inventory is not new');
  await scan('2026-12-17', [job('a'), job('b'), job('c')]);
  acme = await company('acme');
  assert.equal(acme.new7, 1);
  assert.equal(acme.coverage.state, 'ok');
  const d = await companyDetail(db, 'acme');
  assert.deepEqual(d!.open.map((j) => [j.title, j.state]).sort(), [['Engineer a', 'open'], ['Engineer b', 'open'], ['Engineer c', 'new']]);
  assert.equal(d!.open.find((j) => j.state === 'new')!.postedSource, 'first_seen');
  assert.equal(d!.open.find((j) => j.title === 'Engineer a')!.postedSource, null);
  const n = await newPostings(db, { since: mark0 });
  assert.deepEqual(n.postings.map((p) => [p.title, p.reopened]), [['Engineer c', false]]);
});

test('a role closed and reopened under the same id is labeled reopened and counted once', { skip }, async () => {
  const before = (await newPostings(db)).latest;
  await scan('2026-12-18', [job('b'), job('c')]); // a closes
  await scan('2026-12-19', [job('a'), job('b'), job('c')]); // a reopens
  const acme = await company('acme');
  assert.equal(acme.new30, 2, 'c opened, a reopened');
  const d = await companyDetail(db, 'acme');
  assert.equal(d!.open.find((j) => j.title === 'Engineer a')!.state, 'reopened');
  const n = await newPostings(db, { since: before });
  assert.deepEqual(n.postings.map((p) => [p.title, p.reopened]), [['Engineer a', true]]);
  // From the very start, each role once, at its latest opening.
  const all = await newPostings(db, { since: mark0 });
  assert.deepEqual(all.postings.map((p) => p.title), ['Engineer c', 'Engineer a']);
});

test('a role the employer posted long ago is not a new job, however late it turns up (#265)', { skip }, async () => {
  const start = (await newPostings(db)).latest;
  const old = (id: string, extra: Partial<BoardPosting>) => ({ ...job(id), ...extra });
  await scan('2026-12-19', [job('a'), job('b'), job('c'),
    old('old', { postedAt: '2024-10-01T00:00:00Z' }), old('recent', { postedAt: '2026-12-01T00:00:00Z' }), old('wd', { raw: { postedOn: 'Posted 30+ Days Ago' } }), old('wd2', { raw: { postedOn: 'Posted 3 Days Ago' } })]);
  const n = await newPostings(db, { since: start });
  assert.deepEqual(n.postings.map((p) => p.title), ['Engineer recent', 'Engineer wd2']);
  assert.equal(n.total, 2, 'the count agrees');
  assert.equal(n.postings[0].opened_on, '2026-12-19');
  assert.equal(n.through, n.latest, 'and the mark still passes them');
  // Still an open role at its company.
  assert.ok((await companyDetail(db, 'acme'))!.open.some((j) => j.title === 'Engineer old'));
  await scan('2026-12-19', [job('a'), job('b'), job('c')]);
});

test('an office or hybrid role is on no list: not among the open roles, nor in the list of postings (#523)', { skip }, async () => {
  const rest = ['a', 'b', 'c'].map(job);
  await scan('2026-12-19', [...rest, { ...job('hybrid'), workplace: 'hybrid' }, { ...job('onsite'), workplace: 'onsite' }, { ...job('place'), workplace: null, location: 'Berlin (In-Office)' }, { ...job('silent'), workplace: null, location: null }]);
  const want = ['Engineer a', 'Engineer b', 'Engineer c', 'Engineer silent'];
  const open = JSON.parse((await openCache()(db)).body);
  assert.deepEqual(open.rows.map((r: unknown[]) => r[2]).sort(), want, 'one that says nothing stays');
  assert.deepEqual((await listPostings(db, { company: 'acme' })).postings.map((p) => p.title).sort(), want);
  const asks = (t: string) => unpackAsks(open.rows.find((r: unknown[]) => r[2] === t)[8], open.skills);
  assert.deepEqual([asks('Engineer a')!.baseline, asks('Engineer c')!.baseline, asks('Engineer c')!.unread], [true, false, true], 'a text too short to read does not hide which roles are new (#524)');
  await scan('2026-12-19', rest);
  assert.ok((await listPostings(db, { company: 'acme', state: 'all' })).postings.every((p) => !/hybrid|onsite|place/.test(p.title)), 'closed ones neither');
});

test('new jobs page a stable snapshot; an arrival while paging shows once, in the next batch', { skip }, async () => {
  const start = (await newPostings(db)).latest;
  await scan('2026-12-20', ['d', 'e', 'f'].map(job).concat(['a', 'b', 'c'].map(job)));
  const first = await newPostings(db, { since: start, limit: 2 });
  assert.equal(first.total, 3);
  assert.deepEqual(first.postings.map((p) => p.title), ['Engineer d', 'Engineer e']);
  assert.ok(first.through < first.latest, 'only the batch sent is marked');
  await scan('2026-12-20', ['d', 'e', 'f', 'g', 'a', 'b', 'c'].map(job)); // g arrives meanwhile
  const rest = await newPostings(db, { since: first.through, upto: first.latest, limit: 2 });
  assert.deepEqual(rest.postings.map((p) => p.title), ['Engineer f'], 'the snapshot holds');
  assert.equal(rest.through, first.latest);
  const later = await newPostings(db, { since: rest.through });
  assert.deepEqual(later.postings.map((p) => p.title), ['Engineer g']);
  const count = await newPostings(db, { since: start, limit: 0 });
  assert.deepEqual([count.total, count.postings.length, count.through], [4, 0, start], 'a count alone marks nothing');
});

test('a scan still running is not part of the mark', { skip }, async () => {
  const before = (await newPostings(db)).latest;
  await scan('2026-12-21', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(job), boardId, { finish: false });
  assert.equal((await newPostings(db)).latest, before);
  await db.query(`UPDATE scan_runs SET status = 'done', finished_at = now() WHERE status = 'running'`);
  assert.ok((await newPostings(db)).latest > before);
});

test('a failed read keeps the last good read; earlier counts are kept and marked stale', { skip }, async () => {
  const { rows: [b0] } = await db.query('SELECT last_ok_at FROM boards WHERE id = $1', [boardId]);
  await recordBoardError(db, boardId, new Error('HTTP 503'));
  const { rows: [b1] } = await db.query('SELECT last_ok_at, last_scanned_at FROM boards WHERE id = $1', [boardId]);
  assert.equal(b1.last_ok_at.getTime(), b0.last_ok_at.getTime());
  assert.ok(b1.last_scanned_at >= b1.last_ok_at);
  const acme = await company('acme');
  assert.equal(acme.coverage.state, 'stale');
  assert.equal(acme.coverage.checkedAt, b0.last_ok_at.toISOString());
  assert.equal(acme.open, 8, 'earlier counts are kept');
  await recordBoardError(db, otherBoard, new Error('ENOTFOUND'));
  const beta = await company('beta');
  assert.deepEqual([beta.coverage.state, beta.open], ['failed', null]);
  await scan('2026-12-22', [], otherBoard);
  const empty = await company('beta');
  assert.deepEqual([empty.coverage.state, empty.open], ['ok', 0], 'a successful empty read is a real zero');
});

test('the migration backfills initial inventory from old data without replaying it', { skip }, async () => {
  const want = (await db.query('SELECT id FROM postings WHERE baseline ORDER BY id')).rows.map((r) => r.id);
  assert.equal(want.length, 2, 'a and b');
  await db.query('UPDATE postings SET baseline = false');
  await db.query('UPDATE boards SET baselined_at = null, last_ok_at = null');
  await db.query(fs.readFileSync(new URL('../db/migrations/008_coverage_events.sql', import.meta.url), 'utf8'));
  assert.deepEqual((await db.query('SELECT id FROM postings WHERE baseline ORDER BY id')).rows.map((r) => r.id), want);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM boards WHERE baselined_at IS NULL')).rows[0].n, 0);
});
