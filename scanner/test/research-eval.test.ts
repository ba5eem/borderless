// The browser side of research across providers: telling openings apart (#166), what each
// provider adds (#167) and the budget rules (#165). Pure functions, no browser or network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalLink, requisitionKey, dedupeKeys, groupRows, pruneSources, withSources } from '../../web/dedupe.ts';
import { combine, report, rank } from '../../web/research/evaluate.ts';
import { estimate, budget, mayDispatch, plan, spentToday, redact, nextRun } from '../../web/research/budget.ts';
import { compatState } from '../../web/research/compat.ts';
import { HAIKU, OPUS } from '../../web/llm/price.ts';
import { part } from './make.ts';

test('links: tracking parameters and spelling differences go; meaningful identifiers stay (#166)', () => {
  assert.equal(canonicalLink('https://www.Boards.Greenhouse.io/acme/jobs/123/?utm_source=x&gh_src=y#apply'), 'https://boards.greenhouse.io/acme/jobs/123');
  assert.equal(canonicalLink('http://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666/apply?lever-source=himalayas'), 'https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666');
  assert.equal(canonicalLink('https://acme.com/careers?id=7&ref=jobicy'), 'https://acme.com/careers?id=7');
  assert.notEqual(canonicalLink('https://acme.com/careers?id=7'), canonicalLink('https://acme.com/careers?id=8'), 'a job id in the query is kept');
  assert.equal(canonicalLink('https://acme.com/careers?b=2&a=1'), canonicalLink('https://acme.com/careers?a=1&b=2'));
  assert.equal(canonicalLink('javascript:alert(1)'), null);
});

test('requisition IDs are read from ATS links', () => {
  assert.equal(requisitionKey('https://boards.greenhouse.io/acme/jobs/4567890'), 'greenhouse:4567890');
  assert.equal(requisitionKey('https://acme.com/careers/job?gh_jid=4567890&utm_source=x'), 'greenhouse:4567890', 'an embedded Greenhouse board is the same requisition');
  assert.equal(requisitionKey('https://jobs.ashbyhq.com/acme/0A1B2C3D-1111-2222-3333-444455556666'), 'ashby:0a1b2c3d-1111-2222-3333-444455556666');
  assert.equal(requisitionKey('https://apply.workable.com/acme/j/AB12CD34EF/'), 'workable:acme:AB12CD34EF');
  assert.equal(requisitionKey('https://acme.wd5.myworkdayjobs.com/en-US/careers/job/Remote/Engineer_R-10234'), 'workday:acme:R-10234');
  assert.equal(requisitionKey('https://himalayas.app/companies/acme/jobs/engineer'), null);
});

const row = (provider: string, o: any = {}) => ({
  provider, c: o.c ?? { mode: 'worldwide' },
  keys: dedupeKeys({ url: o.url, companyName: o.company ?? 'Acme', requisitionId: o.rid ?? '' }),
  item: { source: `research:${provider}`, sourceName: provider, sourceLabel: `via ${provider}`, url: o.url, title: o.title ?? 'Engineer', companyName: o.company ?? 'Acme', expiresAt: o.expiresAt ?? '2027-01-10T00:00:00.000Z', platform: provider },
});
const modes = { worldwide: true, us: true, unverified: true };

test('same title, different requisitions: both survive; one link with tracking parameters is one role across sources (#166)', () => {
  const rows = [
    row('himalayas', { url: 'https://boards.greenhouse.io/acme/jobs/111?utm_source=himalayas' }),
    row('jobicy', { url: 'https://boards.greenhouse.io/acme/jobs/111?ref=jobicy' }),
    row('jobicy', { url: 'https://boards.greenhouse.io/acme/jobs/222' }),
    // Location-specific openings with their own links stay apart.
    row('workable', { url: 'https://apply.workable.com/acme/j/AAAA1111/', title: 'Engineer' }),
    row('workable', { url: 'https://apply.workable.com/acme/j/BBBB2222/', title: 'Engineer' }),
  ];
  const out = combine(rows, { modes });
  assert.equal(out.items.length, 4);
  const shared = out.items.find((x) => x.item.sources!.length === 2)!.item;
  assert.deepEqual(shared.sources!.map((s) => s.source), ['research:himalayas', 'research:jobicy'], 'both credited');
  assert.ok(out.items.every((x) => x.item.similar === 3), 'same title at the same employer is only flagged');
  assert.equal(out.drops.dupe, 1);
});

test('a board copy and the employer’s posting with the same stated requisition are one role, shown by the employer’s link', () => {
  const out = combine([
    row('jobicy', { url: 'https://jobicy.com/jobs/9999-engineer', rid: 'R-1234' }),
    row('himalayas', { url: 'https://careers.acme.com/jobs/engineer-r-1234', rid: 'R-1234' }),
  ], { modes });
  assert.equal(out.items.length, 1);
  assert.equal(out.items[0].item.url, 'https://careers.acme.com/jobs/engineer-r-1234');
  assert.equal(out.items[0].item.source, 'research:himalayas');
});

test('a restriction from any source wins over another source’s looser data', () => {
  const url = 'https://boards.greenhouse.io/acme/jobs/5';
  assert.equal(combine([row('a', { url }), row('b', { url, c: { mode: 'us' } })], { modes }).items[0].item.mode, 'us');
  const out = combine([row('a', { url }), row('b', { url, c: { drop: 'elsewhere' } })], { modes });
  assert.equal(out.items.length, 0);
  assert.equal(out.drops.elsewhere, 1);
});

test('each source expires on its own; the role stays while one may keep it', () => {
  const a = { source: 'research:a', url: 'https://jobicy.com/jobs/1', expiresAt: '2026-12-20T00:00:00.000Z' };
  const b = { source: 'research:b', url: 'https://boards.greenhouse.io/acme/jobs/1', expiresAt: '2027-01-20T00:00:00.000Z' };
  const item = withSources({ title: 'Engineer' } as { title: string; platform?: string }, [a, b]);
  assert.equal(item.expiresAt, b.expiresAt);
  const later = pruneSources(item, Date.parse('2026-12-25T00:00:00Z'));
  assert.deepEqual(later!.sources.map((s: any) => s.source), ['research:b']);
  assert.equal(pruneSources(item, Date.parse('2027-02-01T00:00:00Z')), null);
  const own: any = { id: 5, url: 'https://boards.greenhouse.io/acme/jobs/1' };
  assert.equal(pruneSources(own), own, 'Borderless’s own postings have no sources and never expire this way');
});

test('what each provider adds does not depend on provider order (#167)', () => {
  const L = (n: number) => `https://boards.greenhouse.io/acme/jobs/${n}`;
  const rows = [
    row('a', { url: L(1) }), row('a', { url: L(2) }), row('a', { url: L(3), c: { mode: 'unverified' } }), row('a', { url: L(9), c: { drop: 'expired' } }),
    row('b', { url: L(2) }), row('b', { url: L(4) }), row('b', { url: L(4) + '?utm_source=b' }),
    row('c', { url: L(5) }),
  ];
  const seenBefore = new Set(dedupeKeys({ url: L(5) }));
  const go = (rs: typeof rows) => combine(rs, { modes, isSeen: (keys) => keys.some((k) => seenBefore.has(k)) });
  const x = go(rows), y = go([...rows].reverse());
  for (const p of ['a', 'b', 'c']) assert.deepEqual(x.per.get(p), y.per.get(p), p);
  assert.deepEqual(x.items.map((i) => i.item.url).sort(), y.items.map((i) => i.item.url).sort());
  assert.deepEqual(x.per.get('a'), { results: 4, eligible: 3, unique: 2, dupes: 1, unresolved: 1, stale: 1, kept: 3 });
  assert.deepEqual(x.per.get('b'), { results: 3, eligible: 3, unique: 1, dupes: 2, unresolved: 0, stale: 0, kept: 2 });
  assert.deepEqual(x.per.get('c'), { results: 1, eligible: 1, unique: 0, dupes: 1, unresolved: 0, stale: 0, kept: 1 }, 'seen before is not new');
});

test('groups are the same whatever order rows arrive in', () => {
  const rows = ['x', 'y', 'z'].map((k, i) => ({ k, keys: i === 1 ? ['k1', 'k2'] : i === 0 ? ['k1'] : ['k2'] }));
  assert.equal(groupRows(rows, (r) => r.keys).length, 1, 'joined through a shared key');
  assert.equal(groupRows([...rows].reverse(), (r) => r.keys).length, 1);
});

test('provider reports: denominators, no ranking on tiny samples, skips are not errors (#167)', () => {
  assert.equal(report(null).state, 'none');
  assert.equal(report(part({ runs: 0, skipped: 4 })).state, 'none');
  assert.equal(report(part({ runs: 2, finished: 2, evaluated: 2, eligible: 0, results: 5 })).state, 'empty');
  const thin = report(part({ runs: 2, finished: 2, errors: 1, evaluated: 2, eligible: 40, unique_new: 30, dupes: 10, usd_evaluated: 0.3 }));
  assert.equal(thin.state, 'thin');
  assert.equal(thin.failureRate, 0.5);
  const big = (o?: any): any => ({ runs: 6, finished: 6, errors: 0, skipped: 9, evaluated: 6, results: 100, eligible: 50, unique_new: 20, dupes: 30, unresolved: 5, stale: 4, usd_evaluated: 0.4, ...o });
  const r = report(big());
  assert.equal(r.state, 'ok'); assert.equal(r.failureRate, 0); assert.equal(r.dupeShare, 0.6); assert.equal(r.staleShare, 0.04);
  assert.ok(Math.abs(r.costPerUnique! - 0.02) < 1e-9);
  const list = [
    { id: 'z', report: report(big({ unique_new: 20 })) },
    { id: 'a', report: report(big({ unique_new: 20, usd_evaluated: 0.2 })) },
    { id: 'tiny', report: thin },
    { id: 'm', report: report(big({ unique_new: 30 })) },
  ];
  assert.deepEqual(rank(list), ['m', 'a', 'z']);
  assert.deepEqual(rank([...list].reverse()), ['m', 'a', 'z'], 'not by list order');
});

test('budget: automation stops at the limit; a manual run that could pass it needs a deliberate override (#165)', () => {
  const est = { low: 0.01, high: 0.08 };
  assert.equal(mayDispatch({ manual: false, cap: 0.25, spent: 0.1, est }), null);
  assert.equal(mayDispatch({ manual: false, cap: 0.25, spent: 0.25, est })!.stop, true);
  assert.equal(mayDispatch({ manual: false, cap: 0.25, spent: 0.245, est })!.override, false, 'no override for automatic runs');
  assert.equal(mayDispatch({ manual: true, cap: 0.25, spent: 0.1, est }), null);
  const m = mayDispatch({ manual: true, cap: 0.25, spent: 0.2, est })!;
  assert.ok(m.stop && m.override);
  assert.equal(mayDispatch({ manual: true, override: true, cap: 0.25, spent: 0.3, est }), null);
  assert.equal(budget(0.25, 0.21).level, 'warn');
  assert.equal(budget(0.25, 0.3).remaining, 0);
  // The server's record from every device counts when it is higher than this browser's.
  assert.ok(Math.abs(spentToday(0.05, [{ stats: part({ usd_today: 0.07 }) }, { stats: part({ usd_today: 0.02 }) }]) - 0.09) < 1e-9);
  assert.equal(spentToday(0.2, [{ stats: null }]), 0.2);
});

test('the cost preview sends nothing and explains every skipped provider', () => {
  const P = (o: any): any => ({ id: 'p', name: 'P', preset: 'jobicy', enabled: true, allowedTools: ['search_jobs'], maxRunsDay: 6, authKind: 'none', stats: null, ...o });
  const pl = plan([P({}), P({ id: 'off', enabled: false }), P({ id: 'q', stats: { today: 6 } }), P({ id: 'tok', authKind: 'bearer' }), P({ id: 'w', preset: 'workable' })], { model: HAIKU, hasToken: () => false });
  assert.deepEqual(pl.run.map((x) => x.p.id), ['p', 'w']);
  assert.deepEqual(pl.skip.map((x) => x.reason), ['run quota used (6/6 today)', 'needs a token']);
  assert.ok(pl.run[1].est.high > pl.run[0].est.high, 'Workable’s large replies cost more');
  assert.ok(pl.low < pl.high);
  const hist = estimate(P({ stats: { priced: 4, usd_min: 0.001, usd_med: 0.002, usd_max: 0.003, model: HAIKU } }), HAIKU);
  assert.equal(hist.basis, 'history');
  assert.equal(estimate(P({ stats: { priced: 4, usd_min: 0.001, usd_med: 0.002, usd_max: 0.003, model: HAIKU } }), OPUS).basis, 'typical', 'history from another model is not used');
  assert.equal(nextRun(part({ on: false }), 3600e3), null);
  assert.equal(nextRun({ on: true, last: '2026-12-17T00:00:00Z' }, 3600e3, Date.parse('2026-12-17T00:10:00Z')), Date.parse('2026-12-17T01:00:00Z'));
});

test('keys and tokens are removed from anything that leaves the browser', () => {
  const s = redact('failed with sk-ant-api03-XYZ for tok_abcdef123 at https://x.test/mcp?key=k123&q=1 Bearer abc.def', ['tok_abcdef123']);
  assert.doesNotMatch(s, /XYZ|tok_abcdef123|k123|abc\.def/);
  assert.match(s, /q=1/);
});

test('compatibility status per provider, with a next step (#163)', () => {
  const base: any = { id: 'x', preset: 'jobicy', allowedTools: ['search_jobs'], compat: { transport: 'sse', auth: 'none', paging: 'cursor', terms: 'documented' }, validatedAt: null };
  assert.equal(compatState(base).status, 'none');
  const unv = compatState({ ...base, validation: { status: 'unverified', checks: [], at: '2026-12-17T00:00:00Z' } });
  assert.match(unv.action!, /Not counted as an outage/);
  assert.equal(compatState({ ...base, validation: { status: 'changed', missing: ['get_job'], checks: [] } }).missing[0], 'get_job');
  assert.match(compatState({ ...base, preset: null, compat: null, validation: { status: 'needs_token', checks: [] } }).action!, /Save a token/);
});
