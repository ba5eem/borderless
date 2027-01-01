// One reading of places for the Where filter, the "open to you" chip, Matches, the remote limit and the reasons (#450, #458).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, eligibility, reachKind, textLabel, worthScoring } from '../../web/filters.ts';
import { remoteLimit } from '../../web/facts.ts';
import { matchState, whereReason } from '../../web/explain.ts';
import { limitFits } from '../../web/jobui.ts';
import { roleReach } from '../../web/evidence.ts';
import { optionsOf } from '../../web/choose.ts';
import type { LabelScope, OpenRole, Profile, Reach } from '../../web/types.ts';

const at = (country: string, more: Partial<Profile> = {}): Profile => ({ ...DEFAULT_PROFILE, citizenship: country, livesIn: country, ...more });
/** What every part says about a role with this location line, for someone who lives in `country`. */
function everyPart(location: string, country: string) {
  const profile = at(country), limit = remoteLimit({ location }), p = { location, workplace: 'remote', limit };
  const role = { id: 1, title: 'Engineer', location, workplace: 'remote', firstSeen: '2026-12-01', hash: 'h', limit, companies: ['acme'], platform: null } as OpenRole;
  const offered = optionsOf({ open: [role], candidates: [role], T: { jobs: {} }, profile: { ...profile, where: { mode: 'anywhere', us: false, home: false, unstated: false } }, labelOf: () => null, fitOf: () => null, isHidden: () => false, companyName: (x) => x, worked: new Set() });
  return { reach: reachKind(p, profile), chip: eligibility(textLabel(p), profile, p), why: whereReason(null, profile, p), state: matchState({ profile, p }), limit, fits: limit && limitFits(limit, profile), panel: limit && roleReach({ location, workplace: 'remote', facts: { limit } }, profile).key, offered: offered.length };
}

test('a role in your country is yours in every part, whether the line names the country, a state or a city (#450)', () => {
  for (const [location, country] of [
    ['San Francisco, CA', 'United States'], ['Remote - Texas', 'United States'], ['Remote, TX', 'United States'], ['Remote - Austin, TX', 'United States'], ['Raleigh, NC', 'US'], ['Raleigh, NC (Remote)', 'USA'], ['Seattle, WA 98101', 'United States'],
    ['Manchester, NH', 'United States'], ['Lebanon, TN', 'United States'], ['Remote (CA, NY, TX)', 'United States'], ['San Ramon, CA, USA', 'United States'], ['Washington, DC', 'United States'], ['New England', 'United States'], ['Remote (U.S.)', 'United States'], ['Remote (US)', 'United States'],
    ['Halifax, NS', 'Canada'], ['Remote - Toronto', 'Canada'], ['London, Ontario', 'Canada'], ['Toronto, CA', 'Canada'],
    ['London', 'United Kingdom'], ['Berlin', 'Germany'], ['Manila', 'Philippines'], ['Poland, Romania', 'Romania'], ['Remote - CET', 'Germany'], ['Belfast, Northern Ireland', 'UK'],
  ]) {
    const x = everyPart(location, country), what = `${location} for ${country}`;
    assert.equal(x.reach, 'home', what);
    assert.equal(x.chip, 'yes', what);
    assert.equal(x.why.e, 'yes', what);
    assert.notEqual(x.state, 'ineligible', what);
    assert.ok(x.limit, what);
    assert.equal(x.fits, 'yes', what);
    assert.equal(x.panel, 'fits', what);
    assert.equal(x.offered, 1, what);
  }
  assert.match(everyPart('Remote - Austin, TX', 'United States').why.text, /^Limited to Austin, TX, in the United States; you work from United States\. Check whether you have to live in that place\.$/);
});

test('a role in another country is closed to you in every part', () => {
  for (const [location, country] of [
    ['San Francisco, CA', 'Germany'], ['Raleigh, NC', 'Canada'], ['Halifax, NS', 'United States'], ['London, Ontario', 'United Kingdom'], ['Manchester, NH', 'United Kingdom'], ['Paris, Texas', 'France'], ['Lebanon, TN', 'Lebanon'], ['Remote - Kazakhstan', 'Germany'],
    // A name inside a longer one of another place (#458).
    ['Remote - South Africa', 'Kenya'], ['Remote, New Mexico', 'Mexico'], ['Sydney, New South Wales', 'Wales'], ['Papua New Guinea', 'Guinea'], ['New England', 'England'], ['Belfast, Northern Ireland', 'Ireland'], ['Remote - Southeast Asia', 'India'],
  ]) {
    const x = everyPart(location, country), what = `${location} for ${country}`;
    assert.ok((['us', 'elsewhere'] as Reach[]).includes(x.reach), `${what}: ${x.reach}`);
    assert.equal(x.chip, 'no', what);
    assert.equal(x.state, 'ineligible', what);
    assert.ok(!x.limit || (x.fits === 'no' && x.panel === 'restricted'), what);
    assert.equal(x.offered, 0, what);
  }
  assert.equal(everyPart('Remote - Africa', 'Kenya').reach, 'home', 'the region itself still counts');
  assert.equal(everyPart('Remote - South Africa', 'South Africa').chip, 'yes');
});

test('a place not known here is a maybe: never a no, and never a yes (#450)', () => {
  for (const location of ['Lyon', 'Remote - Springfield', 'Remote, CA', 'Remote, DE', 'Nowheretown, IN', 'London, CA', 'Remote, ME', 'Atlantis']) for (const country of ['United States', 'Canada', 'Germany', 'India', 'United Kingdom', 'France']) {
    const x = everyPart(location, country), what = `${location} for ${country}`;
    assert.equal(x.chip, 'maybe', what);
    assert.notEqual(x.reach, 'home', what);
    assert.notEqual(x.state, 'ineligible', what);
    assert.match(x.why.text, /does not know which country/, what);
    assert.equal(x.limit, null, what);
  }
});

test('two letters are a state only where they can be nothing else (#450)', () => {
  const where = (location: string) => remoteLimit({ location })?.where ?? null;
  for (const [loc, want] of [
    ['Berlin, DE', 'Germany'], ['Wilmington, DE', 'United States'], ['Bengaluru, IN', 'India'], ['Indianapolis, IN', 'United States'], ['Warsaw, IN', 'United States'], ['Tel Aviv, IL', 'Israel'], ['Chicago, IL', 'United States'], ['Bogotá, CO', 'Colombia'], ['Denver, CO', 'United States'],
    ['Portland, ME', 'United States'], ['Podgorica, ME', 'Montenegro'], ['Chennai, TN', 'India'], ['Nashville, TN', 'United States'], ['Milan, MI', 'Italy'], ['Florianópolis, SC', 'Brazil'], ['Perth, WA', 'Australia'], ['Amsterdam, NL', 'Netherlands'], ["St. John's, NL", 'Canada'], ['Tijuana, BC', 'Mexico'], ['Panama City, FL', 'United States'],
    ['US OR Canada', 'United States, Canada'], ['Remote - ON SITE', null], ['come IN', null], ['Remote, me', null], ['Remote, or', null],
  ] as [string, string | null][]) assert.equal(where(loc), want, loc);
});

test('a limit in the text counts for the chip as it does for the Where filter, except over the owner (#450)', () => {
  const l = (scope: LabelScope, regions: string[] = [], source?: string) => ({ scope, regions, source }), limit = { where: 'Germany' };
  const both = (label: ReturnType<typeof l>, country: string) => [reachKind({ label, limit }, at(country)), eligibility(label, at(country), { limit })];
  assert.deepEqual(both(l('worldwide'), 'France'), ['elsewhere', 'no']);
  assert.deepEqual(both(l('worldwide'), 'Germany'), ['home', 'yes']);
  assert.deepEqual(both(l('worldwide', [], 'owner'), 'France'), ['worldwide', 'yes']);
  assert.deepEqual(both(l('regional', ['EMEA']), 'France'), ['elsewhere', 'no']);
  assert.deepEqual(both(l('regional', ['Lyon']), 'France'), ['elsewhere', 'no']);
  assert.match(whereReason(l('worldwide'), at('France'), { limit }).text, /^Read as open worldwide, but the posting limits it to Germany; you work from France\.$/);
  assert.equal(worthScoring(l('worldwide'), at('France'), { limit }), false, 'nothing is paid for a role that is closed to you');
  // What is left out is compared the same way.
  assert.equal(eligibility(l('regional', ['Worldwide except South Africa']), at('Kenya')), 'yes');
  assert.equal(eligibility(l('regional', ['Worldwide except Africa']), at('Kenya')), 'no');
  assert.equal(eligibility(l('regional', ['United States, except California']), at('United States')), 'yes', 'a state left out does not leave out the country');
});
