// The browser's free filters decide what is sent to Claude, so they are tested here too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, passesCodeFilter, eligibility, worthScoring, locationExcerpt, fitExcerpt, profileHash, textLabel } from '../../web/filters.js';
import { cost, estimate, HAIKU, SONNET } from '../../web/claude.js';

const P = { ...DEFAULT_PROFILE, include: ['engineer', 'developer'], exclude: ['intern'], livesIn: 'Philippines' };

test('title filters use whole words and drop office and hybrid roles', () => {
  assert.equal(passesCodeFilter({ title: 'Senior Backend Engineer', location: 'Remote', workplace: 'remote' }, P), true);
  assert.equal(passesCodeFilter({ title: 'Engineering Manager', location: 'Remote' }, P), false, '"engineer" is not a word in "engineering"');
  assert.equal(passesCodeFilter({ title: 'Software Engineer Intern', location: 'Remote' }, P), false);
  assert.equal(passesCodeFilter({ title: 'Engineer', location: 'Remote', workplace: 'hybrid' }, P), false);
  assert.equal(passesCodeFilter({ title: 'Engineer', location: 'Berlin (on-site)' }, P), false);
});

test('eligibility: worldwide yes, office no, own country or region yes, exclusions no, US-only maybe when authorized', () => {
  const L = (scope, regions = []) => ({ scope, regions });
  assert.equal(eligibility(null, P), null);
  assert.equal(eligibility(L('worldwide'), P), 'yes');
  assert.equal(eligibility(L('onsite_or_hybrid'), P), 'no');
  assert.equal(eligibility(L('unclear'), P), 'maybe');
  assert.equal(eligibility(L('regional', ['APAC']), P), 'yes');
  assert.equal(eligibility(L('single_country', ['Philippines']), P), 'yes');
  assert.equal(eligibility(L('regional', ['EMEA']), P), 'no');
  assert.equal(eligibility(L('single_country', ['US']), P), 'no');
  assert.equal(eligibility(L('single_country', ['US']), { ...P, usAuthorized: true }), 'maybe');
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
  assert.equal(worthScoring({ scope: 'single_country', regions: ['US'] }, { ...P, usAuthorized: true }), true);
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
  const { limitFits } = await import('../../web/jobui.js');
  const { regionsFor, upgradeProfile } = await import('../../web/filters.js');
  const L = (scope, regions = []) => ({ scope, regions });
  // A fresh profile assumes no place.
  assert.deepEqual(DEFAULT_PROFILE.regions, []);
  assert.equal(eligibility(L('regional', ['EMEA']), DEFAULT_PROFILE), 'maybe');
  assert.equal(eligibility(L('single_country', ['Germany']), DEFAULT_PROFILE), 'maybe');
  assert.equal(limitFits({ scope: 'country', where: 'United States' }, DEFAULT_PROFILE), 'maybe');
  assert.equal(limitFits({ scope: 'country', where: 'United States' }, null), 'maybe');
  assert.equal(worthScoring(L('regional', ['EMEA']), DEFAULT_PROFILE), true);
  // Germany covers Europe, the Philippines covers APAC.
  const de = { ...DEFAULT_PROFILE, livesIn: 'Germany' }, ph = { ...DEFAULT_PROFILE, livesIn: 'Philippines' };
  assert.ok(regionsFor('Germany').includes('europe'));
  assert.equal(eligibility(L('regional', ['Europe']), de), 'yes');
  assert.equal(eligibility(L('regional', ['EMEA']), de), 'yes');
  assert.equal(eligibility(L('regional', ['APAC']), de), 'no');
  assert.equal(limitFits({ scope: 'region', where: 'Europe' }, de), 'yes');
  assert.equal(eligibility(L('regional', ['APAC']), ph), 'yes');
  assert.equal(eligibility(L('regional', ['Europe']), ph), 'no');
  assert.equal(limitFits({ scope: 'country', where: 'United States' }, ph), 'no');
  // A US citizen abroad: US-only roles are a maybe, not a yes.
  assert.equal(limitFits({ scope: 'country', where: 'United States' }, { ...ph, usAuthorized: true }), 'maybe');
  assert.equal(eligibility(L('single_country', ['United States']), { ...ph, usAuthorized: true }), 'maybe');
  // A broad word in your regions never opens a listing limited somewhere else.
  assert.equal(eligibility(L('regional', ['Americas (global team)']), { ...ph, regions: ['global', 'worldwide'] }), 'no');
  // Profiles saved with the old APAC default move to the neutral one; your own regions stay.
  assert.deepEqual(upgradeProfile({ livesIn: '', regions: ['worldwide', 'anywhere', 'global', 'apac', 'asia', 'asia pacific', 'southeast asia'] }).regions, []);
  assert.deepEqual(upgradeProfile({ livesIn: 'Philippines', regions: ['apac', 'latam'] }).regions, ['apac', 'latam']);
});
