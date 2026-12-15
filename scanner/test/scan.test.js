// Database tests for the nightly scan. They need a Postgres the DATABASE_URL user can create
// databases on; each run makes a throwaway database and drops it. Skipped without DATABASE_URL.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { connect, migrate, tx } from '../src/db.js';
import { syncCatalog } from '../src/sync.js';
import { health } from '../src/server.js';
import { applyBoardScan, EMPTY_NIGHTS_BEFORE_CLOSING, scanDay, comparablePageText } from '../src/scan.js';

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_test_${process.pid}`;
let admin;
let db;
let boardId;

const job = (id, extra = {}) => ({ externalId: id, title: `Engineer ${id}`, url: `https://x/${id}`, location: 'Remote', departments: ['Eng'], workplace: 'remote', description: `About ${id}`, postedAt: null, raw: {}, ...extra });
const scanOn = (day, jobs, opts = {}) => tx(db, (c) => applyBoardScan(c, { boardId, jobs, day, ...opts }));
const posting = async (ext) => (await db.query('SELECT * FROM postings WHERE board_id = $1 AND external_id = $2', [boardId, ext])).rows[0];
const events = async (ext) => (await db.query(
  'SELECT e.day, e.kind, e.detail FROM posting_events e JOIN postings p ON p.id = e.posting_id WHERE p.external_id = $1 ORDER BY e.id', [ext],
)).rows;
const openCount = async () => (await db.query('SELECT count(*)::int AS n FROM postings WHERE board_id = $1 AND closed_on IS NULL', [boardId])).rows[0].n;

before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url);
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

test(`an empty board closes postings only after ${EMPTY_NIGHTS_BEFORE_CLOSING} empty nights`, { skip }, async () => {
  for (let n = 1; n < EMPTY_NIGHTS_BEFORE_CLOSING; n++) {
    const r = await scanOn(`2026-01-0${6 + n}`, []);
    assert.equal(r.status, 'suspect_empty');
    assert.equal(await openCount(), 3);
  }
  const r = await scanOn(`2026-01-0${6 + EMPTY_NIGHTS_BEFORE_CLOSING}`, []);
  assert.equal(r.closed, 3);
  assert.equal(await openCount(), 0);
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

test('health is waiting before any scan, ok after a recent one, failing when late or broken', { skip }, async () => {
  assert.equal((await health(db)).status, 'waiting');
  await db.query(`INSERT INTO scan_runs (day, status, finished_at, stats) VALUES ('2026-02-01', 'done', '2026-02-01T18:00:00Z', '{"boards": 10, "board_errors": 1}')`);
  assert.equal((await health(db, new Date('2026-02-02T10:00:00Z'))).status, 'ok');
  const late = await health(db, new Date('2026-02-03T10:00:00Z'));
  assert.equal(late.status, 'failing');
  assert.match(late.problems[0], /40 hours ago/);
  await db.query(`INSERT INTO scan_runs (day, status, finished_at, stats) VALUES ('2026-02-02', 'done', '2026-02-02T18:00:00Z', '{"boards": 10, "board_errors": 6}')`);
  assert.match((await health(db, new Date('2026-02-02T19:00:00Z'))).problems.join(), /6 of 10 boards failed/);
});
