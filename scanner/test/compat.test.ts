// Offline compatibility checks for every preset (issue #163): each provider's recorded tools/list
// (docs/proposals/mcp/tools/) is served over JSON and over server-sent events, paged, behind an
// auth challenge, renamed, slow and unreachable, and read by discover() and validate().
// No network: DNS and HTTPS are replaced in memory. No Claude request, nothing billed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { discover, McpError, type DiscoverOptions } from '../src/mcp.ts';
import { validate, type CompatOutcome } from '../src/compat.ts';
import { PRESETS } from '../src/providers.ts';

const fixture = (id: string) => JSON.parse(fs.readFileSync(new URL(`../../docs/proposals/mcp/tools/${id}.tools-list.json`, import.meta.url), 'utf8')).result.tools;
const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];

/** A fake MCP server: tools served in pages of `page`, as JSON or SSE, optionally behind a 401. */
function server(id: string, { sse = false, page = 1000, auth = false, rename = null, name = PRESETS.find((p) => p.id === id)!.compat.server, hang = false }: { sse?: boolean; page?: number; auth?: boolean; rename?: Record<string, string> | null; name?: string; hang?: boolean } = {}) {
  let tools = fixture(id);
  if (rename) tools = tools.map((t: any) => (rename[t.name] ? { ...t, name: rename[t.name] } : t));
  const reply = (msg: any): { status?: number; headers?: Record<string, string>; body?: unknown } => {
    if (auth) return { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="https://x.test/.well-known/oauth-protected-resource"' } };
    if (msg.method === 'initialize') return { body: { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name, version: '1' } } } };
    if (msg.method === 'notifications/initialized') return { status: 202 };
    const from = Number(msg.params?.cursor ?? 0);
    const next = from + page < tools.length ? String(from + page) : undefined;
    return { body: { jsonrpc: '2.0', id: msg.id, result: { tools: tools.slice(from, from + page), ...(next ? { nextCursor: next } : {}) } } };
  };
  const request = (opts: any, cb: any) => {
    const req = Object.assign(new EventEmitter(), { destroy: () => {}, end: (_: string): unknown => null });
    let open: NodeJS.Timeout | undefined = null!;
    req.destroy = () => { clearTimeout(open); };
    opts.signal?.addEventListener('abort', () => { clearTimeout(open); req.emit('error', opts.signal.reason); });
    req.end = (raw: string) => setImmediate(() => {
      if (hang) { open = setTimeout(() => {}, 5000); return; }
      const r = reply(JSON.parse(raw));
      const res = Object.assign(new PassThrough(), { statusCode: 0, headers: {} });
      res.statusCode = r.status ?? 200;
      res.headers = { 'content-type': sse ? 'text/event-stream' : 'application/json', ...(r.headers ?? {}) };
      cb(res);
      if (r.body) {
        const text = sse ? `event: message\ndata: ${JSON.stringify(r.body)}\n\n` : JSON.stringify(r.body);
        // Split mid-message, as a network would.
        res.write(text.slice(0, 50)); res.write(text.slice(50));
      }
      res.end();
    });
    return req;
  };
  return (o = {}) => discover(`https://${id}.example.test/mcp`, { lookup: publicDns, request, timeoutMs: 300, ...o } as unknown as DiscoverOptions);
}

const check = (id: string, outcome: CompatOutcome, o = {}) => validate({ preset: id, authKind: 'none', allowedTools: [], ...o }, outcome);

for (const p of PRESETS) {
  test(`${p.name}: the recorded tool list passes every check, as JSON and as server-sent events, in one page or many`, async () => {
    for (const sse of [false, true]) {
      for (const page of [1000, 7]) {
        const result = await server(p.id, { sse, page })();
        assert.equal(result.status, 'ok');
        assert.equal(result.transport, sse ? 'sse' : 'json');
        assert.equal(result.tools.length, Math.min(fixture(p.id).length, page === 7 ? 35 : 1000), 'tools/list is followed up to 5 pages');
        if (page === 1000) {
          const v = check(p.id, { result });
          assert.equal(v.status, 'verified', `${p.id} ${sse ? 'sse' : 'json'}: ${v.summary}`);
          for (const n of p.tools) assert.ok(result.tools.some((t) => t.name === n), `${n} is in the recorded list`);
          // Transport differing from what was reviewed is noted, never a failure.
          assert.equal(v.checks.find((c) => c.key === 'transport')!.state, (p.compat.transport === 'sse') === sse ? 'ok' : 'warn');
        }
      }
    }
  });
}

test('required arguments are read from each tool and flagged when a search could not fill them', async () => {
  const r = await server('jobicy')();
  assert.deepEqual(r.tools.find((t) => t.name === 'get_job')!.required, ['id']);
  const v = validate({ preset: null, authKind: 'none', allowedTools: ['search_jobs'] }, { result: { ...r, tools: r.tools.map((t) => (t.name === 'search_jobs' ? { ...t, required: ['company_slug'] } : t)) } });
  assert.equal(v.checks.find((c) => c.key === 'arguments')!.state, 'warn');
  assert.match(v.checks.find((c) => c.key === 'arguments')!.note, /search_jobs\.company_slug/);
});

test('a renamed or removed approved tool is a change to review, not a pass', async () => {
  const result = await server('himalayas', { rename: { search_jobs: 'search_jobs_v2' } })();
  const v = check('himalayas', { result });
  assert.equal(v.status, 'changed');
  assert.deepEqual(v.missing, ['search_jobs']);
  // A selection the user made is what is checked, when there is one.
  assert.equal(check('himalayas', { result }, { allowedTools: ['get_job_details'] }).status, 'verified');
  // Another identity than the one reviewed is a change too.
  assert.equal(check('jobicy', { result: await server('jobicy', { name: 'Someone Else' })() }).status, 'changed');
});

test('an auth challenge: a preset that was open now needs review; a custom bearer server is expected', async () => {
  const result = await server('workable', { auth: true })();
  assert.equal(result.status, 'auth_required');
  assert.equal(result.challenge, 'oauth', 'only the scheme is kept, never the challenge text');
  assert.equal(check('workable', { result }).status, 'needs_token');
  assert.match(check('workable', { result }).summary, /last good setup stays/);
  const custom = validate({ preset: null, authKind: 'bearer', allowedTools: [] }, { result });
  assert.equal(custom.status, 'needs_token');
  assert.match(custom.summary, /name its read-only tools/);
});

test('timeouts and DNS failures stay unverified; a broken reply is a failure', async () => {
  const slow = await server('jobradar', { hang: true })().catch((e) => e);
  assert.ok(slow instanceof McpError);
  assert.equal(slow.kind, 'unreachable');
  assert.equal(check('jobradar', { error: slow }).status, 'unverified');
  const dns = await server('jobradar')({ lookup: async () => { throw new Error('ENOTFOUND'); } }).catch((e) => e);
  assert.equal(dns.kind, 'unreachable');
  assert.equal(check('jobradar', { error: dns }).status, 'unverified');
  assert.match(check('jobradar', { error: dns }).summary, /not the provider/);
  const broken = check('jobradar', { error: new McpError('tools/list: the reply has no tools list') });
  assert.equal(broken.status, 'failed');
});

test('custom servers: terms are the owner’s to check; a clean server verifies', async () => {
  const result = await server('devglobaljobs')();
  const v = validate({ preset: null, authKind: 'none', allowedTools: ['search_jobs', 'get_job'] }, { result });
  assert.equal(v.status, 'verified');
  assert.equal(v.checks.find((c) => c.key === 'terms')!.state, 'warn');
});
