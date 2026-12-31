import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldOffer, SNOOZE_MS } from '../../web/landing.ts';

const rec = (firsts: string[], extra: any = {}) => ({ start: null, firsts, snoozed: {}, ...extra });

test('start page is offered after the same first page in 3 of the last 4 visits', () => {
  assert.equal(shouldOffer(rec(['matrix', 'matrix']), 'matrix'), false);
  assert.equal(shouldOffer(rec(['matrix', 'trends', 'matrix', 'matrix']), 'matrix'), true);
  assert.equal(shouldOffer(rec(['matrix', 'matrix', 'trends', 'cards', 'matrix']), 'matrix'), false);
});
test('not offered when already the start page or snoozed', () => {
  const now = Date.now();
  assert.equal(shouldOffer(rec(['a', 'a', 'a'], { start: 'a' }), 'a', now), false);
  assert.equal(shouldOffer(rec(['a', 'a', 'a'], { snoozed: { a: now + SNOOZE_MS } }), 'a', now), false);
  assert.equal(shouldOffer(rec(['a', 'a', 'a'], { snoozed: { a: now - 1 } }), 'a', now), true);
});
