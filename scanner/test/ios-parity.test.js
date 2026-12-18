// The iOS app ports the Where filter and the role categories (ios/BorderlessPulse/Rules.swift,
// Categories.swift). Both sides are checked against the same cases: the iOS tests
// (ParityTests.swift) on a Mac, this file here, so a change to the web rules that the phone does
// not have yet fails CI. After changing a rule on purpose: node ios/scripts/gen-parity.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { reachKind, regionsFor } from '../../web/filters.js';
import { categoriesOf, CATEGORIES } from '../../web/categories.js';

const cases = JSON.parse(fs.readFileSync(new URL('../../ios/BorderlessPulseTests/Fixtures/parity.json', import.meta.url)));

test('the Where filter answers every shared case as the iOS app expects', () => {
  assert.ok(cases.reach.length >= 20);
  for (const c of cases.reach) {
    const got = reachKind({ label: null, location: c.location, workplace: c.workplace, limit: c.limit ? { where: c.limit } : null }, { livesIn: c.livesIn, regions: c.regions });
    assert.equal(got, c.expect, `${JSON.stringify(c.location)} limit ${c.limit} from ${c.livesIn || 'nowhere'}`);
  }
});

test('role categories answer every shared case as the iOS app expects', () => {
  for (const c of cases.categories) assert.deepEqual(categoriesOf(c.title, c.departments).map((i) => CATEGORIES[i].key), c.expect, c.title);
});

test('regions of a country answer every shared case as the iOS app expects', () => {
  for (const c of cases.regions) assert.deepEqual(regionsFor(c.country), c.expect, c.country);
});
