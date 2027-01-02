// The AI layer's start (#376, #355) and ✦ Ask (#358), on just enough of a page to press its buttons.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ---------- an IndexedDB without transactions' finer points ----------
const data: Record<string, Map<string, any>> = {};
const kv = () => data.kv ?? new Map();
function transaction() {
  const tx: any = {}, ops: (() => void)[] = [];
  const request = (fn: () => unknown) => { const r: any = {}; ops.push(() => { r.result = fn(); r.onsuccess?.(); }); return r; };
  tx.objectStore = (n: string) => ({
    get: (k: string) => request(() => data[n].get(k)), put: (v: unknown, k: string) => request(() => { data[n].set(k, v); }), delete: (k: string) => request(() => { data[n].delete(k); }),
    getAll: () => request(() => [...data[n].values()]), getAllKeys: () => request(() => [...data[n].keys()]),
  });
  const step = () => { if (!ops.length) return tx.oncomplete?.(); ops.shift()!(); setImmediate(step); };
  setImmediate(step);
  return tx;
}
globalThis.indexedDB = { open() {
  const req: any = { result: { objectStoreNames: { contains: (n: string) => n in data }, createObjectStore: (n: string) => { data[n] = new Map(); }, transaction } };
  setImmediate(() => { req.onupgradeneeded?.(); req.onsuccess?.(); });
  return req;
} } as any;
const memStorage = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } } as unknown as Storage; };
beforeEach(() => {
  for (const [n, m] of Object.entries(data)) for (const k of m.keys()) if (n !== 'kv' || k !== 'dbGeneration') m.delete(k);
  globalThis.sessionStorage = memStorage();
});

// ---------- the page ----------
class El {
  kids: any[] = []; attrs: Record<string, unknown> = {}; on: Record<string, (e: any) => unknown> = {}; style = {}; open = false; hidden = false; value = ''; checked = false; className = '';
  tag: string;
  constructor(tag: string) { this.tag = tag; }
  append(...k: any[]) { this.kids.push(...k); }
  replaceChildren(...k: any[]) { this.kids = k; }
  setAttribute(k: string, v: unknown) { this.attrs[k] = v; }
  addEventListener(k: string, fn: (e: any) => unknown) { this.on[k] = fn; }
  querySelector() { return null; }
  scrollIntoView() {} focus() {} close() { this.open = false; } show() { this.open = true; } showModal() { this.open = true; }
  set textContent(t: string) { this.kids = [t]; }
  get textContent(): string { return this.kids.map((k) => (k instanceof El ? k.textContent : String(k))).join(''); }
  find(ok: (e: El) => boolean): El | undefined { return ok(this) ? this : this.kids.filter((k) => k instanceof El).map((k: El) => k.find(ok)).find(Boolean); }
  button(name: string) { const b = this.find((e) => e.tag === 'button' && e.textContent === name); assert.ok(b, `a button ${name} in “${this.textContent}”`); return b; }
}
globalThis.document = { createElement: (t: string) => new El(t), activeElement: null, addEventListener: () => {} } as any;
globalThis.Node = El as any;

/** Starts the AI layer with one new role and a key. asked: requests to Claude. */
async function startAI(settings: object) {
  const asked: string[] = [], real = globalThis.fetch;
  const role = { id: 1, title: 'Backend Engineer', location: 'Remote', workplace: 'remote', firstSeen: '2026-12-10', hash: 'h1', board: 0 };
  const answers: Record<string, unknown> = { '/api/open': { fields: Object.keys(role), rows: [Object.values(role)], boards: [['acme']] }, '/api/labels': { fields: [], rows: [] }, '/api/careers-pages': { pages: [] }, '/api/postings?ids=1': { postings: [{ id: 1, description: 'x' }] } };
  globalThis.fetch = (async (u: any) => {
    const url = String(u?.url ?? u);
    if (url in answers) return new Response(JSON.stringify(answers[url]), { headers: { 'content-type': 'application/json' } });
    asked.push(url);
    return new Response('{"type":"error","error":{"type":"authentication_error","message":"no"}}', { status: 401, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const store = await import('../../web/store.ts');
  await store.put('kv', 'settings', settings as any);
  const { createAI } = await import('../../web/ai-ui.ts');
  const ai = createAI({ companyName: (id) => id, selectCompany: () => {}, onChange: () => {}, tracker: {} as any });
  await ai.init({} as any, () => {});
  return { ai, asked, bar: ai.bar as unknown as El, settle: async () => { for (let i = 0; i < 100 && ai.data.status === 'running'; i++) await new Promise((ok) => setTimeout(ok, 20)); globalThis.fetch = real; } };
}

test('opening the page starts no paid run until you press Run or have turned that on (#376)', async () => {
  const a = await startAI({ keyMode: 'device', apiKey: 'sk-ant-test-0000' });
  await new Promise((ok) => setTimeout(ok, 50)); // long enough for a run to have asked something
  assert.equal(a.ai.data.status, 'ready');
  assert.match(a.bar.textContent, /1 new roles to check.*about <?\$0/);
  assert.deepEqual(a.asked, []);
  a.bar.button('Not now').on.click({});
  await a.bar.button('Run…').on.click({});
  assert.deepEqual(a.asked, [], 'the cost is shown first here too');
  a.bar.button('Run').on.click({});
  await new Promise((ok) => setTimeout(ok, 50));
  await a.settle();
  assert.ok(a.asked.length > 0);
  const b = await startAI({ ...kv().get('settings'), autoRun: true });
  await new Promise((ok) => setTimeout(ok, 50));
  await b.settle();
  assert.ok(b.asked.length > 0);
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
    ai.openSettings();
    assert.match((ai.dialog as unknown as El).textContent, /not on HTTPS.*never saves a key in plain text/);
    const again = await startAI(s);
    await again.settle();
    assert.equal(again.ai.apiKey, 'sk-ant-left-in-plain-text', 'there after a reload of this tab');
  } finally { Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: real }); }
});

test('Start over in ✦ Ask: the old answer stays out of the new conversation, and its cost still counts (#358)', async () => {
  const { createCopilot } = await import('../../web/copilot.ts');
  const real = globalThis.fetch, paid: number[] = [], waiting: ((r: Response) => void)[] = [];
  const turn = (content: object[], stop_reason: string) => new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', stop_reason, usage: { input_tokens: 1_000_000, output_tokens: 0 }, content }), { headers: { 'content-type': 'application/json' } });
  globalThis.fetch = ((_: unknown, o: any) => new Promise((ok, no) => { waiting.push(ok); o.signal?.addEventListener('abort', () => no(o.signal.reason)); })) as any;
  const sent = async (n: number) => { for (let i = 0; i < 100 && waiting.length < n; i++) await new Promise((ok) => setTimeout(ok, 10)); assert.equal(waiting.length, n); };
  try {
    const c = createCopilot({ getKey: () => 'sk-ant-test-0000', addSpend: (n) => paid.push(n), area: () => 'x', selected: () => null, openCompany: () => {}, openPosting: () => {}, src: { asOf: '', companies: () => [], roles: () => [], detail: async () => ({}), user: () => ({}) } as any });
    c.open();
    const d = c.dialog as unknown as El, log = d.find((e) => e.className === 'cp-log')!, box = d.find((e) => e.tag === 'textarea')!, form = d.find((e) => e.tag === 'form')!;
    const ask = (q: string) => { box.value = q; form.on.submit({ preventDefault() {} }); };
    ask('first');
    await sent(1);
    waiting[0](turn([{ type: 'tool_use', id: 't', name: 'query_companies', input: {} }], 'tool_use')); // paid, and it asks on
    await sent(2);
    d.button('Start over').on.click({});
    ask('second');
    await sent(3);
    await new Promise((ok) => setTimeout(ok, 30));
    assert.equal(log.textContent, 'second', 'no “Stopped.” from the first');
    assert.deepEqual(paid, [2], 'what the first had cost is counted');
    d.button('Stop'); // the second is still running
    waiting[2](turn([{ type: 'text', text: 'Hello.' }], 'end_turn'));
    for (let i = 0; i < 100 && paid.length < 2; i++) await new Promise((ok) => setTimeout(ok, 10));
    assert.match(d.textContent, /Hello\./);
    assert.match(d.textContent, /\$2\.00 this conversation/);
  } finally { globalThis.fetch = real; }
});
