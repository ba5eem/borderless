// The command for AI apps that start MCP servers themselves (mcp/index.js), against a server that does not behave (#581).
// What it does with one that does is in mcp-server.test.ts and ai-keys.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { until } from './make.ts';

interface Rpc { id?: number | null; method?: string; result?: unknown; error?: { code: number; message: string } }
const COMMAND = fileURLToPath(new URL('../../mcp/index.js', import.meta.url));
const start = (url: string) => {
  const child = spawn(process.execPath, [COMMAND], { env: { ...process.env, BORDERLESS_MCP_URL: url, NO_PROXY: '127.0.0.1' }, stdio: ['pipe', 'pipe', 'pipe'] });
  const got = { out: '', err: '' };
  child.stdout.on('data', (d) => { got.out += d; });
  child.stderr.on('data', (d) => { got.err += d; });
  const ended = new Promise<number | null>((ok) => child.on('close', ok));
  return { child, got, ended, answers: () => got.out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Rpc) };
};
/** A server that answers each request with `answer`, and the command on it. */
async function against(answer: (msg: Rpc, res: http.ServerResponse, headers: http.IncomingHttpHeaders) => void, work: (c: ReturnType<typeof start>) => Promise<void>) {
  const server = http.createServer((req, res) => { let body = ''; req.on('data', (d) => { body += d; }).on('end', () => answer(JSON.parse(body) as Rpc, res, req.headers)); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const c = start(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  try { await work(c); } finally { c.child.kill(); server.closeAllConnections(); server.close(); }
}
const fine = (msg: Rpc, res: http.ServerResponse) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }));
const line = (msg: object) => JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n';

test('the command gives up on an answer without end, says so, and goes on', async () => {
  const cut: number[] = [];
  await against((msg, res) => {
    if (msg.id === 4) { fine(msg, res); return; }
    // 1: JSON that never ends. 2: a stream with no line end. 3: a stream of lines with no event end.
    res.writeHead(200, { 'content-type': msg.id === 1 ? 'application/json' : 'text/event-stream' });
    res.on('close', () => cut.push(Number(msg.id)));
    const more = () => { while (!res.destroyed && res.write(msg.id === 3 ? `data: ${'x'.repeat(65_000)}\n` : 'x'.repeat(65_000))); };
    res.on('drain', more); more();
  }, async (c) => {
    c.child.stdin.end([1, 2, 3, 4].map((id) => line({ id, method: 'tools/list' })).join(''));
    assert.equal(await c.ended, 0);
    const [a, b, d, last] = c.answers();
    for (const x of [a, b, d]) assert.match(x?.error?.message ?? '', /larger than 8 MB/);
    assert.deepEqual([a?.id, b?.id, d?.id, last], [1, 2, 3, { jsonrpc: '2.0', id: 4, result: {} }]);
    await until(() => cut.length === 3, 'the downloads are ended');
  });
});

test('the command sends any method and version as a header can hold them, and a strange one stops nothing', async () => {
  const seen: unknown[] = [], V = 'io.modelcontextprotocol/protocolVersion';
  await against((msg, res, h) => { seen.push([h['mcp-method'], h['mcp-protocol-version']]); fine(msg, res); }, async (c) => {
    c.child.stdin.end(line({ id: 1, method: 'outils/é', params: { _meta: { [V]: '2026\n-07' } } }) + line({ id: 2, method: 'ping', params: { _meta: { [V]: { toString: 1 } } } }) + line({ id: 3, method: 'ping', params: { _meta: { [V]: '2026-07-28' } } }));
    assert.equal(await c.ended, 0);
    const b64 = (s: string) => `=?base64?${Buffer.from(s).toString('base64')}?=`;
    assert.deepEqual(seen, [[b64('outils/é'), b64('2026\n-07')], ['ping', '2026-07-28']]);
    assert.deepEqual(c.answers().map((a) => [a.id, a.error?.code]), [[1, undefined], [2, -32000], [3, undefined]]);
  });
});

test('the command reads no further ahead than it can answer', async () => {
  let go: (() => void) | undefined, held = true;
  await against((msg, res) => { if (held) go = () => fine(msg, res); else fine(msg, res); }, async (c) => {
    const n = 800;
    for (let id = 1; id <= n; id++) c.child.stdin.write(line({ id, method: 'ping', params: { pad: 'x'.repeat(5000) } }));
    await until(() => go, 'the first request');
    await new Promise((ok) => setTimeout(ok, 500)); // time to read it all, were nothing holding it back
    assert.ok(c.child.stdin.writableLength > 2_000_000, `most of the 4 MB still waits on the app's side, not ${c.child.stdin.writableLength}`);
    held = false; go?.();
    c.child.stdin.end();
    assert.equal(await c.ended, 0);
    assert.deepEqual(c.answers().map((a) => a.id), Array.from({ length: n }, (_, i) => i + 1), 'all of them, in order');
  });
});

test('the command takes an https address, or one on this computer', async () => {
  for (const url of ['http://borderless.example/mcp', 'http://localhost.example/mcp', 'ftp://x.example', 'borderless', 'file:///etc/passwd']) {
    const c = start(url);
    c.child.stdin.end();
    assert.equal(await c.ended, 1, url);
    assert.match(c.got.err, /must be an https address/);
  }
  for (const url of ['https://borderless.example/mcp', 'http://localhost:3000/mcp', 'http://[::1]:3000/mcp']) { const c = start(url); c.child.stdin.end(); assert.deepEqual([await c.ended, c.got.err], [0, ''], url); }
});
