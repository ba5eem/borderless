// Startups: the imported list, what the API and the pages say about them, and careers links the
// board check falls back on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSeed, readJobBoards, readManualExclusions } from '../src/catalog.js';
import { exclusions } from '../src/curate.js';
import { startupFacts } from '../src/api.js';
import { careersPages } from '../src/discover.js';
import { startupText } from '../../web/startup.js';

test('every startup on the list is in the seed once, with where it was read', () => {
  const seed = readSeed(), startups = seed.filter((c) => c.startup);
  assert.equal(new Set(seed.map((c) => c.id)).size, seed.length, 'ids are unique');
  assert.equal(startups.length, 167);
  assert.equal(new Set(startups.map((c) => c.startup.csv_line)).size, 167, 'one company per row');
  const added = startups.filter((c) => c.added_via === 'startup_research');
  assert.equal(added.length, 53);
  for (const c of startups) assert.match(c.startup.source_url, /^https?:/, c.id);
  for (const c of added) assert.ok(c.worldwide_hiring.evidence[0].url && c.worldwide_hiring.evidence[0].region_text, `${c.id} quotes its hiring rule`);
  // A newer row decides the worldwide status, with its quote as the evidence.
  const statuses = startups.filter((c) => c.before_startups?.worldwide_hiring);
  assert.equal(statuses.length, 29);
  for (const c of statuses) {
    assert.notEqual(c.worldwide_hiring.status, c.before_startups.worldwide_hiring.status, c.id);
    assert.equal(c.worldwide_hiring.evidence[0].source_name, 'Borderless startup research', c.id);
    assert.ok(c.worldwide_hiring.evidence[0].region_text, c.id);
  }
  const out = exclusions(seed, readJobBoards(), readManualExclusions());
  assert.deepEqual(startups.filter((c) => out[c.id]).map((c) => c.id), ['evaboot', 'iterative'], 'only the two with nothing to follow are left out');
});

test('unknown facts stay out of the words, and no research means no claim', () => {
  assert.equal(startupFacts(undefined), null);
  assert.equal(startupText({ startup: null }), '');
  assert.equal(startupText({ startup: startupFacts({}) }), 'Startup');
  assert.equal(startupText({ startup: startupFacts({ founded: 2020, team_size: '110 (YC directory); 230 (Built In)', funding_stage: 'Seed' }) }), 'Startup · founded 2020 · Seed · team of 110');
});

test('a dead careers link falls back on the others on the company’s own site, never on someone else’s', () => {
  const c = { website: 'https://www.acme.com', careers: { careers_url: 'https://acme.com/careers', other_jobs_urls: ['https://careers.acme.com/', 'https://www.linkedin.com/company/acme', 'https://notacme.com/jobs', 'nonsense'] } };
  assert.deepEqual(careersPages(c), ['https://acme.com/careers', 'https://careers.acme.com/', 'https://www.acme.com']);
  assert.deepEqual(careersPages({ website: 'https://a.com' }), ['https://a.com']);
});
