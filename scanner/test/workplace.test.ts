// Remote, hybrid or office: the board's own flag against the location line (issues #134, #169).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workplaceFrom } from '../src/ats/index.ts';
import { workplaceOf, isRemoteRole } from '../../web/jobui.ts';
import { passesCodeFilter, textLabel, DEFAULT_PROFILE } from '../../web/filters.ts';

test('a board field that mentions hybrid is hybrid, even next to remote', () => {
  assert.equal(workplaceFrom('Hybrid'), 'hybrid');
  assert.equal(workplaceFrom('Hybrid Remote'), 'hybrid');
  assert.equal(workplaceFrom('Remote / Hybrid'), 'hybrid');
  assert.equal(workplaceFrom('Remote'), 'remote');
  assert.equal(workplaceFrom('On-site'), 'onsite');
  assert.equal(workplaceFrom(''), null);
  assert.equal(workplaceFrom('Austin, TX'), null);
});

test('an explicit hybrid or onsite flag beats a location that says remote', () => {
  // Hybrid plus remote in the location.
  assert.equal(workplaceOf({ workplace: 'hybrid', location: 'Remote / London' }), 'hybrid');
  // Onsite in Remote, Oregon.
  assert.equal(workplaceOf({ workplace: 'onsite', location: 'Remote, OR' }), 'onsite');
  // Mixed text with a remote flag: the office wording wins.
  assert.equal(workplaceOf({ workplace: 'remote', location: 'Remote or hybrid, Berlin' }), 'hybrid');
  assert.equal(workplaceOf({ workplace: 'remote', location: 'London (in-office)' }), 'onsite');
  // Nothing stated is unknown, not remote.
  assert.equal(workplaceOf({ workplace: null, location: 'Austin, TX' }), null);
  assert.equal(workplaceOf({}), null);
  // Fully remote.
  assert.equal(workplaceOf({ workplace: 'remote', location: 'Anywhere' }), 'remote');
  assert.equal(workplaceOf({ workplace: null, location: 'Remote - Worldwide' }), 'remote');

  assert.equal(isRemoteRole({ workplace: 'hybrid', location: 'Remote / London' }), false);
  assert.equal(isRemoteRole({ workplace: 'onsite', location: 'Remote, OR' }), false);
  // Unknown stays under "Remote only"; the role's own text is read later.
  assert.equal(isRemoteRole({ workplace: null, location: 'Austin, TX' }), true);
  assert.equal(isRemoteRole({ workplace: 'remote', location: 'Remote' }), true);
});

test('a hybrid listing reported from the app (#169) is not shown as remote', () => {
  // Kelly Services on Workday: the board says hybrid, the location is a town.
  const kelly = { title: 'Talent Advisor and Recruiter', location: 'Customer, WI', workplace: workplaceFrom('Hybrid'), facts: { limit: null } };
  assert.equal(kelly.workplace, 'hybrid');
  assert.equal(workplaceOf(kelly), 'hybrid');
  assert.equal(isRemoteRole(kelly), false);
  assert.equal(passesCodeFilter(kelly, DEFAULT_PROFILE), false);
});

test('the New jobs popup and the roles lists use the shared workplace rule', async () => {
  const fs = await import('node:fs');
  const read = (f: string) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8');
  assert.match(read('newjobs.ts'), /isRemoteRole\(p\)/);
  for (const f of ['companies.ts', 'company-view.ts']) assert.match(read(f), /isRemoteRole/, f);
  for (const f of ['companies.ts', 'company-view.ts', 'company-panel.ts', 'mobile.ts']) assert.doesNotMatch(read(f), /j\.workplace === 'remote' \|\|/, f);
});

import { cleanLocation } from '../src/ats/index.ts';
test('placeholder location parts are dropped (#174)', () => {
  assert.equal(cleanLocation('BLANK,BLANK,Multiple Locations'), 'Multiple Locations');
  assert.equal(cleanLocation('Remote - US'), 'Remote - US');
  assert.equal(cleanLocation('Berlin, Germany'), 'Berlin, Germany');
  assert.equal(cleanLocation(null), '');
  assert.equal(cleanLocation('London | Remote'), 'London | Remote');
});

test('in-person wording in the location is office work in every filter (#372)', () => {
  for (const location of ['Austin, TX (in-person)', 'In person, Berlin']) {
    assert.equal(workplaceOf({ workplace: null, location }), 'onsite');
    assert.equal(passesCodeFilter({ title: 'Engineer', location, workplace: null }, DEFAULT_PROFILE), false);
    assert.equal(textLabel({ location, workplace: null }).scope, 'onsite_or_hybrid');
  }
});
