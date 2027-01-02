// Tests for milestone 6: the owner's emailed-code sign-in and the admin. The unit tests need
// nothing; the server tests need DATABASE_URL (a throwaway database is made and dropped).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, migrate, tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan, ScanBusy } from '../src/scan.ts';
import { applyEdits, withOwnerCheck, loadEdits } from '../src/catalog.ts';
import crypto from 'node:crypto';
import net from 'node:net';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { EventEmitter } from 'node:events';
import { createServer, health, readJson } from '../src/server.ts';
import { createAuth, KEEP_MINUTES, resendMailer, rateLimiter, readCookie, sessionCookie } from '../src/auth.ts';
import { createAdmin, newCompanyRecord, slug, cleanLabel, BadInput } from '../src/admin.ts';
import type { Admin } from '../src/admin.ts';
import type { BoardEntry, Pool, SeedCompany, JobBoards } from '../src/types.ts';
import { idle, part, until, wrong } from './make.ts';
import { checkOutcome, scanOutcome } from '../../web/admin.ts';
import type { BoardCheck } from '../../web/admin.ts';
import type { Pulse } from '../../web/types.ts';

// ---------- unit ----------

test('slugs and new company records', () => {
  assert.equal(slug('Acme & Sons, Inc.'), 'acme-and-sons-inc');
  assert.equal(slug('Café Ünited'), 'cafe-united');
  const r = newCompanyRecord({ name: 'New Co', website: 'https://new.test', jobs_url: 'https://boards.greenhouse.io/newco' }, '2026-12-16');
  assert.equal(r.id, 'new-co');
  assert.equal(r.careers.careers_url, 'https://boards.greenhouse.io/newco');
  assert.equal(r.worldwide_hiring!.status, 'requires_verification');
  assert.equal(r.worldwide_hiring!.confidence, 'unverified');
  assert.equal(r.added_by_owner, '2026-12-16');
  assert.throws(() => newCompanyRecord({ name: 'X', website: 'javascript:alert(1)' }, 'd'), BadInput);
  assert.throws(() => newCompanyRecord({ name: '', website: 'https://x.test' }, 'd'), BadInput);
  assert.throws(() => newCompanyRecord({ name: 'X', website: 'https://x.test', status: 'worldwide!' }, 'd'), BadInput);
});

test('labels are checked field by field', () => {
  assert.deepEqual(cleanLabel({ scope: 'regional', regions: ['EMEA', ' '], timezone: '', evidence: 'EMEA only', confidence: 'medium' }),
    { scope: 'regional', regions: ['EMEA'], timezone: '', evidence: 'EMEA only', confidence: 'medium' });
  assert.throws(() => cleanLabel({ scope: 'anywhere' }), BadInput);
  assert.throws(() => cleanLabel({ scope: 'worldwide', regions: 'all' }), BadInput);
  assert.throws(() => cleanLabel({ scope: 'worldwide', evidence: 'x'.repeat(401) }), BadInput);
});

test('owner edits apply on top of the seed lists', () => {
  const seed = [
    { id: 'a', name: 'A', worldwide_hiring: { status: 'requires_verification', confidence: 'unverified', evidence: [{ url: 'https://list.test' }] }, data_quality_flags: ['worldwide_evidence_older_than_2024', 'website_uses_http'] },
    { id: 'b', name: 'B' },
  ];
  const boards = { a: { checked_on: '2026-12-10', boards: [] }, b: { checked_on: '2026-12-20', boards: [{ platform: 'lever', token: 'b' }] } };
  const edits = [
    { company_id: 'a', worldwide: { status: 'source_verified_worldwide', confidence: 'high', note: 'Careers page says anywhere', evidence_url: 'https://a.test/careers', quote: 'work from anywhere', on: '2026-12-16' } },
    { company_id: 'b', removed_at: new Date(), discovery: { checked_on: '2026-12-16', boards: [] } },
    { company_id: 'c', added: { id: 'c', name: 'C' }, discovery: { checked_on: '2026-12-16', boards: [{ platform: 'ashby', token: 'c' }] } },
  ];
  const m = applyEdits(seed, boards, edits);
  assert.deepEqual(m.companies.map((c) => c.id), ['a', 'b', 'c']);
  const a = m.companies[0];
  assert.equal(a.worldwide_hiring!.status, 'source_verified_worldwide');
  assert.equal(a.worldwide_hiring!.borderless_verified_on, '2026-12-16');
  assert.equal(a.worldwide_hiring!.evidence![0].url, 'https://a.test/careers');
  assert.equal(a.worldwide_hiring!.evidence![1].url, 'https://list.test', 'old evidence is kept after the new');
  assert.equal(a.worldwide_hiring!.owner_check!.previous_status, 'requires_verification');
  assert.deepEqual(a.data_quality_flags, ['website_uses_http'], 'flags about the old evidence go');
  assert.deepEqual(m.removed, ['b']);
  assert.equal(m.jobBoards.b.checked_on, '2026-12-20', 'a newer weekly re-check wins over an older owner check');
  assert.equal(m.jobBoards.c.boards![0].token, 'c');
  // A newer weekly re-check that could not tell takes nothing away; one that could, does (#367).
  const mine = { checked_on: '2026-12-16', boards: [{ platform: 'ashby', token: 'b', found_via: 'careers_page' }] };
  const weekly = (e: BoardEntry) => applyEdits(seed, { b: { checked_on: '2026-12-20', boards: [], careers_page: null, ...e } }, [{ company_id: 'b', discovery: mine }]).jobBoards.b;
  assert.deepEqual(weekly({ errors: ['page https://b.test/: HTTP 403 for https://b.test/'] }).boards, mine.boards, 'the site blocked it');
  assert.deepEqual(weekly({ errors: ['ashby/b: HTTP 503 for https://api.test'] }).boards, mine.boards, 'the board did not answer');
  assert.deepEqual(weekly({ errors: ['ashby/b: HTTP 404 for https://api.test'] }).boards, [], 'the board is gone');
  assert.deepEqual(weekly({ errors: [] }).boards, [], 'the site was read and has no board');
  const moved = { checked_on: '2026-12-20', boards: [{ platform: 'lever', token: 'new', found_via: 'careers_page' }] };
  assert.deepEqual(weekly(moved).boards, moved.boards);
  assert.equal(withOwnerCheck({ id: 'x' } as SeedCompany, { status: 'likely_region_restricted', confidence: 'low', on: 'd' }).worldwide_hiring!.evidence!.length, 0);
});

test('rate limiter, cookies', () => {
  const ok = rateLimiter({ limit: 2, windowMs: 1000 });
  assert.equal(ok('ip', 0), true);
  assert.equal(ok('ip', 10), true);
  assert.equal(ok('ip', 20), false);
  assert.equal(ok('other', 20), true);
  assert.equal(ok('ip', 1500), true, 'the window slides');
  assert.equal(readCookie('a=1; __Host-borderless=tok; b=2', '__Host-borderless'), 'tok');
  assert.equal(readCookie('', 'x'), null);
  const c = sessionCookie('tok');
  for (const part of ['__Host-borderless=tok', 'Path=/', 'HttpOnly', 'SameSite=Strict', 'Secure', 'Max-Age=2592000']) assert.ok(c.includes(part), part);
});

// ---------- server against a throwaway database ----------

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_ownertest_${process.pid}`;
const OWNER = 'Owner@Example.test';
let pgAdmin: pg.Client, db: Pool, server: Server, base: string, mail: { to: string; code: string }[], scans: any[], seed: SeedCompany[], jobBoards: JobBoards, admin: Admin & { releaseScan?: () => void }, webDir: string;

const job = (id: string, extra = {}) => ({ externalId: id, title: `Engineer ${id}`, url: `https://jobs.test/${id}`, location: 'Remote', departments: [], workplace: 'remote' as const, description: `About ${id}`, postedAt: null, raw: {}, ...extra });
const call = async (method: string, p: string, { body, cookie, origin = base, headers = {} }: { body?: unknown; cookie?: string; origin?: string | null; headers?: Record<string, string> } = {}) => {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (origin) h.origin = origin;
  if (cookie) h.cookie = cookie;
  const r = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, headers: r.headers, json, text };
};
const lastCode = () => mail.at(-1)?.code as string;

async function signIn() {
  // Each test signs in afresh, without waiting for the codes of the one before.
  await db.query('DELETE FROM login_codes');
  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const r = await call('POST', '/api/auth/verify', { body: { email: OWNER, code: lastCode() } });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie')!.split(';')[0];
}

before(async () => {
  if (skip) return;
  pgAdmin = new pg.Client({ connectionString: url });
  await pgAdmin.connect();
  await pgAdmin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  seed = [
    { id: 'acme', name: 'Acme', website: 'https://acme.test', careers: { careers_url: 'https://acme.test/jobs' }, worldwide_hiring: { status: 'requires_verification', confidence: 'unverified' }, data_quality_flags: ['large_enterprise_remote_roles_often_country_specific'] },
    { id: 'beta', name: 'Beta', website: 'https://beta.test', worldwide_hiring: { status: 'source_verified_worldwide', confidence: 'low' } },
  ];
  jobBoards = { acme: { checked_on: '2026-12-15', boards: [{ platform: 'greenhouse', token: 'acme' }] }, beta: { checked_on: '2026-12-15', boards: [{ platform: 'lever', token: 'beta' }] } };
  const sync = async (d: Pool) => { const m = applyEdits(seed, jobBoards, await loadEdits(d)); return syncCatalog(d, m.companies, m.jobBoards, { removed: m.removed }); };
  await sync(db);
  const boardId = (await db.query(`SELECT id FROM boards WHERE token = 'acme'`)).rows[0].id;
  const { rows: [r] } = await db.query(`INSERT INTO scan_runs (day, status, finished_at) VALUES ('2026-12-15', 'done', now()) RETURNING id`);
  await tx(db, (c) => applyBoardScan(c, { boardId, jobs: [job('1'), job('2')], day: '2026-12-15', runId: r.id }));

  mail = [];
  scans = [];
  let release: ((v?: unknown) => void) | undefined;
  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async (m) => { mail.push(m); }, log: () => {} });
  admin = createAdmin(db, {
    seed: () => seed,
    sync,
    log: () => {},
    discover: async (c) => ({ boards: [{ platform: 'ashby', token: c.id, foundVia: 'jobs_url', evidence: null, jobs: 3 }], page: null, guesses: [], errors: [] }),
    // A scan that waits until the test lets it finish, so "busy" can be seen.
    scan: async (d, opts) => {
      scans.push(opts);
      if (opts.only === null) await new Promise((res) => { release = res; });
      await d.query(`INSERT INTO scan_runs (day, status, finished_at, only_companies, started_by) VALUES ('2026-12-16', 'done', now(), $1, $2)`, [opts.only, opts.startedBy]);
      return { boards: 1 };
    },
  });
  admin.releaseScan = () => release?.();
  webDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-owner-web-'));
  fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>t</title>');
  fs.mkdirSync(path.join(webDir, 'owner'));
  fs.writeFileSync(path.join(webDir, 'owner', 'tool.js'), 'export const secret = 1;');
  server = createServer(db, { webDir, auth, admin, authLimit: rateLimiter({ limit: 1000, windowMs: 60_000 }) });
  await new Promise((res) => server.listen(0, '127.0.0.1', res as () => void));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  fs.rmSync(webDir, { recursive: true, force: true });
  await db.end();
  await pgAdmin.query(`DROP DATABASE ${dbName}`);
  await pgAdmin.end();
});

test('every address gets the same reply; only the owner gets a code', { skip }, async () => {
  mail.length = 0;
  const stranger = await call('POST', '/api/auth/request', { body: { email: 'someone@else.test' } });
  const owner = await call('POST', '/api/auth/request', { body: { email: '  owner@example.TEST ' } });
  assert.equal(stranger.status, 200);
  assert.deepEqual(stranger.json, owner.json);
  await new Promise((r) => setImmediate(r));
  assert.equal(mail.length, 1);
  assert.equal(mail[0].to, 'owner@example.test');
  assert.match(mail[0].code, /^\d{12}$/);
  const { rows } = await db.query('SELECT code_hash FROM login_codes');
  assert.ok(rows.every((r) => !r.code_hash.includes(mail[0].code)), 'codes are stored hashed');
});

test('a code works once; wrong tries do not cancel it (#449)', { skip }, async () => {
  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const second = lastCode();
  assert.equal((await call('POST', '/api/auth/verify', { body: { email: 'someone@else.test', code: second } })).status, 400, 'wrong address');
  const ok = await call('POST', '/api/auth/verify', { body: { email: OWNER, code: second } });
  assert.equal(ok.status, 200);
  const sc = ok.headers.get('set-cookie');
  for (const part of ['__Host-borderless=', 'HttpOnly', 'SameSite=Strict', 'Secure']) assert.ok(sc!.includes(part), part);
  assert.equal((await call('POST', '/api/auth/verify', { body: { email: OWNER, code: second } })).status, 400, 'single use');

  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const third = lastCode();
  for (let i = 0; i < 20; i++) assert.equal(await tryCode(wrongFor(third)), 400);
  assert.equal(await tryCode(third.slice(0, 6)), 400, 'a part of it is not enough');
  assert.equal(await tryCode(` ${third.slice(0, 4)} ${third.slice(4, 8)}-${third.slice(8)} `), 200, 'and it may be typed in groups');
});

const ago = (min: number) => db.query(`UPDATE login_codes SET created_at = created_at - make_interval(mins => $1), sent_at = sent_at - make_interval(mins => $1), expires_at = expires_at - make_interval(mins => $1)`, [min]);
const ask = async () => { await call('POST', '/api/auth/request', { body: { email: OWNER } }); await new Promise((r) => setImmediate(r)); };
const tryCode = async (code: string) => (await call('POST', '/api/auth/verify', { body: { email: OWNER, code } })).status;
const wrongFor = (code: string) => String((Number(code) + 1) % 1e12).padStart(12, '0');

test('codes expire', { skip }, async () => {
  await db.query('DELETE FROM login_codes');
  await ask();
  await db.query(`UPDATE login_codes SET expires_at = now() - interval '1 second'`);
  assert.equal(await tryCode(lastCode()), 400);
});

test('asking again and again cannot keep the owner out, or flood their inbox (#275)', { skip }, async () => {
  await db.query('DELETE FROM login_codes');
  mail.length = 0;
  // Someone else asks once a minute for an hour.
  for (let min = 0; min < 60; min++) {
    for (let i = 0; i < 3; i++) await ask();
    const { rows: [{ live }] } = await db.query('SELECT count(*)::int AS live FROM login_codes WHERE used_at IS NULL AND cancelled_at IS NULL AND expires_at > now()');
    // Two while a new one has been sent and the old one has its last minutes (#449).
    assert.ok(live === 1 || live === 2, `${live} codes work at minute ${min}`);
    await ago(1);
  }
  assert.ok(mail.length <= 12, `${mail.length} emails in an hour`);
  // The newest email's code is good whoever asked for it, so the owner can sign in at any time.
  await ask();
  assert.equal(await tryCode(lastCode()), 200);
});

test('a code that still works is sent again, not replaced (#275)', { skip }, async () => {
  await db.query('DELETE FROM login_codes');
  mail.length = 0;
  await ask(); await ask();
  assert.equal(mail.length, 1, 'nothing new within a minute');
  await ago(2); await ask();
  assert.equal(mail.length, 2);
  assert.equal(mail[1].code, mail[0].code);
  await ago(9);
  assert.equal(await tryCode(mail[0].code), 200, 'and has its ten minutes from the second email');
  // After a sign-in the next request does not wait.
  await ask();
  assert.equal(mail.length, 3);
});

/** An auth of its own, whose emails land in `sent` once they are on their way. */
function another(fails = false) {
  const sent: string[] = [], opts = { fails };
  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async (m) => { if (opts.fails) throw new Error('no mail today'); sent.push(m.code); }, log: () => {} });
  return { sent, opts, ask: async () => { const r = await auth.requestCode(OWNER); await r.delivery; return r; }, enter: async (code: string) => !!await auth.verifyCode(OWNER, code) };
}

test('a server that restarted sends a new code, and the one in the inbox still works (#449)', { skip }, async () => {
  for (const which of [0, 1]) {
    await db.query('DELETE FROM login_codes');
    const before = another(), after = another();
    await before.ask();
    await ago(2);
    await after.ask();
    assert.equal(after.sent.length, 1);
    assert.equal(await after.enter([before.sent[0], after.sent[0]][which]), true);
    assert.equal(await after.enter([after.sent[0], before.sent[0]][which]), false, 'a sign-in uses up both');
  }
  // Two servers side by side, asked in turn, share the two emails.
  await db.query('DELETE FROM login_codes');
  const a = another(), b = another();
  for (let i = 0; i < 4; i++) { await (i % 2 ? b : a).ask(); await ago(1); }
  assert.equal(a.sent.length + b.sent.length, 2);
});

test('an email that could not be sent does not count: asking again sends the code (#449)', { skip }, async () => {
  await db.query('DELETE FROM login_codes');
  const s = another(true);
  for (let i = 0; i < 5; i++) { await s.ask(); await ago(1); }
  s.opts.fails = false;
  await s.ask();
  assert.equal(s.sent.length, 1);
  assert.equal(await s.enter(s.sent[0]), true);
});

test('codes of the version before, 6 digits long, are neither taken nor waited for (#449)', { skip }, async () => {
  await db.query('DELETE FROM login_codes');
  await db.query(`INSERT INTO login_codes (salt, code_hash, expires_at) VALUES ('s', $1, now() + interval '10 minutes')`, [crypto.createHash('sha256').update('s123456').digest('hex')]);
  const s = another();
  assert.equal(await s.enter('123456'), false);
  assert.equal((await s.ask()).sent, true);
  assert.equal(await s.enter(s.sent[0]), true);
});

test('someone asks and guesses every minute for a day: the owner can sign in at any time (#449)', { skip }, async () => {
  await db.query('DELETE FROM login_codes');
  const s = another();
  const newest: string[] = []; // the newest email's code, by minute
  for (let min = 0; min < 24 * 60; min++) {
    await s.ask();
    for (let i = 0; i < 6; i++) assert.equal(await s.enter(wrongFor(s.sent.at(-1)!)), false);
    newest.push(s.sent.at(-1)!);
    // The owner asks as well, mostly without getting an email, and takes up to five minutes to type the newest code.
    await s.ask();
    assert.equal(newest[min], s.sent.at(-1));
    const typed = newest[Math.max(0, min - KEEP_MINUTES + 1)];
    assert.equal(await s.enter(typed), true, `the code works at minute ${min}`);
    await db.query('UPDATE login_codes SET used_at = NULL WHERE used_at IS NOT NULL'); // as if they had not signed in
    await ago(1);
  }
  assert.ok(s.sent.length <= 40, `${s.sent.length} emails in a day`);
  await db.query('DELETE FROM sessions');
});

test('the email shows the code in groups and says how long it works (#449)', async () => {
  const sent: { subject: string; text: string }[] = [], logged: string[] = [];
  const fetchFn = (async (_: unknown, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response('{}'); }) as typeof fetch;
  await resendMailer({ apiKey: 'k', from: 'a@b.test', fetchFn })({ to: OWNER, code: '123456789012', minutes: 120 });
  assert.equal(sent[0].subject, 'Borderless sign-in code: 1234 5678 9012');
  assert.match(sent[0].text, /1234 5678 9012\n\nIt works once, for 2 hours\./);
  await resendMailer({ apiKey: '', from: '', log: (m) => logged.push(m) })({ to: OWNER, code: '123456789012', minutes: 10 });
  assert.match(logged[0], /sign-in code .*1234 5678 9012\. Works once, for 10 minutes\./);
});

test('the rate limiter holds a fixed number of keys, and drops old ones without a pass per request (#309)', () => {
  const ok = rateLimiter({ limit: 2, windowMs: 1000, maxKeys: 100 });
  for (let i = 0; i < 5000; i++) assert.equal(ok(`ip${i}`, i / 100), true);
  assert.equal(ok.size(), 100, 'a flood of addresses inside the window stays within the cap');
  assert.equal(ok('ip4999', 60), true);
  assert.equal(ok('ip4999', 61), false, 'a recent key is still counted');
  ok('later', 70_000);
  assert.equal(ok.size(), 1, 'keys whose window has passed go');
});

test('a wrong address does the same work as the owner’s (#308)', { skip }, async () => {
  await db.query('DELETE FROM login_codes');
  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const queries = async (email: string, code: string) => {
    const seen: string[] = [];
    const spy = { query: (...a: [any]) => db.query(...a), connect: async () => { const c = await db.connect(); return { query: (q: any, a: any) => { seen.push(String(q).trim().split(/\s+/).slice(0, 4).join(' ')); return c.query(q, a); }, release: () => c.release() }; } };
    assert.equal(await createAuth(spy as unknown as Pool, { ownerEmail: OWNER, mailer: async () => {} }).verifyCode(email, code), null);
    return seen;
  };
  const code = lastCode(), wrong = wrongFor(code);
  assert.deepEqual(await queries('someone@else.test', wrong), await queries(OWNER, wrong));
  assert.deepEqual(await queries('someone@else.test', code), await queries(OWNER, wrong), 'the right code says nothing either');
  assert.equal((await call('POST', '/api/auth/verify', { body: { email: OWNER, code } })).status, 200);
});

test('each user sees only their own sessions; a big body is for the owner alone (#308)', { skip }, async () => {
  const owner = await signIn();
  const { rows: [u] } = await db.query(`INSERT INTO users (email, role) VALUES ('m@example.test', 'member') RETURNING id`);
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO sessions (token_hash, expires_at, agent, user_id) VALUES ($1, now() + interval '1 day', 'Theirs', $2)`, [crypto.createHash('sha256').update(token).digest('hex'), u.id]);
  const member = `__Host-borderless=${token}`;
  assert.deepEqual((await call('GET', '/api/auth/me', { cookie: member })).json.sessions.map((s: any) => s.agent), ['Theirs']);
  assert.ok((await call('GET', '/api/auth/me', { cookie: owner })).json.sessions.every((s: any) => s.agent !== 'Theirs'));
  const big = { labels: [], pad: 'x'.repeat(100_000) };
  assert.equal((await call('POST', '/api/admin/labels', { body: big })).status, 413);
  assert.equal((await call('POST', '/api/admin/labels', { body: big, cookie: member })).status, 413);
  assert.notEqual((await call('POST', '/api/admin/labels', { body: big, cookie: owner })).status, 413);
  await db.query('DELETE FROM users WHERE id = $1', [u.id]).catch(() => db.query('DELETE FROM sessions WHERE user_id = $1', [u.id]));
});

/** A raw request, for bodies fetch would not send. → what came back and when the server hung up */
function raw(head: string, body: string, { leave = false } = {}) {
  return new Promise<{ text: string; ms: number }>((resolve, reject) => {
    const s = net.connect(new URL(base).port as unknown as number, '127.0.0.1');
    const at = Date.now();
    let text = '';
    s.on('data', (d) => { text += d; });
    s.on('error', () => {});
    s.on('close', () => resolve({ text, ms: Date.now() - at }));
    s.setTimeout(8000, () => { s.destroy(); reject(new Error('the server never hung up')); });
    s.write(`POST /api/auth/request HTTP/1.1\r\nhost: ${new URL(base).host}\r\norigin: ${base}\r\ncontent-type: application/json\r\n${head}\r\n\r\n${body}`);
    if (leave) setTimeout(() => s.destroy(), 100);
  });
}

test('a body that is too large is answered, then cut off; one that stops halfway ends too (#311)', { skip }, async () => {
  const r = await raw('content-length: 999999999', 'x'.repeat(1000));
  assert.match(r.text, /^HTTP\/1\.1 413 /);
  assert.ok(r.ms < 6000, `${r.ms} ms`);
  const chunk = 'x'.repeat(20_000);
  assert.match((await raw('transfer-encoding: chunked', `${chunk.length.toString(16)}\r\n${chunk}\r\n`)).text, /^HTTP\/1\.1 413 /);

  const req = Object.assign(new EventEmitter(), { headers: { 'content-type': 'application/json' } });
  const read = readJson(wrong(req), 100);
  req.emit('data', Buffer.from('{"a"'));
  req.emit('close');
  await assert.rejects(read, /cut off/);
  await raw('content-length: 100', '{"email"', { leave: true });
  assert.equal((await call('GET', '/api/auth/me')).status, 200, 'the server is still up');
});

test('an answer that cannot be sent does not stop the server (#311)', { skip }, async (t) => {
  t.mock.method(console, 'error', () => {});
  const broken = createServer(db, { webDir, auth: part({ session: async () => part({ role: 'member' }), listSessions: async () => wrong([1n]), configured: true }), admin });
  await new Promise((r) => broken.listen(0, '127.0.0.1', r as () => void));
  const at = `http://127.0.0.1:${(broken.address() as AddressInfo).port}`;
  const r = await fetch(`${at}/api/auth/me`, { headers: { connection: 'close' } });
  assert.equal(r.status, 500, 'JSON cannot hold a BigInt');
  assert.equal((await fetch(`${at}/api/build`, { headers: { connection: 'close' } })).status, 200);
  await new Promise((done) => broken.close(done));
});

test('writes from other sites, without an origin, or not JSON are refused', { skip }, async () => {
  assert.equal((await call('POST', '/api/auth/request', { body: { email: OWNER }, origin: 'https://evil.test' })).status, 403);
  assert.equal((await call('POST', '/api/auth/request', { body: { email: OWNER }, origin: null })).status, 403);
  const r = await fetch(base + '/api/auth/request', { method: 'POST', headers: { origin: base, 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(r.status, 415);
  const big = await call('POST', '/api/auth/request', { body: { email: 'x'.repeat(20_000) } });
  assert.equal(big.status, 413);
  for (const body of [null, 123, '"str"', []]) {
    for (const p of ['/api/auth/request', '/api/auth/verify']) {
      assert.equal((await call('POST', p, { body })).status, 400, `${p} with ${JSON.stringify(body)}`);
    }
  }
});

test('admin needs a session; sign out ends it; sign out everywhere ends all', { skip }, async () => {
  assert.equal((await call('GET', '/api/admin/overview')).status, 401);
  assert.equal((await call('POST', '/api/admin/rescan', { body: {} })).status, 401);
  assert.deepEqual((await call('GET', '/api/auth/me')).json, { signedIn: false, available: true });
  const a = await signIn(), b = await signIn();
  const me = await call('GET', '/api/auth/me', { cookie: a });
  assert.equal(me.json.signedIn, true);
  assert.ok(me.json.sessions.length >= 2);
  assert.equal((await call('GET', '/api/admin/overview', { cookie: a })).status, 200);
  const out = await call('POST', '/api/auth/signout', { cookie: a, body: {} });
  assert.match(out.headers.get('set-cookie')!, /Max-Age=0/);
  assert.equal((await call('GET', '/api/admin/overview', { cookie: a })).status, 401);
  assert.equal((await call('GET', '/api/admin/overview', { cookie: b })).status, 200);
  // Someone else's session is theirs to end (#343); one from before accounts existed is the owner's.
  const { rows: [u] } = await db.query(`INSERT INTO users (email, role) VALUES ('other@example.test', 'member') RETURNING id`);
  await db.query(`INSERT INTO sessions (token_hash, expires_at, user_id) VALUES ('theirs', now() + interval '1 day', $1), ('old', now() + interval '1 day', NULL)`, [u.id]);
  await call('POST', '/api/auth/signout-everywhere', { cookie: b, body: {} });
  assert.equal((await call('GET', '/api/admin/overview', { cookie: b })).status, 401);
  assert.deepEqual((await db.query('SELECT token_hash FROM sessions')).rows, [{ token_hash: 'theirs' }]);
  await db.query('DELETE FROM users WHERE id = $1', [u.id]).catch(() => {});
  await db.query(`DELETE FROM sessions WHERE token_hash = 'theirs'`);
  await db.query('DELETE FROM users WHERE id = $1', [u.id]);
});

test('owner-only files exist only for a signed-in owner, however the URL is spelled', { skip }, async () => {
  const spellings = ['/owner/tool.js', '/%6Fwner/tool.js', '//owner/tool.js', '/owner/./tool.js', '/x/../owner/tool.js', '/owner%2Ftool.js'];
  for (const p of spellings) {
    const r = await call('GET', p);
    assert.equal(r.status, 404, `anonymous ${p}`);
    assert.ok(!(r.text ?? '').includes('secret'), `no body for ${p}`);
  }
  assert.equal((await call('GET', '/owner/tool.js', { cookie: '__Host-borderless=forged' })).status, 404, 'a made-up cookie');
  const c = await signIn();
  const ok = await call('GET', '/owner/tool.js', { cookie: c });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('cache-control')!, /private, no-store/);
  assert.equal((await call('GET', '/')).status, 200, 'public files still served');
});

test('a stop can wait for a scan that goes on after its answer (#379)', { skip }, async () => {
  const c = await signIn();
  assert.equal((await call('POST', '/api/admin/rescan', { cookie: c, body: {} })).status, 202);
  let over = false;
  const done = admin.idle().then(() => { over = true; });
  await idle();
  assert.equal(over, false);
  admin.releaseScan!();
  await done;
  assert.equal(admin.busy, false);
});

test('add a company: it is checked, synced, scanned and shown; duplicates are refused', { skip }, async () => {
  const c = await signIn();
  const r = await call('POST', '/api/admin/companies', { cookie: c, body: { name: 'Gamma Labs', website: 'https://gamma.test', careers_url: 'https://gamma.test/careers' } });
  assert.equal(r.status, 201);
  assert.equal(r.json.id, 'gamma-labs');
  // Wait for the background check.
  await until(async () => (await call('GET', '/api/admin/overview', { cookie: c })).json.checks['gamma-labs']?.state === 'done', 'the check is done');
  const pulse = (await call('GET', '/api/pulse')).json;
  const g = pulse.companies.find((x: any) => x.id === 'gamma-labs');
  assert.ok(g, 'shown in Pulse');
  assert.equal(g.addedByOwner !== null, true);
  assert.deepEqual(g.boards.map((b: any) => `${b.platform}:${b.token}`), ['ashby:gamma-labs']);
  assert.deepEqual(scans.at(-1), { only: ['gamma-labs'], concurrency: 4, startedBy: 'owner', log: scans.at(-1).log });
  assert.equal((await call('POST', '/api/admin/companies', { cookie: c, body: { name: 'Gamma labs', website: 'https://gamma.test' } })).status, 409);
  assert.equal((await call('POST', '/api/admin/companies', { cookie: c, body: { name: 'Acme', website: 'https://acme.test' } })).status, 409);
  assert.equal((await call('POST', '/api/admin/companies', { cookie: c, body: { name: 'Bad', website: 'ftp://bad.test' } })).status, 400);
});

test('remove hides a company and stops its board; restore brings it back', { skip }, async () => {
  const c = await signIn();
  assert.equal((await call('POST', '/api/admin/companies/beta/remove', { cookie: c, body: { reason: 'not worldwide' } })).status, 200);
  assert.equal((await call('GET', '/api/pulse')).json.companies.some((x: any) => x.id === 'beta'), false);
  assert.equal((await call('GET', '/api/companies/beta')).status, 404);
  assert.equal((await db.query(`SELECT active FROM boards WHERE token = 'beta'`)).rows[0].active, false);
  assert.ok((await db.query(`SELECT removed_at FROM companies WHERE id = 'beta'`)).rows[0].removed_at, 'kept, marked removed');
  assert.equal((await call('POST', '/api/admin/companies/beta/restore', { cookie: c, body: {} })).status, 200);
  assert.equal((await call('GET', '/api/pulse')).json.companies.some((x: any) => x.id === 'beta'), true);
  assert.equal((await db.query(`SELECT active FROM boards WHERE token = 'beta'`)).rows[0].active, true);
  assert.equal((await call('POST', '/api/admin/companies/beta/restore', { cookie: c, body: {} })).status, 404);
  assert.equal((await call('POST', '/api/admin/companies/nope/remove', { cookie: c, body: {} })).status, 404);
});

test('a change made through one instance is seen at once by the owner on the other (#344)', { skip }, async () => {
  const c = await signIn(), other = createServer(db, { webDir, auth: createAuth(db, { ownerEmail: OWNER, log: () => {} }), admin, watchMs: 60_000 });
  await new Promise<void>((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    const to = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    const shown = async (headers: Record<string, string> = {}) => ((await (await fetch(to + '/api/pulse', { headers })).json()) as Pulse).companies.some((x) => x.id === 'beta');
    assert.equal(await shown(), true);
    assert.equal((await call('POST', '/api/admin/companies/beta/remove', { cookie: c, body: {} })).status, 200);
    assert.equal(await shown(), true, 'a visitor is told within the time the answer is kept');
    assert.equal(await shown({ cookie: c }), false);
    assert.equal(await shown(), false);
  } finally {
    await call('POST', '/api/admin/companies/beta/restore', { cookie: c, body: {} });
    other.closeAllConnections();
    await new Promise((ok) => other.close(ok));
  }
});

test('the browser keeps a company’s answers for a visitor, not for someone signed in (#485)', { skip }, async () => {
  const c = await signIn();
  for (const p of ['/api/companies/acme', '/api/companies/acme/history']) {
    assert.equal((await call('GET', p)).headers.get('cache-control'), 'public, max-age=300', p);
    const mine = await call('GET', p, { cookie: c });
    assert.deepEqual([mine.status, mine.headers.get('cache-control')], [200, 'private, no-cache'], p);
  }
});

test('the owner corrects a company worldwide status, and can undo it', { skip }, async () => {
  const c = await signIn();
  assert.equal((await call('POST', '/api/admin/companies/acme/worldwide', { cookie: c, body: { status: 'source_verified_worldwide', confidence: 'high' } })).status, 400, 'high needs evidence');
  const r = await call('POST', '/api/admin/companies/acme/worldwide', { cookie: c, body: { status: 'source_verified_worldwide', confidence: 'high', evidence_url: 'https://acme.test/careers', quote: 'Hire from anywhere', note: 'Careers page, checked' } });
  assert.equal(r.status, 200);
  let acme = (await call('GET', '/api/pulse')).json.companies.find((x: any) => x.id === 'acme');
  assert.equal(acme.status, 'source_verified_worldwide');
  assert.equal(acme.conf, 'high');
  assert.equal(acme.ev, 'https://acme.test/careers');
  assert.equal(acme.quote, 'Hire from anywhere');
  assert.ok(acme.ownerCheck.on);
  assert.deepEqual(acme.flags, []);
  assert.equal((await call('POST', '/api/admin/companies/acme/worldwide-clear', { cookie: c, body: {} })).status, 200);
  acme = (await call('GET', '/api/pulse')).json.companies.find((x: any) => x.id === 'acme');
  assert.equal(acme.status, 'requires_verification');
  assert.equal(acme.ownerCheck, null);
});

test('label write-back: current checks are saved and served; stale ones skipped; the owner wins', { skip }, async () => {
  const c = await signIn();
  const { rows } = await db.query(`SELECT id, left(content_hash, 16) AS hash FROM postings ORDER BY id`);
  const [p1, p2] = rows;
  const label = (scope: string) => ({ scope, regions: [], timezone: '', evidence: 'Work from anywhere', confidence: 'high' });
  const save = await call('POST', '/api/admin/labels', { cookie: c, body: { labels: [
    { id: p1.id, hash: p1.hash, promptVersion: 'ww-1', model: 'claude-haiku-5-5', result: label('worldwide') },
    { id: p2.id, hash: '0000000000000000', promptVersion: 'ww-1', model: 'claude-haiku-5-5', result: label('worldwide') },
  ] } });
  assert.equal(save.status, 200);
  assert.deepEqual(save.json, { received: 2, saved: 1 });
  assert.equal((await call('POST', '/api/admin/labels', { body: { labels: [] } })).status, 401, 'visitors cannot write');
  assert.equal((await call('POST', '/api/admin/labels', { cookie: c, body: { labels: [{ id: p1.id, hash: p1.hash, promptVersion: 'owner', result: label('worldwide') }] } })).status, 400);
  assert.equal((await call('POST', '/api/admin/labels', { cookie: c, body: { labels: [{ id: p1.id, hash: p1.hash, promptVersion: 'ww-1', result: { scope: 'everywhere' } }] } })).status, 400);

  let L = (await call('GET', '/api/labels')).json;
  assert.deepEqual(L.fields, ['id', 'hash', 'source', 'promptVersion', 'model', 'result']);
  assert.equal(L.rows.length, 1);
  assert.deepEqual(L.rows[0].slice(0, 5), [Number(p1.id), p1.hash, 'claude', 'ww-1', 'claude-haiku-5-5']);

  assert.equal((await call('POST', `/api/admin/postings/${p1.id}/label`, { cookie: c, body: { scope: 'single_country', regions: ['United States'], evidence: 'US only, per the hiring manager', note: 'asked them' } })).status, 200);
  L = (await call('GET', '/api/labels')).json;
  assert.equal(L.rows[0][2], 'owner', 'the owner label wins');
  assert.equal(L.rows[0][5].scope, 'single_country');
  assert.equal((await call('POST', `/api/admin/postings/${p1.id}/label-clear`, { cookie: c, body: {} })).status, 200);
  assert.equal((await call('GET', '/api/labels')).json.rows[0][2], 'claude');
  assert.equal((await call('POST', '/api/admin/postings/999999/label', { cookie: c, body: { scope: 'worldwide' } })).status, 404);
});

test('rescan runs in the background, one at a time; partial scans do not count for health', { skip }, async () => {
  const c = await signIn();
  const r = await call('POST', '/api/admin/rescan', { cookie: c, body: {} });
  assert.equal(r.status, 202);
  assert.equal(r.json.started.company, null);
  assert.equal((await call('POST', '/api/admin/rescan', { cookie: c, body: { company: 'acme' } })).status, 409, 'busy');
  const o = (await call('GET', '/api/admin/overview', { cookie: c })).json;
  assert.equal(o.job.kind, 'rescan');
  admin.releaseScan!();
  await until(async () => !(await call('GET', '/api/admin/overview', { cookie: c })).json.job, 'the scan ends');
  // Asked while nothing is running: during a scan the answer is "busy", whatever the company.
  assert.equal((await call('POST', '/api/admin/rescan', { cookie: c, body: { company: 'nope' } })).status, 404);
  assert.equal((await call('POST', '/api/admin/rescan', { cookie: c, body: { company: 'acme' } })).status, 202);
  await until(async () => !(await call('GET', '/api/admin/overview', { cookie: c })).json.job, 'the scan ends');
  // Make every full scan old: a fresh partial scan must not hide that.
  await db.query(`UPDATE scan_runs SET finished_at = now() - interval '3 days' WHERE only_companies IS NULL`);
  const h = await health(db);
  assert.equal(h.status, 'failing');
  const log = (await call('GET', '/api/admin/overview', { cookie: c })).json.log.map((x: any) => x.action);
  for (const a of ['rescan', 'add_company', 'remove_company', 'restore_company', 'set_worldwide', 'label_posting']) assert.ok(log.includes(a), a);
});

test('invalid remove reason does not mutate DB, and removed companies reject rescan/worldwide edits', { skip }, async () => {
  const c = await signIn();
  const bad = await call('POST', '/api/admin/companies/acme/remove', { cookie: c, body: { reason: 'x'.repeat(501) } });
  assert.equal(bad.status, 400);
  assert.equal((await call('GET', '/api/companies/acme')).status, 200, 'acme must still be active after 400');

  assert.equal((await call('POST', '/api/admin/companies/acme/remove', { cookie: c, body: { reason: 'temp' } })).status, 200);
  assert.equal((await call('POST', '/api/admin/rescan', { cookie: c, body: { company: 'acme' } })).status, 404);
  assert.equal((await call('POST', '/api/admin/companies/acme/worldwide', { cookie: c, body: { status: 'source_verified_worldwide', confidence: 'medium' } })).status, 404);
  assert.equal((await call('POST', '/api/admin/companies/acme/restore', { cookie: c, body: {} })).status, 200);
});

test('concurrent requests send one code, and https rejects http origin', { skip }, async () => {
  const downgraded = await call('POST', '/api/auth/request', { body: { email: OWNER }, headers: { 'x-forwarded-proto': 'https' } });
  assert.equal(downgraded.status, 403, 'http:// origin refused when request arrived over https');
  await db.query('DELETE FROM login_codes');
  const beforeMail = mail.length;
  await Promise.all(Array.from({ length: 8 }, () => call('POST', '/api/auth/request', { body: { email: OWNER } })));
  await until(() => mail.length > beforeMail, 'the code is sent');
  await idle(); // a second one would be on its way by now
  assert.equal(mail.length - beforeMail, 1, 'one email under concurrency');
  const { rows: [{ active }] } = await db.query('SELECT count(*)::int AS active FROM login_codes WHERE used_at IS NULL AND cancelled_at IS NULL');
  assert.equal(active, 1, 'one active code');
});

test('a re-check is refused while the same company is still scanning', { skip }, async () => {
  let release!: (v?: unknown) => void;
  const slow = createAdmin(db, {
    seed: () => seed,
    sync: async () => {},
    log: () => {},
    discover: async (c) => ({ boards: [{ platform: 'ashby', token: c.id, foundVia: 'jobs_url', evidence: null, jobs: 1 }], page: null, guesses: [], errors: [] }),
    scan: async () => { await new Promise((res) => { release = res; }); return { boards: 1 }; },
  });
  const first = await slow.recheck('gamma-labs');
  await until(() => first.state.state === 'scanning', 'the scan starts');
  await assert.rejects(() => slow.recheck('gamma-labs'), /Already checking/);
  release();
  await first.done;
  assert.equal(first.state.state, 'done');
});

test('a check says what came of reading the roles, and why nothing was found (#570)', { skip }, async () => {
  const end = async (o: { boards?: boolean; scan?: () => Promise<unknown> }) => {
    const a = createAdmin(db, {
      seed: () => seed, sync: async () => {}, log: () => {}, jobBoards: () => ({}), overrides: () => ({}),
      discover: async (c) => ({ boards: o.boards === false ? [] : [{ platform: 'ashby', token: c.id, foundVia: 'jobs_url', evidence: null, jobs: 1 }], page: null, guesses: [], errors: o.boards === false ? ['page https://x.test: HTTP 403'] : [] }),
      scan: o.scan ?? (async () => ({ seen: 5, board_errors: 1, page_errors: 0 })),
    });
    const r = await a.recheck('acme');
    await r.done;
    return r.state;
  };
  const { rows: [before] } = await db.query(`SELECT discovery FROM company_edits WHERE company_id = 'acme'`);
  try {
    await db.query(`UPDATE company_edits SET discovery = NULL WHERE company_id = 'acme'`);
    assert.equal((await end({ boards: false })).why, 'page https://x.test: HTTP 403');
    assert.deepEqual((await end({})).scan, { state: 'read', seen: 5, errors: 1 });
    assert.deepEqual((await end({ scan: async () => { throw new ScanBusy(); } })).scan, { state: 'waiting' });
    assert.deepEqual((await end({ scan: async () => { throw new Error('no space'); } })).scan, { state: 'failed', error: 'no space' });
  } finally {
    await (before ? db.query(`UPDATE company_edits SET discovery = $1 WHERE company_id = 'acme'`, [before.discovery && JSON.stringify(before.discovery)]) : db.query(`DELETE FROM company_edits WHERE company_id = 'acme'`));
  }
});

test('what a re-check has come to, in words (#570)', () => {
  const at = '2026-12-16T10:00:00Z', say = (c: Partial<BoardCheck>) => checkOutcome('Acme', { state: 'done', at, ...c }), boards = [{ platform: 'ashby', token: 'acme' }];
  assert.deepEqual(say({ state: 'checking' }), { state: 'busy', text: 'Looking for Acme’s job board on its site…' });
  assert.deepEqual(say({ boards, scan: { state: 'read', seen: 1, errors: 0 } }), { state: 'done', text: 'Found ashby/acme. 1 role read.' });
  assert.match(say({ boards, scan: { state: 'waiting' } }).text, /Another scan is running/);
  assert.deepEqual(say({ boards, scan: { state: 'read', seen: 0, errors: 1 } }).state, 'failed');
  assert.deepEqual(say({ boards: [], why: 'HTTP 403' }), { state: 'failed', text: 'No job board or careers page found: HTTP 403.' });
  assert.match(say({ boards: [], page: {} }).text, /^No job board found; its careers page is read instead\./);
  assert.deepEqual(say({ state: 'failed', error: 'boom' }), { state: 'failed', text: 'The check failed: boom' });
  assert.equal(checkOutcome('Acme', null).state, 'failed');
});

test('a scan the owner asked for says it is done only when the server knows that it is (#570)', () => {
  const at = '2026-12-16T10:00:00Z', job = (company: string | null) => ({ kind: 'scan', company, startedAt: at }), last = (company: string | null, more = {}) => ({ job: null, lastJob: { ...job(company), finishedAt: at, ...more } });
  assert.equal(scanOutcome({ job: job('acme'), lastJob: null }, 'acme').state, 'busy');
  assert.deepEqual(scanOutcome(last('acme', { stats: { seen: 3, board_errors: 0 } }), 'acme'), { state: 'done', text: 'Done: 3 roles read.' });
  for (const o of [{ job: null, lastJob: null }, last('globex', { error: 'its own fault' }), { job: job('globex'), lastJob: null }]) for (const c of ['acme', null]) {
    const x = scanOutcome(o, c);
    assert.equal(x.state, 'failed');
    assert.match(x.text, /not known/);
  }
  assert.deepEqual(scanOutcome(last('acme', { stats: { seen: 0, board_errors: 1 } }), 'acme'), { state: 'failed', text: 'Its job board could not be read.' });
  assert.deepEqual(scanOutcome(last(null, { stats: { seen: 900, board_errors: 2 } }), null), { state: 'done', text: 'Done: 900 roles read. 2 job boards or pages could not be read.' });
  assert.equal(scanOutcome(last(null, { error: 'no database' }), null).text, 'no database');
});
