// Tests for reporting a bad listing from the app (reports.ts), for the applied marks that
// clicking Apply used to make by itself (tracker.ts), and for the themes. The server tests
// need DATABASE_URL (a throwaway database is made and dropped).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, migrate, tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan } from '../src/scan.ts';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Pool } from '../src/types.ts';
import { createServer } from '../src/server.ts';
import { createAuth, rateLimiter } from '../src/auth.ts';
import { createReports, issueFor, REASONS, reportKey, reportMarker, MAX_URL } from '../src/reports.ts';
import { REASONS as WEB_REASONS } from '../../web/report-button.ts';
import { issueLink, issueDraft, submitReport, isSending, validRepo } from '../../web/report.ts';
import { autoApplied, createTracker, jobKey, hiddenByYou } from '../../web/tracker.ts';
import { summarize } from '../../web/stats.ts';
import { THEMES } from '../../web/themes.ts';
import { part, until } from './make.ts';

const webFile = (name: string) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', name), 'utf8');

// ---------- unit ----------

test('the app and the server offer the same reasons', () => {
  assert.deepEqual(WEB_REASONS.map(([k]) => k), Object.keys(REASONS));
  assert.equal(WEB_REASONS[0][0], 'hybrid');
});

test('an issue says what the role is and cannot be bent by text from a job board', () => {
  const i = issueFor({ id: 7, title: 'Engineer `x` | [click](https://evil.test) @someone', company: 'acme', companyName: 'Acme', url: 'https://jobs.test/7', location: 'Austin, TX\n# Heading', workplace: 'hybrid', platform: 'greenhouse', token: 'acme', firstSeen: '2026-12-15', closedOn: null, limit: null },
    'hybrid', 'three days ``` in the office', { site: 'https://borderless.test' });
  assert.match(i.title, /^Bad listing \(hybrid\): Engineer/);
  assert.deepEqual(i.labels, ['from-app', 'bad-listing', 'listing:hybrid']);
  assert.match(i.body, /Reported from the app as \*\*Hybrid, not fully remote\*\*/);
  assert.match(i.body, /\| Workplace on the board \| `hybrid` \|/);
  assert.match(i.body, /<https:\/\/borderless\.test\/api\/postings\/7>/);
  // The title sits inside one code span on one table row: no stray backtick, pipe or new line.
  const role = i.body.split('\n').find((l) => l.startsWith('| Role |'));
  assert.equal(role, "| Role | `Engineer 'x'   [click](https://evil.test) @someone` |");
  assert.ok(!/^# Heading/m.test(i.body));
  assert.equal((i.body.match(/```/g) ?? []).length, 2, 'the note cannot close its own code block');
});

test('the fallback link is a pre-filled GitHub issue with the same labels', () => {
  const u = new URL(issueLink({ id: 7, title: 'Engineer', companyName: 'Acme', url: 'https://jobs.test/7' }, 'closed', 'gone'));
  assert.equal(u.origin + u.pathname, 'https://github.com/ba5eem/borderless/issues/new');
  assert.equal(u.searchParams.get('labels'), 'from-app,bad-listing,listing:closed');
  assert.match(u.searchParams.get('title')!, /^Bad listing \(closed\): Engineer at Acme$/);
  assert.match(u.searchParams.get('body')!, /Borderless posting id: `7`/);
});

test('the draft goes to the configured repository and keeps private results private', () => {
  const job = { id: 7, title: 'Engineer', companyName: 'Acme', url: 'https://jobs.test/7' };
  assert.equal(new URL(issueLink(job, 'closed', '', { repo: 'someone/fork' })).pathname, '/someone/fork/issues/new');
  for (const bad of ['', 'evil.test/x/y', '../x', null]) assert.equal(validRepo(bad), 'ba5eem/borderless');
  assert.equal(new URL(issueLink(job, 'closed', '', { repo: 'evil.test/x/y' })).pathname, '/ba5eem/borderless/issues/new');
  // A role from your own research: its link is left out unless you add it.
  const found = { id: null, key: 'url:https://board.test/secret', source: 'jobicy', title: 'Writer', companyName: 'Elsewhere', url: 'https://board.test/secret' };
  assert.ok(!issueDraft(found, 'hybrid', 'note').body.includes('board.test'));
  assert.ok(!new URL(issueLink(found, 'hybrid', '')).searchParams.get('body')!.includes('board.test'));
  assert.ok(issueDraft(found, 'hybrid', '', { includeLink: true }).body.includes('https://board.test/secret'));
  assert.match(issueDraft(found, 'other', 'it is a pool').body, /Note: it is a pool/);
});

test('roles sharing a careers page link are tracked apart; old shared records move only by name', async () => {
  const page = 'https://acme.test/careers';
  const A = { id: null, title: 'Support Lead', company: 'acme', url: page, sharedUrl: true };
  const B = { ...A, title: 'Designer' };
  assert.notEqual(jobKey(A), jobKey(B));
  assert.equal(jobKey({ ...A, title: 'support  lead' }), jobKey(A));
  assert.equal(jobKey({ id: 5, url: page, sharedUrl: true }), '5');
  const T = createTracker();
  T.setReported(A, { reason: 'hybrid', at: 'x', issue: null, manual: true });
  T.prep(B);
  assert.ok(T.get(A)!.reported && !T.get(B)!.reported);
  assert.ok(T.get(B)!.prepAt && !T.get(A)!.prepAt);
  // A record from before, kept under the page link: it goes to the role it names, and only that one.
  T.data.jobs[`url:${page}`] = { key: `url:${page}`, title: 'Engineer', appliedAt: 'unknown' };
  assert.equal(T.get({ ...A, title: 'Recruiter' }), null);
  assert.ok(T.data.jobs[`url:${page}`], 'an ambiguous old record is left for review');
  assert.equal(T.get({ ...A, title: 'Engineer' })!.appliedAt, 'unknown');
  assert.equal(T.data.jobs[`url:${page}`], undefined);
});

test('reported and hidden roles are hidden alike, and come back together', () => {
  assert.equal(hiddenByYou(null), false);
  assert.equal(hiddenByYou(part({ reported: { reason: 'hybrid' } })), true);
  assert.equal(hiddenByYou(part({ hiddenAt: '2026-12-17' })), true);
  const T = createTracker();
  const board = { id: 3, title: 'Board role' }, page = { id: null, title: 'Page role', company: 'acme', url: 'https://acme.test/jobs', sharedUrl: true };
  const found = { id: null, key: 'url:https://board.test/9', source: 'jobicy', title: 'Found role', url: 'https://board.test/9' };
  T.setReported(board, { reason: 'onsite', at: '2026-12-17' }); T.setHidden(page, true); T.setReported(found, { reason: 'closed', at: '2026-12-17' });
  assert.deepEqual([board, page, found].map(T.isHidden), [true, true, true]);
  assert.equal(T.isHidden({ id: 4 }), false);
  for (const j of [board, page, found]) T.setHidden(j, false);
  assert.deepEqual([board, page, found].map(T.isHidden), [false, false, false]);
  assert.equal(T.get(board)!.reported, undefined, 'showing it again forgets the report here');
});

test('a report sends what the form said when sent, and its answer lands on its own role', async () => {
  const T = createTracker();
  const A = { id: 11, title: 'A' }, B = { id: 12, title: 'B' };
  let answer!: (r: { status: number; data: any }) => void;
  const sent: any[] = [];
  const post = (payload: any) => { sent.push(payload); return new Promise<{ status: number; data: any }>((res) => { answer = res; }); };
  const form = { reason: 'hybrid', note: ' three days ' };
  const p = submitReport(A, form, { tracker: T, post });
  form.reason = 'duplicate'; form.note = 'changed'; // edits while it sends change nothing
  assert.equal(isSending(A), true);
  assert.equal(submitReport(A, form, { tracker: T, post }), p, 'reopening the role while it sends does not send again');
  assert.deepEqual(sent, [{ id: 11, reason: 'hybrid', note: 'three days' }]);
  T.setHidden(B, true); // another role, meanwhile
  answer({ status: 201, data: { issue: { number: 9, url: 'https://github.com/o/r/issues/9' } } });
  const r = await p;
  assert.equal(r.ok, true);
  assert.deepEqual([T.get(A)!.reported!.reason, T.get(A)!.reported!.issue, T.get(A)!.reported!.number], ['hybrid', 'https://github.com/o/r/issues/9', 9]);
  assert.equal(T.get(B)!.reported, undefined);
  assert.equal(isSending(A), false);

  // A failure, a refused login or a blocked server: nothing is marked, and it can be sent again.
  for (const status of [0, 401, 503]) {
    const f = await submitReport(B, { reason: 'closed', note: 'gone' }, { tracker: T, post: async () => ({ status, data: { error: 'no' } }) });
    assert.equal(f.ok, false);
    assert.deepEqual([f.reason, f.note], ['closed', 'gone']);
    assert.equal(T.get(B)!.reported, undefined);
  }
  const ok = await submitReport(B, { reason: 'closed', note: '' }, { tracker: T, post: async () => ({ status: 200, data: { issue: { number: 4, url: 'javascript:alert(1)' }, already: true } }) });
  assert.equal(ok.ok, true);
  assert.equal(T.get(B)!.reported!.issue, null, 'only a web link is kept');
});

test('a role from your own search is reported without its address, unless you add it (#578)', async () => {
  const T = createTracker(), sent: any[] = [], post = async (payload: any) => { sent.push(payload); return { status: 503, data: null }; };
  const found = { id: null, key: 'url:https://board.test/secret', source: 'research:t1', title: 'Writer', companyName: 'Elsewhere', url: 'https://board.test/secret' };
  await submitReport(found, { reason: 'hybrid' }, { tracker: T, post });
  assert.ok(!JSON.stringify(sent[0]).includes('board.test'));
  assert.deepEqual([sent[0].title, sent[0].source, sent[0].shareLink], ['Writer', 'research:t1', undefined]);
  await submitReport(found, { reason: 'hybrid', includeLink: true }, { tracker: T, post });
  assert.deepEqual([sent[1].url, sent[1].shareLink], [found.url, true]);
  // A role on an employer's own page is public: its link goes along as before.
  await submitReport({ id: null, title: 'Writer', company: 'acme', url: 'https://acme.test/jobs' }, { reason: 'hybrid' }, { tracker: T, post });
  assert.equal(sent[2].url, 'https://acme.test/jobs');
});

test('opening a posting with Apply is not an application', () => {
  const at = '2026-12-10T08:00:00.000Z';
  const T: { jobs: Record<string, any>; opens: any[] } = {
    jobs: {
      1: { key: '1', id: 1, opened: at, appliedAt: '2026-12-10T08:00:00.004Z' },                 // marked by the Apply click
      2: { key: '2', id: 2, opened: at, appliedAt: '2026-12-10T09:30:00.000Z' },                 // marked by hand, later
      3: { key: '3', id: 3, opened: at, appliedAt: '2026-12-10T08:00:00.002Z', outcome: 'interview' }, // has an outcome: kept
      4: { key: '4', id: 4, appliedAt: 'unknown' },
      5: { key: '5', id: 5, opened: at },
    },
    opens: [{ at, key: '1', kind: 'apply' }, { at, key: '2', kind: 'apply' }, { at, key: '3', kind: 'apply' }, { at: '2026-12-10T08:00:00.004Z', key: '5', kind: 'read' }],
  };
  assert.deepEqual(autoApplied(T), ['1']);
  assert.equal(summarize(T).totals.applied, 4);
  for (const k of autoApplied(T)) delete T.jobs[k].appliedAt;
  assert.equal(summarize(T).totals.applied, 3);
  assert.deepEqual(autoApplied({ jobs: {}, opens: [] }), []);
});

test('the Apply button no longer marks a role applied', () => {
  const src = webFile('jobui.ts');
  // A link the row carries, and one looked up when Apply is pressed (#152): neither marks it applied.
  const apply = src.slice(src.indexOf('export function applyControl'), src.indexOf('export function jobActions'));
  assert.ok(apply.includes("tracker.open(job, 'apply')"));
  assert.ok(!apply.includes('setApplied'));
  const later = src.slice(src.indexOf('function applyLater'), src.indexOf('export function applyControl'));
  assert.ok(later.includes("tracker.open({ ...job, url }, 'apply')"));
  assert.ok(!later.includes('setApplied'));
});

test('every theme in the picker has its colours, and the pages load them', () => {
  const css = webFile('themes.css');
  assert.equal(THEMES[0][0], 'night');
  assert.ok(THEMES.length >= 6);
  for (const [id] of THEMES.slice(1)) {
    const block = new RegExp(`\\n\\[data-theme="${id}"\\] \\{([^}]+)\\}`).exec(css)?.[1];
    assert.ok(block, `${id} has a block`);
    for (const v of ['--bg', '--panel', '--line', '--fg', '--mut', '--blue', '--gold', '--green', '--red', '--heat', '--fresh']) assert.ok(block.includes(`${v}:`), `${id} sets ${v}`);
    assert.ok(css.slice(0, css.indexOf('{')).includes(`[data-theme="${id}"]`), `${id} gets the worked-out colours`);
  }
  for (const page of ['index.html', 'about.html', 'privacy.html', 'terms.html']) {
    const html = webFile(page);
    assert.ok(html.includes('<script src="theme.js"></script>') && html.includes('href="themes.css"'), page);
  }
  // No colour is written straight into the rules any more: all of them are named at the top.
  const app = webFile('app.css');
  assert.deepEqual(app.slice(app.indexOf('* { box-sizing')).match(/#[0-9A-Fa-f]{6}\b/g) ?? [], []);
});

// ---------- server ----------

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_reporttest_${process.pid}`;
const OWNER = 'owner@example.test';
let pgAdmin: pg.Client, db: Pool, server: Server, base: string, mail: { to: string; code: string }[], github: { url: unknown; headers: any; body: any }[], postingId: number, webDir: string;

const call = async (method: string, p: string, { body, cookie, origin = base }: { body?: unknown; cookie?: string; origin?: string } = {}) => {
  const h: Record<string, string> = {};
  if (body !== undefined) h['content-type'] = 'application/json';
  if (origin) h.origin = origin;
  if (cookie) h.cookie = cookie;
  const r = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, headers: r.headers, json: await r.json().catch(() => null) };
};
async function signIn() {
  await db.query('DELETE FROM login_codes');
  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const r = await call('POST', '/api/auth/verify', { body: { email: OWNER, code: mail.at(-1)!.code } });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie')!.split(';')[0];
}
const listen = (s: Server) => new Promise((res) => s.listen(0, '127.0.0.1', res as () => void));

before(async () => {
  if (skip) return;
  pgAdmin = new pg.Client({ connectionString: url });
  await pgAdmin.connect();
  await pgAdmin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  await syncCatalog(db, [{ id: 'acme', name: 'Acme', website: 'https://acme.test' }], { acme: { checked_on: '2026-12-15', boards: [{ platform: 'greenhouse', token: 'acme' }] } }, { removed: [] });
  const boardId = (await db.query(`SELECT id FROM boards WHERE token = 'acme'`)).rows[0].id;
  const { rows: [r] } = await db.query(`INSERT INTO scan_runs (day, status, finished_at) VALUES ('2026-12-15', 'done', now()) RETURNING id`);
  await tx(db, (c) => applyBoardScan(c, { boardId, day: '2026-12-15', runId: r.id, jobs: [
    { externalId: '1', title: 'Support Lead', url: 'https://jobs.test/1', location: 'Austin, TX', departments: [], workplace: 'hybrid', description: 'Three days a week in our Austin office.', postedAt: null, raw: {} },
  ] }));
  postingId = Number((await db.query('SELECT id FROM postings')).rows[0].id);

  mail = [];
  github = [];
  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async (m) => { mail.push(m); }, log: () => {} });
  const fetchFn: any = async (u2: unknown, init: any) => {
    github.push({ url: u2, headers: init.headers, body: JSON.parse(init.body) });
    if (github.at(-1)!.body.title.includes('GitHub down')) return { ok: false, status: 502, json: async () => ({ message: 'bad gateway' }) };
    return { ok: true, status: 201, json: async () => ({ number: 100 + github.length, html_url: `https://github.com/o/r/issues/${100 + github.length}` }) };
  };
  webDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-report-web-'));
  fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>t</title>');
  server = createServer(db, { webDir, auth, reports: createReports(db, { token: 'tok', repo: 'o/r', fetchFn, log: () => {} }), authLimit: rateLimiter({ limit: 1000, windowMs: 60_000 }) });
  await listen(server);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  await new Promise((res) => server.close(res));
  fs.rmSync(webDir, { recursive: true, force: true });
  await db.end();
  await pgAdmin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await pgAdmin.end();
});

test('a report needs a sign-in and comes from this site', { skip }, async () => {
  assert.equal((await call('POST', '/api/reports', { body: { id: postingId, reason: 'hybrid' } })).status, 401);
  const cookie = await signIn();
  assert.equal((await call('POST', '/api/reports', { cookie, origin: 'https://evil.test', body: { id: postingId, reason: 'hybrid' } })).status, 403);
  assert.equal((await call('GET', '/api/reports', { cookie })).status, 405);
  assert.equal(github.length, 0);
});

test('a reported hybrid role becomes one labelled issue, filled in from the database', { skip }, async () => {
  const cookie = await signIn();
  const r = await call('POST', '/api/reports', { cookie, body: { id: postingId, reason: 'hybrid', note: 'Says 3 days in office', title: 'ignored: the server looks the posting up' } });
  assert.equal(r.status, 201);
  assert.deepEqual(r.json, { issue: { number: 101, url: 'https://github.com/o/r/issues/101' }, already: false });
  const sent = github.at(-1)!;
  assert.equal(sent.url, 'https://api.github.com/repos/o/r/issues');
  assert.equal(sent.headers.authorization, 'Bearer tok');
  assert.equal(sent.body.title, 'Bad listing (hybrid): Support Lead at Acme');
  assert.deepEqual(sent.body.labels, ['from-app', 'bad-listing', 'listing:hybrid']);
  assert.match(sent.body.body, /\| Workplace on the board \| `hybrid` \|/);
  assert.match(sent.body.body, /\| Location on the board \| `Austin, TX` \|/);
  assert.match(sent.body.body, /Says 3 days in office/);

  // The same role and reason again: the first issue comes back, nothing new is filed.
  const again = await call('POST', '/api/reports', { cookie, body: { id: postingId, reason: 'hybrid' } });
  assert.equal(again.status, 200);
  assert.equal(again.json.already, true);
  assert.equal(again.json.issue.number, 101);
  assert.equal(github.length, 1);
  const { rows } = await db.query('SELECT job_key, reason, note, issue_number, user_id FROM listing_reports');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].job_key, `p:${postingId}`);
  assert.ok(rows[0].user_id);
});

test('roles from outside the database are reported by link; bad input is refused', { skip }, async () => {
  const cookie = await signIn();
  const n = github.length;
  const r = await call('POST', '/api/reports', { cookie, body: { title: 'Designer', url: 'https://elsewhere.test/j/9', companyName: 'Elsewhere', source: 'hiringcafe', reason: 'closed' } });
  assert.equal(r.status, 201);
  assert.equal(github.at(-1)!.body.title, 'Bad listing (closed): Designer at Elsewhere');
  assert.match(github.at(-1)!.body.body, /\| Source \| `hiringcafe` \|/);
  // The address of someone's own search result is not published, also when an older page sends it (#578).
  assert.ok(!github.at(-1)!.body.body.includes('elsewhere.test'));
  assert.match(github.at(-1)!.body.body, /link left out/);
  for (const body of [
    { id: postingId, reason: 'boring' }, { id: postingId }, { id: 'abc', reason: 'hybrid' }, { id: postingId, reason: 'other' },
    { title: 'X', url: 'javascript:alert(1)', reason: 'closed' }, { url: 'https://x.test', reason: 'closed' }, { id: postingId, reason: 'onsite', note: 5 },
  ]) assert.equal((await call('POST', '/api/reports', { cookie, body })).status, 400, JSON.stringify(body));
  assert.equal((await call('POST', '/api/reports', { cookie, body: { id: 999999, reason: 'hybrid' } })).status, 404);
  assert.equal(github.length, n + 1);
  const own = { title: 'Designer', companyName: 'Elsewhere', source: 'hiringcafe', location: 'Kenya', reason: 'hybrid' };
  assert.equal((await call('POST', '/api/reports', { cookie, body: own })).status, 201, 'it needs no link');
  assert.equal((await call('POST', '/api/reports', { cookie, body: { ...own, location: 'Peru' } })).status, 201, 'another place is another role');
  assert.equal((await call('POST', '/api/reports', { cookie, body: own })).json.already, true);
  assert.equal((await call('POST', '/api/reports', { cookie, body: { ...own, url: 'https://elsewhere.test/j/9', shareLink: true } })).status, 201);
  assert.match(github.at(-1)!.body.body, /<https:\/\/elsewhere\.test\/j\/9>/);
});

test('a company name with a "|" in it is not cut short (#385)', { skip }, async () => {
  await db.query(`UPDATE companies SET name = 'Acme | Labs' WHERE id = 'acme'`);
  try {
    assert.equal((await call('POST', '/api/reports', { cookie: await signIn(), body: { id: postingId, reason: 'closed' } })).status, 201);
    assert.match(github.at(-1)!.body.title, /Acme \| Labs$/);
  } finally { await db.query(`UPDATE companies SET name = 'Acme' WHERE id = 'acme'`); }
});

test('when GitHub fails or no token is set, the app is told to fall back', { skip }, async () => {
  const cookie = await signIn();
  const down = await call('POST', '/api/reports', { cookie, body: { title: 'GitHub down', url: 'https://elsewhere.test/j/10', reason: 'closed' } });
  assert.equal(down.status, 503);
  assert.equal((await db.query(`SELECT 1 FROM listing_reports WHERE title = 'GitHub down' AND status = 'filed'`)).rowCount, 0);

  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async (m) => { mail.push(m); }, log: () => {} });
  const bare = createServer(db, { webDir, auth, reports: createReports(db, { token: '', fetchFn: async () => { throw new Error('must not be called'); } }) });
  await listen(bare);
  const b = `http://127.0.0.1:${(bare.address() as AddressInfo).port}`;
  const r = await fetch(b + '/api/reports', { method: 'POST', headers: { 'content-type': 'application/json', origin: b, cookie }, body: JSON.stringify({ id: postingId, reason: 'onsite' }) });
  assert.equal(r.status, 503);
  await new Promise((res) => bare.close(res));
});

// ---------- one issue per role and reason (#141, #142) ----------

test('roles sharing a careers page link, or a long link prefix, are reported apart', () => {
  const page = 'https://acme.test/careers';
  const a = { title: 'Support Lead', url: page, company: 'acme' }, b = { title: 'Designer', url: page, company: 'acme' };
  assert.notEqual(reportKey(a), reportKey(b));
  assert.equal(reportKey(a), reportKey({ ...a, title: '  support   LEAD ' }), 'an exact retry is the same role');
  const long = 'https://jobs.test/apply?' + 'x'.repeat(900);
  assert.notEqual(reportKey({ title: 'X', url: long + '1' }), reportKey({ title: 'X', url: long + '2' }));
  assert.ok(reportKey({ title: 'X', url: long + '1' }).length < 80, 'long links become a digest');
  assert.equal(reportKey({ id: 7, title: 'X', url: page }), 'p:7');
  assert.notEqual(reportMarker('p:7', 'hybrid'), reportMarker('p:7', 'onsite'));
});

// A fake GitHub: POST files an issue (optionally held until released, or answered with an error),
// GET lists what was filed.
function fakeGitHub() {
  const G = { issues: [], posts: 0, hold: null, fail: null } as unknown as { issues: { number: number; html_url: string; body: string; labels: string[] }[]; posts: number; hold: Promise<unknown> | null; fail: (() => string) | null; fetchFn: any };
  G.fetchFn = async (u: string, init: { method?: string; body?: string } = {}) => {
    if (init.method !== 'POST') {
      const reason = new URL(u).searchParams.get('labels')!.replace('listing:', '');
      return { ok: true, status: 200, json: async () => G.issues.filter((i) => i.labels.includes(`listing:${reason}`)) };
    }
    G.posts++;
    const body = JSON.parse(init.body!);
    if (G.hold) await G.hold;
    const fail = G.fail?.(); // 'reject' (4xx), 'timeout-after' (filed, answer lost), 'timeout-before'
    if (fail === 'reject') return { ok: false, status: 422, json: async () => ({ message: 'nope' }) };
    if (fail === 'timeout-before') throw new Error('The operation was aborted due to timeout');
    const issue = { number: 500 + G.issues.length, html_url: `https://github.com/o/r/issues/${500 + G.issues.length}`, body: body.body, labels: body.labels };
    G.issues.push(issue);
    if (fail === 'timeout-after') throw new Error('The operation was aborted due to timeout');
    return { ok: true, status: 201, json: async () => ({ number: issue.number, html_url: issue.html_url }) };
  };
  return G;
}
const role = (title: string) => ({ title, url: `https://elsewhere.test/careers#${title.length}`, companyName: 'Elsewhere', reason: 'hybrid' });

test('simultaneous reports of one role file one issue; another reason is its own', { skip }, async () => {
  const G = fakeGitHub();
  let release!: (v?: unknown) => void;
  G.hold = new Promise((res) => { release = res; });
  const R = createReports(db, { token: 't', repo: 'o/r', fetchFn: G.fetchFn, log: () => {}, pollMs: 5 });
  const input = role('Concurrent Role');
  const both = Promise.all([R.report(null, input), R.report(null, input), R.report(null, { ...input, reason: 'closed' })]);
  await until(() => G.posts === 2, 'one for each reason is on its way');
  release();
  const [a, b, c] = await both;
  assert.equal(G.posts, 2, 'one issue per reason');
  assert.deepEqual(a.issue, b.issue);
  assert.notDeepEqual(a.issue, c.issue);
  assert.deepEqual([a.already, b.already].sort(), [false, true]);
});

test('a waiting report gives up politely while the first is still out', { skip }, async () => {
  const G = fakeGitHub();
  let release!: (v?: unknown) => void;
  G.hold = new Promise((res) => { release = res; });
  const R = createReports(db, { token: 't', repo: 'o/r', fetchFn: G.fetchFn, log: () => {}, pollMs: 5, waitMs: 30 });
  const first = R.report(null, role('Slow Role'));
  await until(() => G.posts === 1, 'the first is on its way');
  await assert.rejects(R.report(null, role('Slow Role')), /already being reported/);
  release();
  assert.equal((await first).already, false);
  assert.equal(G.posts, 1);
});

test('an answer lost after GitHub filed the issue is found again, not filed twice', { skip }, async () => {
  const G = fakeGitHub();
  G.fail = () => 'timeout-after';
  const R = createReports(db, { token: 't', repo: 'o/r', fetchFn: G.fetchFn, log: () => {}, pollMs: 5 });
  await assert.rejects(R.report(null, role('Lost Answer')), /could not be reached/);
  assert.equal((await db.query(`SELECT status FROM listing_reports WHERE title = 'Lost Answer'`)).rows[0].status, 'unknown');
  G.fail = null;
  const again = await R.report(null, role('Lost Answer'));
  assert.equal(G.posts, 1);
  assert.equal(again.issue.number, G.issues[0].number);
  assert.equal((await R.report(null, role('Lost Answer'))).already, true);

  // Lost before GitHub got it: the check finds nothing, so it is filed once.
  G.fail = () => 'timeout-before';
  await assert.rejects(R.report(null, role('Never Arrived')));
  G.fail = null;
  const filed = await R.report(null, role('Never Arrived'));
  assert.equal(G.posts, 3);
  assert.equal(filed.issue.number, G.issues.at(-1)!.number);
});

test('a database failure after GitHub said yes still returns the issue, and a later report finds it', { skip }, async () => {
  const G = fakeGitHub();
  let broken = true;
  const flaky = { query: (sql: string, params?: any[]) => (broken && sql.includes("status = 'filed', issue_number") ? Promise.reject(new Error('connection lost')) : db.query(sql, params)) };
  const R = createReports(flaky, { token: 't', repo: 'o/r', fetchFn: G.fetchFn, log: () => {}, pollMs: 5, staleMs: 0 });
  const first = await R.report(null, role('Unrecorded'));
  assert.equal(first.issue.number, G.issues[0].number);
  broken = false;
  const again = await R.report(null, role('Unrecorded'));
  assert.deepEqual(again.issue, first.issue);
  assert.equal(G.posts, 1);
});

test('a refused issue frees the role for a retry; too-long links are refused, not cut', { skip }, async () => {
  const G = fakeGitHub();
  G.fail = () => 'reject';
  const R = createReports(db, { token: 't', repo: 'o/r', fetchFn: G.fetchFn, log: () => {}, pollMs: 5 });
  await assert.rejects(R.report(null, role('Refused')), /refused/);
  assert.equal((await db.query(`SELECT 1 FROM listing_reports WHERE title = 'Refused'`)).rowCount, 0);
  G.fail = null;
  assert.equal((await R.report(null, role('Refused'))).already, false);

  await assert.rejects(R.report(null, { ...role('Long'), url: 'https://jobs.test/' + 'x'.repeat(MAX_URL) }), /longer than/);
  const long = 'https://jobs.test/apply?' + 'y'.repeat(900);
  const a = await R.report(null, { ...role('Long'), url: long + 'A' });
  const b = await R.report(null, { ...role('Long'), url: long + 'B' });
  assert.notEqual(a.issue.number, b.issue.number);
  assert.ok(G.issues.at(-1)!.body.includes(long + 'B'), 'the whole link is in the issue');
});

test('a report from before role keys still counts for the same link and title only', { skip }, async () => {
  await db.query(`INSERT INTO listing_reports (job_key, reason, title, issue_number, issue_url) VALUES ('url:https://legacy.test/careers', 'hybrid', 'Old Role', 9, 'https://github.com/o/r/issues/9')`);
  const G = fakeGitHub();
  const R = createReports(db, { token: 't', repo: 'o/r', fetchFn: G.fetchFn, log: () => {} });
  const same = await R.report(null, { title: 'old  role', url: 'https://legacy.test/careers', reason: 'hybrid' });
  assert.deepEqual(same, { issue: { number: 9, url: 'https://github.com/o/r/issues/9' }, already: true });
  const other = await R.report(null, { title: 'Another Role', url: 'https://legacy.test/careers', reason: 'hybrid' });
  assert.equal(other.already, false);
  assert.equal(G.posts, 1);
});

test('health tells the app which repository pre-filled reports go to', { skip }, async () => {
  assert.equal((await call('GET', '/health')).json.reports.repo, 'o/r');
  for (const repo of ['not a repo', 'o/..', '../r']) assert.equal(createReports(db, { token: 't', repo }).repo, 'ba5eem/borderless');
  assert.equal(createReports(db, { token: 't', repo: 'o/..' }).configured, false);
});
