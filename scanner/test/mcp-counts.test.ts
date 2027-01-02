// What the MCP server counts (#597): totals under fixed names and nothing else, never at the cost of an answer.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { createServer } from '../src/server.ts';
import { createAdmin } from '../src/admin.ts';
import { rateLimiter } from '../src/auth.ts';
import { TOOLS } from '../src/mcp-server.ts';
import { COUNTED, KEEP_COUNT_DAYS, OUTCOMES, STEPS, fromSteps, mcpCounts, mcpOverview, type McpCounts } from '../src/mcp-counts.ts';
import { prune } from '../src/retention.ts';
import { loadUrl } from '../load/seed.ts';
import { pool } from './make.ts';
import type { Pool } from '../src/types.ts';

const url = process.env.DATABASE_URL, skip = url ? false : 'DATABASE_URL not set', dbName = `borderless_mcpcounts_${process.pid}`;
let admin: pg.Client, db: Pool;
before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  await syncCatalog(db, [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: {} }], {});
  await db.query(`INSERT INTO scan_runs (day, status, finished_at) VALUES ('2026-12-01', 'done', now())`);
});
after(async () => {
  if (skip) return;
  await db.end();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
});

const SECRET = 'my-private-question', APP = 'SecretAppName/9.9';
async function served(at: Pool, counts: McpCounts, limit: number, use: (call: (name: string, args: unknown) => Promise<Response>) => Promise<void>) {
  const server = createServer(at, { counts, mcpLimit: rateLimiter({ limit, windowMs: 60_000 }) });
  await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
  const to = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  try {
    await use((name, args) => fetch(to, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': APP, 'x-forwarded-for': '203.0.113.77', 'mcp-session-id': SECRET }, body: JSON.stringify({ jsonrpc: '2.0', id: SECRET, method: 'tools/call', params: { name, arguments: args } }) }));
  } finally { await new Promise((ok) => { server.close(ok); }); }
}

test('every ending is counted under fixed names, and nothing of the question or the caller is stored', { skip }, async () => {
  const counts = mcpCounts(db);
  await served(db, counts, 7, async (call) => {
    await call('search_companies', { query: SECRET });
    await call('search_companies', { query: 7 });
    await call('search_companies', { [SECRET]: 1 });
    await call('get_company_intelligence', { company_id: SECRET });
    await call(SECRET, {});
    await call(`${SECRET}2`, {});
    await call('constructor', {});
    assert.equal((await call('search_companies', {})).status, 429);
  });
  await counts.flush();
  const { rows } = await db.query('SELECT * FROM mcp_counts ORDER BY tool, outcome');
  assert.deepEqual(rows.map((r) => [r.tool, r.outcome, Number(r.n)]), [['door', 'limited', 1], ['get_company_intelligence', 'refused', 1], ['search_companies', 'arguments', 2], ['search_companies', 'ok', 1], ['unknown', 'arguments', 3]]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['bytes', 'hour', 'ms', 'n', 'outcome', 'tool'], 'no other column');
  const all = JSON.stringify(rows);
  for (const x of [SECRET, 'SecretApp', '203.0.113', '127.0.0.1']) assert.ok(!all.includes(x), x);
  assert.ok(rows.every((r) => r.hour.getTime() % 3_600_000 === 0 && COUNTED.includes(r.tool) && OUTCOMES.includes(r.outcome)));
  assert.deepEqual(COUNTED.slice(0, TOOLS.length), TOOLS.map((t) => t.name), 'a new tool must be on the list too');
  assert.ok(Number(rows.find((r) => r.outcome === 'ok').bytes) > 10);
});

test('counts add up over writes and over two servers, and the owner sees them', { skip }, async () => {
  await db.query('DELETE FROM mcp_counts');
  const a = mcpCounts(db), b = mcpCounts(db);
  for (let i = 0; i < 10; i++) a.count('search_companies', 'ok', 8, 1000);
  await a.flush();
  a.count('search_companies', 'ok', 20_000, 3000); b.count('search_companies', 'failed', 90); b.count('door', 'limited');
  await Promise.all([a.flush(), b.flush(), a.flush()]);
  await a.flush(); // nothing more to write
  const { mcp } = await createAdmin(db).overview(), [tool, door] = mcp.day;
  assert.deepEqual([tool!.tool, tool!.calls, tool!.outcomes, tool!.meanBytes], ['search_companies', 12, { ok: 11, failed: 1 }, 1182]);
  assert.ok(tool!.medianMs! > 5 && tool!.medianMs! <= 10 && tool!.p95Ms === 10_000 && tool!.over, JSON.stringify(tool));
  assert.deepEqual([door!.outcomes, door!.medianMs, door!.p95Ms], [{ limited: 1 }, null, null]);
  assert.deepEqual(mcp.month, mcp.day);
});

test('a database that fails or never answers the counting costs no answer and no time', { skip }, async () => {
  for (const [how, query] of [['fails', async () => { throw new Error('down'); }], ['never answers', () => new Promise<never>(() => {})]] as const) {
    const said: string[] = [], counts = mcpCounts(pool(query), { everyMs: 1, log: (l) => said.push(l) });
    await served(db, counts, 100, async (call) => {
      const from = performance.now();
      for (let i = 0; i < 20; i++) { const r = await call('search_companies', {}); assert.equal(r.status, 200); assert.equal((await r.json()).result.isError, false); await new Promise((ok) => { setTimeout(ok, 2); }); }
      assert.ok(performance.now() - from < 5000, how);
    });
    if (how === 'fails') assert.match(said[0]!, /not written.*down/);
  }
});

test('what could not be written is kept for the next try, for a day and no longer', async () => {
  let down = true, now = Date.parse('2026-12-01T10:30:00Z');
  const written: { hour: number; n: number }[][] = [];
  const c = mcpCounts(pool(async (_sql, [batch]) => { if (down) throw new Error('down'); written.push(JSON.parse(batch)); return { rows: [] }; }), { now: () => now, log: () => {}, everyMs: 1e6 });
  c.count('search_companies', 'ok', 5); await c.flush(); c.count('search_companies', 'ok', 5); await c.flush();
  now += 3_600_000; c.count('search_companies', 'ok', 5);
  down = false; await c.flush(); await c.flush();
  assert.deepEqual(written.map((w) => w.map((t) => t.n)), [[2, 1]]);
  down = true; c.count('door', 'busy'); now += 25 * 3_600_000; await c.flush();
  down = false; await c.flush();
  assert.equal(written.length, 1);
});

test('percentiles are read off the steps', () => {
  const ms = (...at: [number, number][]) => { const a = new Array<number>(STEPS.length + 1).fill(0); for (const [i, n] of at) a[i] = n; return a; };
  assert.equal(fromSteps(ms(), 0.5), null);
  assert.equal(fromSteps(ms([4, 100]), 0.5), 75, 'half way between 50 and 100');
  assert.equal(fromSteps(ms([0, 90], [8, 10]), 0.95), 1750);
  assert.equal(fromSteps(ms([11, 3]), 0.5), 10_000, 'above the last step: at least that');
});

test('degraded only when the last three hours with enough calls all miss the same target', { skip }, async () => {
  const now = new Date('2026-12-10T12:30:00Z');
  const hours = async (...list: [hoursAgo: number, outcome: string, n: number, step: number][]) => {
    await db.query('DELETE FROM mcp_counts');
    for (const [h, outcome, n, step] of list) await db.query('INSERT INTO mcp_counts VALUES ($1, $2, $3, $4, 0, $5)', [new Date(Date.parse('2026-12-10T12:00:00Z') - h * 3_600_000), outcome === 'limited' ? 'door' : 'search_open_roles', outcome, n, STEPS.concat(0).map((_, i) => (i === step ? n : 0))]);
    return (await mcpOverview(db, now)).degraded;
  };
  const fine: [number, string, number, number][] = [[1, 'ok', 100, 2], [2, 'ok', 100, 2], [3, 'ok', 100, 2]];
  assert.deepEqual(await hours(...fine), []);
  assert.deepEqual(await hours([1, 'ok', 100, 8], [2, 'ok', 100, 8], [3, 'ok', 100, 2]), [], 'two hours are not three');
  assert.match((await hours([1, 'ok', 100, 8], [2, 'ok', 5, 2], [4, 'ok', 100, 8], [9, 'ok', 100, 8])).join(), /longer than 1 second/);
  assert.match((await hours(...fine, [1, 'failed', 3, 2], [2, 'failed', 3, 2], [3, 'failed', 3, 2])).join(), /^more than 1% of the calls failed$/);
  assert.match((await hours(...fine, [1, 'busy', 9, 0], [2, 'busy', 9, 0], [3, 'busy', 9, 0])).join(), /told “busy”/);
  assert.deepEqual(await hours(...fine, [1, 'limited', 900, 0], [2, 'limited', 900, 0], [3, 'limited', 900, 0]), [], 'one address over its own limit');
  assert.deepEqual(await hours([1, 'failed', 5, 2], [2, 'failed', 5, 2], [3, 'failed', 5, 2]), [], 'too few calls to say');
});

test('hours older than the limit are deleted, also when nothing else is', { skip }, async () => {
  await db.query('DELETE FROM mcp_counts');
  for (const d of [1, KEEP_COUNT_DAYS - 1, KEEP_COUNT_DAYS + 2]) await db.query(`INSERT INTO mcp_counts VALUES ('2026-12-10'::date - $1::int, 'door', 'busy', 1, 0, '{}')`, [d]);
  await prune(db, { runId: 1, stats: { day: '2026-12-10', boards: 10, board_errors: 9 }, rawDays: 0, pageTextDays: 0 });
  assert.equal(Number((await db.query('SELECT count(*) AS n FROM mcp_counts')).rows[0].n), 2);
});

test('the load test takes a database on this computer only', () => {
  assert.match(loadUrl('postgres://u:p@localhost:5432/live'), /\/borderless_load$/);
  for (const bad of ['postgres://u:p@db.example.com/live', 'postgres://localhost/live?host=db.example.com']) assert.throws(() => loadUrl(bad), /this computer only/);
});
