// How every failure of an AI service ends (#598): a whole run, Ask and one writing feature, put through each fault
// of faulty.ts with the page's own code, on a clock moved by hand. docs/ai-infrastructure/ai-providers.md has the
// table this makes; AI_FAULTS=table prints it. AI_FAULTS=drill prints what one fault looks like without naming it, to practise on.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './fake-idb.ts';
import * as store from '../../web/store.ts';
import { FAULTS, KEY, PRIVATE, TOKENS, faulty, timed } from './faulty.ts';
import { makeClient, customizeResume, scoreFit, describeError } from '../../web/claude.ts';
import { ask } from '../../web/copilot-tools.ts';
import { run } from '../../web/run.ts';
import { LostAnswer, limitMs, notReached, quotes } from '../../web/llm/limits.ts';
import { lost, lostText } from '../../web/llm/lost.ts';
import { NO_KEY } from '../../web/llm/providers.ts';
import { HAIKU, SONNET, cost } from '../../web/llm/price.ts';
import { part } from './make.ts';
import type { AiLabel, OpenRole } from '../../web/types.ts';
import type { RunPlan, RunState } from '../../web/run.ts';
import type { Fault, FaultyOptions, Service } from './faulty.ts';
import type { PaidError } from '../../web/claude.ts';

const ROLES = Array.from({ length: 60 }, (_, i) => part<OpenRole>({ id: i + 1, hash: 'h', title: `Role ${i + 1}`, companies: ['acme'], location: 'Remote' }));
let fake: ReturnType<typeof faulty> | null = null;
afterEach(() => { fake?.restore(); fake = null; });
const begin = (service: Service, o: FaultyOptions) => { fake?.restore(); return (fake = faulty(service, o)); };
const client = (service: Service) => makeClient(service === 'ollama' ? NO_KEY : KEY);

/** A run that checks where these roles can be done from, ten a request, three at a time. */
async function bulk(service: Service, labels = new Map<string, AiLabel>(), signal?: AbortSignal) {
  const need = ROLES.filter((r) => !labels.has(`${r.id}:h`)), c = await client(service);
  return run(part<RunPlan>({ candidates: ROLES, needLabel: need, needFit: [], needPage: [] }), { client: c, profile: part({}), profHash: 'p', labels, fits: new Map(), pages: new Map(), companyName: (id) => id, signal });
}
const question = async (service: Service, signal?: AbortSignal) => ask(await client(service), { question: PRIVATE, lookups: { call: async () => ({ text: '' }) } as never, signal });
const writing = async (service: Service, signal?: AbortSignal) => customizeResume(await client(service), { title: 'T', company: 'C', posting: 'P', resumes: [{ name: 'R', text: PRIVATE }] }, { signal });
const price = (model: string) => cost(model, { input_tokens: TOKENS.in, output_tokens: TOKENS.out });

interface Row { feature: string; service: Service; fault: Fault; after: number | null; requests: number; charged: number; shown: number; kept: number; says: string }
async function row(feature: 'run' | 'ask' | 'write', service: Service, fault: Fault): Promise<Row> {
  const f = begin(service, { fault, from: feature === 'run' ? 3 : 1 }), labels = new Map<string, AiLabel>();
  const e = await timed<unknown>(() => (feature === 'run' ? bulk(service, labels) : feature === 'ask' ? question(service) : writing(service)));
  const s = e.value as Partial<RunState> | undefined;
  const says = e.after === null ? 'nothing: it never ends' : e.error ? (await describeError(e.error)).text : feature === 'run' ? [s?.stopped ?? 'finished', ...(s?.notes ?? []).slice(0, 1)].join(' / ') : 'an answer';
  return { feature, service, fault, after: e.after, requests: f.sent.length, charged: f.sent.filter((x) => x.worked).length * (service === 'ollama' ? 0 : 1),
    shown: Math.round((e.error ? (e.error as PaidError).usd ?? 0 : s?.usd ?? 0) / price(feature === 'run' ? HAIKU : SONNET) * 10) / 10, kept: labels.size, says };
}
if (process.env.AI_FAULTS === 'drill') {
  test('drill', async () => {
    const all = Object.keys(FAULTS) as Fault[], fault = all[Math.floor(Math.random() * all.length)]!, service = Math.random() < 0.5 ? 'claude' as const : 'openai' as const;
    for (const feature of ['run', 'ask'] as const) { const { fault: _, ...seen } = await row(feature, service, fault); console.log(seen); }
    console.log(`Which fault is it, what was kept, and what was paid? The answer, in base64: ${btoa(`${fault}: ${FAULTS[fault]}`)}`);
  });
}
if (process.env.AI_FAULTS === 'table') {
  test('table', async () => {
    console.log('| Fault | Feature | Service | Ends after | Requests | Charged for | Cost shown for | Kept | Says |\n|---|---|---|---|---|---|---|---|---|');
    for (const fault of Object.keys(FAULTS) as Fault[]) for (const feature of ['run', 'ask', 'write'] as const) for (const service of ['claude', 'openai'] as const) {
      const r = await row(feature, service, fault);
      console.log(`| ${fault} | ${feature} | ${service} | ${r.after === null ? '**never**' : `${r.after} s`} | ${r.requests} | ${r.charged} | ${r.shown} | ${feature === 'run' ? `${r.kept} of 60` : ''} | ${r.says.replace(/\n/g, ' ').slice(0, 190)} |`);
    }
  });
}

const SERVICES: Service[] = ['claude', 'openai', 'ollama'], ALL = Object.keys(FAULTS) as Fault[];
/** What a person is told, for each fault that leaves no answer. */
const SAYS: Partial<Record<Fault, RegExp>> = {
  silent: /did not answer within .* Try again\./, half: /did not answer within|could not be read/, cut: /could not be read/, broken: /could not be read/, dropped: /[Cc]ould not reach/,
  limited: /limit/i, 'limited-bare': /limit/i, down: /error 503/, 'limited-long': /limit/i, gateway: /gave up waiting/,
};
const LIMIT = { claude: { run: 250, ask: 210, write: 730 }, openai: { run: 250, ask: 210, write: 730 }, ollama: { run: 1900, ask: 1500, write: 3600 } };

for (const service of SERVICES) test(`${service}: every fault ends, in plain words, without a second payment`, async () => {
  for (const fault of ALL) for (const feature of ['run', 'ask', 'write'] as const) {
    const r = await row(feature, service, fault), at = `${service}, ${fault}, ${feature}: ${JSON.stringify(r)}`;
    assert.notEqual(r.after, null, at);
    assert.ok(r.after! <= Math.max(LIMIT[service][feature], 30) + 5, at);
    if (fault === 'stranger') { assert.match(r.says, feature === 'run' ? /finished \/ No answer about 10 of 10/ : /an answer/, at); continue; }
    assert.match(r.says, SAYS[fault]!, at);
    assert.ok(!r.says.includes(KEY) && !r.says.includes(PRIVATE.slice(0, 24)), at);
    if (feature === 'run') assert.equal(r.kept, 20, at);
    // Ten a request, three at a time: two were answered, and three more at most were on their way, one of them asked again.
    else if (!['limited', 'limited-bare', 'limited-long', 'down'].includes(fault)) assert.equal(r.requests, 1, at);
    if (feature === 'run' && service !== 'ollama') assert.ok(r.charged <= 6 && r.shown === 2, at);
    if (service !== 'ollama' && r.charged > (feature === 'run' ? 2 : 0)) assert.match(r.says, /may charge for it/, at);
    if (service === 'ollama') assert.doesNotMatch(r.says, /charge/, at);
  }
});

test('after any fault, the next run asks only for what is missing, and then has all of it', async () => {
  for (const service of ['claude', 'openai'] as const) for (const fault of ALL) {
    const labels = new Map<string, AiLabel>(), f = begin(service, { fault, from: 3 });
    const first = (await timed(() => bulk(service, labels))).value!, had = new Set([...labels.keys()].map((k) => Number(k.split(':')[0]))), at = `${service}, ${fault}`;
    assert.equal(had.size, 20, at);
    assert.ok(first.stopped || first.skipped === 40, `${at}: it says that something is missing`);
    assert.equal((await store.all('labels')).size >= 20, true, at);
    f.state.fault = null; f.sent.length = 0;
    const second = (await timed(() => bulk(service, labels))).value!, asked = f.sent.flatMap((x) => x.ids);
    assert.deepEqual([second.stopped, second.skipped, labels.size, f.sent.length], [null, 0, 60, 4], at);
    assert.deepEqual([...asked].sort((a, b) => a - b), ROLES.map((r) => r.id).filter((id) => !had.has(id)), at);
    data.get('labels')?.clear();
  }
});

test('an answer on its way when a run stops is kept, and counted in that run', async () => {
  // The first request is refused for good; the two beside it are answered.
  begin('openai', { fault: 'broken', from: 1, times: 1 });
  const labels = new Map<string, AiLabel>(), { value } = await timed(() => bulk('openai', labels));
  assert.match(value!.stopped!, /could not be read/);
  assert.deepEqual([labels.size, Math.round(value!.usd / price('gpt-6-luna') * 10) / 10 > 0], [20, true]);
});

test('a connection lost once does not end a run: it asks again, once, and says what may be paid twice', async () => {
  for (const service of ['claude', 'openai'] as const) {
    const months = { n: 0 };
    lost.heard = (m) => { months.n = Object.values(m).reduce((a, b) => a + b, 0); };
    const was = Object.values((await store.get('kv', 'lost')) ?? {}).reduce((a, b) => a + b, 0), f = begin(service, { fault: 'dropped', from: 2, times: 1 }), labels = new Map<string, AiLabel>();
    const { value: s } = await timed(() => bulk(service, labels));
    assert.deepEqual([s!.stopped, s!.unsure, labels.size, f.sent.length, months.n - was], [null, 1, 60, 7, 1], service);
    assert.equal((await store.get('kv', 'lastRun'))?.unsure, 1);
  }
  lost.heard = () => {};
  assert.equal(lostText({ '2027-01': 2 }, '2027-01'), '2 without an answer');
  assert.equal(lostText({ '2027-01': 2 }, '2027-02'), '');
});

test('a limit or a busy moment passes by itself, and costs nothing extra', async () => {
  for (const service of ['claude', 'openai'] as const) for (const fault of ['limited', 'limited-bare', 'down'] as const) {
    const f = begin(service, { fault, from: 2, times: 2 }), { value: s } = await timed(() => bulk(service));
    assert.deepEqual([s!.stopped, s!.unsure, s!.counts.labels, f.sent.filter((x) => x.worked).length], [null, 0, 60, 6], `${service}, ${fault}`);
  }
});

test('Stop ends the request, and the wait before the next try, at once', async () => {
  for (const service of SERVICES) for (const fault of ['silent', 'half', 'limited', 'down'] as const) for (const feature of ['run', 'ask', 'write'] as const) {
    const f = begin(service, { fault }), ctl = new AbortController(), at = `${service}, ${fault}, ${feature}`;
    let sent = 0;
    const e = await timed<unknown>(() => (feature === 'run' ? bulk(service, undefined, ctl.signal) : feature === 'ask' ? question(service, ctl.signal) : writing(service, ctl.signal)), { at: { 1: () => { ctl.abort(); sent = f.sent.length; } } });
    assert.ok(e.after !== null && e.after <= 3, `${at}: ${e.after}`);
    if (feature === 'run') assert.equal((e.value as RunState).stopped, 'Stopped.', at); else assert.equal((e.error as Error).name, 'AbortError', at);
    assert.equal(f.sent.length, sent, `${at}: nothing is sent afterwards`);
    if (fault === 'silent') assert.ok(f.sent.every((x) => x.aborted), `${at}: the request itself is ended`);
    if (fault === 'silent' && feature !== 'run') assert.equal((e.error as { unsure?: boolean }).unsure, service !== 'ollama', at);
  }
  const f = begin('openai', {}), over = AbortSignal.abort();
  await assert.rejects(question('openai', over), { name: 'AbortError' });
  assert.equal(f.sent.length, 0, 'stopped before it began: nothing is sent');
});

test('an answer about a posting that was not asked for is never kept', async () => {
  for (const service of ['claude', 'openai'] as const) {
    begin(service, { fault: 'stranger' });
    data.get('labels')?.clear();
    const labels = new Map<string, AiLabel>(), { value: s } = await timed(() => bulk(service, labels));
    assert.deepEqual([labels.size, (await store.all('labels')).size, s!.skipped], [0, 0, 60]);
    const c = { create: async () => ({ model: SONNET, stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ results: [{ id: 9, score: 90, verdict: 'apply', summary: '', strengths: [], gaps: [] }] }) }] }) };
    assert.equal((await scoreFit(part({ messages: c, beta: { messages: c } }), part({ about: '', stack: [] }), [{ id: 7, title: 'T', company: 'C', location: '', worldwide: '', text: '' }])).fits.size, 0);
  }
});

test('nothing about a failure goes to Borderless or stays in the browser with the key or the text in it', async () => {
  for (const service of SERVICES) for (const fault of ALL) {
    const f = begin(service, { fault, from: 2 });
    await timed(() => bulk(service));
    const host = { claude: 'https://api.anthropic.com/', openai: 'https://api.openai.com/', ollama: 'http://localhost:11434/' }[service];
    assert.deepEqual(f.urls.filter((u) => !u.startsWith(host) && !u.startsWith('/api/postings?ids=')), [], `${service}, ${fault}`);
    const kept = JSON.stringify([...data].map(([k, v]) => [k, [...v]]));
    assert.ok(!kept.includes(KEY) && !kept.includes(PRIVATE.slice(0, 24)), `${service}, ${fault}`);
  }
});

test('the limits: the longest answer still fits, and a computer of your own gets more time', () => {
  const m = (max_tokens: number, local = false, more = {}) => limitMs({ max_tokens, ...more }, local) / 60_000;
  assert.deepEqual([m(4000), m(6000), m(32_000)].map((x) => Math.round(x * 10) / 10), [2.8, 3.5, 12.2]);
  assert.equal(Math.round(m(16_000, false, { mcp_servers: [{}] }) - m(16_000)), 2, 'tools that run at the service');
  assert.deepEqual([m(6000, true), m(32_000, true)], [25, 60]);
  const sent = JSON.stringify([{ role: 'user', content: `He said "yes" and then ${PRIVATE}` }]);
  assert.ok(quotes(`Bad input: said "yes" and then I once`, sent));
  assert.ok(!quotes('The model is overloaded, try again later', sent));
});

test('waiting after a refusal is not waiting for an answer: a minute at most, and never "it may charge"', async () => {
  for (const service of ['claude', 'openai'] as const) for (const max of [2000, 4000, 32_000]) {
    const f = begin(service, { fault: 'limited-long' }), c = await client(service), at = `${service}, ${max}`;
    const e = await timed(() => c.messages.create({ model: SONNET, max_tokens: max, messages: [{ role: 'user', content: 'Hi' }] }));
    assert.ok(e.after !== null && e.after <= 62, `${at}: ${e.after}`);
    assert.match((await describeError(e.error)).text, /limit/i, at);
    assert.ok(!(e.error as PaidError & { unsure?: boolean }).unsure && f.sent.every((x) => !x.worked), at);
  }
  // One refusal, then a service that says nothing: that request has its whole time, and may be charged.
  const f = begin('claude', { fault: 'limited', times: 1 }), c = await client('claude');
  const e = await timed(() => c.messages.create({ model: SONNET, max_tokens: 2000, messages: [{ role: 'user', content: 'Hi' }] }), { at: { 1: () => { f.state.fault = 'silent'; f.state.times = Infinity; } } });
  assert.ok(e.error instanceof LostAnswer && e.error.why === 'late' && e.error.unsure && e.after! >= 130, `${e.after} ${e.error}`);
});

test('a server on the way that gave up: not sent again, and it may be charged; a research run knows who was never reached', async () => {
  for (const service of ['claude', 'openai'] as const) for (const fault of ['gateway', 'dropped'] as const) {
    const f = begin(service, { fault }), e = await timed(() => writing(service));
    assert.equal(f.sent.length, 1, `${service}, ${fault}`);
    assert.ok(e.error instanceof LostAnswer && e.error.unsure);
    assert.equal(notReached(e.error), fault === 'dropped');
  }
  assert.equal(notReached(new Error('x')), false);
});

test('an error that quotes the instructions, where the profile is, is left out as well', async () => {
  for (const service of ['claude', 'openai'] as const) {
    begin(service, { fault: 'down' });
    const c = await client(service), e = await timed(() => scoreFit(c, part({ about: PRIVATE, stack: [] }), [{ id: 7, title: 'T', company: 'C', location: '', worldwide: '', text: '' }]));
    const { text } = await describeError(e.error);
    assert.ok(/503/.test(text) && !text.includes('lighthouse'), text);
  }
});
