// The browser side of research (issue #95): normalizing and sorting results into search modes,
// and the company-growth numbers. Pure functions, no browser needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, canonicalUrl, defaultSearches, secretInUrl, searchProvider, migrateLegacy } from '../../web/research/research.ts';
import { HAIKU, cost } from '../../web/llm/price.ts';
import { jobFacts } from '../../web/facts.ts';
import { freshClass } from '../../web/jobui.ts';
import { growth } from '../../web/growth.ts';

const me = { livesIn: 'Philippines', regions: ['apac'], where: { us: true } };
const job = (o: any) => ({ title: 'Engineer', company: 'Acme', location: 'Remote', workplace: 'remote', worldwide: false, countries: [], paid: true, expired: false, description: '', ...o });
const cls = (o: any) => { const j = job(o); return classify(j, jobFacts({ title: j.title, location: j.location, workplace: j.workplace, description: j.description }), me); };

test('invalid posting dates use the undated badge', () => {
  assert.deepEqual(freshClass({ posted: 'unknown' }), freshClass({}));
  assert.equal(freshClass({ posted: '2026-01-01' }, Date.UTC(2026, 0, 2)).age, 1);
});

test('always-excluded roles are dropped with a reason', () => {
  assert.deepEqual(cls({ expired: true }), { drop: 'expired' });
  assert.deepEqual(cls({ paid: false }), { drop: 'unpaid' });
  assert.deepEqual(cls({ workplace: 'hybrid' }), { drop: 'hybrid' });
  assert.deepEqual(cls({ workplace: 'onsite' }), { drop: 'onsite' });
});

test('search modes: worldwide, US remote, unverified, and places you can or cannot work from', () => {
  assert.equal(cls({ worldwide: true, location: 'Anywhere' }).mode, 'worldwide');
  assert.equal(cls({ location: 'Remote - US' }).mode, 'us');
  assert.equal(cls({ countries: ['United States'] }).mode, 'us');
  assert.equal(cls({ location: 'Remote' }).mode, 'unverified');
  assert.equal(cls({ location: '' }).missing, 'no location stated');
  assert.deepEqual(cls({ location: 'Remote - Germany' }), { drop: 'elsewhere' });
  const ph = cls({ location: 'Remote - Philippines' });
  assert.equal(ph.mode, 'worldwide');
  assert.match(ph.why!, /Philippines/);
  // A provider's worldwide flag does not beat a posting that names a country.
  assert.deepEqual(cls({ worldwide: true, location: 'Remote', description: 'You must be located in Canada.' }), { drop: 'elsewhere' });
});

test('country restrictions beat a worldwide flag (#114)', () => {
  assert.deepEqual(cls({ worldwide: true, countries: ['Canada'] }), { drop: 'elsewhere' }, 'one country, you are outside it');
  assert.deepEqual(cls({ worldwide: true, countries: ['Canada', 'Mexico'] }), { drop: 'elsewhere' }, 'several, you are outside them');
  const inOne = cls({ worldwide: true, countries: ['Philippines'] });
  assert.equal(inOne.mode, 'worldwide');
  assert.match(inOne.why!, /Philippines/, 'open to you, but not worldwide');
  assert.equal(cls({ worldwide: true, countries: ['Canada', 'Philippines'] }).mode, 'worldwide');
  assert.equal(cls({ worldwide: true, countries: ['United States'] }).mode, 'us');
  assert.deepEqual(cls({ worldwide: true, countries: ['Philippines'], description: 'You must be located in Canada.' }), { drop: 'elsewhere' }, 'contradictions: every restriction must fit');
  assert.deepEqual(cls({ worldwide: true, countries: ['Worldwide'] }), { mode: 'worldwide' }, '"Worldwide" is not a restriction');
});

test('posting links are compared without tracking parameters', () => {
  assert.equal(canonicalUrl('https://Jobs.Example.com/a/1/?utm_source=x&gh_src=y&id=3#apply'), 'https://jobs.example.com/a/1/?id=3');
  assert.equal(canonicalUrl('https://example.com/job/'), 'https://example.com/job');
  assert.equal(canonicalUrl('javascript:alert(1)'), null);
  assert.equal(canonicalUrl('not a url'), null);
});

test('server addresses with a key or token are caught before they are sent (#123)', () => {
  assert.equal(secretInUrl('https://jobs.example.test/mcp?key=DEMO'), true);
  assert.equal(secretInUrl('https://jobs.example.test/mcp?q=x&access_token=DEMO'), true);
  assert.equal(secretInUrl('https://jobs.example.test/mcp?limit=5'), false);
  assert.equal(secretInUrl('not a url'), false);
});

test('a failed run still reports what its finished turns cost (#113)', async () => {
  const ticket = { id: 'jobicy', url: 'https://jobicy.com/mcp', tools: ['search_jobs'] };
  const turn = (o: any) => ({ model: HAIKU, usage: { input_tokens: 100_000, output_tokens: 500 }, content: [], ...o });
  const one = cost(HAIKU, { input_tokens: 100_000, output_tokens: 500 });
  const client = (replies: any[]): any => ({ beta: { messages: { create: async () => { const r = replies.shift(); if (r instanceof Error) throw r; return r; } } } });
  // Interrupted continuation: one paused turn, then the connection fails.
  const err = await searchProvider(client([turn({ stop_reason: 'pause_turn' }), new Error('connection reset')]), ticket, { searches: ['x'] }).catch((e) => e);
  assert.equal(err.message, 'connection reset');
  assert.equal(err.usd, one);
  assert.deepEqual(err.usage, { input: 100_000, output: 500, cache: 0 });
  assert.equal(err.model, HAIKU);
  // Two turns, then output that isn't valid JSON: both turns are counted, once.
  const bad = await searchProvider(client([turn({ stop_reason: 'pause_turn' }), turn({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] })]), ticket, { searches: ['x'] }).catch((e) => e);
  assert.ok(Math.abs(bad.usd - 2 * one) < 1e-12);
  assert.equal(bad.usage.input, 200_000);
  // A first request that fails costs nothing.
  const none = await searchProvider(client([new Error('down')]), ticket, { searches: ['x'] }).catch((e) => e);
  assert.equal(none.usd, 0);
  assert.equal(none.model, null);
});

test('the HiringCafe migration keeps the old settings until it has fully worked (#121)', async () => {
  const kv = new Map<string, any>([['hiringcafe', { on: true, every: '1h', dailyCap: 0.5, searches: ['remote support'], last: '2026-12-10T08:00:00.000Z', spent: { '2026-12-10': 0.1 } }],
    ['hiringcafeSeen', ['https://hiring.cafe/job/1?utm_source=x', 'https://hiring.cafe/job/2/']]]);
  const updates: any[] = [];
  const deps = (o: any = {}) => ({
    old: kv.get('hiringcafe'), oldSeen: kv.get('hiringcafeSeen'), saved: kv.has('research'), now: 5,
    providers: [{ id: 'hiringcafe' }], update: async (p: any) => { updates.push(p); },
    put: async (k: string, v: any) => { kv.set(k, v); }, del: async (k: string) => { kv.delete(k); }, ...o,
  });
  const fresh = (): any => ({ R: { on: false, every: '6h', dailyCap: 0.25, last: null, spent: {} }, seen: new Map() });
  // A provider outage: nothing is lost and nothing is deleted, but this session uses the old settings.
  let st = fresh();
  await assert.rejects(migrateLegacy(st, deps({ providers: null })));
  assert.equal(st.R.on, true);
  assert.ok(kv.has('hiringcafe') && kv.has('hiringcafeSeen') && !kv.has('research'));
  // A failed provider update or local write: same.
  st = fresh();
  await assert.rejects(migrateLegacy(st, deps({ update: async () => { throw new Error('HTTP 503'); } })));
  await assert.rejects(migrateLegacy(fresh(), deps({ put: async () => { throw new Error('quota'); } })));
  assert.ok(kv.has('hiringcafe') && !kv.has('research'));
  // The next load succeeds: settings, searches, last run and seen links all carry over.
  st = fresh();
  await migrateLegacy(st, deps());
  assert.deepEqual(updates.at(-1), { enabled: true, searchTerms: ['remote support'] });
  const R = kv.get('research');
  assert.equal(R.on, true); assert.equal(R.every, '1h'); assert.equal(R.dailyCap, 0.5);
  assert.equal(R.last, '2026-12-10T08:00:00.000Z', 'the last run time carries over, so it is not repeated at once');
  assert.deepEqual(R.spent, { '2026-12-10': 0.1 });
  assert.deepEqual(kv.get('researchSeen'), [['https://hiring.cafe/job/1', 5], ['https://hiring.cafe/job/2', 5]]);
  assert.ok(!kv.has('hiringcafe') && !kv.has('hiringcafeSeen'));
});

test('searches default to the profile', () => {
  assert.deepEqual(defaultSearches({ stack: ['node', 'react'] }), ['remote node react developer']);
  assert.deepEqual(defaultSearches({}), ['remote worldwide']);
});

test('growth over 30 days from the daily counts', () => {
  const hist: [string, number][] = [['2026-10-01', 500], ['2026-11-10', 540], ['2026-11-20', 550], ['2026-12-15', 569]];
  assert.deepEqual(growth(hist, 575, '2026-12-16'), { pts: hist, delta: 35, since: '2026-11-10' });
  assert.equal(growth([['2026-12-10', 560]], 569, '2026-12-16').delta, 9, 'short history: since the first day');
  assert.equal(growth([], 569, '2026-12-16').delta, null);
});

// ---------- research without signing in (#281, #282) ----------
import { localApi, statsOf } from '../../web/research/local.ts';
import type { LocalApiOptions } from '../../web/research/local.ts';
import { stepText } from '../../web/research/progress.ts';
import { part } from './make.ts';

test('a visitor’s runs: limits, tools and counts are kept in the browser (#282)', async () => {
  let t = Date.parse('2026-12-20T10:00:00Z'), kept: any = null;
  const kv = { get: async () => kept && structuredClone(kept), update: async (_: string, __: string, fn: (was: any) => any) => { kept = structuredClone(fn(kept && structuredClone(kept))); } } as unknown as LocalApiOptions['kv'];
  const p: any = { id: 'himalayas', name: 'Himalayas', url: 'https://mcp.test', authKind: 'none', allowedTools: ['search_jobs'], reviewedTools: ['search_jobs', 'get_job'], maxRunsDay: 6, searchTerms: [], retentionDays: 30 };
  const make = () => localApi({ catalogue: async () => ({ providers: [p], closed: [] }), kv, now: () => t });
  let api = make();
  const upd = (patch: object) => api('POST', '/api/research/providers/himalayas/update', patch);
  await upd({ maxRunsDay: 2, allowedTools: ['get_job', 'apply_now'], searchTerms: ['  remote  node ', ''] });
  const { tickets: [a] } = await api<any>('POST', '/api/research/runs', { providers: [] });
  assert.deepEqual([a.tools, a.searchTerms], [['get_job'], ['remote node']], 'a tool nobody reviewed cannot be turned on');
  await api<any>('POST', `/api/research/runs/${a.runId}/start`, {});
  await api<any>('POST', `/api/research/runs/${a.runId}/finish`, { ok: true, results: 5, usd: 0.02, latencyMs: 900, model: 'm' });
  await api<any>('POST', '/api/research/runs/evaluate', { runs: [{ runId: a.runId, kept: 3, eligible: 4, unique: 2 }] });
  const { tickets: [b] } = await api<any>('POST', '/api/research/runs', { providers: ['himalayas'] });
  assert.match((await api<any>('POST', '/api/research/runs', {})).skipped[0].reason, /daily limit of 2/);
  await api<any>('POST', `/api/research/runs/${b.runId}/release`, { reason: 'stopped' });
  api = make(); // another visit
  let st = (await api<any>('GET', '/api/research/providers')).providers[0].stats;
  assert.deepEqual([st.runs, st.today, st.skipped, st.kept, st.unique_new, st.usd_today], [1, 1, 1, 3, 2, 0.02]);
  t += 24 * 3600e3;
  st = (await api<any>('GET', '/api/research/providers')).providers[0].stats;
  assert.deepEqual([st.today, st.usd_today, st.runs], [0, 0, 1], 'a new day');
  t += 14 * 24 * 3600e3;
  assert.equal((await api<any>('GET', '/api/research/providers')).providers[0].stats, null, 'forgotten after two weeks');
  await assert.rejects(api('POST', '/api/research/companies', {}), /owner/);
  assert.equal(statsOf([], 'x'), null);
});

test('two tabs of a visitor count one another’s runs and keep one another’s settings (#452)', async () => {
  let kept: any = null;
  const kv = { get: async () => kept && structuredClone(kept), update: async (_: string, __: string, fn: (was: any) => any) => { kept = structuredClone(fn(kept && structuredClone(kept))); } } as unknown as LocalApiOptions['kv'];
  const p: any = { id: 'himalayas', name: 'Himalayas', url: 'https://mcp.test', authKind: 'none', allowedTools: ['search_jobs'], reviewedTools: ['search_jobs', 'get_job'], maxRunsDay: 6, searchTerms: [], retentionDays: 30 };
  const tab = () => localApi({ catalogue: async () => ({ providers: [p, { ...p, id: 'jobicy', name: 'Jobicy' }], closed: [] }), kv });
  const a = tab(), b = tab();
  for (const api of [a, b]) await api('GET', '/api/research/providers'); // both were open before anything happened
  await a('POST', '/api/research/providers/himalayas/update', { maxRunsDay: 1 });
  await b('POST', '/api/research/providers/himalayas/update', { searchTerms: ['node'] });
  await b('POST', '/api/research/providers/jobicy/update', { enabled: false });
  assert.deepEqual(kept.set, { himalayas: { maxRunsDay: 1, searchTerms: ['node'] }, jobicy: { enabled: false } });
  const got = await Promise.all([a, b].map((api) => api<any>('POST', '/api/research/runs', {})));
  assert.equal(got.reduce((n, x) => n + x.tickets.length, 0), 1, 'the one run of the day is given out once');
  const run = got.find((x) => x.tickets.length).tickets[0].runId;
  await a('POST', `/api/research/runs/${run}/start`, {});
  await a('POST', `/api/research/runs/${run}/finish`, { ok: true, results: 1, usd: 0.02 });
  assert.equal((await b<any>('GET', '/api/research/providers')).providers[0].stats.usd_today, 0.02, 'and its cost counts in both');
});

test('what a run says about each provider (#281)', () => {
  assert.equal(stepText(part({ state: 'searching' })), 'searching…');
  assert.equal(stepText(part({ state: 'done', found: 1 })), '1 job found');
  assert.equal(stepText(part({ state: 'done', found: 12, left: 3 })), '12 jobs found · 3 left out');
  assert.equal(stepText(part({ state: 'done', found: 12, left: 3, kept: 7 })), '12 jobs found · 7 kept');
  assert.equal(stepText(part({ state: 'failed', note: 'overloaded' })), 'failed: overloaded');
});
