// Which employers the list shows (#261) and size order (#258). Browser module, no browser needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hiringShows, bySize, SORTS } from '../../web/listing.js';

const S = { fHiring: true, q: '', fWatch: false };
const open = { open: 3 }, none = { open: 0 }, unknown = { open: null };

test('Hiring now leaves out employers with nothing open, unless you look for them', () => {
  assert.deepEqual([open, none, unknown].map((c) => hiringShows(c, S)), [true, false, false]);
  assert.deepEqual([open, none, unknown].map((c) => hiringShows(c, { ...S, q: 'wambi' })), [true, true, true], 'a search finds every employer');
  assert.ok(!hiringShows(none, { ...S, q: '   ' }), 'spaces are not a search');
  assert.ok(hiringShows(none, { ...S, fWatch: true }), 'the watchlist keeps quiet employers');
  assert.ok(hiringShows(none, { ...S, fHiring: false }));
});

test('size sorts both ways and keeps unknown sizes last', () => {
  const L = [3, 7, 0, 6].map((sizeIdx) => ({ sizeIdx }));
  assert.deepEqual([...L].sort((a, b) => bySize(a, b)).map((c) => c.sizeIdx), [6, 3, 0, 7]);
  assert.deepEqual([...L].sort((a, b) => bySize(a, b, { smallest: true })).map((c) => c.sizeIdx), [0, 3, 6, 7]);
  assert.ok(SORTS.some(([k]) => k === 'sizeUp'));
});
