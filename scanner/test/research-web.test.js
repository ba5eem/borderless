// The browser side of research (issue #95): normalizing and sorting results into search modes,
// and the company-growth numbers. Pure functions, no browser needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, canonicalUrl, defaultSearches, secretInUrl } from '../../web/owner/research.js';
import { jobFacts } from '../../web/facts.js';
import { growth } from '../../web/growth.js';

const me = { livesIn: 'Philippines', regions: ['apac'], usAuthorized: true };
const job = (o) => ({ title: 'Engineer', company: 'Acme', location: 'Remote', workplace: 'remote', worldwide: false, countries: [], paid: true, expired: false, description: '', ...o });
const cls = (o) => { const j = job(o); return classify(j, jobFacts({ title: j.title, location: j.location, workplace: j.workplace, description: j.description }), me); };

test('always-excluded roles are dropped with a reason', () => {
  assert.deepEqual(cls({ expired: true }), { drop: 'expired' });
  assert.deepEqual(cls({ paid: false }), { drop: 'unpaid' });
  assert.deepEqual(cls({ workplace: 'hybrid' }), { drop: 'hybrid' });
  assert.deepEqual(cls({ workplace: 'onsite' }), { drop: 'onsite' });
});

test('search modes: worldwide, US remote, unverified, and places you can or cannot work from', () => {
  assert.equal(cls({ worldwide: true, location: 'Anywhere' }).mode, 'worldwide');
  assert.equal(cls({ location: 'Remote - US' }).mode, 'us');
  assert.equal(cls({ countries: ['United States'] }).mode, 'us');
  assert.equal(cls({ location: 'Remote' }).mode, 'unverified');
  assert.equal(cls({ location: '' }).missing, 'no location stated');
  assert.deepEqual(cls({ location: 'Remote - Germany' }), { drop: 'elsewhere' });
  const ph = cls({ location: 'Remote - Philippines' });
  assert.equal(ph.mode, 'worldwide');
  assert.match(ph.why, /Philippines/);
  // A provider's worldwide flag does not beat a posting that names a country.
  assert.deepEqual(cls({ worldwide: true, location: 'Remote', description: 'You must be located in Canada.' }), { drop: 'elsewhere' });
});

test('posting links are compared without tracking parameters', () => {
  assert.equal(canonicalUrl('https://Jobs.Example.com/a/1/?utm_source=x&gh_src=y&id=3#apply'), 'https://jobs.example.com/a/1/?id=3');
  assert.equal(canonicalUrl('https://example.com/job/'), 'https://example.com/job');
  assert.equal(canonicalUrl('javascript:alert(1)'), null);
  assert.equal(canonicalUrl('not a url'), null);
});

test('server addresses with a key or token are caught before they are sent (#123)', () => {
  assert.equal(secretInUrl('https://jobs.example.test/mcp?key=DEMO'), true);
  assert.equal(secretInUrl('https://jobs.example.test/mcp?q=x&access_token=DEMO'), true);
  assert.equal(secretInUrl('https://jobs.example.test/mcp?limit=5'), false);
  assert.equal(secretInUrl('not a url'), false);
});

test('searches default to the profile', () => {
  assert.deepEqual(defaultSearches({ stack: ['node', 'react'] }), ['remote node react developer']);
  assert.deepEqual(defaultSearches({}), ['remote worldwide']);
});

test('growth over 30 days from the daily counts', () => {
  const hist = [['2026-10-01', 500], ['2026-11-10', 540], ['2026-11-20', 550], ['2026-12-15', 569]];
  assert.deepEqual(growth(hist, 575, '2026-12-16'), { pts: hist, delta: 35, since: '2026-11-10' });
  assert.equal(growth([['2026-12-10', 560]], 569, '2026-12-16').delta, 9, 'short history: since the first day');
  assert.equal(growth([], 569, '2026-12-16').delta, null);
});
