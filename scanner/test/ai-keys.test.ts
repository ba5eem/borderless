// Your key and your money (#355, #358, #376, #378, #381): what a browser that refuses storage or encryption
// does, what an error may show, what starts a paid run, and who may open the research lock.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { redact } from '../../web/redact.ts';
import { tab, newId, shortHash } from '../../web/browser-safe.ts';
import { describeError, makeClient } from '../../web/claude.ts';
import { estimate, priceKnown, HAIKU, SONNET } from '../../web/llm/price.ts';
import { setActive } from '../../web/llm/providers.ts';
import { costText, mayAutoRun, shortlistPlan } from '../../web/run.ts';
import { holdLock, releaseLock } from '../../web/research/research.ts';
import { DEFAULT_PROFILE } from '../../web/filters.ts';

const memStorage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); } } as unknown as Storage; };
const setGlobal = (name: string, d: PropertyDescriptor) => Object.defineProperty(globalThis, name, { configurable: true, ...d });
/** As a browser with site data blocked: touching the storage at all throws. */
const block = (name: string) => setGlobal(name, { get() { throw new DOMException('denied', 'SecurityError'); } });
afterEach(() => { setActive(null); for (const n of ['sessionStorage', 'localStorage']) setGlobal(n, { value: memStorage(), writable: true }); });

const hex = '0123456789abcdef'.repeat(4);
test('every service’s keys are cut out of a text, and ordinary words are not (#378)', () => {
  for (const key of ['sk-ant-api03-Ab_9-x', `sk-proj-${hex}`, `sk-svcacct-${hex}`, `sk-${hex.slice(0, 48)}`, `sk-or-v1-${hex}`, `AIzaSy${hex.slice(0, 33)}`, `AQ.Ab8${hex}`, 'sk-proj-********wxyz']) {
    const s = redact(`Incorrect API key provided: ${key}. Look it up.`);
    assert.equal(s, `Incorrect API key provided: [key]${s.endsWith('] Look it up.') ? '' : '.'} Look it up.`, key);
  }
  for (const s of ['Ask sk-internationalization-teams', 'A desk-proj-management-board role', 'The bearer of good news', 'Pick Bearer token and save it', 'task-or-vacation-planning']) assert.equal(redact(s), s);
  assert.equal(redact('Authorization: Bearer abc.def'), 'Authorization: Bearer [redacted]');
  assert.equal(redact('x tok_whatever y', ['tok_whatever']), 'x [redacted] y');
});

test('an error never shows the key in use, whatever it looks like (#378)', async () => {
  await makeClient('odd_key_without_a_known_shape');
  assert.equal((await describeError(new Error('bad odd_key_without_a_known_shape!'))).text, 'bad [redacted]!');
  assert.equal((await describeError(new Error(`bad sk-or-v1-${hex}`))).text, 'bad [key]');
});

test('an estimate uses the price of the model it names (#390)', () => {
  assert.equal(estimate(SONNET, 4_000_000, 0), 2);
  setActive({ provider: 'openai', fast: 'gpt-6-luna', strong: 'gpt-6.3-astra' });
  assert.equal(estimate(SONNET, 4_000_000, 1_000_000), 48, 'a Claude size stands for the model chosen');
  assert.equal(estimate('gpt-6-luna', 4_000_000, 1_000_000), 0.6);
  setActive({ provider: 'gemini' });
  assert.equal(estimate('gemini-4-carbon', 4_000_000, 0), 4);
  setActive({ provider: 'ollama', fast: 'llama', strong: 'llama' });
  assert.equal(estimate('llama', 4_000_000, 1_000_000), 0);
});

test('a price nobody knows is said, always asks, and is not $0; a model at home is free (#376)', () => {
  const list: any = [{ id: 1, hash: 'a', title: 'T' }];
  const plan = () => ({ ...shortlistPlan({ list, profile: DEFAULT_PROFILE, profHash: 'h', labels: new Map(), fits: new Map() }) });
  setActive({ provider: 'openai', fast: 'gpt-6-luna', strong: 'mystery' });
  assert.deepEqual([priceKnown(HAIKU), priceKnown(SONNET)], [true, false]);
  assert.deepEqual(plan().unpriced, ['mystery']);
  assert.match(costText(plan()), /cost not known.*mystery/);
  setActive({ provider: 'ollama', fast: 'llama', strong: 'llama' });
  assert.equal(costText(plan()), 'about $0.00');
  assert.equal(mayAutoRun({}, { needsConfirm: false }), false, 'nothing starts by itself unless you turned it on');
  assert.equal(mayAutoRun({ autoRun: true }, { needsConfirm: false }), true);
  assert.equal(mayAutoRun({ autoRun: true }, { needsConfirm: true }), false);
});

test('a browser that blocks storage keeps things in memory and never throws (#355)', () => {
  assert.equal(tab.set('a', '1'), true);
  block('sessionStorage');
  assert.equal(tab.get('a'), null);
  assert.equal(tab.set('a', '2'), false);
  assert.deepEqual([tab.get('a'), tab.lasts('a')], ['2', false]);
  tab.del('a');
  assert.equal(tab.get('a'), null);
});

test('a page without WebCrypto still has ids and hashes (#355)', async () => {
  const real = globalThis.crypto;
  try {
    setGlobal('crypto', { value: { getRandomValues: real.getRandomValues.bind(real) } });
    assert.match(newId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.match(await shortHash('a'), /^[0-9a-f]{16}$/);
    assert.notEqual(await shortHash('a'), await shortHash('b'));
  } finally { setGlobal('crypto', { value: real, writable: true }); }
});

test('a run without the lock does not open another tab’s (#381)', () => {
  const t = Date.now(), first = holdLock(t);
  assert.ok(first);
  const second = holdLock(t + 1000);
  assert.equal(second, null);
  releaseLock(second);
  assert.equal(holdLock(t + 2000), null, 'still held by the first');
  // The first ran past the lock's life and another took over: the first leaves that one alone.
  const third = holdLock(t + 16 * 60_000);
  releaseLock(first);
  assert.equal(holdLock(t + 17 * 60_000), null);
  releaseLock(third);
  assert.ok(holdLock(t + 18 * 60_000));
  block('localStorage');
  releaseLock(holdLock()); // no throw
});

test('the stdio command reads an answer sent as an event stream (#358)', async () => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const { id } = JSON.parse(body), result = JSON.stringify({ jsonrpc: '2.0', id, result: { said: 'héllo' } });
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
      if (id === 2) { res.end(`data: ${result}`); return; } // no blank line at the end
      if (id === 3) { res.end(`data: ping\n\ndata: null\n\ndata: ${result}\n\ndata: [DONE]`); return; } // events that are no message (#562)
      res.write(': hi\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\nid: 7\r');
      // In two halves, over two data lines, and the stream stays open afterwards.
      const at = result.indexOf(',') + 1;
      setTimeout(() => res.write(`\ndata: ${result.slice(0, at)}\r\nda`), 20);
      setTimeout(() => res.write(`ta: ${result.slice(at)}\r\n\r\n`), 40);
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  try {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../../mcp/index.js', import.meta.url))], { env: { ...process.env, BORDERLESS_MCP_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, NO_PROXY: '127.0.0.1' }, stdio: ['pipe', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stdin.end([1, 2, 3].map((id) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list' })).join('\n') + '\n');
    await new Promise((ok) => child.on('close', ok));
    assert.deepEqual(out.trim().split('\n').map((l) => JSON.parse(l)), [{ jsonrpc: '2.0', method: 'notifications/progress' }, { jsonrpc: '2.0', id: 1, result: { said: 'héllo' } }, { jsonrpc: '2.0', id: 2, result: { said: 'héllo' } }, { jsonrpc: '2.0', id: 3, result: { said: 'héllo' } }]);
  } finally { server.closeAllConnections(); server.close(); }
});
