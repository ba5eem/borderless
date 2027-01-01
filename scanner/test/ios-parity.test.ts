// The iOS app ports the Where filter and the role categories (ios/BorderlessPulse/Rules.swift,
// Categories.swift). Both sides are checked against the same cases: the iOS tests
// (ParityTests.swift) on a Mac, this file here, so a change to the web rules that the phone does
// not have yet fails CI. After changing a rule on purpose: node ios/scripts/gen-parity.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { eligibility, passesCodeFilter, reachKind, regionsFor, textLabel, whereShows } from '../../web/filters.ts';
import { PLACE_WORDS } from '../../web/facts.ts';
import { citizenOf, unsuited } from '../../web/seeker.ts';
import { startupText } from '../../web/startup.ts';
import { categoriesOf, CATEGORIES } from '../../web/categories.ts';

const cases = JSON.parse(fs.readFileSync(new URL('../../ios/BorderlessPulseTests/Fixtures/parity.json', import.meta.url)) as unknown as string);

test('the Where filter answers every shared case as the iOS app expects', () => {
  assert.ok(cases.reach.length >= 20);
  for (const c of cases.reach) {
    const got = reachKind({ label: null, location: c.location, workplace: c.workplace, limit: c.limit ? { where: c.limit } : null }, c);
    assert.equal(got, c.expect, `${JSON.stringify(c.location)} limit ${c.limit} from ${c.livesIn || 'nowhere'}, citizen of ${c.citizenship || 'nowhere'}`);
    assert.equal(eligibility(textLabel(c), c), c.eligible, `the badge of ${JSON.stringify(c.location)}`);
  }
  for (const c of cases.shows) for (const k of ['worldwide', 'unstated', 'us', 'home', 'elsewhere', 'office'] as const) assert.equal(whereShows(k, c), c.expect.includes(k), `${k} ${JSON.stringify(c)}`);
});

test('the iOS app knows the same place words (#359)', () => {
  const swift = fs.readFileSync(new URL('../../ios/BorderlessPulse/Rules.swift', import.meta.url), 'utf8');
  assert.ok(swift.includes(`pattern: #"${PLACE_WORDS}"#`), 'copy PLACE_WORDS from web/facts.ts into Rules.swift placeWords');
});

test('citizenship, languages, level and urgency answer every shared case as the iOS app expects (#273)', () => {
  assert.ok(cases.citizens.length >= 10 && cases.suited.some((c: any) => c.expect === 'level') && cases.suited.some((c: any) => c.expect === 'language'));
  for (const c of cases.citizens) assert.deepEqual(citizenOf(c), c.expect, c.citizenship);
  for (const c of cases.suited) {
    assert.equal(unsuited(c.title, c), c.expect, JSON.stringify(c));
    assert.equal(passesCodeFilter({ title: c.title, location: 'Remote', workplace: 'remote' }, c), c.passes, JSON.stringify(c));
  }
  for (const c of cases.startups) assert.equal(startupText(c), c.expect);
});

test('role categories answer every shared case as the iOS app expects', () => {
  for (const c of cases.categories) assert.deepEqual(categoriesOf(c.title, c.departments).map((i) => CATEGORIES[i].key), c.expect, c.title);
});

test('regions of a country answer every shared case as the iOS app expects', () => {
  for (const c of cases.regions) assert.deepEqual(regionsFor(c.country), c.expect, c.country);
});
