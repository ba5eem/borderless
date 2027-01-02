// The AI layer's start (#376, #355) and ✦ Ask (#358), on just enough of a page to press its buttons.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { data, settled } from './fake-idb.ts';
import { page, seen, storage } from './fake-dom.ts';
import { idle, part, until } from './make.ts';
import type { Settings } from '../../web/types.ts';

const kv = () => data.get('kv') ?? new Map();
beforeEach(async () => {
  await settled();
  for (const [n, m] of data) for (const k of m.keys()) if (n !== 'kv' || k !== 'dbGeneration') m.delete(k);
  globalThis.sessionStorage = storage();
});
page();

/** Starts the AI layer with one new role and a key. asked: requests to Claude. */
async function startAI(settings: Settings) {
  const asked: string[] = [], real = globalThis.fetch;
  const role = { id: 1, title: 'Backend Engineer', location: 'Remote', workplace: 'remote', firstSeen: '2026-12-10', hash: 'h1', board: 0 };
  const answers: Record<string, unknown> = { '/api/open': { fields: Object.keys(role), rows: [Object.values(role)], boards: [['acme']] }, '/api/labels': { fields: [], rows: [] }, '/api/careers-pages': { pages: [] }, '/api/postings?ids=1': { postings: [{ id: 1, description: 'x' }] } };
  globalThis.fetch = (async (u) => {
    const url = String((u as Request).url ?? u);
    if (url in answers) return new Response(JSON.stringify(answers[url]), { headers: { 'content-type': 'application/json' } });
    asked.push(url);
    return new Response('{"type":"error","error":{"type":"authentication_error","message":"no"}}', { status: 401, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const store = await import('../../web/store.ts');
  await store.put('kv', 'settings', settings);
  const { createAI } = await import('../../web/ai-ui.ts');
  const ai = createAI({ companyName: (id) => id, selectCompany: () => {}, onChange: () => {}, tracker: part({}) });
  await ai.init(part({}), () => {});
  return { ai, asked, bar: seen(ai.bar), settle: async () => { await until(() => ai.data.status !== 'running', 'the end of the run'); globalThis.fetch = real; } };
}

test('opening the page starts no paid run until you press Run or have turned that on (#376)', async () => {
  const a = await startAI({ keyMode: 'device', apiKey: 'sk-ant-test-0000' });
  await idle(); // a run would have asked something by now
  assert.equal(a.ai.data.status, 'ready');
  assert.match(a.bar.textContent, /1 new roles to check.*about <?\$0/);
  assert.deepEqual(a.asked, []);
  a.bar.button('Not now').click();
  a.bar.button('Run…').click();
  await idle();
  assert.deepEqual(a.asked, [], 'the cost is shown first here too');
  a.bar.button('Run').click();
  await until(() => a.asked.length > 0, 'the run asks');
  await a.settle();
  const b = await startAI({ ...kv().get('settings'), autoRun: true });
  await until(() => b.asked.length > 0, 'the run starts by itself');
  await b.settle();
});

test('a slow answer does not go over a newer one: roles loaded twice, and two preferences in a row (#536)', async () => {
  const a = await startAI({ keyMode: 'device' });
  const real = globalThis.fetch, waiting: ((title: string) => void)[] = [];
  const role = (title: string) => ({ id: 1, title, location: 'Remote', workplace: 'remote', firstSeen: '2026-12-10', hash: title, board: 0 });
  globalThis.fetch = ((u: any) => {
    const url = String(u?.url ?? u), json = (x: unknown) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } });
    if (url !== '/api/open') return Promise.resolve(json(url === '/api/labels' ? { fields: [], rows: [] } : { pages: [] }));
    return new Promise((ok) => waiting.push((t) => ok(json({ fields: Object.keys(role(t)), rows: [Object.values(role(t))], boards: [['acme']] }))));
  }) as typeof fetch;
  try {
    const old = a.ai.refresh(), now = a.ai.refresh();
    waiting[1]('New Engineer'); await now;
    waiting[0]('Old Engineer'); await old;
    assert.equal(a.ai.data.open![0].title, 'New Engineer');
    assert.equal(a.ai.data.status, 'nokey');
    // A preference changed while the roles load: both are in the plan, whichever ends last.
    const third = a.ai.refresh(), off = a.ai.updateProfile({ exclude: ['engineer'] }), on = a.ai.updateProfile({ exclude: [] });
    waiting[2]('Third Engineer');
    await Promise.all([third, off, on]);
    assert.deepEqual([a.ai.data.candidates.map((p) => p.title), a.ai.data.status, a.ai.profile.exclude], [['Third Engineer'], 'nokey', []]);
    assert.match(a.bar.textContent, /1 roles match/);
  } finally { globalThis.fetch = real; }
});

test('a key that cannot be encrypted is kept for the tab, never on the device (#355)', async () => {
  const real = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: { getRandomValues: real.getRandomValues.bind(real) } });
  try {
    const { ai, settle } = await startAI({ keyMode: 'device', apiKey: 'sk-ant-left-in-plain-text' });
    await settle();
    assert.equal(ai.hasKey(), true);
    const s = kv().get('settings');
    assert.deepEqual([s.apiKey, s.apiKeySealed, s.keyMode], [undefined, undefined, 'session']);
    assert.equal(sessionStorage.getItem('borderless.apiKey'), 'sk-ant-left-in-plain-text');
    await ai.openSettings();
    assert.match(seen(document.querySelector('[aria-label="AI settings"]')).textContent, /not on HTTPS.*never saves a key in plain text/);
    const again = await startAI(s);
    await again.settle();
    assert.equal(again.ai.apiKey, 'sk-ant-left-in-plain-text', 'there after a reload of this tab');
  } finally { Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: real }); }
});

test('Start over in ✦ Ask: the old answer stays out of the new conversation, and its cost still counts (#358)', async () => {
  const { createCopilot } = await import('../../web/copilot.ts');
  const real = globalThis.fetch, paid: number[] = [], waiting: ((r: Response) => void)[] = [];
  const turn = (content: object[], stop_reason: string) => new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', stop_reason, usage: { input_tokens: 1_000_000, output_tokens: 0 }, content }), { headers: { 'content-type': 'application/json' } });
  globalThis.fetch = (_, o) => new Promise((ok, no) => { waiting.push(ok); o?.signal?.addEventListener('abort', () => no(o.signal!.reason)); });
  const sent = async (n: number) => { await until(() => waiting.length >= n, `request ${n}`); assert.equal(waiting.length, n); };
  try {
    const c = createCopilot({ getKey: () => 'sk-ant-test-0000', addSpend: (n) => paid.push(n), area: () => 'x', selected: () => null, openCompany: () => {}, openPosting: () => {}, src: part({ asOf: '', companies: () => [], roles: () => [], detail: async () => null, user: () => part({}) }) });
    c.open();
    const d = seen(c.dialog), log = d.get('.cp-log'), box = d.get('textarea'), form = d.get('form');
    const ask = (q: string) => { box.value = q; form.fire('submit'); };
    ask('first');
    await sent(1);
    waiting[0](turn([{ type: 'tool_use', id: 't', name: 'query_companies', input: {} }], 'tool_use')); // paid, and it asks on
    await sent(2);
    d.button('Start over').click();
    ask('second');
    await sent(3);
    await idle();
    assert.equal(log.textContent, 'second', 'no “Stopped.” from the first');
    assert.deepEqual(paid, [2], 'what the first had cost is counted');
    d.button('Stop'); // the second is still running
    waiting[2](turn([{ type: 'text', text: 'Hello.' }], 'end_turn'));
    await until(() => paid.length === 2, 'the second is paid for');
    await idle();
    assert.match(d.textContent, /Hello\./);
    assert.match(d.textContent, /\$2\.00 this conversation/);
  } finally { globalThis.fetch = real; }
});
