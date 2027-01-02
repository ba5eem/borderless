// Tests for MCP research (issue #95): the SSRF guard and MCP parsing (no network, no database),
// then access, feature flags, tenant isolation, tool rules, run tickets and adding companies
// against a throwaway database (needs DATABASE_URL).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import fs from 'node:fs';
import { connect, migrate } from '../src/db.ts';
import { createServer } from '../src/server.ts';
import { createAuth, rateLimiter } from '../src/auth.ts';
import { createResearch } from '../src/research.ts';
import { newCompanyRecord } from '../src/admin.ts';
import { EventEmitter } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Pool } from '../src/types.ts';
import { PassThrough } from 'node:stream';
import { blockedAddress, checkUrl, publicAddress, parseRpc, discover, sseReader, UnsafeUrl, McpError } from '../src/mcp.ts';
import type { Discovery } from '../src/mcp.ts';
import { PRESETS, neverAllowed } from '../src/providers.ts';
import { until, wrong } from './make.ts';

// ---------- unit: SSRF guard ----------

test('private, reserved and mapped addresses are blocked; public ones are not', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fd00::1', 'fc12::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1', '2001:db8::1', '64:ff9b::a00:1', '2002:a00:1::', 'ff02::1', '::127.0.0.1', 'not-an-ip']) {
    assert.equal(blockedAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '104.16.0.1', '172.32.0.1', '2606:4700::1111', '2a00:1450:4001::200e']) assert.equal(blockedAddress(ip), false, ip);
});

test('MCP URLs: https, a public hostname, standard port, no credentials', () => {
  assert.equal(checkUrl('https://mcp.himalayas.app/mcp').hostname, 'mcp.himalayas.app');
  for (const bad of ['http://jobs.test/mcp', 'https://127.0.0.1/mcp', 'https://[::1]/mcp', 'https://localhost/mcp', 'https://intranet/mcp', 'https://a.internal/mcp',
    'https://u:p@jobs.test/mcp', 'https://jobs.test:8443/mcp', 'ftp://jobs.test', 'javascript:alert(1)', '', 'x'.repeat(3000)]) {
    assert.throws(() => checkUrl(bad), UnsafeUrl, bad);
  }
});

test('a hostname is refused if any of its addresses is private (DNS rebinding mix)', async () => {
  const fake = (list: string[]) => async () => list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  assert.equal((await publicAddress('ok.test', { lookup: fake(['93.184.216.34']) })).address, '93.184.216.34');
  await assert.rejects(publicAddress('mix.test', { lookup: fake(['93.184.216.34', '10.0.0.5']) }), UnsafeUrl);
  await assert.rejects(publicAddress('meta.test', { lookup: fake(['169.254.169.254']) }), UnsafeUrl);
  await assert.rejects(publicAddress('none.test', { lookup: async () => [] }), UnsafeUrl);
  // discover() never connects to a blocked address.
  await assert.rejects(discover('https://evil.test/mcp', { lookup: fake(['127.0.0.1']) }), UnsafeUrl);
});

test('JSON-RPC replies are read from plain JSON or server-sent events', () => {
  assert.deepEqual(parseRpc('{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}', 'application/json').result, { tools: [] });
  const sse = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n';
  assert.deepEqual(parseRpc(sse, 'text/event-stream').result, { ok: true });
  assert.deepEqual(parseRpc(sse, 'text/event-stream', 2).result, { ok: true });
  assert.throws(() => parseRpc(sse, 'text/event-stream', 3), 'only the reply to the request counts');
  assert.throws(() => parseRpc('{"jsonrpc":"2.0","id":7,"result":{}}', 'application/json', 1));
  assert.throws(() => parseRpc('<html>', 'text/html'));
});

// An in-memory stand-in for https.request: `reply(msg)` → { status, headers, chunks, open }.
// With open: true the stream never ends, as some servers keep an event stream open.
const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];
interface Reply { status?: number; headers?: Record<string, string>; chunks: string[]; open?: boolean }
function transport(reply: (msg: any) => Reply) {
  const seen: any[] = [];
  const request = (opts: any, cb: (res: any) => void) => {
    const req: any = new EventEmitter();
    let open: any = null; // an open socket keeps the process alive; this stands in for it
    req.destroy = (err?: Error) => { clearTimeout(open); req.destroyed = true; if (err) req.emit('error', err); };
    opts.signal?.addEventListener('abort', () => { clearTimeout(open); req.emit('error', opts.signal.reason); });
    req.end = (body: string) => setImmediate(() => {
      const msg = JSON.parse(body);
      seen.push(msg);
      const r = reply(msg);
      const res: any = new PassThrough();
      res.statusCode = r.status ?? 200;
      res.headers = { 'content-type': 'application/json', ...(r.headers ?? {}) };
      cb(res);
      for (const c of r.chunks ?? []) res.write(c);
      if (r.open) open = setTimeout(() => {}, 5000); else res.end();
    });
    return req;
  };
  return { request, seen };
}
const TOOLS = { tools: [{ name: 'search_jobs', description: 'search', annotations: { readOnlyHint: true } }] };
const json = (body: unknown, extra = {}): Reply => ({ chunks: [JSON.stringify(body)], ...extra });
const normal = (msg: any, { list = TOOLS, id = msg.id }: { list?: unknown; id?: number } = {}): Reply => {
  if (msg.method === 'initialize') return json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'fake' } } });
  if (msg.method === 'notifications/initialized') return { status: 202, chunks: [] };
  return json({ jsonrpc: '2.0', id, result: list });
};
const disc = (reply: (msg: any) => Reply, o = {}) => discover('https://jobs.example.test/mcp', { lookup: publicDns, request: wrong(transport(reply).request), timeoutMs: 500, ...o });

test('discovery: a normal handshake lists the tools', async () => {
  const r = await disc((m) => normal(m));
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.tools.map((t) => t.name), ['search_jobs']);
  assert.equal(r.serverInfo!.name, 'fake');
});

test('discovery fails on replies to another request, failed notifications and missing tool lists (#115)', async () => {
  await assert.rejects(disc((m) => normal(m, { id: 99 })), McpError, 'reply ids must match');
  await assert.rejects(disc((m) => (m.method === 'notifications/initialized' ? { status: 500, chunks: ['boom'] } : normal(m))), /HTTP 500 from notifications\/initialized/);
  await assert.rejects(disc((m) => normal(m, { list: {} })), /no tools list/, 'a missing tools field is not an empty server');
  await assert.rejects(disc((m) => (m.method === 'initialize' ? json({ jsonrpc: '2.0', id: m.id, result: {} }) : normal(m))), /protocol version/);
  await assert.rejects(disc((m) => (m.method === 'initialize' ? json({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025\r\nx: y' } }) : normal(m))), /protocol version is not valid/, 'it goes back in a header (#385)');
  const empty = await disc((m) => normal(m, { list: { tools: [] } }));
  assert.equal(empty.status, 'ok');
  assert.deepEqual(empty.tools, [], 'a genuine empty list is fine');
  assert.equal((await disc((m) => (m.method === 'initialize' ? { status: 401, chunks: [] } : normal(m)))).status, 'auth_required');
});

test('discovery reads server-sent events as they arrive, even when the stream stays open (#116)', async () => {
  const sse = { 'content-type': 'text/event-stream' };
  const ev = (o: unknown) => `event: message\ndata: ${JSON.stringify(o)}\n\n`;
  // Split frames, a notification and a reply to another id first, and the stream never ends.
  const r = await disc((m) => {
    if (m.method === 'notifications/initialized') return { status: 202, chunks: [] };
    const body = normal(m).chunks[0];
    const frames = ev({ jsonrpc: '2.0', method: 'notifications/progress', params: {} }) + ev({ jsonrpc: '2.0', id: 999, result: {} }) + `event: message\ndata: ${body}\n\n`;
    return { headers: sse, chunks: [frames.slice(0, 7), frames.slice(7, 60), frames.slice(60)], open: true };
  });
  assert.equal(r.status, 'ok');
  assert.equal(r.tools.length, 1);
  // A stream that stays open without the reply still times out.
  await assert.rejects(disc((m) => ({ headers: sse, chunks: [ev({ jsonrpc: '2.0', method: 'ping' })], open: true }), { timeoutMs: 100 }), /did not answer in time/);
  // An event split across chunks inside a multi-byte character.
  const reader = sseReader();
  const bytes = Buffer.from('data: {"jsonrpc":"2.0","id":1,"result":{"n":"é"}}\r\n\r\n');
  assert.deepEqual(reader.feed(bytes.subarray(0, 10).toString()), []);
  assert.deepEqual((reader.feed(bytes.subarray(10).toString())[0] as { result: unknown }).result, { n: 'é' });
});

test('URLs with a key or token in the query string are refused (#123)', () => {
  for (const bad of ['https://jobs.example.test/mcp?key=DEMO', 'https://jobs.example.test/mcp?api_key=x', 'https://jobs.example.test/mcp?a=1&access_token=x', 'https://jobs.example.test/mcp?X-Api-Key=x']) {
    assert.throws(() => checkUrl(bad), UnsafeUrl, bad);
  }
  assert.equal(checkUrl('https://jobs.example.test/mcp?format=json&limit=5').search, '?format=json&limit=5');
});

test('presets: only read-only search tools are on by default; account and money tools never', () => {
  for (const p of PRESETS) {
    assert.match(p.url, /^https:\/\//);
    for (const t of p.tools) assert.equal(neverAllowed(t), false, `${p.id}:${t}`);
  }
  for (const t of ['get_apply_link', 'get_plus_checkout_link', 'withdraw_application', 'update_my_profile', 'get_my_profile', 'save_job', 'ask_csi', 'prepare_easy_apply', 'submit_feedback']) {
    assert.equal(neverAllowed(t), true, t);
  }
  // However the server writes them (#453).
  for (const t of ['submit-application', 'submitApplication', 'SubmitApplication', 'applyToJob', 'jobs.apply', 'sendMessage', 'delete-profile', 'JOBSApply', 'getMyProfile', 'jobs/apply', 'apply2', 'v2Apply', 'SEND_MESSAGE', 'createJobAlert']) {
    assert.equal(neverAllowed(t), true, t);
  }
  for (const t of ['searchJobs', 'get-job', 'jobs.search', 'listCompanies', 'getJobPosting', 'usefulLinks', 'getJobSettings']) assert.equal(neverAllowed(t), false, t);
  const owners = PRESETS.filter((p) => p.audience === 'owner').map((p) => p.id).sort();
  assert.deepEqual(owners, ['devglobaljobs', 'hiringcafe', 'jobradar', 'workable']);
});

// ---------- server against a throwaway database ----------

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_research_${process.pid}`;
const OWNER = 'owner@example.test';
let pgAdmin: pg.Client, db: Pool, server: Server, base: string, mail: { to: string; code: string }[], added: { name: string; website: string }[], discovered: any;

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const call = async (method: string, p: string, { body, cookie }: { body?: unknown; cookie?: string } = {}) => {
  const h: Record<string, string> = { origin: base };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (cookie) h.cookie = cookie;
  const r = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: r.status, json };
};
async function signInOwner() {
  await db.query('DELETE FROM login_codes');
  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const r = await fetch(base + '/api/auth/verify', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ email: OWNER, code: mail.at(-1)!.code }) });
  assert.equal(r.status, 200);
  return r.headers.get('set-cookie')!.split(';')[0];
}
async function memberCookie(email: string) {
  const { rows: [u] } = await db.query(`INSERT INTO users (email, role) VALUES ($1, 'member') ON CONFLICT (email) DO UPDATE SET role = 'member' RETURNING id`, [email]);
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO sessions (token_hash, expires_at, agent, user_id) VALUES ($1, now() + interval '1 day', 'test', $2)`, [sha(token), u.id]);
  return `__Host-borderless=${token}`;
}
const setFlag = (key: string, audience: string) => db.query('UPDATE feature_flags SET audience = $2 WHERE key = $1', [key, audience]);

before(async () => {
  if (skip) return;
  pgAdmin = new pg.Client({ connectionString: url });
  await pgAdmin.connect();
  await pgAdmin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!); u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  await db.query(`INSERT INTO companies (id, name, website, seed) VALUES ('known', 'Known Co', 'https://www.known.test', '{}')`);
  mail = []; added = [];
  discovered = { status: 'ok', ms: 5, serverInfo: { name: 'fake', version: '1', protocol: '2025-06-18' },
    tools: [{ name: 'search_jobs', description: 'search', readOnly: true }, { name: 'get_job', description: 'one', readOnly: true }, { name: 'rank_jobs', description: 'writes', readOnly: false }, { name: 'withdraw_application', description: 'x', readOnly: false }] };
  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async (m) => { mail.push(m); }, log: () => {} });
  const admin: any = { queueCandidate: async (input: { name: string; website: string }) => { added.push(input); return { id: input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), state: 'queued' }; } };
  const research = createResearch(db, { admin, testsPerMin: 1000, discover: async (u): Promise<Discovery> => (typeof discovered === 'function' ? discovered(u) : discovered) });
  server = createServer(db, { webDir: '/nonexistent', auth, admin, research, authLimit: rateLimiter({ limit: 1000, windowMs: 60_000 }) });
  await new Promise((res) => server.listen(0, '127.0.0.1', res as () => void));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await db.end();
  await pgAdmin.query(`DROP DATABASE ${dbName}`);
  await pgAdmin.end();
});

test('visitors get the providers whose terms allow it, and nothing else (#282)', { skip }, async () => {
  const r = await call('GET', '/api/research/public');
  assert.equal(r.status, 200, 'the migration opened it');
  assert.deepEqual(r.json.providers.map((p: any) => p.id), ['himalayas', 'jobicy']);
  assert.ok(r.json.providers.every((p: any) => p.allowedTools.length && p.stats === null && p.lastStatus === null));
  assert.deepEqual(r.json.closed.map((c: any) => c.name), ['HiringCafe', 'JobRadar', 'Workable Jobs', 'Dev Global Jobs']);
  assert.ok(!JSON.stringify(r.json.closed).includes('/mcp'), 'the closed ones come without their addresses');
  for (const [m, p] of [['GET', 'providers'], ['GET', 'runs'], ['POST', 'runs'], ['POST', 'companies'], ['POST', 'providers/himalayas/test']]) assert.equal((await call(m, `/api/research/${p}`, m === 'POST' ? { body: {} } : {})).status, 401, `${m} ${p}`);
  for (const closed of ['owner', 'members', 'nobody']) { await setFlag('research.mcp', closed); assert.equal((await call('GET', '/api/research/public')).status, 403, closed); }
  await setFlag('research.mcp', 'owner');
});

test('research needs a session and the feature flag; owner-only presets stay owner-only', { skip }, async () => {
  assert.equal((await call('GET', '/api/research/providers')).status, 401);
  const owner = await signInOwner();
  const me = await call('GET', '/api/auth/me', { cookie: owner });
  assert.equal(me.json.session.role, 'owner');
  const list = await call('GET', '/api/research/providers', { cookie: owner });
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.providers.map((p: any) => p.id), PRESETS.map((p) => p.id));
  assert.equal(list.json.byomcp, true);

  const member = await memberCookie('member@example.test');
  assert.equal((await call('GET', '/api/research/providers', { cookie: member })).status, 403, 'flag is owner-only');
  assert.equal((await call('GET', '/api/admin/overview', { cookie: member })).status, 403, 'admin is owner-only');
  await setFlag('research.mcp', 'members');
  const ml = await call('GET', '/api/research/providers', { cookie: member });
  assert.deepEqual(ml.json.providers.map((p: any) => p.id), ['himalayas', 'jobicy'], 'owner-only presets are hidden from members');
  assert.equal(ml.json.byomcp, false);
  assert.equal((await call('POST', '/api/research/providers/workable/test', { cookie: member, body: {} })).status, 404);
  assert.equal((await call('POST', '/api/research/providers', { cookie: member, body: { name: 'x', url: 'https://x.test/mcp' } })).status, 403);
  // Removed in another tab while its test was still running (#311).
  const good = discovered;
  discovered = async () => { await db.query(`DELETE FROM mcp_providers WHERE id = 'jobicy'`); return good; };
  assert.equal((await call('POST', '/api/research/providers/jobicy/test', { cookie: owner, body: {} })).status, 404);
  discovered = good;
  // Removed in another tab between the two reads of a change to its settings.
  const query: any = db.query;
  let gone = false;
  db.query = async (...a: any[]): Promise<any> => {
    const r = await query.apply(db, a);
    if (!gone && /FROM mcp_providers WHERE user_id/.test(a[0])) { gone = true; await query.call(db, `DELETE FROM mcp_providers WHERE id = 'jobicy'`); }
    return r;
  };
  await query.call(db, `INSERT INTO mcp_providers (id, user_id, preset, name, url) SELECT 'jobicy', id, 'jobicy', 'Jobicy', 'https://x.test' FROM users WHERE role = 'owner' ON CONFLICT DO NOTHING`);
  try { assert.equal((await call('POST', '/api/research/providers/jobicy/update', { cookie: owner, body: { enabled: true } })).status, 404); } finally { db.query = query; }
  await setFlag('research.mcp', 'nobody');
  assert.equal((await call('GET', '/api/research/providers', { cookie: owner })).status, 403, 'nobody means nobody');
  await setFlag('research.mcp', 'owner');
});

test('custom servers: URL rules, tenant isolation, revocation', { skip }, async () => {
  const owner = await signInOwner();
  for (const bad of ['http://jobs.test/mcp', 'https://10.0.0.5/mcp', 'https://localhost/mcp']) {
    const r = await call('POST', '/api/research/providers', { cookie: owner, body: { name: 'Bad', url: bad } });
    assert.equal(r.status, 400, bad);
  }
  const ok = await call('POST', '/api/research/providers', { cookie: owner, body: { name: 'Mine', url: 'https://jobs.example.test/mcp', authKind: 'bearer' } });
  assert.equal(ok.status, 201);
  const id = ok.json.id;
  assert.match(id, /^c-[0-9a-f]{10}$/);
  assert.equal(ok.json.authKind, 'bearer');

  await setFlag('research.mcp', 'members'); await setFlag('research.byomcp', 'members');
  const other = await memberCookie('other@example.test');
  const theirs = await call('GET', '/api/research/providers', { cookie: other });
  assert.ok(!theirs.json.providers.some((p: any) => p.id === id), 'another user never sees it');
  for (const action of ['update', 'test', 'remove']) {
    assert.equal((await call('POST', `/api/research/providers/${id}/${action}`, { cookie: other, body: {} })).status, 404, action);
  }
  await setFlag('research.mcp', 'owner'); await setFlag('research.byomcp', 'owner');

  assert.equal((await call('POST', `/api/research/providers/${id}/remove`, { cookie: owner, body: {} })).json.removed, true);
  assert.ok(!(await call('GET', '/api/research/providers', { cookie: owner })).json.providers.some((p: any) => p.id === id));
});

test('keys in custom server addresses are refused, and ones stored before are removed (#123)', { skip }, async () => {
  const owner = await signInOwner();
  const r = await call('POST', '/api/research/providers', { cookie: owner, body: { name: 'Keyed', url: 'https://jobs.example.test/mcp?key=DEMO' } });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /keys and tokens/);
  const { rows: [{ id: uid }] } = await db.query('SELECT id FROM users WHERE email = $1', [OWNER]);
  await db.query(`INSERT INTO mcp_providers (id, user_id, name, url, enabled) VALUES ('c-old1', $1, 'Old', 'https://jobs.example.test/mcp?format=json&api_key=DEMO', true),
    ('c-old2', $1, 'Fine', 'https://jobs.example.test/mcp?format=json', true)`, [uid]);
  await db.query(fs.readFileSync(new URL('../db/migrations/009_mcp_url_secrets.sql', import.meta.url), 'utf8'));
  const { rows } = await db.query(`SELECT id, url, enabled, last_error FROM mcp_providers WHERE id IN ('c-old1', 'c-old2') ORDER BY id`);
  assert.equal(rows[0].url, 'https://jobs.example.test/mcp');
  assert.equal(rows[0].enabled, false);
  assert.ok(!rows[0].last_error.includes('DEMO'));
  assert.equal(rows[1].url, 'https://jobs.example.test/mcp?format=json', 'addresses without a key are left alone');
  assert.equal(rows[1].enabled, true);
  await db.query(`DELETE FROM mcp_providers WHERE id IN ('c-old1', 'c-old2')`);
});

test('tool rules: discovered tools only, read-only only, never account or money tools', { skip }, async () => {
  const owner = await signInOwner();
  const t = await call('POST', '/api/research/providers/jobradar/test', { cookie: owner, body: {} });
  assert.equal(t.json.status, 'ok');
  assert.equal(t.json.toolCount, 4);
  assert.deepEqual(t.json.provider.allowedTools, ['search_jobs', 'get_job'], 'presets keep only tools the server has');
  const up = (allowedTools: string[], extra = {}) => call('POST', '/api/research/providers/jobradar/update', { cookie: owner, body: { allowedTools, ...extra } });
  assert.equal((await up(['nope'])).status, 400, 'unknown tool');
  assert.equal((await up(['rank_jobs'])).status, 400, 'not read-only');
  assert.equal((await up(['rank_jobs'], { readOnlyOnly: false })).status, 400, 'presets: reviewed tools only, even with read-only off');
  assert.equal((await up(['withdraw_application'], { readOnlyOnly: false })).status, 400, 'never, even with read-only off');
  await up(['search_jobs'], { readOnlyOnly: true });

  const c = (await call('POST', '/api/research/providers', { cookie: owner, body: { name: 'Writes', url: 'https://writes.example.test/mcp' } })).json;
  const cup = (body: unknown) => call('POST', `/api/research/providers/${c.id}/update`, { cookie: owner, body });
  assert.equal((await cup({ allowedTools: ['search_jobs'] })).status, 400, 'a custom server is tested before tools are picked');
  await call('POST', `/api/research/providers/${c.id}/test`, { cookie: owner, body: {} });
  assert.equal((await cup({ allowedTools: ['rank_jobs'] })).status, 400, 'not read-only');
  assert.equal((await cup({ allowedTools: ['withdraw_application'], readOnlyOnly: false })).status, 400, 'never, even with read-only off');
  const fine = await cup({ allowedTools: ['rank_jobs'], readOnlyOnly: false });
  assert.equal(fine.status, 200);
  const back = await cup({ readOnlyOnly: true });
  assert.deepEqual(back.json.allowedTools, [], 'turning read-only back on drops write tools');
  await call('POST', `/api/research/providers/${c.id}/remove`, { cookie: owner, body: {} });
  assert.equal((await call('POST', '/api/research/providers/jobradar/update', { cookie: owner, body: { maxRunsDay: 99 } })).status, 400);
});

test('preset tickets carry only reviewed job-search tools, checked against the Himalayas tool list (#110)', { skip }, async () => {
  const owner = await signInOwner();
  const fixture = JSON.parse(fs.readFileSync(new URL('../../docs/proposals/mcp/tools/himalayas.tools-list.json', import.meta.url), 'utf8'));
  const list = (fixture.tools ?? fixture.result.tools).map((t: any) => ({ name: t.name, description: '', readOnly: t.annotations?.readOnlyHint === true }));
  const saved = discovered;
  discovered = { ...saved, tools: list };
  assert.equal((await call('POST', '/api/research/providers/himalayas/test', { cookie: owner, body: {} })).json.status, 'ok');
  discovered = saved;
  const up = (body: unknown) => call('POST', '/api/research/providers/himalayas/update', { cookie: owner, body });
  for (const name of ['add_experience', 'import_profile', 'mark_notifications_read', 'get_salary_data', 'get_new_matches', 'list_documents']) {
    assert.equal((await up({ allowedTools: ['search_jobs', name], readOnlyOnly: false })).status, 400, name);
  }
  const ok = await up({ allowedTools: ['search_jobs', 'get_jobs'], readOnlyOnly: false, enabled: true });
  assert.equal(ok.status, 200);
  // Even a selection stored before these rules can't reach a ticket.
  await db.query(`UPDATE mcp_providers SET allowed_tools = allowed_tools || '{add_experience,import_profile,mark_notifications_read}' WHERE id = 'himalayas'`);
  const r = await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['himalayas'] } });
  assert.deepEqual(r.json.tickets[0].tools, ['search_jobs', 'get_jobs']);
  await db.query(`DELETE FROM research_runs WHERE provider_id = 'himalayas'`);
  await db.query(`DELETE FROM mcp_providers WHERE id = 'himalayas'`);
  // Every reviewed tool is a read-only tool the provider really lists, and none is ever refused.
  for (const p of PRESETS) {
    const f = JSON.parse(fs.readFileSync(new URL(`../../docs/proposals/mcp/tools/${p.id}.tools-list.json`, import.meta.url), 'utf8'));
    const byName = new Map<string, any>((f.tools ?? f.result.tools).map((t: any) => [t.name, t]));
    for (const n of p.reviewed) {
      assert.equal(byName.get(n)?.annotations?.readOnlyHint, true, `${p.id}:${n}`);
      assert.equal(neverAllowed(n), false, `${p.id}:${n}`);
    }
    for (const n of p.tools) assert.ok(p.reviewed.includes(n), `${p.id}:${n} is on by default but not reviewed`);
  }
});

test('a server that needs a token for its tool list can be set up through to a ticket (#109)', { skip }, async () => {
  const owner = await signInOwner();
  const saved = discovered;
  discovered = { status: 'auth_required', ms: 3, serverInfo: null, tools: [] };
  const c = (await call('POST', '/api/research/providers', { cookie: owner, body: { name: 'Token only', url: 'https://token.example.test/mcp', authKind: 'bearer' } })).json;
  const t = await call('POST', `/api/research/providers/${c.id}/test`, { cookie: owner, body: {} });
  discovered = saved;
  assert.equal(t.json.status, 'auth_required');
  assert.equal(t.json.provider.tools, null);
  const up = (body: unknown) => call('POST', `/api/research/providers/${c.id}/update`, { cookie: owner, body });
  assert.match((await up({ allowedTools: ['search_jobs'] })).json.error, /read-only/, 'naming tools needs the read-only check off');
  assert.equal((await up({ allowedTools: ['withdraw_application'], readOnlyOnly: false })).status, 400);
  const ok = await up({ allowedTools: ['search_jobs', 'get_job'], readOnlyOnly: false, enabled: true });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.allowedTools, ['search_jobs', 'get_job']);
  const r = await call('POST', '/api/research/runs', { cookie: owner, body: { providers: [c.id] } });
  assert.equal(r.json.tickets.length, 1);
  assert.equal(r.json.tickets[0].authKind, 'bearer');
  assert.deepEqual(r.json.tickets[0].tools, ['search_jobs', 'get_job']);
  // Switching to no token drops tools nobody could check.
  assert.deepEqual((await up({ authKind: 'none' })).json.allowedTools, []);
  await call('POST', `/api/research/providers/${c.id}/remove`, { cookie: owner, body: {} });
});

test('a failed connection test keeps the tools and selection known from before (#115)', { skip }, async () => {
  const owner = await signInOwner();
  const before = (await call('POST', '/api/research/providers/workable/test', { cookie: owner, body: {} })).json.provider;
  assert.ok(before.tools.length && before.allowedTools.length);
  const saved = discovered;
  discovered = () => { throw new McpError('tools/list: the reply has no tools list'); };
  const t = await call('POST', '/api/research/providers/workable/test', { cookie: owner, body: {} });
  discovered = saved;
  assert.equal(t.json.status, 'error');
  assert.match(t.json.error, /no tools list/);
  assert.deepEqual(t.json.provider.tools, before.tools);
  assert.deepEqual(t.json.provider.allowedTools, before.allowedTools);
});

test('run tickets respect on/off, tools and the daily cap; runs are per user', { skip }, async () => {
  const owner = await signInOwner();
  let r = await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['himalayas'] } });
  assert.deepEqual(r.json.tickets, []);
  assert.equal(r.json.skipped[0].reason, 'off');
  await call('POST', '/api/research/providers/himalayas/update', { cookie: owner, body: { enabled: true, maxRunsDay: 2, searchTerms: ['node developer', '  ', 'x'.repeat(200)] } });
  r = await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['himalayas'] } });
  const [ticket] = r.json.tickets;
  assert.equal(ticket.url, 'https://mcp.himalayas.app/mcp');
  assert.deepEqual(ticket.tools, PRESETS[0].tools);
  assert.equal(ticket.searchTerms.length, 2);
  assert.equal(ticket.searchTerms[1].length, 80);
  const fin = await call('POST', `/api/research/runs/${ticket.runId}/finish`, { cookie: owner, body: { ok: true, latencyMs: 900, results: 10, kept: 7, inputTokens: 1000, outputTokens: 200, usd: 0.001, model: 'claude-haiku-5-5' } });
  assert.equal(fin.status, 200);
  assert.equal((await call('POST', `/api/research/runs/${ticket.runId}/finish`, { cookie: owner, body: { ok: true } })).status, 404, 'once only');
  await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['himalayas'] } });
  r = await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['himalayas'] } });
  assert.match(r.json.skipped[0].reason, /daily limit/);
  const list = await call('GET', '/api/research/providers', { cookie: owner });
  const h = list.json.providers.find((p: any) => p.id === 'himalayas');
  assert.equal(h.stats.runs, 1, 'only contacted runs count as runs (#164)');
  assert.equal(h.stats.today, 2, 'the unstarted ticket still holds its slot');
  assert.equal(h.stats.kept, 7);

  await setFlag('research.mcp', 'members');
  const other = await memberCookie('third@example.test');
  assert.equal((await call('POST', `/api/research/runs/${ticket.runId}/finish`, { cookie: other, body: { ok: true } })).status, 404, "another user's run");
  await setFlag('research.mcp', 'owner');
});

test('removing a custom server removes its run history, and only its own (#108)', { skip }, async () => {
  const owner = await signInOwner();
  const c = (await call('POST', '/api/research/providers', { cookie: owner, body: { name: 'Gone soon', url: 'https://gone.example.test/mcp' } })).json;
  // As after a connection test (tests are rate-limited per user, so set it directly).
  await db.query(`UPDATE mcp_providers SET tools = $2, last_status = 'ok' WHERE id = $1`, [c.id, JSON.stringify(discovered.tools)]);
  await call('POST', `/api/research/providers/${c.id}/update`, { cookie: owner, body: { allowedTools: ['search_jobs'], enabled: true } });
  const [a] = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: [c.id] } })).json.tickets;
  await call('POST', `/api/research/runs/${a.runId}/finish`, { cookie: owner, body: { ok: false, error: 'boom', usd: 0.01 } });
  await call('POST', '/api/research/runs', { cookie: owner, body: { providers: [c.id] } }); // left unfinished
  const { rows: [{ id: uid }] } = await db.query('SELECT id FROM users WHERE email = $1', [OWNER]);
  const { rows: [{ id: other }] } = await db.query(`INSERT INTO users (email) VALUES ('runs-other@example.test') RETURNING id`);
  await db.query('INSERT INTO research_runs (user_id, provider_id) VALUES ($1, $2), ($3, $2), ($1, $4)', [uid, c.id, other, 'jobicy']);
  const count = async (u: string, p: string) => (await db.query('SELECT count(*)::int AS n FROM research_runs WHERE user_id = $1 AND provider_id = $2', [u, p])).rows[0].n;
  assert.equal(await count(uid, c.id), 3);
  const jobicyBefore = await count(uid, 'jobicy');
  assert.equal((await call('POST', `/api/research/providers/${c.id}/remove`, { cookie: owner, body: {} })).json.removed, true);
  assert.equal(await count(uid, c.id), 0, 'finished and unfinished runs go');
  assert.equal(await count(other, c.id), 1, "another user's runs stay");
  assert.equal(await count(uid, 'jobicy'), jobicyBefore, 'other providers stay');
  await db.query('DELETE FROM research_runs WHERE user_id = $1 OR (user_id = $2 AND provider_id = $3)', [other, uid, 'jobicy']);
  await db.query('DELETE FROM users WHERE id = $1', [other]);
});

test('a server removed while its run is starting is a 404, and adding many at once keeps the limit (#380)', { skip }, async () => {
  const owner = await signInOwner();
  const c = (await call('POST', '/api/research/providers', { cookie: owner, body: { name: 'Racing', url: 'https://racing.example.test/mcp' } })).json;
  const { rows: [{ id: uid }] } = await db.query('SELECT id FROM users WHERE email = $1', [OWNER]);
  const { rows: [run] } = await db.query('INSERT INTO research_runs (user_id, provider_id) VALUES ($1, $2) RETURNING id', [uid, c.id]);
  // The removal holds the server's row; the start has read its run and waits for that row.
  const r = await db.connect();
  let started: ReturnType<typeof call>;
  try {
    await r.query('BEGIN');
    await r.query('DELETE FROM mcp_providers WHERE id = $1', [c.id]);
    started = call('POST', `/api/research/runs/${run.id}/start`, { cookie: owner, body: {} });
    await until(async () => (await db.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).rowCount, 'the run waits for the lock');
    await r.query('DELETE FROM research_runs WHERE id = $1', [run.id]);
    await r.query('COMMIT');
  } finally { r.release(); }
  assert.deepEqual([(await started).status, (await started).json.error], [404, 'No such run']);

  const all = await Promise.all(Array.from({ length: 26 }, (_, i) => call('POST', '/api/research/providers', { cookie: owner, body: { name: `M${i}`, url: `https://m${i}.example.test/mcp` } })));
  assert.ok(all.some((x) => x.status === 400));
  assert.equal((await db.query('SELECT count(*)::int AS n FROM mcp_providers WHERE user_id = $1 AND preset IS NULL', [uid])).rows[0].n, 20);
  await db.query(`DELETE FROM mcp_providers WHERE user_id = $1 AND name ~ '^M[0-9]+$'`, [uid]);
});

test('runs started at the same time stay within the daily cap (#111)', { skip }, async () => {
  const owner = await signInOwner();
  await call('POST', '/api/research/providers/jobicy/update', { cookie: owner, body: { enabled: true, maxRunsDay: 1 } });
  const rs = await Promise.all([1, 2, 3, 4].map(() => call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['jobicy'] } })));
  assert.equal(rs.flatMap((r) => r.json.tickets).length, 1);
  const skipped = rs.flatMap((r) => r.json.skipped);
  assert.equal(skipped.length, 3);
  for (const s of skipped) assert.match(s.reason, /daily limit/);
  await db.query(`DELETE FROM research_runs WHERE provider_id = 'jobicy'`);
  await call('POST', '/api/research/providers/jobicy/update', { cookie: owner, body: { enabled: false, maxRunsDay: 6 } });
});

test('companies research finds wait for review; known ones and job-board hosts are skipped', { skip }, async () => {
  const owner = await signInOwner();
  added.length = 0;
  const r = await call('POST', '/api/research/companies', { cookie: owner, body: { companies: [
    { name: 'New Remote Co', website: 'https://newremote.test', jobUrl: 'https://boards.greenhouse.io/newremote/jobs/1', provider: 'himalayas', worldwide: true },
    { name: 'Known Co', website: 'https://known.test' },
    { name: 'Other Name', website: 'https://known.test/about' },
    { name: 'Board Only', postingSite: 'https://jobs.lever.co' },
    { name: 'Own Site Jobs', postingSite: 'https://careers.ownsite.test' },
    { name: 'Old Client', jobUrl: 'https://jobs.oldclient.test/job/9?ref=x', provider: 'jobicy', worldwide: true },
    { name: 'Aggregator Site', website: 'https://himalayas.app/companies/x', postingSite: 'https://jobicy.com' },
  ] } });
  assert.equal(r.status, 200);
  // Queued for the owner's review, not listed (#144).
  assert.deepEqual(r.json.queued.map((a: any) => a.name), ['New Remote Co', 'Own Site Jobs', 'Old Client']);
  assert.deepEqual(r.json.added, []);
  // Only the name and website are taken: no posting link, no provider (#112).
  for (const a of added) assert.deepEqual(Object.keys(a).sort(), ['name', 'website']);
  assert.equal(added[1].website, 'https://careers.ownsite.test/');
  assert.equal(added[2].website, 'https://jobs.oldclient.test/', 'an older client sending a posting link: only its site is kept');
  const { rows: logged } = await db.query(`SELECT detail FROM admin_log WHERE action = 'research_queue_company'`);
  assert.equal(logged.length, 3);
  assert.ok(logged.every((l: any) => !/job\/9|jobs\/1|provider/.test(JSON.stringify(l.detail))));
  const reasons = Object.fromEntries(r.json.skipped.map((s: any) => [s.name, s.reason]));
  assert.equal(reasons['Known Co'], 'already on the list');
  assert.equal(reasons['Other Name'], 'already on the list', 'matched by website');
  assert.equal(reasons['Board Only'], 'no company website found');
  assert.equal(reasons['Aggregator Site'], 'no company website found');

  await setFlag('research.mcp', 'members');
  const member = await memberCookie('m2@example.test');
  assert.equal((await call('POST', '/api/research/companies', { cookie: member, body: { companies: [{ name: 'X', website: 'https://x.test' }] } })).status, 403);
  await setFlag('research.mcp', 'owner');
});

test('companies imported by research before are cleaned of posting links and providers (#112)', { skip }, async () => {
  const rec = { ...newCompanyRecord({ name: 'Leaky Co', website: 'https://leaky.test', jobs_url: 'https://boards.greenhouse.io/leaky/jobs/7', evidence_url: 'https://jobicy.com/jobs/123',
    note: 'Found through owner research (jobicy) on 2026-12-16. Worldwide hiring not yet checked.', via: 'research:jobicy' }, '2026-12-16') };
  await db.query('INSERT INTO company_edits (company_id, added) VALUES ($1, $2)', [rec.id, rec]);
  await db.query('INSERT INTO companies (id, name, website, careers_url, worldwide_status, seed) VALUES ($1, $2, $3, $4, $5, $6)', [rec.id, rec.name, rec.website, rec.careers.careers_url, 'requires_verification', rec]);
  await db.query(`INSERT INTO admin_log (action, target, detail) VALUES ('research_add_company', $1, $2)`, [rec.id, { provider: 'jobicy', jobUrl: 'https://jobicy.com/jobs/123' }]);
  await db.query(fs.readFileSync(new URL('../db/migrations/010_research_company_links.sql', import.meta.url), 'utf8'));
  const detail = await call('GET', `/api/companies/${rec.id}`);
  assert.equal(detail.status, 200);
  const pulse = await call('GET', '/api/pulse');
  const fromPulse = pulse.json.companies.find((c: any) => c.id === rec.id);
  for (const text of [JSON.stringify(detail.json), JSON.stringify(fromPulse)]) {
    assert.doesNotMatch(text, /jobicy|greenhouse\.io\/leaky\/jobs/);
  }
  assert.equal(fromPulse.ev, null);
  assert.equal(fromPulse.addedVia, 'research');
  assert.match(fromPulse.basis, /^Found through owner research on 2026-12-16/);
  const { rows: [e] } = await db.query('SELECT added FROM company_edits WHERE company_id = $1', [rec.id]);
  assert.equal(e.added.careers.careers_url, null);
  const { rows: logs } = await db.query(`SELECT detail FROM admin_log WHERE target = $1`, [rec.id]);
  assert.ok(logs.every((l: any) => !JSON.stringify(l.detail).includes('jobicy')));
});

test('the company count is recorded per day', { skip }, async () => {
  const { rows } = await db.query('SELECT companies FROM catalog_counts WHERE day = current_date');
  assert.equal(rows.length, 1);
});

// ---------- run slots, usage, evaluation and validation (#163, #164, #165, #167) ----------

const uidOf = async (email: string) => (await db.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;
const runState = async (id: string) => (await db.query('SELECT state, skip_reason, ok FROM research_runs WHERE id = $1', [id])).rows[0];
const providerOf = async (cookie: string, id: string) => (await call('GET', '/api/research/providers', { cookie })).json.providers.find((p: any) => p.id === id);

test('a run stopped before a provider gives its slot back: the next real attempt runs, with no phantom failure (#164)', { skip }, async () => {
  const owner = await signInOwner();
  for (const id of ['jobradar', 'devglobaljobs']) await call('POST', `/api/research/providers/${id}/update`, { cookie: owner, body: { enabled: true, maxRunsDay: 1 } });
  const { tickets } = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['jobradar', 'devglobaljobs'] } })).json;
  const a = tickets.find((t: any) => t.id === 'jobradar'), b = tickets.find((t: any) => t.id === 'devglobaljobs');
  assert.ok(a && b);
  // A is contacted and finishes; the run stops before B.
  assert.equal((await call('POST', `/api/research/runs/${a.runId}/start`, { cookie: owner, body: {} })).status, 200);
  await call('POST', `/api/research/runs/${a.runId}/finish`, { cookie: owner, body: { ok: true, results: 3, usd: 0.002, inputTokens: 900, outputTokens: 100 } });
  assert.equal((await call('POST', `/api/research/runs/${b.runId}/release`, { cookie: owner, body: { reason: 'stopped' } })).json.state, 'released');
  assert.equal((await call('POST', `/api/research/runs/${b.runId}/start`, { cookie: owner, body: {} })).status, 409, 'a given-back ticket cannot be used');
  assert.equal((await call('POST', `/api/research/runs/${a.runId}/release`, { cookie: owner, body: {} })).json.state, 'finished', 'a contacted run cannot be given back');
  // B's first real attempt is still there; A's slot is used.
  const again = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['jobradar', 'devglobaljobs'] } })).json;
  assert.deepEqual(again.tickets.map((t: any) => t.id), ['devglobaljobs']);
  assert.match(again.skipped[0].reason, /daily limit/);
  const st = (await providerOf(owner, 'devglobaljobs')).stats;
  assert.equal(st.errors, 0, 'no phantom failure');
  assert.equal(st.runs, 0, 'never contacted');
  assert.equal(st.skipped, 1);
  // Started, but the request never reached Anthropic: a skip, and the slot is free again.
  const c = again.tickets[0];
  await call('POST', `/api/research/runs/${c.runId}/start`, { cookie: owner, body: {} });
  assert.equal((await call('POST', `/api/research/runs/${c.runId}/finish`, { cookie: owner, body: { ok: false, notSent: true, error: 'Could not reach api.anthropic.com.' } })).json.state, 'released');
  const st2 = (await providerOf(owner, 'devglobaljobs')).stats;
  assert.equal(st2.errors, 0); assert.equal(st2.today, 0);
  // With usage it was billed, so it stays a failed run.
  const d = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['devglobaljobs'] } })).json.tickets[0];
  await call('POST', `/api/research/runs/${d.runId}/start`, { cookie: owner, body: {} });
  await call('POST', `/api/research/runs/${d.runId}/finish`, { cookie: owner, body: { ok: false, notSent: true, usd: 0.001, inputTokens: 500, error: 'reset' } });
  assert.equal((await runState(d.runId)).state, 'finished');
});

test('tickets nobody starts or gives back free themselves; started runs that never report back keep their slot (#164)', { skip }, async () => {
  const owner = await signInOwner();
  const uid = await uidOf(OWNER);
  await db.query(`DELETE FROM research_runs WHERE user_id = $1 AND provider_id = 'devglobaljobs'`, [uid]);
  // A tab closed with a ticket out (or a sign-out the browser could not report): it expires.
  const { rows: [old] } = await db.query(`INSERT INTO research_runs (user_id, provider_id, started_at) VALUES ($1, 'devglobaljobs', now() - interval '30 minutes') RETURNING id`, [uid]);
  const t = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['devglobaljobs'] } })).json.tickets[0];
  assert.ok(t, 'the stale reservation no longer holds the only slot');
  assert.equal((await runState(old.id)).state, 'expired');
  // An expired ticket started late only runs if there is room: there is none now.
  assert.equal((await call('POST', `/api/research/runs/${old.id}/start`, { cookie: owner, body: {} })).status, 409);
  // Started, then the tab died: after an hour it is abandoned, keeps the slot, and is not an error.
  await call('POST', `/api/research/runs/${t.runId}/start`, { cookie: owner, body: {} });
  await db.query(`UPDATE research_runs SET dispatched_at = now() - interval '2 hours' WHERE id = $1`, [t.runId]);
  const st = (await providerOf(owner, 'devglobaljobs')).stats;
  assert.equal((await runState(t.runId)).state, 'abandoned');
  assert.equal(st.unknown, 1);
  assert.equal(st.errors, 0);
  assert.equal(st.today, 1);
  assert.match((await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['devglobaljobs'] } })).json.skipped[0].reason, /daily limit/);
  // A provider turned off between ticket and start: the ticket goes back, the start is refused.
  await call('POST', '/api/research/providers/devglobaljobs/update', { cookie: owner, body: { maxRunsDay: 3 } });
  const t2 = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['devglobaljobs'] } })).json.tickets[0];
  await call('POST', '/api/research/providers/devglobaljobs/update', { cookie: owner, body: { enabled: false } });
  assert.equal((await call('POST', `/api/research/runs/${t2.runId}/start`, { cookie: owner, body: {} })).status, 409);
  assert.deepEqual(await runState(t2.runId), { state: 'released', skip_reason: 'turned off', ok: null });
});

test('run history shows usage per run, with keys and tokens scrubbed from errors (#165)', { skip }, async () => {
  const owner = await signInOwner();
  await call('POST', '/api/research/providers/jobradar/update', { cookie: owner, body: { maxRunsDay: 5 } });
  const t = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['jobradar'] } })).json.tickets[0];
  await call('POST', `/api/research/runs/${t.runId}/start`, { cookie: owner, body: {} });
  await call('POST', `/api/research/runs/${t.runId}/finish`, { cookie: owner, body: {
    ok: false, error: 'API error 500: bad sk-ant-api03-abcdefghijklmnop at https://jobradar.ai/v1/mcp?key=abc123secret, Bearer eyJhbGciOiJIUzI1NiJ9.xyz', usd: 0.004, inputTokens: 2000, outputTokens: 50, cacheTokens: 300 } });
  const runs = (await call('GET', '/api/research/runs', { cookie: owner })).json.runs;
  const r = runs.find((x: any) => x.id === t.runId);
  assert.equal(r.state, 'finished');
  assert.equal(r.input_tokens, 2000); assert.equal(r.cache_tokens, 300); assert.equal(r.usd, 0.004);
  assert.doesNotMatch(r.error, /abcdefghijklmnop|abc123secret|eyJhbGci/);
  assert.match(r.error, /\[key\]/);
  assert.ok(!('results_list' in r) && !('jobs' in r));
  const st = (await providerOf(owner, 'jobradar')).stats;
  assert.ok(st.usd_today >= 0.006 - 1e-9, 'today’s recorded spend, for reconciling the daily limit');
  // Another user sees none of it.
  await setFlag('research.mcp', 'members');
  const other = await memberCookie('history-other@example.test');
  assert.deepEqual((await call('GET', '/api/research/runs', { cookie: other })).json.runs, []);
  await setFlag('research.mcp', 'owner');
});

test('what each provider added is stored once per finished run, as counts only (#167)', { skip }, async () => {
  const owner = await signInOwner();
  const t = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['jobradar'] } })).json.tickets[0];
  await call('POST', `/api/research/runs/${t.runId}/start`, { cookie: owner, body: {} });
  await call('POST', `/api/research/runs/${t.runId}/finish`, { cookie: owner, body: { ok: true, results: 12, usd: 0.01 } });
  const ev = { runId: t.runId, kept: 6, eligible: 10, unique: 4, dupes: 6, unresolved: 2, stale: 1 };
  assert.equal((await call('POST', '/api/research/runs/evaluate', { cookie: owner, body: { runs: [ev] } })).json.evaluated, 1);
  assert.equal((await call('POST', '/api/research/runs/evaluate', { cookie: owner, body: { runs: [{ ...ev, unique: 99 }] } })).json.evaluated, 0, 'once only');
  const st = (await providerOf(owner, 'jobradar')).stats;
  assert.equal(st.unique_new, 4); assert.equal(st.eligible, 10); assert.equal(st.dupes, 6); assert.equal(st.stale, 1);
  assert.equal(st.evaluated, 1);
  assert.ok(Math.abs(st.usd_evaluated - 0.01) < 1e-9);
  assert.equal((await call('POST', '/api/research/runs/evaluate', { cookie: owner, body: { runs: [{ runId: 'x' }] } })).status, 400);
});

test('connection checks keep the last good setup and a dated, check-by-check status (#163)', { skip }, async () => {
  const owner = await signInOwner();
  const fx = JSON.parse(fs.readFileSync(new URL('../../docs/proposals/mcp/tools/hiringcafe.tools-list.json', import.meta.url), 'utf8')).result.tools;
  const tools = fx.map((t: any) => ({ name: t.name, description: t.description, readOnly: t.annotations?.readOnlyHint === true, required: t.inputSchema?.required ?? [] }));
  const ok = { status: 'ok', ms: 5, transport: 'json', pages: 1, serverInfo: { name: 'hiringcafe', version: '1', protocol: '2025-06-18' }, tools };
  const saved = discovered;
  discovered = ok;
  let r = (await call('POST', '/api/research/providers/hiringcafe/test', { cookie: owner, body: {} })).json;
  assert.equal(r.validation, 'verified');
  const verifiedAt = r.provider.validatedAt;
  assert.ok(verifiedAt);
  assert.ok(r.provider.validation.checks.length >= 6);
  // Renamed tool: shown as changed, the tool list and selection from before stay, runs leave it out.
  discovered = { ...ok, tools: tools.map((t: any) => (t.name === 'get_job_details' ? { ...t, name: 'job_details' } : t)) };
  r = (await call('POST', '/api/research/providers/hiringcafe/test', { cookie: owner, body: {} })).json;
  assert.equal(r.validation, 'changed');
  assert.deepEqual(r.provider.validation.missing, ['get_job_details']);
  assert.deepEqual(r.provider.tools.map((t: any) => t.name), tools.map((t: any) => t.name), 'last good tool list kept');
  assert.deepEqual(r.provider.allowedTools, ['search_jobs', 'get_job_details'], 'selection kept');
  assert.equal(r.provider.validatedAt, verifiedAt, 'the last verified date does not move');
  await call('POST', '/api/research/providers/hiringcafe/update', { cookie: owner, body: { enabled: true } });
  const t = (await call('POST', '/api/research/runs', { cookie: owner, body: { providers: ['hiringcafe'] } })).json.tickets[0];
  assert.deepEqual(t.tools, ['search_jobs']);
  await call('POST', `/api/research/runs/${t.runId}/release`, { cookie: owner, body: { reason: 'test' } });
  // Unreachable from here: unverified, not failed; nothing else changes.
  discovered = () => { throw new McpError('Could not connect: EAI_AGAIN', { kind: 'unreachable' }); };
  r = (await call('POST', '/api/research/providers/hiringcafe/test', { cookie: owner, body: {} })).json;
  assert.equal(r.validation, 'unverified');
  assert.deepEqual(r.provider.tools.map((t: any) => t.name), tools.map((t: any) => t.name));
  assert.equal(r.provider.validatedAt, verifiedAt);
  discovered = saved;
  await call('POST', '/api/research/providers/hiringcafe/update', { cookie: owner, body: { enabled: false } });
});
