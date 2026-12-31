// Date provenance (issue #135) and coverage wording (#132) in the shared job UI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postedLabel, freshClass, coverageText } from '../../web/jobui.ts';

test('a role first seen after the baseline reads "seen", not as a posted date', () => {
  const j = { posted: '2026-12-17', postedSource: 'first_seen' as const, firstSeen: '2026-12-17' };
  const l = postedLabel(j);
  assert.equal(l.text, 'seen Dec 17');
  assert.match(l.tip, /^First seen by Borderless/);
  assert.doesNotMatch(l.tip, /from the job board/);
  assert.match(freshClass(j, Date.parse('2026-12-17T12:00:00Z')).tip, /^First seen/);
});

test('exact, relative, undated and malformed dates', () => {
  assert.deepEqual(postedLabel({ posted: '2026-12-01', postedSource: 'board' }), { text: 'Dec 01', tip: 'Posted date from the job board.', source: 'board' });
  assert.equal(postedLabel({ posted: '2026-12-01', postedSource: 'relative' }).text, '~Dec 01');
  assert.equal(postedLabel({ posted: '2026-12-01', postedApprox: true }).source, 'relative', 'older payloads without a source');
  assert.equal(postedLabel({ posted: null, postedSource: null }).text, 'undated');
  assert.equal(postedLabel({ posted: 'not a date', postedSource: 'board' }).text, 'undated');
  assert.equal(postedLabel({ posted_on: '2026-12-01' }).source, 'board', 'New jobs rows');
  assert.deepEqual(freshClass({ posted: 'garbage' }), { cls: 'f5', tip: 'No posted date', age: null });
  assert.match(freshClass({ posted: '2026-12-16', postedSource: 'board' }, Date.parse('2026-12-17T12:00:00Z')).tip, /^Posted/);
});

test('coverage never reads an unchecked or failed source as zero', () => {
  assert.match(coverageText({ state: 'unchecked', checkedAt: null }), /unknown/);
  assert.match(coverageText({ state: 'failed', checkedAt: null }), /unknown/);
  assert.match(coverageText({ state: 'stale', checkedAt: '2026-12-17T09:00:00Z' }), /last good read/);
  assert.match(coverageText({ state: 'ok', checkedAt: '2026-12-17T09:00:00Z' }), /^Checked /);
  assert.equal(coverageText(null), '');
});
