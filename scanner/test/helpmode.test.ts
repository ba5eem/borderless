import { test } from 'node:test';
import assert from 'node:assert/strict';
import { helpFor, HELP } from '../../web/helpmode.ts';

// A stand-in element: matches a selector if it is one of the listed ones.
const el = (...sels: string[]) => ({ matches: (s: string) => s.split(',').map((x) => x.trim()).some((x) => sels.includes(x)) });

test('the explain mode finds the chart under the pointer, most specific first', () => {
  assert.equal(helpFor([el('td'), el('[aria-label="Company hiring matrix"]')], 'matrix')!.key, 'matrix');
  assert.equal(helpFor([el('[data-sec="days"]')], 'matrix')!.key, 'days');
  assert.equal(helpFor([el('div')], 'trends')!.key, 'trends');
  assert.equal(helpFor([el('div')], 'nowhere'), null);
});
test('every explanation has a title and text', () => {
  for (const [key, sel, title, body] of HELP) assert.ok(key && sel && title && body.length, key);
});
