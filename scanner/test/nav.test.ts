// Navigation (#147, #149): areas, remembered views and the breakpoint handoff (web/nav.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AREAS, AREA_VIEWS, LEGACY_TABS, areaOf, cleanPrefs, viewFor, filtersFrom } from '../../web/nav.ts';

test('every view belongs to exactly one of the six areas', () => {
  assert.deepEqual(AREAS.map(([k]) => k), ['discover', 'watchlist', 'opportunities', 'applications', 'career', 'intelligence']);
  const all = Object.values(AREA_VIEWS).flat();
  assert.equal(new Set(all).size, all.length);
  for (const v of ['matrix', 'rank', 'types', 'cards']) assert.equal(areaOf(v), 'discover');
  assert.equal(areaOf('matches'), 'opportunities');
  assert.equal(areaOf('opportunities'), 'opportunities');
  assert.equal(areaOf('applications'), 'applications');
  for (const v of ['compare', 'trends', 'skills', 'platforms']) assert.equal(areaOf(v), 'intelligence');
  assert.equal(areaOf('profile'), 'career');
  assert.equal(areaOf('nonsense'), 'discover');
});

test('old phone tabs map to the new areas', () => {
  assert.equal(LEGACY_TABS.pulse, 'discover');
  assert.equal(LEGACY_TABS.matrix, 'discover');
  assert.equal(LEGACY_TABS.matches, 'opportunities');
});

test('saved navigation keeps only known views, each in its own area', () => {
  const p = cleanPrefs({ pick: { discover: 'cards', opportunities: 'compare', intelligence: 'skills', bogus: 'x' }, charts: true });
  assert.deepEqual(p, { pick: { discover: 'cards', intelligence: 'skills' }, charts: true });
  assert.equal(viewFor('discover', p), 'cards');
  assert.equal(viewFor('opportunities', p), 'opportunities');
  assert.equal(viewFor('watchlist', p), 'watchlist');
  assert.deepEqual(cleanPrefs({ pick: { intelligence: 'profile' } }).pick, {}, 'Career profile was under Intelligence before (#398)');
  assert.deepEqual(cleanPrefs(null), { pick: {}, charts: false });
  assert.equal(cleanPrefs({ charts: 'yes' }).charts, false);
});

test('the handoff restores filters of the right type only, job system included', () => {
  const S = { q: '', fAts: 'all', fWatch: false, dem: 'shown' };
  assert.deepEqual(filtersFrom({ q: 'git', fAts: 'lever', fWatch: 'true', dem: 'watch', extra: 1 }, S, Object.keys(S)), { q: 'git', fAts: 'lever', dem: 'watch' });
  assert.deepEqual(filtersFrom(null, S, Object.keys(S)), {});
});
