// The browser's free filters decide what is sent to Claude, so they are tested here too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, passesCodeFilter, eligibility, worthScoring, locationExcerpt, fitExcerpt, profileHash, textLabel, reachKind } from '../../web/filters.ts';
import { cost, estimate, HAIKU, SONNET } from '../../web/claude.ts';
import type { LabelScope, PlacedJob, SomeProfile } from '../../web/types.ts';

const P = { ...DEFAULT_PROFILE, include: ['engineer', 'developer'], exclude: ['intern'], livesIn: 'Philippines' };

test('title filters use whole words and drop office and hybrid roles', () => {
  assert.equal(passesCodeFilter({ title: 'Senior Backend Engineer', location: 'Remote', workplace: 'remote' }, P), true);
  assert.equal(passesCodeFilter({ title: 'Engineering Manager', location: 'Remote' }, P), false, '"engineer" is not a word in "engineering"');
  assert.equal(passesCodeFilter({ title: 'Software Engineer Intern', location: 'Remote' }, P), false);
  assert.equal(passesCodeFilter({ title: 'Engineer', location: 'Remote', workplace: 'hybrid' }, P), false);
  assert.equal(passesCodeFilter({ title: 'Engineer', location: 'Berlin (on-site)' }, P), false);
});

test('eligibility: worldwide yes, office no, own country or region yes, exclusions no, US-only maybe when authorized', () => {
  const L = (scope: LabelScope, regions: string[] = []) => ({ scope, regions });
  assert.equal(eligibility(null, P), null);
  assert.equal(eligibility(L('worldwide'), P), 'yes');
  assert.equal(eligibility(L('onsite_or_hybrid'), P), 'no');
  assert.equal(eligibility(L('unclear'), P), 'maybe');
  assert.equal(eligibility(L('regional', ['APAC']), P), 'yes');
  assert.equal(eligibility(L('single_country', ['Philippines']), P), 'yes');
  assert.equal(eligibility(L('regional', ['EMEA']), P), 'no');
  assert.equal(eligibility(L('single_country', ['US']), P), 'no');
  assert.equal(eligibility(L('single_country', ['US']), { ...P, where: { us: true } }), 'maybe');
  assert.equal(eligibility(L('single_country', ['US']), { ...P, regions: ['australia'] }), 'no', '"us" is not inside "australia"');
  assert.equal(eligibility(L('regional', ['Worldwide except Philippines']), P), 'no', 'explicitly excluded country must not match');
  assert.equal(eligibility(L('regional', ['Worldwide (excluding Cuba)']), P), 'yes', 'non-excluded country still matches');
  assert.equal(eligibility(L('regional', ['Pacific']), P), 'no', 'ambiguous "Pacific" must not match "asia pacific"');
});

test('only yes, and maybe when the profile allows it, go on to scoring', () => {
  assert.equal(worthScoring({ scope: 'worldwide' }, P), true);
  assert.equal(worthScoring({ scope: 'unclear' }, P), true);
  assert.equal(worthScoring({ scope: 'unclear' }, { ...P, scoreUnclear: false }), false);
  assert.equal(worthScoring({ scope: 'single_country', regions: ['US'] }, P), false);
  assert.equal(worthScoring({ scope: 'single_country', regions: ['US'] }, { ...P, where: { us: true } }), true);
});

test('excerpts keep short text whole and keep location sentences from long text', () => {
  assert.equal(locationExcerpt('Short.'), 'Short.');
  const filler = 'We build things. '.repeat(400);
  const long = `${filler} You must be located in Canada. ${filler}`;
  const ex = locationExcerpt(long);
  assert.ok(ex.length <= 4000 + 200);
  assert.match(ex, /located in Canada/);
  assert.ok(fitExcerpt(long).length <= 6000 + 50);
});

test('profile hash changes with what Sonnet sees, not with title filters', async () => {
  const a = await profileHash(P);
  assert.equal(a, await profileHash({ ...P, include: ['designer'] }));
  assert.notEqual(a, await profileHash({ ...P, about: 'Eight years of Node.' }));
});

test('claude cost() and estimate() match snapshot model IDs by prefix', () => {
  const usage = { input_tokens: 1_000_000, output_tokens: 1_000_000 };
  assert.equal(cost('claude-haiku-5-5-20261001', usage), cost(HAIKU, usage));
  assert.equal(cost('claude-sonnet-5-5-20261001', usage), cost(SONNET, usage));
  assert.ok(estimate('claude-unknown-model', 4000, 100) > 0);
});

test('a worldwide location with an exception is not open to the excluded place', () => {
  const us = { ...DEFAULT_PROFILE, livesIn: 'United States' }, ph = { ...DEFAULT_PROFILE, livesIn: 'Philippines' };
  const l = textLabel({ location: 'Remote - Anywhere (except United States)' });
  assert.deepEqual(l, { scope: 'regions', regions: ['Anywhere except United States'], src: 'text' });
  assert.equal(eligibility(l, us), 'no');
  assert.equal(eligibility(l, ph), 'yes');
  assert.equal(reachKind({ label: null, location: 'Anywhere except United States' }, us), 'elsewhere');
  assert.equal(reachKind({ label: null, location: 'Anywhere except United States' }, ph), 'worldwide');
  assert.equal(textLabel({ location: 'Worldwide' }).scope, 'worldwide', 'no exception: still worldwide');
});

test('textLabel reads only the location line and marks itself unverified', () => {
  assert.deepEqual(textLabel({ location: 'Remote - Worldwide' }), { scope: 'worldwide', regions: [], src: 'text' });
  assert.deepEqual(textLabel({ location: 'Remote' }), { scope: 'unclear', regions: [], src: 'text' });
  assert.deepEqual(textLabel({ location: '' }), { scope: 'unclear', regions: [], src: 'text' });
  assert.equal(textLabel({ location: 'Berlin', workplace: 'hybrid' }).scope, 'onsite_or_hybrid');
  assert.equal(textLabel({ location: 'London (on-site)' }).scope, 'onsite_or_hybrid');
  assert.deepEqual(textLabel({ location: 'Remote (US or Canada)' }).regions, ['US', 'Canada']);
  assert.equal(eligibility(textLabel({ location: 'Remote, Philippines' }), P), 'yes');
  assert.equal(eligibility(textLabel({ location: 'Remote - Germany' }), P), 'no');
});

test('no country set rules nothing out by place; a country brings its regions (#129)', async () => {
  const { limitFits } = await import('../../web/jobui.ts');
  const { regionsFor, upgradeProfile } = await import('../../web/filters.ts');
  const L = (scope: LabelScope, regions: string[] = []) => ({ scope, regions });
  // A fresh profile assumes no place.
  assert.deepEqual(DEFAULT_PROFILE.regions, []);
  assert.equal(eligibility(L('regional', ['EMEA']), DEFAULT_PROFILE), 'maybe');
  assert.equal(eligibility(L('single_country', ['Germany']), DEFAULT_PROFILE), 'maybe');
  assert.equal(limitFits({ scope: 'country', where: 'United States' } as any, DEFAULT_PROFILE), 'maybe');
  assert.equal(limitFits({ scope: 'country', where: 'United States' } as any, null), 'maybe');
  assert.equal(worthScoring(L('regional', ['EMEA']), DEFAULT_PROFILE), true);
  // Germany covers Europe, the Philippines covers APAC.
  const de = { ...DEFAULT_PROFILE, livesIn: 'Germany' }, ph = { ...DEFAULT_PROFILE, livesIn: 'Philippines' };
  assert.ok(regionsFor('Germany').includes('europe'));
  assert.equal(eligibility(L('regional', ['Europe']), de), 'yes');
  assert.equal(eligibility(L('regional', ['EMEA']), de), 'yes');
  assert.equal(eligibility(L('regional', ['APAC']), de), 'no');
  assert.equal(limitFits({ scope: 'region', where: 'Europe' } as any, de), 'yes');
  assert.equal(eligibility(L('regional', ['APAC']), ph), 'yes');
  assert.equal(eligibility(L('regional', ['Europe']), ph), 'no');
  assert.equal(limitFits({ scope: 'country', where: 'United States' } as any, ph), 'no');
  // Whole words only: India is not in Indiana (#373).
  const india = { ...DEFAULT_PROFILE, livesIn: 'India' };
  assert.equal(limitFits({ scope: 'country', where: 'Indiana, United States' } as any, india), 'no');
  assert.equal(limitFits({ scope: 'country', where: 'India or Nepal' } as any, india), 'yes');
  // A US citizen abroad: US-only roles are a maybe, not a yes.
  assert.equal(limitFits({ scope: 'country', where: 'United States' } as any, { ...ph, where: { us: true } }), 'maybe');
  assert.equal(eligibility(L('single_country', ['United States']), { ...ph, where: { us: true } }), 'maybe');
  // A broad word in your regions never opens a listing limited somewhere else.
  assert.equal(eligibility(L('regional', ['Americas (global team)']), { ...ph, regions: ['global', 'worldwide'] }), 'no');
  // Profiles saved with the old APAC default move to the neutral one; your own regions stay.
  assert.deepEqual(upgradeProfile({ livesIn: '', regions: ['worldwide', 'anywhere', 'global', 'apac', 'asia', 'asia pacific', 'southeast asia'] }).regions, []);
  assert.deepEqual(upgradeProfile({ livesIn: 'Philippines', regions: ['apac', 'latam'] }).regions, ['apac', 'latam']);
});

test('Where filter: worldwide only by default; US-only, your country and unstated are switches (#where)', async () => {
  const { reachKind, whereShows, upgradeProfile } = await import('../../web/filters.ts');
  const ph = { ...DEFAULT_PROFILE, livesIn: 'Philippines' };
  const k = (job: PlacedJob, pf: SomeProfile = ph) => reachKind(job, pf);
  const shown = (job: PlacedJob, pf: SomeProfile = ph) => whereShows(reachKind(job, pf), pf);
  // Open from anywhere.
  assert.equal(k({ location: 'Remote - Worldwide' }), 'worldwide');
  assert.equal(k({ label: { scope: 'worldwide', regions: [] }, location: 'Remote' }), 'worldwide');
  assert.equal(k({ label: { scope: 'regional', regions: ['Worldwide (excluding Cuba)'] } }), 'worldwide');
  // "France only" read from the description wins over a bare "Remote" location and over Claude.
  assert.equal(k({ location: 'Remote', limit: { where: 'France' } }), 'elsewhere');
  assert.equal(k({ label: { scope: 'worldwide', regions: [] }, location: 'Remote', limit: { where: 'Germany' } }), 'elsewhere');
  // The owner's own reading wins over the text.
  assert.equal(k({ label: { scope: 'worldwide', regions: [], source: 'owner' }, location: 'Remote', limit: { where: 'Germany' } }), 'worldwide');
  assert.equal(k({ location: 'Remote - Poland, Romania' }), 'elsewhere');
  assert.equal(k({ label: { scope: 'regional', regions: ['Worldwide except Philippines'] } }), 'elsewhere');
  // US-only, your own country, not stated, office.
  assert.equal(k({ location: 'Remote', limit: { where: 'United States' } }), 'us');
  assert.equal(k({ location: 'Remote (US or Canada)' }), 'us');
  assert.equal(k({ location: 'Remote, Philippines' }), 'home');
  assert.equal(k({ label: { scope: 'regional', regions: ['APAC'] } }), 'home');
  assert.equal(k({ location: 'Remote' }), 'unstated');
  assert.equal(k({ location: '' }), 'unstated');
  assert.equal(k({ location: 'Remote', workplace: 'hybrid' }), 'office');
  // Worldwide only hides everything but worldwide...
  assert.equal(shown({ location: 'Remote - Worldwide' }), true);
  for (const job of [{ location: 'Remote', limit: { where: 'France' } }, { location: 'Remote', limit: { where: 'United States' } }, { location: 'Remote, Philippines' }, { location: 'Remote' }]) {
    assert.equal(shown(job), false, JSON.stringify(job));
    assert.equal(shown(job, { ...ph, where: { mode: 'anywhere' } }), true, 'Anywhere shows it');
  }
  // ...until a switch adds a kind back, and only that kind.
  const us: SomeProfile = { ...ph, where: { mode: 'worldwide', us: true } };
  assert.equal(shown({ location: 'Remote', limit: { where: 'United States' } }, us), true);
  assert.equal(shown({ location: 'Remote', limit: { where: 'France' } }, us), false);
  assert.equal(shown({ location: 'Remote, Philippines' }, { ...ph, where: { home: true } }), true);
  assert.equal(shown({ location: 'Remote' }, { ...ph, where: { unstated: true } }), true);
  // With no country set, a Philippines-only role is just another country.
  assert.equal(k({ location: 'Remote, Philippines' }, DEFAULT_PROFILE), 'elsewhere');
  // Old profiles: the "US work rights" box no longer forces US-only roles in.
  const up = upgradeProfile({ livesIn: 'Philippines', usAuthorized: true } as any);
  assert.equal((up as any).usAuthorized, undefined);
  assert.deepEqual(up.where, { mode: 'worldwide', us: false, home: false, unstated: false });
  assert.equal(upgradeProfile({ where: { us: true } }).where.mode, 'worldwide');
});

test('a label and a limit in the text both have to fit (#369)', async () => {
  const { reachKind } = await import('../../web/filters.ts');
  const k = (regions: string[], where: string, from: string) => reachKind({ label: { scope: 'regional', regions }, limit: { where } }, { citizenship: from, livesIn: from });
  assert.equal(k(['EMEA'], 'Germany', 'France'), 'elsewhere');
  assert.equal(k(['EMEA'], 'Germany', 'Germany'), 'home');
  assert.equal(k(['United States', 'Canada'], 'Canada', 'US'), 'elsewhere');
  assert.equal(k(['United States', 'Canada'], 'Canada', 'Canada'), 'home');
  assert.equal(k(['France'], 'Europe', 'Germany'), 'elsewhere', 'the other way round too');
  assert.equal(k(['Lyon'], 'France', 'France'), 'home', 'a city says nothing against its country');
  assert.equal(k(['Europe'], 'European time zones', 'Germany'), 'home');
});

test('"excluding US" is open to everyone else, and "global team" is not worldwide (#359)', async () => {
  const { reachKind } = await import('../../web/filters.ts');
  const k = (location: string, livesIn: string) => reachKind({ location }, { livesIn });
  assert.equal(k('Remote, excluding US', 'Philippines'), 'worldwide');
  for (const at of ['US', 'United States', 'USA']) assert.equal(k('Remote, excluding US', at), 'elsewhere', at);
  assert.equal(k('Remote - US (Global team)', 'Philippines'), 'us');
  assert.equal(k('Americas', 'Philippines'), 'us');
  assert.equal(k('Global', 'Philippines'), 'worldwide');
});

test('the Where button names a country once (#385)', async () => {
  const { homeName } = await import('../../web/where.ts');
  assert.equal(homeName({ citizenship: 'US', livesIn: 'United States' }), 'US');
  assert.equal(homeName({ citizenship: 'Germany', livesIn: 'germany' }), 'Germany');
  assert.equal(homeName({ citizenship: 'US', livesIn: 'Philippines' }), 'US & Philippines');
  assert.equal(homeName({ livesIn: 'Bali, Indonesia' }), 'Bali, Indonesia');
  assert.equal(homeName({}), null);
});

test('your places are worked out once for a profile, not for every role; another profile is judged by its own (#537)', () => {
  let asked = 0;
  const p = { ...DEFAULT_PROFILE, get citizenship() { asked++; return 'France'; } };
  const jobs = Array.from({ length: 200 }, (_, i) => ({ location: i % 2 ? 'Remote - France' : 'Remote - Japan', workplace: 'remote' as const }));
  const first = jobs.slice(0, 2).map((j) => reachKind(j, p)), once = asked;
  assert.deepEqual(first, ['elsewhere', 'home']);
  for (const j of jobs) { reachKind(j, p); eligibility(textLabel(j), p, j); }
  assert.equal(asked, once);
  assert.equal(reachKind(jobs[0], { ...DEFAULT_PROFILE, citizenship: 'Japan' }), 'home');
});
