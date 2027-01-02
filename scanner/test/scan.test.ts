// Database tests for the nightly scan. They need a Postgres the DATABASE_URL user can create
// databases on; each run makes a throwaway database and drops it. Skipped without DATABASE_URL.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { connect, migrate, tx } from '../src/db.ts';
import { DamagedLists, syncCatalog } from '../src/sync.ts';
import { health } from '../src/server.ts';
import { applyBoardScan, recordBoardError, runScan, EMPTY_NIGHTS_BEFORE_CLOSING, scanDay, comparablePageText } from '../src/scan.ts';
import { refreshFacts } from '../src/facts.ts';
import { refreshMeanings } from '../src/meaning.ts';
import type { BoardPosting, Pool } from '../src/types.ts';
import { until } from './make.ts';

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_test_${process.pid}`;
let admin: pg.Client;
let db: Pool;
let boardId: number;

const job = (id: string, extra: Partial<BoardPosting> = {}): BoardPosting => ({ externalId: id, title: `Engineer ${id}`, url: `https://x/${id}`, location: 'Remote', departments: ['Eng'], workplace: 'remote', description: `About ${id}`, postedAt: null, raw: {}, ...extra });
const scanOn = (day: string, jobs: BoardPosting[], opts: { truncated?: boolean } = {}) => tx(db, (c) => applyBoardScan(c, { boardId, jobs, day, ...opts }));
const posting = async (ext: string) => (await db.query('SELECT * FROM postings WHERE board_id = $1 AND external_id = $2', [boardId, ext])).rows[0];
const events = async (ext: string) => (await db.query(
  'SELECT e.day, e.kind, e.detail FROM posting_events e JOIN postings p ON p.id = e.posting_id WHERE p.external_id = $1 ORDER BY e.id', [ext],
)).rows;
const openCount = async () => (await db.query('SELECT count(*)::int AS n FROM postings WHERE board_id = $1 AND closed_on IS NULL', [boardId])).rows[0].n;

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
    [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: { status: 'requires_verification' } },
     { id: 'acme-labs', name: 'Acme Labs', website: 'https://labs.acme.test', careers: {}, worldwide_hiring: {} }],
    { acme: { boards: [{ platform: 'greenhouse', token: 'acme', found_via: 'jobs_url' }] },
      'acme-labs': { boards: [{ platform: 'greenhouse', token: 'ACME', found_via: 'careers_page' }] } },
  );
  boardId = (await db.query('SELECT id FROM boards')).rows[0].id;
});

after(async () => {
  if (skip) return;
  await db.end();
  await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
});

test('two companies sharing one board get one board row', { skip }, async () => {
  const { rows } = await db.query('SELECT count(*)::int AS boards, (SELECT count(*)::int FROM board_companies) AS links FROM boards');
  assert.deepEqual(rows[0], { boards: 1, links: 2 });
});

test('first scan opens every posting', { skip }, async () => {
  const r = await scanOn('2026-01-01', [job('1'), job('2'), job('3'), job('3')]);
  assert.equal(r.opened, 3, 'a repeated id counts once');
  assert.equal(await openCount(), 3);
  assert.deepEqual((await events('1')).map((e) => e.kind), ['opened']);
});

test('running again the same day records nothing new', { skip }, async () => {
  const r = await scanOn('2026-01-01', [job('1'), job('2'), job('3')]);
  assert.deepEqual([r.opened, r.changed, r.closed], [0, 0, 0]);
});

test('a changed title is an event with the old and new value', { skip }, async () => {
  const r = await scanOn('2026-01-02', [job('1', { title: 'Senior Engineer 1' }), job('2'), job('3')]);
  assert.equal(r.changed, 1);
  const e = (await events('1')).at(-1);
  assert.equal(e.kind, 'changed');
  assert.deepEqual(e.detail.title, { from: 'Engineer 1', to: 'Senior Engineer 1' });
  assert.equal((await posting('2')).last_seen, '2026-01-02');
});

test('a description-only change is flagged as such', { skip }, async () => {
  await scanOn('2026-01-03', [job('1', { title: 'Senior Engineer 1' }), job('2', { description: 'New text' }), job('3')]);
  assert.deepEqual((await events('2')).at(-1).detail, { description: true });
});

test('a posting missing from the feed is closed, and reopens if it returns', { skip }, async () => {
  let r = await scanOn('2026-01-04', [job('1', { title: 'Senior Engineer 1' }), job('2', { description: 'New text' })]);
  assert.equal(r.closed, 1);
  assert.equal((await posting('3')).closed_on, '2026-01-04');
  r = await scanOn('2026-01-05', [job('1', { title: 'Senior Engineer 1' }), job('2', { description: 'New text' }), job('3')]);
  assert.equal(r.reopened, 1);
  const p3 = await posting('3');
  assert.equal(p3.closed_on, null);
  assert.equal(p3.reopened_count, 1);
  assert.deepEqual((await events('3')).map((e) => e.kind), ['opened', 'closed', 'reopened']);
});

test('a truncated list never closes postings', { skip }, async () => {
  const r = await scanOn('2026-01-06', [job('1', { title: 'Senior Engineer 1' })], { truncated: true });
  assert.equal(r.closed, 0);
  assert.equal(r.status, 'truncated');
  assert.equal(await openCount(), 3);
  await scanOn('2026-01-06', [job('1', { title: 'Senior Engineer 1' }), job('9')], { truncated: true });
  assert.deepEqual((await events('9'))[0].detail, { truncated_read: true });
  await db.query("UPDATE postings SET closed_on = '2026-01-06' WHERE external_id = '9'");
});

test(`an empty board closes postings only after ${EMPTY_NIGHTS_BEFORE_CLOSING} empty nights, not same-day retries`, { skip }, async () => {
  // Retrying 3 times on the same day must only count as 1 empty night.
  for (let retry = 0; retry < 3; retry++) {
    const r = await scanOn('2026-01-07', []);
    assert.equal(r.status, 'suspect_empty');
    assert.equal(await openCount(), 3);
  }
  for (let n = 2; n < EMPTY_NIGHTS_BEFORE_CLOSING; n++) {
    const r = await scanOn(`2026-01-0${6 + n}`, []);
    assert.equal(r.status, 'suspect_empty');
    assert.equal(await openCount(), 3);
  }
  const r = await scanOn(`2026-01-0${6 + EMPTY_NIGHTS_BEFORE_CLOSING}`, []);
  assert.equal(r.closed, 3);
  assert.equal(await openCount(), 0);
});

test('NUL bytes are stripped, metadata updates without change events, and truncated reopenings are tagged', { skip }, async () => {
  let r = await scanOn('2026-01-12', [job('1', { title: 'Senior Engineer 1', description: 'Clean\u0000text', raw: { note: 'a\u0000\u0000b', path: 'c:\\u0000' } })], { truncated: true });
  assert.equal(r.reopened, 1);
  assert.equal((await events('1')).at(-1).detail.truncated_read, true);
  assert.equal((await posting('1')).description, 'Cleantext');
  assert.deepEqual((await posting('1')).raw, { note: 'ab', path: 'c:\\u0000' }, 'a backslash and the letters u0000 are text, not a NUL');

  r = await scanOn('2026-01-13', [job('1', { title: 'Senior Engineer 1', description: 'Cleantext', url: 'https://x/1-new', departments: ['Platform'] })], { truncated: true });
  assert.equal(r.changed, 0);
  const p1 = await posting('1');
  assert.equal(p1.url, 'https://x/1-new');
  assert.deepEqual(p1.departments, ['Platform']);
});

test('syncCatalog updates board token casing and preserves live careers_pages.final_url', { skip }, async () => {
  await syncCatalog(db,
    [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: {} },
     { id: 'pageco', name: 'PageCo', website: 'https://pageco.test', careers: {}, worldwide_hiring: {} }],
    { acme: { boards: [{ platform: 'greenhouse', token: 'Acme', found_via: 'jobs_url' }] },
      pageco: { boards: [], careers_page: { url: 'https://pageco.test/jobs', final_url: 'https://pageco.test/jobs' } } },
  );
  assert.equal((await db.query('SELECT token FROM boards WHERE id = $1', [boardId])).rows[0].token, 'Acme');
  await db.query("UPDATE careers_pages SET final_url = 'https://pageco.test/careers-live' WHERE company_id = 'pageco'");
  await syncCatalog(db,
    [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: {} },
     { id: 'pageco', name: 'PageCo', website: 'https://pageco.test', careers: {}, worldwide_hiring: {} }],
    { acme: { boards: [{ platform: 'greenhouse', token: 'Acme', found_via: 'jobs_url' }] },
      pageco: { boards: [], careers_page: { url: 'https://pageco.test/jobs', final_url: 'https://pageco.test/jobs' } } },
  );
  assert.equal((await db.query("SELECT final_url FROM careers_pages WHERE company_id = 'pageco'")).rows[0].final_url, 'https://pageco.test/careers-live');
});

test('excluded companies are hidden like removed ones, with the reason and links kept (#52)', { skip }, async () => {
  const cos = [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: {} },
    { id: 'gone', name: 'Gone', website: 'https://gone.test', careers: {}, worldwide_hiring: {} }];
  const boards = { acme: { boards: [{ platform: 'greenhouse', token: 'acme' }] }, gone: { boards: [], careers_page: { url: 'https://gone.test/' } } };
  const r = await syncCatalog(db, cos, boards, { removed: ['gone'], excluded: { gone: 'No job board or careers page' }, links: { acme: { culture: 'https://acme.test/culture', feeds: [], hq: null } } });
  assert.equal(r.removed, 1);
  const { rows } = await db.query("SELECT id, removed_at IS NOT NULL AS hidden, excluded, links FROM companies WHERE id IN ('acme', 'gone') ORDER BY id");
  assert.deepEqual(rows.map((x) => [x.id, x.hidden, x.excluded]), [['acme', false, null], ['gone', true, 'No job board or careers page']]);
  assert.equal(rows[0].links.culture, 'https://acme.test/culture');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM careers_pages WHERE company_id = 'gone'")).rows[0].n, 0, 'not scanned');
});

test('scanDay formats the date in the requested time zone', () => {
  const t = new Date('2026-03-01T20:00:00Z');
  assert.equal(scanDay(t, 'UTC'), '2026-03-01');
  assert.equal(scanDay(t, 'Asia/Manila'), '2026-03-02');
});

test('careers pages are compared without counters, prices and tokens', () => {
  const a = comparablePageText('46,528 Remote jobs posted\nZEC $625.74\ntoken 40b21e4cd7a1344ee70fce99d3f8147210092a3c\nSenior Engineer');
  const b = comparablePageText('46,529 Remote jobs posted\nZEC $625.06\ntoken 9bd1eab5c02fc9ca26556e9f2d09f5fb1b9051fb\nSenior Engineer');
  assert.equal(a, b);
  assert.notEqual(comparablePageText('Senior Engineer'), comparablePageText('Staff Engineer'));
});

test('health is waiting before any scan, ok after a recent one, failing when late, broken or stuck running', { skip }, async () => {
  assert.equal((await health(db)).status, 'waiting');
  await db.query(`INSERT INTO scan_runs (day, status, started_at) VALUES ('2026-02-01', 'running', '2026-02-01T00:00:00Z')`);
  const stuck = await health(db, new Date('2026-02-01T05:00:00Z'));
  assert.equal(stuck.status, 'failing');
  assert.match(stuck.problems.join(), /stuck in running state/);
  await db.query(`DELETE FROM scan_runs`);

  await db.query(`INSERT INTO scan_runs (day, status, finished_at, stats) VALUES ('2026-02-01', 'done', '2026-02-01T18:00:00Z', '{"boards": 10, "board_errors": 1}')`);
  assert.equal((await health(db, new Date('2026-02-01T20:00:00Z'))).status, 'ok');
  // Hourly scans: a few missed runs are late by default; the threshold can be raised for nightly scans.
  const missed = await health(db, new Date('2026-02-01T22:00:00Z'));
  assert.equal(missed.status, 'failing');
  assert.match(missed.problems[0], /4 hours ago/);
  assert.equal((await health(db, new Date('2026-02-02T10:00:00Z'), { staleAfterHours: 36 })).status, 'ok');
  const late = await health(db, new Date('2026-02-03T10:00:00Z'), { staleAfterHours: 36 });
  assert.equal(late.status, 'failing');
  assert.match(late.problems[0], /40 hours ago/);
  await db.query(`INSERT INTO scan_runs (day, status, finished_at, stats) VALUES ('2026-02-02', 'failed', '2026-02-02T18:00:00Z', '{"boards": 10, "board_errors": 6, "error": "secret pg detail"}')`);
  const broken = await health(db, new Date('2026-02-02T19:00:00Z'));
  assert.match(broken.problems.join(), /6 of 10 boards failed/);
  assert.equal('error' in broken.last_scan!.stats!, false);
});

// ---------- the audit of 2026-12 ----------
const newBoard = async (token: string) => (await db.query("INSERT INTO boards (platform, token) VALUES ('greenhouse', $1) RETURNING id", [token])).rows[0].id;
const scanBoard = (id: number, day: string, jobs: BoardPosting[], opts: { truncated?: boolean } = {}) => tx(db, (c) => applyBoardScan(c, { boardId: id, jobs, day, ...opts }));
const openOn = async (id: number) => (await db.query('SELECT count(*)::int AS n FROM postings WHERE board_id = $1 AND closed_on IS NULL', [id])).rows[0].n;
const some = (n: number, from = 0) => Array.from({ length: n }, (_, i) => job(`p${from + i}`));

test('a board that loses most of its roles in one read closes them only when a later day agrees (#239)', { skip }, async () => {
  const id = await newBoard('partial');
  await scanBoard(id, '2026-03-01', some(30));
  let r = await scanBoard(id, '2026-03-02', [...some(5), job('fresh')]);
  assert.deepEqual([r.status, r.closed, r.opened], ['suspect_drop', 0, 0], 'nothing from a partial list is kept (#360)');
  assert.equal(await openOn(id), 30);
  r = await scanBoard(id, '2026-03-02', some(5));
  assert.equal(r.status, 'suspect_drop', 'the same day does not confirm it');
  r = await scanBoard(id, '2026-03-03', some(30));
  assert.equal(r.status, 'ok');
  assert.equal((await db.query('SELECT suspect_drop_day FROM boards WHERE id = $1', [id])).rows[0].suspect_drop_day, null, 'a full read clears it');
  await scanBoard(id, '2026-03-04', some(5));
  r = await scanBoard(id, '2026-03-05', some(5));
  assert.equal(r.status, 'ok');
  assert.equal(await openOn(id), 5);
  // An ordinary drop closes at once.
  const other = await newBoard('ordinary');
  await scanBoard(other, '2026-03-01', some(30));
  assert.equal((await scanBoard(other, '2026-03-02', some(20))).closed, 10);
});

test('a failed read between two big drops means the second confirms nothing (#360)', { skip }, async () => {
  const id = await newBoard('flaky');
  await scanBoard(id, '2026-03-01', some(30));
  assert.equal((await scanBoard(id, '2026-03-02', some(5))).status, 'suspect_drop');
  await recordBoardError(db, id, new Error('HTTP 503'));
  assert.equal((await scanBoard(id, '2026-03-04', some(5))).status, 'suspect_drop');
  assert.equal(await openOn(id), 30);
  assert.equal((await scanBoard(id, '2026-03-05', some(5))).status, 'ok');
  assert.equal(await openOn(id), 5);
});

test('a night later is a time apart, not the next date: an outage around midnight confirms nothing (#486)', { skip }, async () => {
  const id = await newBoard('midnight');
  const at = (time: string, jobs: BoardPosting[]) => tx(db, (c) => applyBoardScan(c, { boardId: id, jobs, day: time.slice(0, 10), at: new Date(`${time}:00Z`) }));
  await at('2026-03-01T22:30', some(40));
  assert.equal((await at('2026-03-01T23:30', some(10))).status, 'suspect_drop');
  assert.equal((await at('2026-03-02T00:30', some(10))).status, 'suspect_drop');
  assert.deepEqual((({ status, reopened }) => [status, reopened])(await at('2026-03-02T01:30', some(40))), ['ok', 0]);
  // The same list hour after hour: it is believed a night after it was first seen, not never.
  for (let h = 2; h < 22; h++) assert.equal((await at(`2026-03-02T${String(h).padStart(2, '0')}:00`, some(10))).status, 'suspect_drop');
  assert.equal((await at('2026-03-02T22:00', some(10))).closed, 30);

  // Empty reads, every hour from just before midnight: three nights are at least forty hours.
  const start = Date.parse('2026-03-03T23:30:00Z');
  let hours = 0;
  for (; ; hours++) {
    const r = await at(new Date(start + hours * 3_600_000).toISOString().slice(0, 16), []);
    if (r.status !== 'suspect_empty') { assert.equal(r.closed, 10); break; }
    assert.ok(hours < 72, 'an hourly scan gets there');
  }
  assert.equal(hours, 40);
});

test('a board suspected before its time was kept is judged by the day (#486)', { skip }, async () => {
  const id = await newBoard('old-style');
  await scanBoard(id, '2026-03-01', some(30));
  // What the version before this one writes, and what it clears without knowing of the time.
  await db.query(`UPDATE boards SET suspect_drop_day = '2026-03-02' WHERE id = $1`, [id]);
  const at = (time: string, n: number) => tx(db, (c) => applyBoardScan(c, { boardId: id, jobs: some(n), day: time.slice(0, 10), at: new Date(`${time}:00Z`) }));
  assert.equal((await at('2026-03-03T00:30', 5)).status, 'suspect_drop');
  await db.query('UPDATE boards SET suspect_drop_day = NULL WHERE id = $1', [id]);
  assert.equal((await at('2026-03-09T12:00', 5)).status, 'suspect_drop', 'cleared by a good read: nothing to confirm');
  // The older version running again cleared that one and suspects anew: its day counts, not the time left from before.
  await db.query(`UPDATE boards SET suspect_drop_day = '2026-03-20' WHERE id = $1`, [id]);
  assert.equal((await at('2026-03-20T23:30', 5)).status, 'suspect_drop');
  assert.equal((await at('2026-03-21T20:00', 5)).status, 'ok');
});

test('a role not seen in a cut-short list for a month is closed (#238)', { skip }, async () => {
  const id = await newBoard('huge');
  await scanBoard(id, '2026-03-01', some(3));
  assert.equal((await scanBoard(id, '2026-03-31', some(2), { truncated: true })).closed, 0);
  assert.equal((await scanBoard(id, '2026-04-01', some(2), { truncated: true })).closed, 1);
  assert.equal(await openOn(id), 2);
});

test('relative posted text keeps the day it was read through an edit, and starts over on a reopening (#242)', { skip }, async () => {
  const id = await newBoard('relative');
  const j = (posted: string, extra: Partial<BoardPosting> = {}) => [job('w1', { raw: { postedOn: posted }, ...extra }), job('w2')];
  const raw = async () => (await db.query("SELECT raw FROM postings WHERE board_id = $1 AND external_id = 'w1'", [id])).rows[0].raw;
  await scanBoard(id, '2026-03-01', j('Posted 3 Days Ago'));
  await scanBoard(id, '2026-03-10', j('Posted 12 Days Ago', { title: 'Edited' }));
  assert.deepEqual(await raw(), { postedOn: 'Posted 3 Days Ago', postedReadOn: '2026-03-01' });
  await scanBoard(id, '2026-03-11', [job('w2')]);
  await scanBoard(id, '2026-04-01', j('Posted Today', { title: 'Edited' }));
  assert.deepEqual(await raw(), { postedOn: 'Posted Today', postedReadOn: '2026-04-01' });
});

test('stored facts read under older rules are read again', { skip }, async () => {
  const id = await newBoard('oldfacts');
  await scanBoard(id, '2026-03-01', [job('f1', { location: 'Remote - Latin America' })]);
  await db.query(`UPDATE postings SET facts = '{"v": 1, "limit": {"where": "United States"}}' WHERE board_id = $1`, [id]);
  assert.ok(await refreshFacts(db, 2) >= 1);
  const { rows: [p] } = await db.query('SELECT facts FROM postings WHERE board_id = $1', [id]);
  assert.match(JSON.stringify(p.facts), /LATAM/);
  assert.equal(await refreshFacts(db), 0);
});

test('what a posting is about is stored with it, changes with its text, and is read again under newer rules (#588)', { skip }, async () => {
  const id = await newBoard('meaning'), text = 'You will design APIs in Go and run them on Kubernetes.';
  await scanBoard(id, '2026-03-01', [job('m1', { description: text }), job('m2', { description: '' })]);
  const read = async (x: string) => (await db.query<{ meaning: Buffer | null; meaning_key: string }>('SELECT meaning, meaning_key FROM postings WHERE board_id = $1 AND external_id = $2', [id, x])).rows[0]!;
  const first = await read('m1'), none = await read('m2');
  assert.equal(first.meaning?.length, 128);
  assert.deepEqual([none.meaning, none.meaning_key.startsWith('1:')], [null, true], 'no text: no numbers, and not asked again');
  await scanBoard(id, '2026-03-02', [job('m1', { description: 'You will teach English to children.' }), job('m2', { description: '' })]);
  const second = await read('m1');
  assert.ok(!second.meaning!.equals(first.meaning!) && second.meaning_key !== first.meaning_key);
  await db.query(`UPDATE postings SET meaning = NULL, meaning_key = '0:old' WHERE board_id = $1`, [id]);
  assert.ok(await refreshMeanings(db, 1) >= 2);
  assert.deepEqual(await read('m1'), second);
  assert.equal(await refreshMeanings(db), 0);
});

test('a company deleted from the lists is hidden and comes back with them, unless most went at once (#243)', { skip }, async () => {
  const cos = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `C ${i}`, website: `https://c${i}.test`, careers: {}, worldwide_hiring: {} }));
  const page = (n: number) => Object.fromEntries(cos(n).map((c) => [c.id, { boards: [], careers_page: { url: `${c.website}/jobs` } }]));
  const shown = async () => (await db.query("SELECT count(*)::int AS n FROM companies WHERE removed_at IS NULL AND id ~ '^c[0-9]'")).rows[0].n;
  await syncCatalog(db, cos(60), page(60));
  assert.equal(await shown(), 60);
  const r = await syncCatalog(db, cos(58), page(58));
  assert.ok(r.dropped >= 2);
  assert.equal(await shown(), 58);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM careers_pages WHERE company_id IN ('c58', 'c59')")).rows[0].n, 0);
  await syncCatalog(db, cos(60), page(60));
  assert.equal(await shown(), 60);
  // A list that lost most companies is not trusted, and nothing is taken from it (#368).
  const boards = (n: number) => Object.fromEntries(cos(n).map((c) => [c.id, { boards: [{ platform: 'lever', token: c.id }] }]));
  await syncCatalog(db, cos(60), boards(60));
  const state = async () => (await db.query(`SELECT (SELECT count(*) FROM board_companies)::int AS links, (SELECT count(*) FROM boards WHERE active)::int AS active, (SELECT count(*) FROM careers_pages)::int AS pages`)).rows[0];
  const before = await state();
  assert.equal(before.links, 60);
  await assert.rejects(syncCatalog(db, cos(3), boards(3)), DamagedLists);
  assert.deepEqual(await state(), before);
  assert.equal(await shown(), 60);
});

test('a run killed midway does not make health fail once a later one has finished (#244)', { skip }, async () => {
  await db.query('DELETE FROM posting_events'); await db.query('DELETE FROM scan_runs');
  await db.query(`INSERT INTO scan_runs (day, status, started_at) VALUES ('2026-02-01', 'running', '2026-02-01T00:00:00Z')`);
  await db.query(`INSERT INTO scan_runs (day, status, started_at, finished_at, stats) VALUES ('2026-02-01', 'done', '2026-02-01T10:00:00Z', '2026-02-01T10:05:00Z', '{"boards": 10, "board_errors": 0}')`);
  assert.equal((await health(db, new Date('2026-02-01T11:00:00Z'))).status, 'ok');
  // The next scan holds the lock, so it closes the old one, and that is not the last result.
  await db.query('UPDATE boards SET active = false');
  await db.query('DELETE FROM careers_pages'); await db.query("UPDATE companies SET links = NULL");
  await runScan(db, { only: ['nobody'], log: () => {} });
  const { rows } = await db.query('SELECT status, stats FROM scan_runs ORDER BY id');
  assert.deepEqual([rows[0].status, rows[0].stats.error], ['failed', 'interrupted']);
  await db.query('DELETE FROM scan_runs WHERE id > (SELECT min(id) FROM scan_runs)');
  assert.equal((await health(db)).status, 'waiting', 'a killed run is no result');
});

test('the pool survives PostgreSQL closing its connections (#245)', { skip }, async () => {
  const errors: string[] = [];
  const was = console.error; console.error = (m) => errors.push(m);
  try {
    const { rows: [{ pid }] } = await db.query('SELECT pg_backend_pid() AS pid');
    await admin.query('SELECT pg_terminate_backend($1)', [pid]);
    await until(() => errors.length, 'the pool hears of it');
    assert.equal((await db.query('SELECT 1 AS ok')).rows[0].ok, 1);
    assert.match(errors.join('\n'), /Database connection lost/);
  } finally { console.error = was; }
});
