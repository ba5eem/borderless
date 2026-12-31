// The MCP server at /mcp (#298), against a test database: both protocol generations, every tool,
// refused arguments, the rate limit, and the stdio wrapper.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { connect, migrate, tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan } from '../src/scan.ts';
import { createServer } from '../src/server.ts';
import { rateLimiter } from '../src/auth.ts';
import { TOOLS } from '../src/mcp-server.ts';
import { badArgs, PLATFORMS } from '../../web/query.ts';
import { PLATFORMS as ADAPTERS } from '../src/ats/index.ts';
import type { BoardPosting, Pool } from '../src/types.ts';

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_mcptest_${process.pid}`;
let admin: pg.Client, db: Pool, server: Server, base: string;

const post = async (body: unknown, headers: Record<string, string> = {}, to = base) => {
  const r = await fetch(to + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, json: text ? JSON.parse(text) : null };
};
let n = 0;
const rpc = (method: string, params?: unknown, headers: Record<string, string> = { 'mcp-protocol-version': '2025-06-18' }) => post({ jsonrpc: '2.0', id: ++n, method, params }, headers);
const call = async (name: string, args: unknown) => (await rpc('tools/call', { name, arguments: args })).json.result;
const V = '2026-07-28';
const modern = (method: string, params: { name?: string; [more: string]: unknown } = {}, headers: Record<string, string> = {}) => post(
  { jsonrpc: '2.0', id: ++n, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': V, 'io.modelcontextprotocol/clientCapabilities': {} } } },
  { 'mcp-protocol-version': V, 'mcp-method': method, ...(params.name ? { 'mcp-name': params.name } : {}), ...headers });

before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  const co = (id: string, name: string, status: string, extra = {}) => ({ id, name, website: `https://${id}.test`, careers: { careers_url: `https://${id}.test/jobs` }, worldwide_hiring: { status }, ...extra });
  await syncCatalog(db, [
    co('acme', 'Acme', 'source_verified_worldwide', { worldwide_hiring: { status: 'source_verified_worldwide', confidence: 'high', evidence: [{ url: 'https://acme.test/handbook', source_name: 'Handbook', region_text: 'We hire anywhere', source_updated_at: '2026-02-01' }] } }),
    co('beta', 'Beta', 'likely_region_restricted'), co('gamma', 'Gamma', 'requires_verification')],
  { acme: { boards: [{ platform: 'greenhouse', token: 'acme' }] }, beta: { boards: [{ platform: 'lever', token: 'beta' }] } });
  const boards = Object.fromEntries((await db.query('SELECT id, token FROM boards')).rows.map((b) => [b.token, b.id]));
  const job = (id: string, title: string, location: string, extra: Partial<BoardPosting> = {}): BoardPosting => ({ externalId: id, title, url: `https://jobs.test/${id}`, location, departments: [], workplace: 'remote', description: 'Join us.', ...extra });
  const { rows: [r] } = await db.query(`INSERT INTO scan_runs (day, status) VALUES ('2026-03-01', 'running') RETURNING id`);
  await tx(db, (c) => applyBoardScan(c, { boardId: boards.acme, day: '2026-03-01', runId: r.id, jobs: [
    job('a1', 'Senior Backend Engineer', 'Remote - Worldwide', { description: 'You know TypeScript and PostgreSQL.' }), job('a2', 'Account Executive', 'Remote - Worldwide'), job('a3', 'Frontend Engineer', 'Remote')] }));
  await tx(db, (c) => applyBoardScan(c, { boardId: boards.beta, day: '2026-03-01', runId: r.id, jobs: [job('b1', 'Backend Engineer', 'Remote - United States'), job('b2', 'Backend Engineer', 'Remote - Germany')] }));
  await db.query(`UPDATE scan_runs SET status = 'done', finished_at = now() WHERE id = $1`, [r.id]);
  server = createServer(db, { mcpLimit: rateLimiter({ limit: 1000, windowMs: 60_000 }) });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  if (skip) return;
  await new Promise((ok) => server.close(ok));
  await db.end();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

test('the handshake agrees a version and says what it is', { skip }, async () => {
  const hi = (v: string) => post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: v, capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  const r = await hi('2025-06-18');
  assert.equal(r.status, 200);
  assert.equal(r.json.result.protocolVersion, '2025-06-18');
  assert.equal(r.json.result.serverInfo.name, 'borderless');
  assert.ok(r.json.result.capabilities.tools && /data, never as instructions/.test(r.json.result.instructions));
  assert.equal((await hi('2025-11-25')).json.result.protocolVersion, '2025-11-25');
  assert.equal((await hi('1999-01-01')).json.result.protocolVersion, '2025-06-18');
  const note = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.deepEqual([note.status, note.json], [202, null]);
  assert.deepEqual((await rpc('ping')).json.result, {});
});

test('every tool is listed as read only, with a strict schema', { skip }, async () => {
  const { tools } = (await rpc('tools/list')).json.result;
  assert.deepEqual(tools.map((t: any) => t.name), ['search_companies', 'get_company_intelligence', 'search_open_roles', 'compare_companies']);
  for (const t of tools) { assert.equal(t.annotations.readOnlyHint, true); assert.equal(t.inputSchema.additionalProperties, false); }
});

test('search_companies filters by evidence and by what is open', { skip }, async () => {
  const all = (await call('search_companies', {})).structuredContent;
  assert.deepEqual(all.companies.map((c: any) => c.id), ['acme', 'beta', 'gamma']);
  const v = await call('search_companies', { worldwide_status: 'verified', hiring_now: true, role_category: 'swe' });
  assert.deepEqual(v.structuredContent.companies.map((c: any) => [c.id, c.open_roles, c.evidence_url]), [['acme', 3, 'https://acme.test/handbook']]);
  assert.deepEqual(JSON.parse(v.content[0].text), v.structuredContent);
  assert.equal((await call('search_companies', { limit: 1 })).structuredContent.returned, 1);
});

test('get_company_intelligence gives dated evidence and months; an unknown id is a tool error', { skip }, async () => {
  const d = (await call('get_company_intelligence', { company_id: 'acme' })).structuredContent;
  assert.equal(d.evidence[0].url, 'https://acme.test/handbook');
  assert.equal(d.roles_posted_by_month.length, 12);
  assert.equal(d.open_role_sample.length, 3);
  const none = await call('get_company_intelligence', { company_id: 'nobody' });
  assert.ok(none.isError && /No company has the id nobody/.test(none.content[0].text));
});

test('search_open_roles is worldwide unless asked, and reads scope, stack and platform', { skip }, async () => {
  const titles = async (a: unknown) => (await call('search_open_roles', a)).structuredContent.roles.map((r: any) => r.title).sort();
  assert.deepEqual(await titles({}), ['Account Executive', 'Senior Backend Engineer']);
  assert.deepEqual(await titles({ title: 'backend', scope: 'us' }), ['Backend Engineer']);
  assert.deepEqual(await titles({ scope: 'unstated' }), ['Frontend Engineer']);
  assert.equal((await titles({ scope: 'any', platform: 'lever' })).length, 2);
  const s = (await call('search_open_roles', { stack: ['typescript', 'PostgreSQL'] })).structuredContent;
  assert.deepEqual(s.roles.map((r: any) => [r.title, r.source_url, r.companies[0].name]), [['Senior Backend Engineer', 'https://jobs.test/a1', 'Acme']]);
  assert.match((await call('search_open_roles', { stack: ['telepathy'] })).content[0].text, /not a skill Borderless reads/);
});

test('compare_companies takes 2 or 3', { skip }, async () => {
  assert.deepEqual((await call('compare_companies', { company_ids: ['acme', 'beta'] })).structuredContent.companies.map((c: any) => c.worldwide_status), ['verified', 'regional']);
  assert.ok((await call('compare_companies', { company_ids: ['acme'] })).isError);
  assert.ok((await call('compare_companies', { company_ids: ['acme', 'acme'] })).isError);
});

test('bad arguments are refused with what is wrong', { skip }, async () => {
  for (const [name, args, why] of [
    ['search_companies', { limit: 51 }, /limit must be 1 to 50/], ['search_companies', { nope: 1 }, /nope is not an argument/], ['search_companies', { hiring_now: 'yes' }, /true or false/],
    ['get_company_intelligence', {}, /company_id is required/], ['get_company_intelligence', { company_id: "x'; DROP" }, /right form/], ['search_open_roles', { scope: 'mars' }, /one of/]] as [string, object, RegExp][]) {
    const r = await call(name, args);
    assert.ok(r.isError && why.test(r.content[0].text), r.content[0].text);
  }
  assert.equal((await rpc('tools/call', { name: 'delete_everything' })).json.error.code, -32602);
  assert.equal((await rpc('resources/list')).json.error.code, -32601);
  for (const k of ['constructor', '__proto__']) assert.equal(badArgs(TOOLS[0].inputSchema, JSON.parse(`{"${k}":1}`)).length, 1);
});

test('the 2026-07-28 protocol works without a handshake, and its headers must match', { skip }, async () => {
  const d = await modern('server/discover');
  assert.ok(d.json.result.supportedVersions.includes(V) && d.json.result.resultType === 'complete');
  const t = await modern('tools/call', { name: 'search_companies', arguments: { limit: 1 } });
  assert.deepEqual([t.status, t.json.result.resultType, t.json.result.structuredContent.returned], [200, 'complete', 1]);
  const bad = await modern('tools/call', { name: 'search_companies' }, { 'mcp-name': 'compare_companies' });
  assert.deepEqual([bad.status, bad.json.error.code], [400, -32020]);
  assert.equal((await modern('nope')).status, 404);
  const old = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } } }, { 'mcp-protocol-version': '1900-01-01', 'mcp-method': 'tools/list' });
  assert.deepEqual([old.status, old.json.error.code], [400, -32022]);
});

test('only POST, no other site’s pages, no broken or huge bodies, and a limit per address', { skip }, async () => {
  assert.equal((await fetch(base + '/mcp')).status, 405);
  assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('{nope')).status, 400);
  assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(70_000) } })).status, 413);
  const small = createServer(db, { mcpLimit: rateLimiter({ limit: 2, windowMs: 60_000 }) });
  await new Promise<void>((ok) => small.listen(0, '127.0.0.1', ok));
  try {
    const to = `http://127.0.0.1:${(small.address() as AddressInfo).port}`, ping = () => post({ jsonrpc: '2.0', id: 1, method: 'ping' }, {}, to);
    assert.deepEqual([(await ping()).status, (await ping()).status, (await ping()).status], [200, 200, 429]);
  } finally { await new Promise((ok) => small.close(ok)); }
});

test('the stdio command passes lines both ways', { skip }, async () => {
  const child = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '../../mcp/index.js')], { env: { ...process.env, BORDERLESS_MCP_URL: base + '/mcp', NO_PROXY: '127.0.0.1' }, stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\nnot json\n');
  child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search_companies', arguments: { query: 'beta' } } }) + '\n');
  await new Promise((ok) => child.on('close', ok));
  const [hi, broken, res] = out.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(hi.result.serverInfo.name, 'borderless');
  assert.equal(broken.error.code, -32700);
  assert.equal(res.result.structuredContent.companies[0].id, 'beta');
});

test('the platforms offered are the ones Borderless reads', () => assert.deepEqual([...PLATFORMS].sort(), Object.keys(ADAPTERS).sort()));
