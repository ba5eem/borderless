// Is it worth applying? (#501): the scores, filters and sorts, on made-up roles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageOf, byScore, cleanWeights, createIndex, rolePasses, scoreCompany, scoreRole, skillKeys, WEIGHTS, wordOf } from '../../web/effort.ts';
import type { EffortContext, EffortFilters, EffortRole } from '../../web/effort.ts';
import type { Company, OpenRoles, RoleAsks, SomeProfile } from '../../web/types.ts';
import { ageShows, daysOld } from '../../web/age.ts';
import { packAsks, unpackAsks } from '../../web/asks.ts';
import { appliesDirect } from '../../web/listing.ts';

const TODAY = '2027-01-02';
const asks = (o: Partial<RoleAsks> = {}): RoleAsks => ({ years: null, degree: null, cover: null, test: null, stages: null, extra: [], reader: null, baseline: false, skills: [], ...o });
const role = (o: Partial<EffortRole> = {}): EffortRole => ({ id: 1, title: 'Software Engineer', location: 'Remote, Worldwide', workplace: 'remote', limit: null, firstSeen: '2027-01-01', asks: asks(), ...o });
const small = { sizeIdx: 1, size: '11-50', open: 3 }, big = { sizeIdx: 6, size: '10000+', open: 300 }, unsized = { sizeIdx: 7, size: 'unknown', open: null };
const profile = { stack: ['React', 'Postgres', 'NodeJS'], level: 'senior', categories: [], languages: [], citizenship: [], livesIn: 'Cebu, Philippines' } as unknown as SomeProfile;
const ctx: EffortContext = { profile, today: TODAY };
const off: EffortFilters = { fDiff: 'all', fDegree: 'all', fYears: 'all', fLetter: 'all', fTest: 'all', fTime: 'all', fMatch: 'all', fPlace: 'all', fAge: 'all' };
const diff = (r: EffortRole, c = small) => scoreRole(r, c, ctx).difficulty.value!;

test('what a posting asks makes it harder; a big employer alone does not make it hard', () => {
  const easy = role({ title: 'Support Agent', asks: asks({ cover: 'no', degree: { level: 'none', need: 'required' }, years: 1 }) });
  const hard = role({ title: 'Principal Engineer', asks: asks({ years: 10, degree: { level: 'phd', need: 'required' }, cover: 'asked', test: 'takehome', stages: 6 }) });
  assert.ok(diff(easy) <= 25, `${diff(easy)}`);
  assert.ok(diff(hard) > 75, `${diff(hard)}`);
  assert.equal(wordOf('difficulty', diff(hard)), 'Very hard');
  assert.ok(diff(easy, big) - diff(easy, small) < 12 && diff(easy, big) < 50);
  assert.equal(diff(hard, big) > diff(easy, big), true);
});

test('what is not known moves no score and is listed as missing', () => {
  const a = asks({ years: 5, cover: 'asked' });
  const s = scoreRole(role({ title: 'Something', asks: a }), unsized, ctx, { explain: true }).difficulty;
  assert.equal(s.value, Math.round((50 * 3 + 75 * 1.5) / 4.5)); // only the two that are known
  assert.ok(s.missing.includes('Degree') && s.missing.includes('Company size'));
  assert.deepEqual(s.factors.map((f) => f.key), ['years', 'cover']);
  assert.ok(s.known < 0.5);
  // Nothing of the role itself: no number, whatever the size.
  assert.equal(scoreRole(role({ title: 'Something', asks: null }), big, ctx).difficulty.value, null);
  const none = scoreRole(role({ title: 'Something', asks: null }), unsized, { ...ctx, profile: null });
  assert.deepEqual([none.match.value, none.time.value, none.worth.value], [null, null, null]);
});

test('a role open when its board was first read has no known age, until it is old anyway', () => {
  const at = (firstSeen: string, baseline: boolean) => scoreRole(role({ firstSeen, asks: asks({ baseline }) }), small, ctx, { explain: true }).review;
  assert.ok(at('2027-01-01', true).missing.includes('How new it is'));
  assert.ok(at('2027-01-01', false).factors.some((f) => f.key === 'age'));
  assert.match(at('2026-10-01', true).factors.find((f) => f.key === 'age')!.says, /at least/);
});

test('a posting without a text: its age is known as for any other, and its silence is no answer (#524)', () => {
  const bare = (baseline: boolean, skills: number[] = [], o: Partial<EffortRole> = {}) => role({ title: 'Something', asks: unpackAsks(packAsks(null, { baseline, skills }), ['react', 'java']), ...o });
  const fresh = bare(false), there = bare(true, [], { firstSeen: '2026-12-30' }), unknown = role({ asks: null });
  assert.deepEqual([daysOld(fresh, TODAY), ageShows(fresh, '7', TODAY), ageOf(fresh, TODAY)], [1, true, { days: 1, least: false }]);
  for (const r of [there, unknown]) assert.deepEqual([daysOld(r, TODAY), ageShows(r, '30', TODAY), ageOf(r, TODAY)], [null, false, null], 'both say that it is not known');
  const s = (r: EffortRole) => scoreRole(r, small, ctx, { explain: true });
  assert.ok(s(bare(false, [0])).match.value! > s(bare(false, [1])).match.value!, 'the skills in the title are matched');
  assert.deepEqual([s(bare(false, [0])).difficulty.value, s(fresh).time.value], [null, null], 'a word in the title does not make it easy');
  assert.ok(s(fresh).time.missing.includes('The text of the posting'));
  for (const f of [{ fYears: '2' }, { fTest: 'no' }, { fLetter: 'no' }, { fDegree: 'none' }]) assert.equal(rolePasses(fresh, s(fresh), { ...off, ...f }), false, JSON.stringify(f));
});

test('match: your skills by the words you use for them, and your level', () => {
  assert.deepEqual([...skillKeys(['React', 'Postgres', 'NodeJS', 'Basket weaving'])].length, 3);
  const keys = [...skillKeys(['React', 'Postgres', 'NodeJS'])];
  const yes = scoreRole(role({ title: 'Senior Software Engineer', asks: asks({ skills: keys }) }), small, ctx).match.value!;
  const no = scoreRole(role({ title: 'VP of Engineering', asks: asks({ skills: [...skillKeys(['Java', 'Kubernetes'])] }) }), small, ctx).match.value!;
  assert.ok(yes === 100 && no < 40, `${yes} ${no}`);
});

test('a role you cannot be hired for has no overall score, however easy', () => {
  const s = scoreRole(role({ location: 'Remote, Germany only', limit: { where: 'Germany' } }), small, ctx);
  assert.match(s.blocked!, /Not open/);
  assert.equal(s.worth.value, null);
  assert.ok(scoreRole(role({ asks: asks({ years: 3 }) }), small, ctx).worth.value! > 50);
  // Its employer and its date alone rank nothing.
  assert.equal(scoreRole(role(), small, ctx).worth.value, null);
});

test('the weights you set change the overall score, and damaged ones are put right', () => {
  const r = role({ asks: asks({ years: 10, cover: 'asked', test: 'takehome', reader: 'person' }) });
  const only = (k: keyof typeof WEIGHTS) => scoreRole(r, small, { ...ctx, weights: { ...WEIGHTS, match: 0, effort: 0, competition: 0, review: 0, fresh: 0, place: 0, [k]: 5 } }).worth.value!;
  assert.ok(only('review') > only('effort'));
  assert.deepEqual(cleanWeights({ match: 9, effort: -1, review: 'x', other: 4 }), { ...WEIGHTS, match: 5, effort: 0 });
  assert.deepEqual(cleanWeights(null), WEIGHTS);
  assert.deepEqual(cleanWeights(Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, 0]))), WEIGHTS);
});

test('a form that was read gives the time, and is no longer "at least"', () => {
  const field = (label: string, type: 'text' | 'textarea' | 'file', required = true) => ({ name: label, label, type, required, group: 'main' as const });
  const s = scoreRole(role({ form: [field('Name', 'text'), field('Cover letter', 'file'), field('Why us?', 'textarea')] }), small, ctx, { explain: true });
  assert.equal(s.atLeast, false);
  assert.equal(s.time.value, 3 + 6 + 30);
  assert.equal(scoreRole(role(), small, ctx).atLeast, true);
});

test('filters: one role must pass them all; an unread posting passes none that asks about it', () => {
  const pass = (r: EffortRole, f: Partial<EffortFilters>) => rolePasses(r, scoreRole(r, small, ctx), { ...off, ...f });
  assert.ok(pass(role(), { fYears: '2', fTest: 'no', fLetter: 'no', fDegree: 'none' }), 'not mentioned passes, as the choice says');
  assert.ok(!pass(role({ asks: null }), { fYears: '2' }) && !pass(role({ asks: null }), { fTest: 'no' }) && pass(role({ asks: null }), {}));
  assert.ok(!pass(role({ asks: asks({ years: 6 }) }), { fYears: '5' }));
  assert.ok(pass(role({ asks: asks({ degree: { level: 'phd', need: 'preferred' } }) }), { fDegree: 'bachelor' }));
  assert.ok(!pass(role({ asks: asks({ degree: { level: 'master', need: 'required' } }) }), { fDegree: 'bachelor' }));
  assert.ok(pass(role({ asks: asks({ test: 'test' }) }), { fTest: 'yes' }));
  assert.ok(pass(role(), { fPlace: 'worldwide' }) && !pass(role({ location: 'Remote, Germany only', limit: { where: 'Germany' } }), { fPlace: 'you' }));
  // Posted in the last day (#512): the employer's day goes before the first-seen one, and an unknown day is not new.
  assert.ok(pass(role(), { fAge: '1' }) && !pass(role({ posted: '2026-12-20' }), { fAge: '7' }) && pass(role({ posted: '2026-12-20' }), { fAge: '14' }));
  assert.ok(!pass(role({ asks: asks({ baseline: true }) }), { fAge: '30' }) && !pass(role({ asks: null }), { fAge: '30' }));
  assert.ok(!pass(role({ asks: asks({ cover: 'asked' }) }), { fTime: '30' }) && pass(role(), { fTime: '15' }));
});

test('an employer: the middle of its roles, the best one for match and overall, and unknown last both ways', () => {
  const roles = [1, 5, 10].map((years, i) => role({ id: i, title: 'Something', asks: asks({ years }) }));
  const c = scoreCompany(small, roles, ctx), each = c.roles.map((r) => r.score);
  assert.equal(c.difficulty.value, each[1].difficulty.value);
  assert.deepEqual([c.difficulty.lo, c.difficulty.hi], [each[0].difficulty.value, each[2].difficulty.value]);
  assert.equal(c.worth.value, Math.max(...each.map((s) => s.worth.value!)));
  const office = scoreCompany(small, [role({ workplace: 'onsite', location: 'Berlin' })], ctx);
  assert.deepEqual([office.of, office.difficulty.value, office.best], [0, null, null]);
  for (const high of [true, false]) assert.ok(byScore(office.difficulty, c.difficulty, high) > 0 && byScore(c.difficulty, null, high) < 0);
});

test('the index works a company out again only when something it rests on changed', () => {
  const open = Object.assign([{ ...role(), companies: ['a'], hash: 'x', platform: 'lever' }], { pages: { b: [['Designer', null]] } }) as unknown as OpenRoles;
  let list: OpenRoles | null = null, mark = 0, cat = 'all';
  const ix = createIndex({ open: () => list, profile: () => profile, today: () => TODAY, weights: () => WEIGHTS, cat: () => cat, labelOf: () => null, fitOf: () => null, marks: () => [mark] });
  const a = { id: 'a', ...small } as Company, b = { id: 'b', ...small } as Company;
  assert.equal(ix.of(a), null);
  list = open;
  const first = ix.of(a);
  assert.ok(first && ix.of(a) === first);
  cat = 'design'; assert.equal(ix.of(a)!.of, 0);
  cat = 'all'; assert.equal(ix.of(a), first);
  mark++; assert.notEqual(ix.of(a), first);
  assert.equal(ix.of(b)!.time.value, null); // a title off a careers page: its text was never read
  ix.setForm(1, [{ name: 'n', label: 'Name', type: 'text', required: true, group: 'main' }]);
  assert.equal(ix.role(1, a)!.score.atLeast, false);
});

test('applies direct: not through somebody else’s platform', () => {
  assert.ok(appliesDirect({ tracked: 'board', atsWarning: false, flags: [] }));
  assert.ok(!appliesDirect({ tracked: 'page', atsWarning: false, flags: ['no_direct_careers_page_jobs_url_is_third_party_platform'] }));
  assert.ok(!appliesDirect({ tracked: 'none', atsWarning: false, flags: [] }));
});
