// What keeps one visitor, or one slow query, from taking the site down for the rest: limits per
// address (#340, #342), a full database queue, slow bodies and timeouts (#341), files from memory (#346).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { background } from '../src/background.ts';
import { createAuth, rateLimiter } from '../src/auth.ts';
import { connect, FOR_VISITORS } from '../src/db.ts';
import { createServer, readJson } from '../src/server.ts';
import { TooBusy } from '../src/turns.ts';
import type { ServerOptions } from '../src/server.ts';
import type { Pool } from '../src/types.ts';
import { nobody, pool, until, wrong } from './make.ts';

type Query = (sql: string) => Promise<{ rows: unknown[] }>;
async function serve(query: Query, opts: ServerOptions = {}, more: Partial<Pool> = {}) {
  const server = createServer(pool(query, more), { auth: nobody({ configured: true }), ...opts });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const get = async (p: string, from?: string, init: RequestInit = {}) => {
    const r = await fetch(base + p, { ...init, headers: { ...(from ? { 'x-forwarded-for': from } : {}), ...init.headers } });
    return { status: r.status, headers: r.headers, text: await r.text() };
  };
  return { server, base, get, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}
// Nothing in the tables; the question what changed last (dataWatch) still gets its one row.
const none: Query = async (sql) => ({ rows: /AS latest/.test(String(sql)) ? [{ key: 'k', labels: 'l', latest: '0' }] : [] }), warm = async () => {};

test('reading is limited per visitor, and nobody pays for another or for the proxy (#340)', async () => {
  const s = await serve(none, { warm, readLimit: rateLimiter({ limit: 3, windowMs: 60_000 }), heavyLimit: rateLimiter({ limit: 1, windowMs: 60_000 }) });
  try {
    for (const p of ['/api/companies/acme', '/api/postings/7', '/api/postings?ids=1']) assert.notEqual((await s.get(p, '9.9.9.9')).status, 429, p);
    const r = await s.get('/api/postings/7', '9.9.9.9');
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '60');
    assert.equal((await s.get(`/api/issue-pictures/${'a'.repeat(32)}`, '9.9.9.9')).status, 429);
    assert.equal((await s.get('/api/postings/7', '9.9.9.8')).status, 404, 'another visitor is not held back');
    assert.equal((await s.get('/api/companies/acme/history', '9.9.9.7')).status, 404);
    assert.equal((await s.get('/api/companies/acme/history', '9.9.9.7')).status, 429, 'the costly one has its own, lower limit');
    // What every page starts from, and the checks of the proxy and the update, are not counted.
    for (const p of ['/api/build', '/ready']) for (let i = 0; i < 5; i++) assert.notEqual((await s.get(p, '9.9.9.9')).status, 429, p);
    // Requests with no visitor's address (this machine, or a proxy that passes none on) share none of the visitors' limits.
    for (let i = 0; i < 6; i++) assert.equal((await s.get('/api/postings/7', i % 2 ? undefined : '172.18.0.1')).status, 404);
  } finally { await s.close(); }
});

test('visitors without an address of their own share one limit, far above one visitor’s; only this machine has none (#582)', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {});
  const s = await serve(none, { warm, readLimit: rateLimiter({ limit: 2, windowMs: 60_000 }), heavyLimit: rateLimiter({ limit: 1, windowMs: 60_000 }), sessionLimit: rateLimiter({ limit: 1, windowMs: 60_000 }) });
  const codes = async (n: number, p: string, from: (i: number) => string | undefined, init?: RequestInit) => { const all: number[] = []; for (let i = 0; i < n; i++) all.push((await s.get(p, from(i), init)).status); return all; };
  // A private address a visitor wrote, another each time, nothing that is an address, or an empty end: one limit for all of it.
  const made = (i: number) => [`10.0.0.${i}`, '127.0.0.1', 'unknown', '9.9.9.9, '][i % 4];
  try {
    assert.deepEqual(await codes(41, '/api/postings/7', made), [...Array(40).fill(404), 429], 'twenty visitors’ worth');
    assert.equal(warned.mock.callCount(), 1, 'the log says why, once');
    assert.match(String(warned.mock.calls[0]?.arguments[0]), /TRUST_PROXY/);
    assert.deepEqual(await codes(21, '/health', made), [...Array(20).fill((await s.get('/health')).status), 429]);
    assert.equal((await codes(21, '/api/auth/me', made, { headers: { cookie: `__Host-borderless=${'x'.repeat(43)}` } })).at(-1), 429, 'made-up cookies too');
    assert.equal((await s.get('/api/postings/7', '9.9.9.9')).status, 404, 'a visitor with an address is not held back by them');
    assert.deepEqual(await codes(60, '/api/postings/7', () => undefined), Array(60).fill(404), 'this machine: health checks, and someone working on it');
  } finally { await s.close(); }
});

test('pages refuse to be framed by older browsers too, and an answer that depends on the cookie says so (#582)', async () => {
  const s = await withSessions({ warm }), zip = (i: RequestInit = {}): RequestInit => ({ headers: { 'accept-encoding': 'gzip', ...i.headers } });
  try {
    for (const p of ['/api/build', '/api/companies/acme', '/nope']) assert.equal((await s.get(p)).headers.get('x-frame-options'), 'DENY', p);
    const vary = async (p: string, i?: RequestInit) => (await s.get(p, undefined, i)).headers.get('vary') ?? '';
    for (const p of ['/api/companies/acme', '/api/companies/acme/history']) for (const i of [zip(), zip(s.owner)]) assert.match(await vary(p, i), /\bcookie\b/, p);
    assert.match(await vary('/api/companies/acme', zip()), /\baccept-encoding\b/);
    for (const p of ['/api/build', '/api/pulse', '/api/news']) assert.doesNotMatch(await vary(p, zip()), /cookie/, p);
  } finally { await s.close(); }
});

test('a key at its limit is not forgotten when a flood of others comes (#342)', () => {
  const ok = rateLimiter({ limit: 2, windowMs: 1000, maxKeys: 100 });
  ok('attacker', 0); ok('attacker', 0);
  assert.equal(ok('attacker', 1), false);
  for (let i = 0; i < 5000; i++) ok(`ip${i}`, 2);
  assert.equal(ok('attacker', 3), false);
  assert.ok(ok.size() <= 200);
  assert.equal(ok('attacker', 1001), true, 'until its window has passed');
});

/** A server with the real sign-in, over a database that holds one session, the owner's. `asked`: every query it got. */
async function withSessions(opts: ServerOptions = {}, more: object = {}) {
  const asked: string[] = [], real = 'r'.repeat(43), hash = crypto.createHash('sha256').update(real).digest('hex');
  let there = true;
  const query = async (sql: string, args: unknown[] = []) => {
    asked.push(String(sql));
    if (/^DELETE FROM sessions/.test(sql)) { if (args[0] === hash) there = false; return { rows: [] }; }
    if (/FROM sessions s/.test(sql)) return { rows: there && args[0] === hash ? [{ token_hash: hash, created_at: new Date(), expires_at: new Date(Date.now() + 1e9), last_seen_at: new Date(), user_id: 1, role: 'owner', email: 'o@b.test' }] : [] };
    if (/FROM companies WHERE id = \$1/.test(sql)) return { rows: [{ id: 'acme', name: 'Acme', website: null, careers_url: null, worldwide_status: null, seed: {}, links: null }] };
    return none(sql);
  };
  const webDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-owner-'));
  fs.mkdirSync(path.join(webDir, 'js', 'owner'), { recursive: true });
  fs.writeFileSync(path.join(webDir, 'js', 'owner', 'tool.js'), 'owner only');
  const s = await serve(query, { webDir, watchMs: 60_000, auth: createAuth({ query } as unknown as Pool, { ownerEmail: 'o@b.test' }), ...opts }, more);
  const as = (token: string): RequestInit => ({ headers: { cookie: `__Host-borderless=${token}` } });
  return { ...s, asked, owner: as(real), forged: (n: number) => as(String(n).padStart(43, 'x')), post: (i: RequestInit): RequestInit => ({ method: 'POST', body: '{}', headers: { ...i.headers, origin: s.base, 'content-type': 'application/json' } }),
    lookups: () => asked.filter((q) => /FROM sessions s/.test(q)).length, close: async () => { await s.close(); fs.rmSync(webDir, { recursive: true, force: true }); } };
}

test('made-up cookies reach the database a few times a minute, then not at all, and never hold the owner back (#532)', async () => {
  const s = await withSessions({ sessionLimit: rateLimiter({ limit: 3, windowMs: 60_000 }) }), from = '9.9.9.9';
  try {
    assert.equal((await s.get('/api/auth/me', from, s.owner)).status, 200);
    assert.equal((await s.get('/js/owner/tool.js', from, s.owner)).text, 'owner only');
    assert.deepEqual([(await s.get('/api/admin/overview', from, s.forged(1))).status, (await s.get('/js/owner/tool.js', from, s.forged(2))).status], [401, 404]);
    s.asked.length = 0;
    for (const p of ['/api/auth/me', '/api/admin/overview', '/api/admin/review', '/api/research/runs']) {
      const r = await s.get(p, from, s.forged(3));
      assert.deepEqual([r.status, r.headers.get('retry-after')], [429, '60'], p);
    }
    for (const p of ['/api/auth/signout', '/api/reports', '/api/issues']) assert.equal((await s.get(p, from, s.post(s.forged(4)))).status, 429, p);
    assert.equal((await s.get('/js/owner/tool.js', from, s.forged(5))).status, 404, 'as a file that is not there');
    // What cannot be a session, and what is refused anyway, is not looked up either.
    assert.equal((await s.get('/api/auth/me', from, { headers: { cookie: '__Host-borderless=short' } })).status, 200);
    assert.equal((await s.get('/api/admin/rescan', '9.9.9.8', { ...s.post(s.forged(6)), headers: { ...s.forged(6).headers, origin: 'https://evil.test' } })).status, 403);
    assert.deepEqual(s.asked, [], 'nothing of it touched the database');
    // The owner at the same address goes on, as long as they like; so does a visitor at another.
    for (let i = 0; i < 10; i++) assert.equal(JSON.parse((await s.get('/api/auth/me', from, s.owner)).text).signedIn, true);
    assert.equal((await s.get('/js/owner/tool.js', from, s.owner)).status, 200);
    assert.equal((await s.get('/api/auth/me', '9.9.9.7', s.forged(7))).status, 200);
    // Signed out is signed out at once, though it was known a moment ago.
    assert.equal((await s.get('/api/auth/signout', from, s.post(s.owner))).status, 200);
    assert.equal((await s.get('/js/owner/tool.js', from, s.owner)).status, 404);
    assert.notEqual((await s.get('/api/auth/request', from, { ...s.post(s.owner), body: '{"email":"x@b.test"}' })).status, 429, 'an old cookie does not stop a new sign-in');
  } finally { await s.close(); }
});

test('with a full queue nobody’s cookie is looked up (#532)', async () => {
  const s = await withSessions({}, { waitingCount: 100 });
  try {
    for (const p of ['/api/auth/me', '/api/admin/overview']) { const r = await s.get(p, undefined, s.owner); assert.deepEqual([r.status, r.headers.get('retry-after')], [503, '5'], p); }
    assert.equal((await s.get('/js/owner/tool.js', undefined, s.forged(1))).status, 404);
    assert.deepEqual(s.asked, []);
  } finally { await s.close(); }
});

test('only a real session gets the newest data: a made-up cookie gets the kept answers (#531)', async () => {
  const s = await withSessions({ warm, sessionLimit: rateLimiter({ limit: 4, windowMs: 60_000 }) }), from = '9.9.9.9';
  const count = (re: RegExp) => s.asked.filter((q) => re.test(q)).length, made = () => count(/FROM companies WHERE id = \$1/), marks = () => count(/AS latest/);
  try {
    await s.get('/api/companies/acme', from); await s.get('/api/companies/acme/history', from); await s.get('/api/labels', from);
    const before = [made(), marks()];
    assert.deepEqual(before, [2, 1]);
    for (let i = 0; i < 12; i++) for (const p of ['/api/companies/acme', '/api/companies/acme/history', '/api/postings/untracked', '/api/labels', '/api/pulse', '/api/open']) assert.equal((await s.get(p, from, s.forged(i))).status, 200, p);
    assert.deepEqual([made(), marks()], before, 'nothing made again, and not asked what changed');
    assert.equal(s.lookups(), 4);
    for (let i = 1; i <= 2; i++) {
      assert.equal((await s.get('/api/companies/acme', '9.9.9.8', s.owner)).headers.get('cache-control'), 'private, no-cache');
      assert.deepEqual([made(), marks()], [2 + i, 1 + i], 'the owner’s is new each time');
    }
    assert.equal(s.lookups(), 5, 'and was looked up once');
    await s.get('/api/auth/signout', '9.9.9.8', s.post(s.owner));
    await s.get('/api/companies/acme', '9.9.9.8', s.owner);
    assert.deepEqual([made(), marks()], [4, 3], 'signed out: a visitor again');
  } finally { await s.close(); }
});

test('few sign-ins at a time reach the database, whatever the number of addresses (#342)', async () => {
  let at = 0, most = 0;
  const go: (() => void)[] = [];
  const auth = nobody({ configured: true, requestCode: async () => { most = Math.max(most, ++at); await new Promise<void>((ok) => go.push(ok)); at--; return { sent: true }; } });
  const s = await serve(none, { auth });
  try {
    const ask = (i: number) => s.get('/api/auth/request', `9.9.9.${i}`, { method: 'POST', headers: { origin: s.base, 'content-type': 'application/json' }, body: '{"email":"a@b.test"}' });
    const refused: Awaited<ReturnType<typeof ask>>[] = [];
    const all = Array.from({ length: 8 }, (_, i) => ask(i + 1).then((r) => { if (r.status !== 200) refused.push(r); return r.status; }));
    await until(() => refused.length >= 5, 'five are refused');
    for (const f of go) f();
    assert.deepEqual([refused.map((r) => [r.status, r.headers.get('retry-after')]), most], [Array(5).fill([503, '5']), 3]);
    assert.deepEqual((await Promise.all(all)).filter((c) => c === 200).length, 3);
  } finally { await s.close(); }
});

test('with a full queue for the database, or no answer from it in time, the visitor is told at once (#341)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const full = await serve(async () => { throw new Error('asked the database'); }, {}, { waitingCount: 100 });
  try {
    for (const p of ['/api/companies/acme', '/api/postings?ids=1', '/health']) { const r = await full.get(p); assert.deepEqual([r.status, r.headers.get('retry-after')], [503, '5'], p); }
    assert.equal((await full.get('/mcp', undefined, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 503);
    assert.equal((await full.get('/api/build')).status, 200);
  } finally { await full.close(); }
  for (const err of [Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }), new Error('timeout exceeded when trying to connect')]) {
    const s = await serve(async () => { throw err; });
    try {
      const r = await s.get('/api/postings/7');
      assert.equal(r.status, 503, err.message);
      assert.match(r.text, /Too busy right now/);
    } finally { await s.close(); }
  }
});

test('a form that finds no place in the line is a 503, to ask again in a moment (#549)', async () => {
  const s = await serve(async (sql) => (/external_id/.test(sql) ? { rows: [{ id: '7', url: 'https://x.test/7', external_id: '7', platform: 'lever', token: 'acme', closed: false, tracked_until: null }] } : none(sql)), { forms: () => Promise.reject(new TooBusy()) });
  try {
    const r = await s.get('/api/postings/7/form');
    assert.deepEqual([r.status, r.headers.get('retry-after'), JSON.parse(r.text).error], [503, '5', 'Too busy right now. Try again in a moment.']);
  } finally { await s.close(); }
});

test('a body that trickles in is given up on, and slow connections have limits (#341)', async () => {
  const req = Object.assign(new EventEmitter(), { headers: { 'content-type': 'application/json' } });
  const read = readJson(wrong(req), 100, 30);
  req.emit('data', Buffer.from('{"a"'));
  await assert.rejects(read, (e: any) => e.status === 408);
  const s = await serve(none);
  try { assert.deepEqual([s.server.headersTimeout, s.server.requestTimeout, s.server.keepAliveTimeout], [10_000, 120_000, 5000]); } finally { await s.close(); }
});

test('a picture, a page and a compressed answer are each made once (#344, #346)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-once-'));
  fs.writeFileSync(path.join(dir, 'index.html'), `<p>${'first '.repeat(500)}</p>`);
  fs.writeFileSync(path.join(dir, 'about.html'), '<p>about</p>');
  const sync = t.mock.method(zlib, 'gzipSync', () => { throw new Error('blocks every other visitor'); });
  const gzip = t.mock.method(zlib, 'gzip');
  const once = await serve(none, { webDir: dir, readOnce: true }), live = await serve(none, { webDir: dir, readOnce: false });
  try {
    const stat = t.mock.method(fs, 'statSync'), read = t.mock.method(fs, 'readFileSync');
    const all = await Promise.all(Array.from({ length: 10 }, () => once.get('/', undefined, { headers: { 'accept-encoding': 'gzip' } })));
    assert.ok(all.every((r) => r.status === 200 && r.headers.get('content-encoding') === 'gzip' && r.text.includes('first')));
    assert.equal((await once.get('/about/')).text, '<p>about</p>');
    assert.equal((await once.get('/nope')).status, 404);
    assert.deepEqual([gzip.mock.callCount(), stat.mock.callCount(), read.mock.callCount(), sync.mock.callCount()], [2, 0, 0, 0], 'one each for the page and About');
    await live.get('/');
    fs.writeFileSync(path.join(dir, 'index.html'), 'second');
    fs.utimesSync(path.join(dir, 'index.html'), 1, 1);
    assert.match((await once.get('/')).text, /first/, 'an update builds in its place while this version still runs');
    assert.equal((await live.get('/')).text, 'second', 'while working on web/ a change shows at once');
  } finally { await once.close(); await live.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('work after an answer is waited for, what it starts included (#379)', async () => {
  const b = background(), order: string[] = [];
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  b.track(sleep(20).then(() => { order.push('check'); void b.track(sleep(20).then(() => { order.push('scan'); })); }));
  b.track(Promise.reject(new Error('x'))).catch(() => {});
  await b.idle();
  assert.deepEqual([order, b.size], [['check', 'scan'], 0]);
});

test('visitors’ queries have a time limit, a scan’s do not (#341)', { skip: process.env.DATABASE_URL ? false : 'DATABASE_URL not set' }, async () => {
  const limit = async (db: Pool) => (await db.query('SHOW statement_timeout')).rows[0].statement_timeout;
  const jobs = connect(), web = connect(undefined, { ...FOR_VISITORS, max: 1, connectionTimeoutMillis: 100, statement_timeout: 200 });
  try {
    assert.equal(await limit(jobs), '0');
    assert.equal(await limit(web), '200ms');
    await assert.rejects(web.query('SELECT pg_sleep(5)'), { code: '57014' });
    const held = await web.connect();
    await assert.rejects(web.query('SELECT 1'), /timeout exceeded when trying to connect/);
    held.release();
    assert.ok(FOR_VISITORS.statement_timeout && FOR_VISITORS.connectionTimeoutMillis);
  } finally { await jobs.end(); await web.end(); }
});
