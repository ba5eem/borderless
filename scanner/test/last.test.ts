// What is only worked out again when something it depends on changed (#529): the number on Watchlist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLast } from '../../web/last.ts';
import { createWatchlist } from '../../web/watchlist.ts';
import type { WatchlistContext } from '../../web/watchlist.ts';

test('the last answer is kept while everything it came from is the same', () => {
  const last = createLast<number>(), a = {};
  let n = 0;
  const ask = (...from: unknown[]) => last(from, () => ++n);
  assert.deepEqual([ask(a, 1), ask(a, 1), ask(a, NaN), ask(a, NaN), ask({}, NaN), ask(a)], [1, 1, 2, 2, 3, 4]);
});

test('the number on Watchlist asks the server for nothing, and is counted again only when something changed (#529)', async () => {
  let asked = 0, looked = 0;
  const details = new Map<string, unknown>(), tracker = { data: {}, revision: 0, forCompany: () => { looked++; return []; } };
  const company = { id: 'acme', name: 'Acme', open: 3, aliases: [], cats: {} }, list = [company], pulse = { asOf: '2026-12-16', companies: list }, mine = { watch: { acme: true }, notes: {} };
  const w = createWatchlist({ companies: () => list, pulse: () => pulse, mine, save() {}, details, tracker, profile: () => null, select() {}, rerender() {},
    loadDetail: async (id: string) => { asked++; details.set(id, { postings: [], news: [] }); } } as unknown as WatchlistContext);
  await w.load().catch(() => {});
  w.count(); w.count(); // the first marks are set at the first look
  const was = looked;
  for (let i = 0; i < 5; i++) w.count();
  assert.deepEqual([asked, looked], [0, was]);
  tracker.revision++; w.count(); w.count();
  assert.equal(looked, was + 1);
  await w.warm();
  assert.equal(asked, 1, 'got once, when asked to');
  w.count(); w.count();
  assert.equal(looked, was + 2);
  await w.warm();
  assert.equal(asked, 1);
});
