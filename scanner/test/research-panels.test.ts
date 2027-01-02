// What the research panel says about money and runs (web/research/research-panels.ts, #165, #167): the limit, what a run may
// cost, and that a run nobody heard back from, or a skipped one, is not counted as something else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page, seen } from './fake-dom.ts';
import { part } from './make.ts';
import type { Provider, ProviderStats, ResearchRun } from '../../web/research/local.ts';
import type { PreviewOptions } from '../../web/research/research-panels.ts';

page();
const { budgetLine, evalSection, fine, overrideBox, previewSection, runsTable } = await import('../../web/research/research-panels.ts');
const cells = (el: HTMLElement) => seen(el).querySelectorAll('tbody tr').map((r) => r.children.map((c) => c.textContent));
const provider = (id: string, stats: Partial<ProviderStats> | null = null, more: Partial<Provider> = {}) => part<Provider>({ id, name: id.toUpperCase(), stats, ...more });

test('less than a cent is not rounded to nothing', () => { assert.deepEqual([0, 0.0042, 0.01, 1.5].map(fine), ['$0.00', '$0.0042', '$0.01', '$1.50']); });

test('the line about today: within, near and over the limit', () => {
  const line = (spent: number) => { const el = seen(budgetLine(1, spent)); return [el.get('.hl').className, el.textContent.split(' left. ')[0]]; };
  assert.deepEqual(line(0.2), ['hl ok', '● within the limit $0.20 of $1.00 today · $0.80']);
  assert.deepEqual(line(0.85), ['hl warn', '● near the limit $0.85 of $1.00 today · $0.15']);
  assert.deepEqual(line(1.3), ['hl bad', '● limit reached $1.30 of $1.00 today · $0.00'], 'never less than nothing left');
});

const acme = provider('acme'), zed = provider('zed');
const preview = (more: Partial<PreviewOptions> = {}) => seen(previewSection({ pl: { run: [{ p: acme, est: { low: 0.1, high: 0.4, basis: 'typical', runs: 0 }, left: 2 }], skip: [{ p: zed, reason: 'needs a token' }], low: 0.1, high: 0.4 }, model: 'claude-sonnet-5', base: 0.2, cap: 1, next: null, searchesFor: () => ['react remote', 'node'], livesIn: '', onRun: () => {}, onClose: () => {}, ...more }));
test('before a run: what each costs and searches, what is left out and why, and what leaves the browser', () => {
  let ran = 0;
  const v = preview({ onRun: () => { ran++; } });
  assert.deepEqual(v.querySelectorAll('tbody td').map((c) => c.textContent), ['ACME', 'react remote; node', '2', '$0.10–$0.40 *']);
  assert.match(v.textContent, /Left out: ZED \(needs a token\)\./);
  assert.match(v.textContent, /Estimated total: \$0\.10–\$0\.40\. Today’s allowance left: \$0\.80\./);
  assert.match(v.textContent, /\* No history yet with this model/);
  assert.match(v.textContent, /no country \(none set/);
  assert.match(v.textContent, /Automatic runs are off\./);
  assert.ok(!v.textContent.includes('over what is left'));
  assert.match(v.textContent, /The Borderless server gets run counts, tokens used and cost/, 'the owner');
  assert.match(preview({ visitor: true }).textContent, /The Borderless server gets none of it.*stay in this browser/, 'everyone else');
  v.button('Run these now').click();
  assert.equal(ran, 1);
});
test('before a run: the warning when it may pass the limit, and nothing to press when none would run', () => {
  assert.match(preview({ base: 0.8 }).textContent, /The high end is over what is left/);
  assert.match(preview({ livesIn: 'Japan', next: Date.now() }).textContent, /your country \(Japan\).*due now, while a tab is open/);
  const none = preview({ pl: { run: [], skip: [], low: 0, high: 0 }, base: 2 });
  assert.match(none.textContent, /No provider would run now\..*Estimated total: \$0\.00\. Today’s allowance left: \$0\.00/);
  assert.equal(none.button('Run these now').disabled, true);
});

test('over the limit: what it may cost and what is left, and two ways out', () => {
  const said: string[] = [], box = seen(overrideBox({ only: null, low: 0.3, high: 0.3, spent: 0.9, reason: 'This could pass your limit' }, 1, { onRun: () => said.push('run'), onCancel: () => said.push('no') }));
  assert.match(box.textContent, /This could pass your limit\. This run is estimated at about \$0\.30, with \$0\.10 of today’s \$1\.00 left/);
  box.button('Run anyway, this once').click(); box.button('Don’t run').click();
  assert.deepEqual(said, ['run', 'no']);
});

const run = (more: Partial<ResearchRun>): ResearchRun => ({ id: 'r', provider_id: 'acme', state: 'finished', started_at: '2026-12-20T10:00:00Z', ...more });
test('recent runs: how each ended, and a dash for what is not known', () => {
  const t = runsTable([run({ ok: true, results: 1200, input_tokens: 5000, output_tokens: 0, cache_tokens: null, usd: 0.004, kept: 3, unique_new: 2 }), run({ provider_id: 'gone', ok: false, error: 'timeout' }), run({ state: 'abandoned' }), run({ state: 'released', skip_reason: 'over the limit' })], [acme]);
  assert.deepEqual(cells(t).map((r) => r.slice(1)), [
    ['ACME', 'ok · 1,200 found', '5,000', '0', '–', '$0.0040', '3 · 2'],
    ['gone', 'failed', '–', '–', '–', '–', '–'],
    ['ACME', 'unknown', '–', '–', '–', '–', '–'],
    ['ACME', 'skipped: over the limit', '–', '–', '–', '–', '–'],
  ]);
  assert.match(seen(t).querySelectorAll('.hl')[2].title, /may have been billed/);
});
test('recent runs of one provider, at most so many, and none', () => {
  const runs = [run({}), run({ provider_id: 'zed' }), run({}), run({})];
  assert.deepEqual(cells(runsTable(runs, [acme], { only: 'acme', limit: 2 })).map((r) => r.length), [7, 7], 'without the column that would say one name');
  assert.equal(runsTable(runs, [acme], { only: 'other' }).textContent, 'No runs in the last 14 days.');
});

const stats = (more: Partial<ProviderStats>): Partial<ProviderStats> => ({ runs: 5, finished: 4, errors: 1, skipped: 0, unknown: 1, median_ms: 1500, evaluated: 4, results: 20, eligible: 10, unique_new: 2, dupes: 5, unresolved: 1, stale: 2, usd_evaluated: 0.5, since: '2026-12-10T00:00:00Z', ...more });
test('what each provider adds: ranked only with enough to go on, and each rate beside what it is of', () => {
  const got = cells(evalSection([provider('none', { runs: 0, skipped: 3 }), provider('little', stats({ evaluated: 1 })), provider('good', stats({ unique_new: 2 })), provider('best', stats({ unique_new: 5, skipped: 2 })), provider('nothing', stats({ eligible: 0, unique_new: 0 })), provider('never')]));
  assert.deepEqual(got.map((r) => r[0]), ['1. BEST', '2. GOOD', 'LITTLE', 'NEVER', 'NONE', 'NOTHING']);
  assert.deepEqual(got[0], ['1. BEST', '5 (+2 skipped)', '25% of 4', '1.5 s', '5 of 10', '50% · 10% · 10%', '$0.10', 'compared']);
  assert.equal(got[2].at(-1), 'too little history');
  assert.deepEqual([got[3][1], got[4][1]], ['No runs yet', 'Not contacted · 3 skipped (not errors)']);
  assert.deepEqual([got[5][4], got[5][6]], ['no eligible results', '–'], 'no price for each of none');
});
