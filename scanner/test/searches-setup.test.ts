// Saved searches (web/searches.ts, #151), first-visit setup and free preferences (web/setup.ts,
// web/prefs.ts, #148), and how backups carry them (web/backup.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveFilters, changedKeys, pickFilters, sameFilters, coverageSplit, cleanSearch, SEARCH_KEYS } from '../../web/searches.ts';
import { startingWatch, offerSetup, SAMPLE_EMPLOYERS } from '../../web/setup-start.ts';
import { readPrefs } from '../../web/prefs.ts';
import { validateBackup, mergeKv, summarize } from '../../web/backup.ts';
import { wrong } from './make.ts';

const FILTERS = { q: '', fStatus: 'all', fCat: 'all', fTech: 'all', fSize: 'all', fRemote: 'all', fAts: 'all', fWatch: false, fHiring: false, fListed: false, fAbroad: false, fStartup: false, fDiff: 'all', fDegree: 'all', fYears: 'all', fLetter: 'all', fTest: 'all', fTime: 'all', fMatch: 'all', fPlace: 'all', fAge: 'all', fDirect: false, sort: 'open' };

test('a search stores only the filters that differ, and sets every key it names', () => {
  const S = { ...FILTERS, fStatus: 'source_verified_worldwide', fHiring: true, sort: 'new', view: 'cards', sel: 'gitlab' };
  const saved = pickFilters(S, FILTERS);
  assert.deepEqual(saved, { fStatus: 'source_verified_worldwide', fHiring: true, sort: 'new' });
  assert.deepEqual(changedKeys(S, FILTERS), ['fStatus', 'fHiring', 'sort']);
  // Applying it resets whatever it does not name: the result is the search, not a mix.
  const { filters, missing } = resolveFilters(saved, FILTERS);
  assert.deepEqual(filters, { ...FILTERS, ...saved });
  assert.deepEqual(missing, []);
  assert.ok(sameFilters(wrong({ ...FILTERS, ...saved, view: 'matrix' }), saved, FILTERS), 'view and layout are not part of a search');
  assert.ok(!sameFilters({ ...FILTERS, ...saved, fHiring: false }, saved, FILTERS));
  assert.deepEqual(SEARCH_KEYS, Object.keys(FILTERS));
});

test('filters a version does not know, damaged values and values that are gone are left out and explained', () => {
  const options = { fAts: new Set(['all', 'none', 'greenhouse']), fTech: new Set(['all', 'react']) };
  const { filters, missing } = resolveFilters({ fAts: 'workable', fTech: 'react', fHiring: 'yes', fFuture: 1, q: 'support' }, FILTERS, options);
  assert.equal(filters.fAts, 'all');
  assert.equal(filters.fTech, 'react');
  assert.equal(filters.fHiring, false);
  assert.equal(filters.q, 'support');
  assert.deepEqual(missing.map((m) => [m.key, m.why]).sort(), [['fAts', 'gone'], ['fFuture', 'unknown'], ['fHiring', 'damaged']]);
  assert.deepEqual(resolveFilters(null, FILTERS).filters, FILTERS);
});

test('a damaged saved search is dropped or put right', () => {
  assert.equal(cleanSearch({ name: '  ' }, 'a'), null);
  assert.equal(cleanSearch('x', 'a'), null);
  const s = cleanSearch({ name: 'Support', filters: 'bad', layout: 5 }, 'a');
  assert.deepEqual(s, { id: 'a', name: 'Support', filters: {}, layout: null, createdAt: null, updatedAt: null });
});

test('zero openings and unknown coverage are counted apart', () => {
  assert.deepEqual(coverageSplit([{ open: 3 }, { open: 0 }, { open: null }, {}, { open: 0 }]), { total: 5, hiring: 1, zero: 2, unknown: 2 });
});

test('sample employers are never saved for a new visitor; returning visitors keep them', () => {
  assert.deepEqual(startingWatch({ returning: false }), []);
  assert.deepEqual(startingWatch({ returning: true }), SAMPLE_EMPLOYERS);
});

test('the setup is offered once, never after the old tour or for /?tour', () => {
  assert.equal(offerSetup({}), true);
  assert.equal(offerSetup({ setup: { how: 'skipped' } }), false);
  assert.equal(offerSetup({ tourSeen: '2026-12-01' }), false);
  assert.equal(offerSetup({ params: '?tour' }), false);
  assert.equal(offerSetup({ hash: '#owner' }), false);
});

test('preferences read from the form need no key and are normalised', () => {
  assert.deepEqual(readPrefs({ livesIn: ' Germany ', regions: 'EMEA, , LatAm', categories: ['support'], include: 'Support', exclude: 'Intern', stack: 'Zendesk, SQL' }),
    { citizenship: '', languages: [], level: '', urgency: '', livesIn: 'Germany', regions: ['emea', 'latam'], categories: ['support'], include: ['support'], exclude: ['intern'], stack: ['zendesk', 'sql'] });
  const p = readPrefs({ citizenship: ' US, Ireland ', languages: 'English, Tagalog', level: 'senior', urgency: 'bogus' });
  assert.deepEqual([p.citizenship, p.languages, p.level, p.urgency], ['US, Ireland', ['english', 'tagalog'], 'senior', '']);
});

test('backups carry saved searches: counted, checked and merged by id', () => {
  const a = { id: 'a', name: 'A', filters: { fHiring: true } }, b = { id: 'b', name: 'B', filters: {} };
  const here = { savedSearches: { a } }, file = { savedSearches: { a: { ...a, name: 'A2' }, b } };
  assert.deepEqual(Object.keys(mergeKv(here, file).kv.savedSearches).sort(), ['a', 'b']);
  assert.equal(mergeKv(here, file).kv.savedSearches.a.name, 'A2');
  assert.equal(mergeKv(here, file, 'local').kv.savedSearches.a.name, 'A');
  assert.equal(mergeKv(here, file).conflicts.savedSearches, 1);
  assert.equal(validateBackup({ format: 'borderless-backup', version: 2, kv: { savedSearches: [] } }).ok, false);
  // A version 1 or 2 file without saved searches still restores.
  assert.equal(validateBackup({ format: 'borderless-backup', version: 1, kv: {} }).ok, true);
  const row = summarize({ kv: file }).find(([k]) => k === 'savedSearches');
  assert.equal(row![2], 2);
});
