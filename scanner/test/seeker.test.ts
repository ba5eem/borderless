// Citizenship, languages, level and how far below it (#255, #256).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PROFILE, eligibility, placesOf, passesCodeFilter, profileHash, reachKind, whereShows, homeOn, worthScoring } from '../../web/filters.ts';
import type { Profile, SomeProfile, Where } from '../../web/types.ts';
import { citizenOf, countryLabel, isUSCitizen, speaks, levelRange, unsuited } from '../../web/seeker.ts';

const P = (x: SomeProfile): Profile => ({ ...DEFAULT_PROFILE, ...x } as Profile);
const L = (...regions: string[]): any => ({ scope: regions.length > 1 ? 'regions' : 'country', regions });

test('citizenship is read however it is written, and one country is one country', () => {
  assert.deepEqual(citizenOf({ citizenship: 'US, Ireland' }), ['united states', 'ireland']);
  assert.deepEqual(citizenOf({ citizenship: 'american and u.s.a.' }), ['united states']);
  assert.deepEqual(citizenOf({}), []);
  assert.equal(isUSCitizen({ citizenship: 'USA' }), true);
  assert.equal(countryLabel('united states'), 'US');
  assert.equal(countryLabel('new zealand'), 'New Zealand');
});

test('a country whose name has "and" in it stays one country (#271)', () => {
  const of = (citizenship: string) => citizenOf({ citizenship });
  assert.deepEqual(of('Bosnia and Herzegovina'), ['bosnia and herzegovina']);
  assert.deepEqual(of('Trinidad and Tobago'), ['trinidad and tobago']);
  assert.deepEqual(of('Antigua and Barbuda'), ['antigua and barbuda']);
  assert.deepEqual(of('Saint Kitts and Nevis'), ['saint kitts and nevis']);
  assert.deepEqual(of('São Tomé and Príncipe'), ['são tomé and príncipe']);
  assert.deepEqual(of('Saint Vincent and the Grenadines'), ['saint vincent and the grenadines']);
  // Other ways to write them.
  assert.deepEqual(of('TRINIDAD & TOBAGO; St. Kitts and Nevis / Sao Tome and Principe'), ['trinidad and tobago', 'saint kitts and nevis', 'são tomé and príncipe']);
  assert.deepEqual(of('Bosnia'), ['bosnia and herzegovina']);
  // "and" between two countries still parts them.
  assert.deepEqual(of('Canada and France'), ['canada', 'france']);
  assert.deepEqual(of('Bosnia and Herzegovina and Canada'), ['bosnia and herzegovina', 'canada']);
  assert.deepEqual(of('US and Trinidad and Tobago'), ['united states', 'trinidad and tobago']);
  assert.equal(reachKind({ location: 'Remote, Europe' }, P({ citizenship: 'Bosnia and Herzegovina' })), 'home', 'its regions count');
  assert.equal(reachKind({ location: 'Remote', limit: { where: 'Bosnia and Herzegovina' } }, P({ citizenship: 'Bosnia and Herzegovina' })), 'home');
});

test('a citizen with no fixed country: own countries fit, others do not, worldwide does', () => {
  const us = P({ citizenship: 'United States' });
  for (const r of ['United States', 'US', 'USA', 'North America']) assert.equal(eligibility(L(r), us), 'yes', r);
  assert.equal(eligibility(L('Germany'), us), 'no');
  assert.equal(eligibility({ scope: 'worldwide', regions: [] }, us), 'yes');
  assert.equal(eligibility({ scope: 'regions', regions: ['Anywhere except United States'] }, us), 'no');
  const dual = P({ citizenship: 'US, Ireland' });
  assert.equal(eligibility(L('Ireland'), dual), 'yes');
  assert.equal(eligibility(L('United States'), dual), 'yes');
});

test('based elsewhere: a role for your citizenship is maybe, and exclusions go by where you are', () => {
  const p = P({ citizenship: 'United States', livesIn: 'Philippines' });
  assert.equal(eligibility(L('United States'), p), 'maybe');
  assert.equal(eligibility(L('Philippines'), p), 'yes');
  assert.equal(eligibility({ scope: 'regions', regions: ['Anywhere except United States'] }, p), 'yes');
  assert.equal(eligibility({ scope: 'regions', regions: ['Anywhere except Philippines'] }, p), 'no');
});

test('without citizenship nothing changes: places, hash and US-only as before', async () => {
  const ph = P({ livesIn: 'Philippines' });
  assert.ok(placesOf(ph).includes('philippines') && !placesOf(ph).includes('united states'));
  assert.deepEqual(placesOf(DEFAULT_PROFILE), []);
  const { citizenship, languages, level, urgency, ...old } = ph;
  assert.equal(await profileHash(ph), await profileHash(old as Profile), 'scores made before stay current');
  assert.notEqual(await profileHash(ph), await profileHash(P({ livesIn: 'Philippines', citizenship: 'US' })));
});

test('for a US citizen, US-only and your own countries are one switch', () => {
  const p = P({ citizenship: 'US' });
  const kind = reachKind({ location: 'Remote (United States only)' }, p);
  for (const where of [{ mode: 'worldwide' }, { mode: 'worldwide', us: true }] as Partial<Where>[]) {
    const q: SomeProfile = { ...p, where };
    assert.equal(whereShows(kind, q), !!where.us, JSON.stringify(where));
    assert.equal(homeOn(q), !!where.us);
  }
  assert.equal(worthScoring({ scope: 'worldwide', regions: [] }, p), true);
});

test('a title in another language is left out only once you say yours', () => {
  assert.equal(speaks('Support Agent (German-speaking)', []), null);
  assert.equal(speaks('Support Agent', ['english']), null);
  assert.equal(speaks('Support Agent (German-speaking)', ['english']), false);
  assert.equal(speaks('Support, German and English', ['english']), false);
  assert.equal(speaks('Support, French or English', ['english']), true);
  assert.equal(speaks('Mandarin Interpreter', ['Chinese']), true);
});

test('level and urgency: which titles stay', () => {
  const t = (title: string, level: Profile['level'], urgency: Profile['urgency']) => unsuited(title, { level, urgency });
  assert.equal(levelRange({}), null);
  assert.equal(t('Junior Engineer', '', 'any'), null, 'no level: nothing is ruled out');
  assert.equal(t('Backend Engineer', 'senior', 'choosy'), null, 'a title that names no level stays');
  assert.equal(t('Junior Backend Engineer', 'senior', 'choosy'), 'level');
  assert.equal(t('Junior Backend Engineer', 'senior', ''), 'level');
  assert.equal(t('Junior Backend Engineer', 'senior', 'any'), null, 'way below is fine when you need a job');
  assert.equal(t('Senior Backend Engineer', 'senior', 'choosy'), null);
  assert.equal(t('Director of Engineering', 'senior', 'any'), 'level', 'two levels up is still out of reach');
  const p = P({ include: ['engineer'], level: 'senior', urgency: 'choosy' });
  assert.equal(passesCodeFilter({ title: 'Junior Engineer', location: 'Remote' }, p), false);
  assert.equal(passesCodeFilter({ title: 'Senior Engineer', location: 'Remote' }, p), true);
});

test('someone at mid level keeps the ordinary jobs outside engineering (#466)', () => {
  for (const level of ['mid', 'senior'] as const) for (const title of ['Customer Success Manager', 'Product Manager', 'Account Manager', 'Assistant Manager', 'Staff Accountant', 'Staff Nurse', 'Lead Generation Specialist', 'Executive Assistant to the CEO', 'Chief of Staff', 'Associate General Counsel']) assert.equal(unsuited(title, { level }), null, `${title} for ${level}`);
  for (const title of ['Engineering Manager', 'Staff Engineer', 'Lead Developer', 'Director of Finance']) assert.equal(unsuited(title, { level: 'mid' }), 'level', title);
});
