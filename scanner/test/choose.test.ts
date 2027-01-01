// "Help me choose" (#414): what is offered first, what never is, and what is said about it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optionsOf, rankOptions, reasonsFor, stepsFor } from '../../web/choose.ts';
import { DEFAULT_PROFILE } from '../../web/filters.ts';
import type { OptionInput, Posting } from '../../web/choose.ts';
import type { Fit, JobRecord, OpenRole, Profile } from '../../web/types.ts';

const role = (id: number, x: Partial<OpenRole> = {}): OpenRole => ({ id, title: 'Backend Engineer', location: 'Remote - Worldwide', workplace: 'remote', firstSeen: '2026-12-10', hash: 'h', limit: null, companies: ['globex'], platform: 'greenhouse', ...x });
const rec = (id: number, x: Partial<JobRecord> = {}): JobRecord => ({ key: String(id), id, title: 'Backend Engineer', ...x });
const profile: Profile = { ...DEFAULT_PROFILE, categories: [], include: [], exclude: [], livesIn: 'Philippines' };
const NOW = Date.parse('2026-12-17T08:00:00Z');
const input = (open: OpenRole[], jobs: JobRecord[] = [], x: Partial<OptionInput> = {}): OptionInput => ({ open, candidates: open, T: { jobs: Object.fromEntries(jobs.map((j) => [j.key, j])), opens: [] }, profile, labelOf: () => null, fitOf: () => null, isHidden: () => false, companyName: (id) => id, worked: new Set(), ...x });
const order = (x: OptionInput, more: Partial<Parameters<typeof rankOptions>[1]> = {}) => rankOptions(optionsOf(x), { profile, now: NOW, ...more }).map((o) => o.key);
const fit = (score: number): Fit => ({ score, summary: 'Close.', verdict: 'good', strengths: [], gaps: [] });
const post = (x: Partial<Posting> = {}): Posting => ({ text: 'We use React.', facts: null, location: null, workplace: null, closed: false, skills: { rows: [], have: 0, total: 0 }, ...x });

test('what you started comes first, then what you saved, then the strongest of the rest', () => {
  const x = input([role(1), role(2), role(3), role(4)], [rec(2, { savedAt: '2026-12-11T00:00:00Z' }), rec(3)], { worked: new Set(['3']), fitOf: (id) => (id === 4 ? fit(92) : null) });
  assert.deepEqual(order(x), ['3', '2', '4', '1']);
});

test('never one you answered, hid, cannot be hired for, or whose posting has closed', () => {
  const x = input([role(1), role(2), role(3), role(4, { location: 'Remote - Germany' }), role(5), role(6)], [rec(1, { appliedAt: 'unknown' }), rec(2, { decision: { reason: 'salary', at: '2026-12-11T00:00:00Z' }, savedAt: '2026-12-11T00:00:00Z' })], { isHidden: (j) => j.id === 3 });
  assert.deepEqual(order(x, { postings: new Map([['5', post({ closed: true })]]) }), ['6']);
  assert.deepEqual(order(x, { postings: new Map([['5', post({ untracked: '2026-12-10' })]]) }), ['6'], 'nor one whose board is not read any more (#487)');
  assert.deepEqual(order(input([])), []);
});

test('a role you saved is offered also when your title filters leave it out', () => {
  assert.deepEqual(order({ ...input([role(1), role(2)], [rec(2, { savedAt: '2026-12-11T00:00:00Z' })]), candidates: [] }), ['2']);
});

test('the kinds of job you apply to, and skills your résumé shows, move a role up', () => {
  const x = input([role(1, { title: 'Customer Support Specialist' }), role(2), role(3)]), cat = optionsOf(x)[1].job.cats![0];
  assert.equal(order(x, { usual: { [cat]: 1 } }).at(-1), '1');
  assert.equal(order(x, { postings: new Map([['3', post({ skills: { rows: [], have: 5, total: 5 } })]]) })[0], '3');
});

test('what is not known says so, and nothing is asked of an AI', () => {
  const [o] = optionsOf(input([role(1)])), by = (p: Posting | null, hasResume = true) => Object.fromEntries(reasonsFor(o, p, { profile, hasResume }).map((r) => [r.key, r]));
  const none = by(null);
  assert.equal(none.where.mark, 'yes');
  assert.deepEqual([none.skills.mark, none.pay.mark, none.wants.mark, none.fit], ['unknown', 'unknown', 'unknown', undefined]);
  assert.match(by(post(), false).skills.text, /Add a résumé/);
  const two = by(post({ skills: { rows: [], have: 1, total: 4 } })).skills;
  assert.equal(two.mark, 'part'); assert.equal(two.text, '1 of the 4 it names is in your résumé.');
});

test('a role without an open listing is still explained from its posting', () => {
  const o = { job: { title: 'Designer' }, key: 'x', role: null, r: null, stage: 'new' as const, label: null, fit: null, place: null };
  assert.equal(reasonsFor(o, null, { profile, hasResume: true })[0].mark, 'unknown');
  assert.equal(reasonsFor(o, post({ location: 'Berlin, on-site', workplace: 'onsite' }), { profile, hasResume: true })[0].mark, 'no');
});

test('the steps left follow what you did', () => {
  assert.deepEqual(stepsFor(null, {}).map((s) => s.done), [false, false, false, false]);
  const r = rec(1, { docs: { resume: 'd' } });
  assert.deepEqual(stepsFor(r, { opens: [{ at: '', key: '1', kind: 'read' }] }).map((s) => s.done), [true, true, false, false]);
});
