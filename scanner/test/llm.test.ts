// Other AI services behind the same functions (#303): requests, answers, prices, and keys that
// never show up in an error.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDERS, CONNECT, modelFor, priceOf } from '../../web/llm/providers.ts';
import { compatClient, strictSchema, toChat, toRequest, misfit, ProviderError } from '../../web/llm/openai-compat.ts';
import { makeClient, checkWorldwide, scoreFit, prepareIdeas, suggestProject, tailorResume, customizeResume, readPdf, testKey, describeError } from '../../web/claude.ts';
import { estimate, cost, HAIKU, SONNET } from '../../web/llm/price.ts';
import { setActive } from '../../web/llm/providers.ts';
import { CSP } from '../src/server.ts';
import type { ProviderConfig } from '../../web/llm/providers.ts';
import { part } from './make.ts';

const KEY = 'sk-test-secret-123456';
const config: ProviderConfig = { provider: 'openai', fast: 'gpt-6-luna', strong: 'gpt-6.2-sol' };
const reply = (body: any, status = 200, headers: Record<string, string> = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers });
const said = (content: any, extra: any = {}) => ({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: typeof content === 'string' ? content : JSON.stringify(content) } }], usage: { prompt_tokens: 1000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 400 } }, ...extra });
/** A client whose service gives these answers in turn; sent collects the requests. */
function fake(answers: (Response | Error)[], cfg = config) {
  const sent: any[] = [];
  const client = compatClient(KEY, cfg, { pause: async () => {}, fetchFn: async (url: any, o: any) => { sent.push({ url, ...o, body: o.body ? JSON.parse(o.body) : null }); const a = answers[Math.min(sent.length, answers.length) - 1]; if (a instanceof Error) throw a; return a.clone(); } });
  return { client, sent };
}
afterEach(() => setActive(null));

const label = { id: 7, scope: 'worldwide', regions: [], timezone: '', evidence: 'anywhere', confidence: 'high' };
const posting: any = { id: 7, title: 'T', company: 'C', location: '', workplace: '', text: 'x' };

test('a feature written for Claude runs on another service, with its models and prices', async () => {
  const { client, sent } = fake([reply(said({ results: [label] }))]);
  const { labels, usd } = await checkWorldwide(client, [posting]);
  assert.equal(labels.get(7)!.model, 'gpt-6-luna');
  assert.equal(usd.toFixed(8), ((600 * 0.1 + 400 * 0.01 + 200 * 0.5) / 1e6).toFixed(8));
  const { url, headers, body, credentials } = sent[0];
  assert.equal(url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(headers.authorization, `Bearer ${KEY}`);
  assert.equal(credentials, 'omit');
  assert.equal(body.model, 'gpt-6-luna');
  assert.equal(body.max_completion_tokens, 8000);
  assert.equal(body.reasoning_effort, 'low');
  assert.deepEqual([body.messages[0].role, body.messages[1].role], ['system', 'user']);
  assert.equal(body.response_format.json_schema.strict, true);
  assert.ok(!JSON.stringify(body).includes('cache_control'));
});

test('scoring, ideas, résumé lines and the whole résumé work too', async () => {
  const fit = await scoreFit(fake([reply(said({ results: [{ id: 7, score: 140, verdict: 'apply', summary: 's', strengths: [], gaps: [] }] }))]).client, part({ about: '', stack: [] }), [posting]);
  assert.equal(fit.fits.get(7)!.score, 100);
  assert.equal((await prepareIdeas(fake([reply(said({ ideas: [{ title: 'a', text: 'b' }] }))]).client, part({ about: '', stack: [] }), part({}))).ideas.length, 1);
  const plan = { title: 'A', what: 'b', why: 'c', steps: [{ days: '1-2', text: 'd' }], show: ['e'] }, one = fake([reply(said(plan))]);
  const { usd, ...got } = await suggestProject(one.client, part({ about: '', stack: [] }), { company: 'Acme', role: 'Dev', posting: 'x'.repeat(30_000), stack: [], news: [], days: 5 });
  assert.deepEqual(got, plan);
  assert.ok(usd > 0 && JSON.stringify(one.sent[0].body.messages[1]).length < 21_000, 'a very long posting is cut');
  assert.deepEqual((await tailorResume(fake([reply(said({ suggestions: [], missing: ['Go'] }))]).client, { posting: '', resume: '' })).missing, ['Go']);
  const { client, sent } = fake([reply(said({ name: 'N', headline: '', contact: [], summary: '', experience: [], skills: [], education: [], other: [], links: [], missing: [], conflicts: [] }))]);
  assert.equal((await customizeResume(client, { posting: 'p', resumes: [] })).resume.name, 'N');
  assert.equal(sent[0].body.model, 'gpt-6.2-sol');
  await assert.rejects(readPdf(client, 'AAAA'), /needs Claude/);
});

test('an answer out of shape, cut short or declined is not used', async () => {
  const run = (d: any) => checkWorldwide(fake([reply(d)]).client, [posting]);
  await assert.rejects(run(said('Sure! Here you go')), (e: SyntaxError & { usd: number }) => e instanceof SyntaxError && e.usd > 0);
  await assert.rejects(run(said({ results: [{ ...label, scope: 'moon' }] })), /scope is not one of the choices/);
  await assert.rejects(run({ ...said('{"resul'), choices: [{ finish_reason: 'length', message: { content: '{"resul' } }] }), { name: 'Error', message: 'response cut short' });
  await assert.rejects(run({ choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'No.' } }] }), /No\./);
  const fenced = await run(said('<think>hm</think>\n```json\n' + JSON.stringify({ results: [label] }) + '\n```'));
  assert.equal(fenced.labels.size, 1, 'local models wrap their JSON');
});

test('errors say what to do, and never hold the key', async () => {
  const why = async (...a: (Response | Error)[]): Promise<[{ stop: boolean; text: string }, number]> => { const { client, sent } = fake(a); try { await checkWorldwide(client, [posting]); } catch (e) { assert.ok(!(e as Error).message.includes(KEY)); return [(await describeError(e)), sent.length]; } return assert.fail(); };
  const err = (m: string) => ({ error: { message: m } });
  assert.deepEqual((await why(reply(err(`Incorrect API key provided: ${KEY}`), 401)))[0], { stop: true, text: 'OpenAI rejected the API key. Check it in ✦ AI settings.' });
  const bad = (await why(reply(err(`odd ${KEY} thing`), 400)))[0];
  assert.ok(!bad.stop && /\[key\]/.test(bad.text));
  assert.deepEqual([(await why(reply(err('slow down'), 429)))[1], (await why(reply(err('nope'), 404)))[1]], [4, 1], 'a limit is tried again, a missing model is not');
  assert.match((await why(new TypeError('Failed to fetch')))[0].text, /Could not reach api.openai.com/);
  const { client, sent } = fake([reply(err('busy'), 503), reply(said({ results: [label] }))]);
  await checkWorldwide(client, [posting]);
  assert.equal(sent.length, 2);
});

test('tools go both ways, and a model’s own call goes back untouched', async () => {
  const message = { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'find', arguments: '{"q":"a"}' }, extra_content: { google: { thought_signature: 'sig' } } }] };
  const { client, sent } = fake([reply({ choices: [{ finish_reason: 'tool_calls', message }], usage: {} })]);
  const res = await client.messages.create({ model: SONNET, max_tokens: 10, tools: [{ name: 'find', description: 'd', input_schema: { type: 'object', properties: {} } }], messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(res.stop_reason, 'tool_use');
  assert.deepEqual(res.content.find((b) => b.type === 'tool_use'), { type: 'tool_use', id: 'c1', name: 'find', input: { q: 'a' } });
  assert.equal(sent[0].body.tools[0].function.name, 'find');
  assert.deepEqual(toChat({ role: 'assistant', content: res.content }), [message]);
  assert.deepEqual(toChat({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c1', content: 'r' }, { type: 'text', text: 'more' }] }), [{ role: 'tool', tool_call_id: 'c1', content: 'r' }, { role: 'user', content: 'more' }]);
  assert.throws(() => toRequest(part({ model: HAIKU, messages: [], tools: [{ type: 'web_fetch_20260318', name: 'web_fetch' }] }), config), /needs Claude/);
});

test('schemas are made strict without changing what they ask for', () => {
  assert.deepEqual(strictSchema({ type: 'object', properties: { a: { type: 'string', maxLength: 3 }, b: { type: 'array', maxItems: 2, items: { type: 'object', properties: { c: { type: 'integer', minimum: 1 } } } } } }),
    { type: 'object', properties: { a: { type: 'string' }, b: { type: 'array', items: { type: 'object', properties: { c: { type: 'integer' } }, required: ['c'], additionalProperties: false } } }, required: ['a', 'b'], additionalProperties: false });
  assert.equal(misfit({ type: 'array', items: { type: 'integer' } }, [1, 2.5]), 'answer[1] is not a whole number');
});

test('prices: listed, typed, reported by the service, free at home', async () => {
  assert.equal(priceOf('mystery', config), null);
  assert.equal(priceOf('mystery', { ...config, strong: 'mystery', prices: { strong: { in: 3, out: 6 } } })!.out, 6);
  assert.equal(priceOf('llama', { provider: 'ollama', fast: 'llama' })!.in, 0);
  const or = fake([reply(said({ results: [label] }, { usage: { prompt_tokens: 1, completion_tokens: 1, cost: 0.0123 } }))], { provider: 'openrouter' });
  assert.equal((await checkWorldwide(or.client, [posting])).usd, 0.0123);
  assert.equal(or.sent[0].body.provider.data_collection, 'deny');
  assert.equal(estimate(HAIKU, 4_000_000, 0), 0.1);
  setActive(config);
  assert.equal(estimate(SONNET, 4_000_000, 1_000_000), 12);
  assert.equal(modelFor(HAIKU), 'gpt-6-luna');
  assert.equal(cost(SONNET, { input_tokens: 1e6 }), 2, 'a Claude answer keeps Claude’s price');
  for (const p of Object.values(PROVIDERS)) for (const m of [p.fast, p.strong]) if (m) assert.ok(p.prices![m], `${m} has a price`);
});

test('Ollama needs no key and sends none; a missing model is named', async () => {
  const { client, sent } = fake([reply({ data: [{ id: 'qwen4:14b' }] })], { provider: 'ollama', fast: 'llama', strong: 'qwen4:14b' });
  setActive({ provider: 'ollama', fast: 'llama', strong: 'qwen4:14b' });
  assert.match(await testKey(client), /does not list llama/);
  assert.equal(sent[0].headers.authorization, undefined);
  await assert.rejects(async () => toRequest(part({ model: HAIKU, messages: [] }), { provider: 'ollama' }), ProviderError);
});

test('Claude stays the default, and Claude-only features ask for it by name', async () => {
  setActive(config);
  assert.equal((await makeClient(KEY)).provider, 'openai');
  assert.equal((await makeClient(KEY, 'anthropic')).provider, undefined);
  setActive(null);
  assert.equal((await makeClient(KEY)).provider, undefined);
});

test('the page may reach these addresses and no others', () => {
  const src = /connect-src ([^;]+)/.exec(CSP)![1].split(' ');
  assert.deepEqual(src, ["'self'", ...CONNECT]);
  assert.ok(CONNECT.every((u) => !u.includes('*') && (u.startsWith('https://') || u === 'http://localhost:11434')));
  for (const p of Object.values(PROVIDERS)) if (p.base) assert.ok(CONNECT.includes(new URL(p.base).origin));
});
