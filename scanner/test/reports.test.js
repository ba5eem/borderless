// Tests for reporting a bad listing from the app (reports.js), for the applied marks that
// clicking Apply used to make by itself (tracker.js), and for the themes. The server tests
// need DATABASE_URL (a throwaway database is made and dropped).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect, migrate, tx } from '../src/db.js';
import { syncCatalog } from '../src/sync.js';
import { applyBoardScan } from '../src/scan.js';
import { createServer } from '../src/server.js';
import { createAuth, rateLimiter } from '../src/auth.js';
import { createReports, issueFor, REASONS } from '../src/reports.js';
import { REASONS as WEB_REASONS, issueLink } from '../../web/report.js';
import { autoApplied } from '../../web/tracker.js';
import { summarize } from '../../web/stats.js';
import { THEMES } from '../../web/themes.js';

const webFile = (name) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', name), 'utf8');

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
  assert.match(u.searchParams.get('title'), /^Bad listing \(closed\): Engineer at Acme$/);
  assert.match(u.searchParams.get('body'), /Borderless posting id: `7`/);
});

test('opening a posting with Apply is not an application', () => {
  const at = '2026-12-10T08:00:00.000Z';
  const T = {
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
  const src = webFile('jobui.js');
  const apply = src.slice(src.indexOf("class: 'jb apply'"), src.indexOf("'Apply ↗'"));
  assert.ok(apply.includes("tracker.open(job, 'apply')"));
  assert.ok(!apply.includes('setApplied'));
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
let pgAdmin, db, server, base, mail, github, postingId, webDir;

const call = async (method, p, { body, cookie, origin = base } = {}) => {
  const h = {};
  if (body !== undefined) h['content-type'] = 'application/json';
  if (origin) h.origin = origin;
  if (cookie) h.cookie = cookie;
  const r = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, headers: r.headers, json: await r.json().catch(() => null) };
};
async function signIn() {
  await db.query(`UPDATE login_codes SET created_at = now() - interval '2 hours'`);
  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const r = await call('POST', '/api/auth/verify', { body: { email: OWNER, code: mail.at(-1).code } });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie').split(';')[0];
}
const listen = (s) => new Promise((res) => s.listen(0, '127.0.0.1', res));

before(async () => {
  if (skip) return;
  pgAdmin = new pg.Client({ connectionString: url });
  await pgAdmin.connect();
  await pgAdmin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url);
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
  const fetchFn = async (u2, init) => {
    github.push({ url: u2, headers: init.headers, body: JSON.parse(init.body) });
    if (github.at(-1).body.title.includes('GitHub down')) return { ok: false, status: 502, json: async () => ({ message: 'bad gateway' }) };
    return { ok: true, status: 201, json: async () => ({ number: 100 + github.length, html_url: `https://github.com/o/r/issues/${100 + github.length}` }) };
  };
  webDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-report-web-'));
  fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>t</title>');
  server = createServer(db, { webDir, auth, reports: createReports(db, { token: 'tok', repo: 'o/r', fetchFn, log: () => {} }), authLimit: rateLimiter({ limit: 1000, windowMs: 60_000 }) });
  await listen(server);
  base = `http://127.0.0.1:${server.address().port}`;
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
  const sent = github.at(-1);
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
  assert.equal(github.at(-1).body.title, 'Bad listing (closed): Designer at Elsewhere');
  assert.match(github.at(-1).body.body, /\| Source \| `hiringcafe` \|/);
  for (const body of [
    { id: postingId, reason: 'boring' }, { id: postingId }, { id: 'abc', reason: 'hybrid' }, { id: postingId, reason: 'other' },
    { title: 'X', url: 'javascript:alert(1)', reason: 'closed' }, { url: 'https://x.test', reason: 'closed' }, { id: postingId, reason: 'onsite', note: 5 },
  ]) assert.equal((await call('POST', '/api/reports', { cookie, body })).status, 400, JSON.stringify(body));
  assert.equal((await call('POST', '/api/reports', { cookie, body: { id: 999999, reason: 'hybrid' } })).status, 404);
  assert.equal(github.length, n + 1);
});

test('when GitHub fails or no token is set, the app is told to fall back', { skip }, async () => {
  const cookie = await signIn();
  const down = await call('POST', '/api/reports', { cookie, body: { title: 'GitHub down', url: 'https://elsewhere.test/j/10', reason: 'closed' } });
  assert.equal(down.status, 503);
  assert.equal((await db.query(`SELECT 1 FROM listing_reports WHERE job_key = 'url:https://elsewhere.test/j/10'`)).rowCount, 0);

  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async (m) => { mail.push(m); }, log: () => {} });
  const bare = createServer(db, { webDir, auth, reports: createReports(db, { token: '', fetchFn: async () => { throw new Error('must not be called'); } }) });
  await listen(bare);
  const b = `http://127.0.0.1:${bare.address().port}`;
  const r = await fetch(b + '/api/reports', { method: 'POST', headers: { 'content-type': 'application/json', origin: b, cookie }, body: JSON.stringify({ id: postingId, reason: 'onsite' }) });
  assert.equal(r.status, 503);
  await new Promise((res) => bare.close(res));
});
