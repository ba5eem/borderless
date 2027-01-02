// How the verification loop is measured before it may propose anything (#596): the sample and the bar are fixed beforehand,
// each kind of error is counted apart, and nothing unmeasured passes. The answers here are made up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BAR, checks, compare, readSample, show, stopTimes, waiting, type Judged, type Sample } from '../verify/sample.ts';
import { readSeed } from '../src/catalog.ts';
import { part } from './make.ts';
import type { RunRow } from '../loop/log.ts';
import type { Verdict } from '../verify/agent.ts';

const sample = (ids: string[], bar = {}): Sample => ({ drawnAt: '2027-01-02T00:00:00.000Z', rule: '', bar: { ...BAR, finished: ids.length, proven: 1, ...bar }, companies: ids.map((id) => ({ id, name: id, website: '', careers: null, need: 0, was: null })) });
const row = (company: string, verdict: string, o: Partial<RunRow> = {}) => part<RunRow>({ id: `v-${company}`, kind: 'verify', at: '2027-01-04T10:00:00.000Z', company, verdict, proof: verdict === 'unclear' ? null : 'the quote is on the page', why: null, usd: 0.1, seconds: 20, fingerprint: 'a', ...o });
const says = (o: Record<string, Verdict>, quotes: Judged['quotes'] = {}): Judged => ({ answers: Object.fromEntries(Object.entries(o).map(([k, verdict]) => [k, { verdict, url: '', note: '', at: '2027-01-03T00:00:00.000Z' }])), quotes });
const yes = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, { run: `v-${id}`, supports: true, note: '' }]));

test('the sample in the repository: 30 companies the loop wants to check, and a bar that allows no false "worldwide"', () => {
  const s = readSample()!, seed = new Map(readSeed().map((c) => [c.id, c]));
  assert.equal(new Set(s.companies.map((c) => c.id)).size, 30);
  for (const c of s.companies) { const now = seed.get(c.id); if (now) assert.ok(now.website && c.website, c.id); }
  const why = s.companies.map((c) => c.need ?? 9);
  assert.deepEqual(why, [...why].sort(), 'in the loop\'s own order');
  assert.deepEqual(s.bar, BAR);
});

test('only finished checks since the draw count, the last one of each company; the rest still wait', () => {
  const s = sample(['a', 'b', 'c']), log = [row('a', 'unclear', { at: '2026-12-01T00:00:00.000Z' }), row('b', 'unclear', { stopped: 'switch' }), row('c', 'unclear'), row('c', 'regional_only', { id: 'later' }), row('other', 'unclear')];
  assert.deepEqual(waiting(s, log), ['a', 'b']);
  assert.equal(checks(s, log).last.get('c')!.id, 'later');
  assert.equal(checks(s, log).stopped.length, 1);
});

test('each kind of error is counted apart, and one false "worldwide" keeps drafts off', () => {
  const s = sample(['ok', 'false', 'lost', 'shy', 'bad']), log = [row('ok', 'worldwide_confirmed'), row('false', 'worldwide_confirmed'), row('lost', 'regional_only', { proof: null, why: 'the page could not be read' }), row('shy', 'unclear'), row('bad', 'hybrid_or_onsite')];
  const j = says({ ok: 'worldwide_confirmed', false: 'regional_only', lost: 'regional_only', shy: 'regional_only', bad: 'hybrid_or_onsite' }, { ...yes('ok', 'false'), bad: { run: 'v-bad', supports: false, note: 'Another team.' } });
  const { n, met } = compare(s, log, j);
  assert.deepEqual([n.right, n.wrong, n.unclear, n.proven, n.provenRight, n.falseWorldwide, n.falseWorldwideProven, n.badQuotes, n.rightRefused, n.unreadable], [3, 1, 1, 3, 2, 1, 1, 1, 1, 1]);
  assert.deepEqual([n.usd.toFixed(2), n.usdPerCompany!.toFixed(2), n.usdPerRight!.toFixed(2), n.seconds], ['0.50', '0.10', '0.25', 20]);
  assert.equal(met, false);
  const text = show(compare(s, log, j));
  assert.match(text, /\| regional_only \| 1 \| 1 \| 0 \| 1 \|/);
  assert.match(text, /NO {3}1 false "hires worldwide" with a proof \(0 allowed\)/);
  assert.match(text, /\| bad \| v-bad \| hybrid_or_onsite \| hybrid_or_onsite \| accepted, but does not support it \|/);
});

test('the bar is met only when all was measured: every company, every quote, and no answer given after Claude\'s', () => {
  const s = sample(['a', 'b']), log = [row('a', 'worldwide_confirmed'), row('b', 'unclear')], j = says({ a: 'worldwide_confirmed', b: 'unclear' }, yes('a'));
  assert.equal(compare(s, log, j).met, true);
  assert.equal(compare(s, log, { ...j, quotes: {} }).met, false, 'a quote nobody judged');
  assert.equal(compare(s, log, { ...j, quotes: { a: { run: 'an-older-run', supports: true, note: '' } } }).met, false, 'a word on another run\'s quote');
  assert.equal(compare(s, log.slice(0, 1), j).met, false, 'a company not checked');
  assert.equal(compare(s, log, says({ a: 'worldwide_confirmed' }, yes('a'))).met, false, 'a company the owner did not answer');
  const late = structuredClone(j); late.answers.a!.at = '2027-01-05T00:00:00.000Z';
  assert.deepEqual([compare(s, log, late).n.late, compare(s, log, late).met], [1, false]);
  const nothing = compare(s, [], { answers: {}, quotes: {} });
  assert.equal(nothing.met, false);
  assert.match(show(nothing), /Cost of an answer both proven and right \| not measured/);
  assert.match(show(compare(s, [log[0]!, row('b', 'unclear', { fingerprint: 'z' })], j)), /MORE THAN ONE/);
});

test('how long a run went on after the switch was turned off', () => {
  const stopped = row('a', 'unclear', { stopped: 'switch', at: '2027-01-04T10:00:42.000Z' });
  const ev = (event: string, created_at: string, label?: string) => ({ event, created_at, ...(label ? { label: { name: label } } : {}) });
  assert.deepEqual(stopTimes([stopped, row('b', 'unclear')], [ev('closed', '2027-01-01T00:00:00Z'), ev('unlabeled', '2027-01-04T10:00:30Z', 'verify:diagnose'), ev('unlabeled', '2027-01-04T10:00:40Z', 'loop:pr'), ev('closed', '2027-01-04T10:05:00Z')]), [{ run: 'v-a', seconds: 12 }]);
  assert.deepEqual(stopTimes([stopped], []), [{ run: 'v-a', seconds: null }]);
});

test('the workflow can check the sample, and such a run never proposes anything', () => {
  const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(read('../../.github/workflows/verify.yml'), /options: \[companies, sample, evals\]/);
  assert.match(read('../verify/run.ts'), /if \(o\.what === 'sample'\) \{[^\n]*\n\s+mode = 'diagnose';/);
});
