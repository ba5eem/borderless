// What the code says cannot be missing is looked at (#546): a wrong index stops with words, and a value that is there
// but empty passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemAt, sure } from '../../web/sure.ts';
import { itemAt as serverItemAt, one } from '../src/sure.ts';
import { blockedAddress } from '../src/addresses.ts';
import { report } from '../loop/keep.ts';
import type { RunRow } from '../loop/log.ts';

test('itemAt gives what is there, also when it is empty, and says what was asked for when it is not', () => {
  assert.equal(itemAt(['a', 'b'], 1), 'b');
  assert.deepEqual([itemAt([0], 0), itemAt([''], 0), itemAt([false], 0), itemAt([null], 0)], [0, '', false, null]);
  assert.equal(itemAt('xyz', 2), 'z');
  assert.throws(() => itemAt(['a'], 1), { name: 'RangeError', message: 'There is no item 1 in a list of 1' });
  assert.throws(() => itemAt([], -1), RangeError);
  // A part of a pattern that matched nothing is not a text.
  const m = /(a)|(b)/.exec('b');
  assert.ok(m);
  assert.equal(itemAt(m, 2), 'b');
  assert.throws(() => itemAt(m, 1), RangeError);
  assert.equal(serverItemAt, itemAt, 'the server and the page use the same one');
});

test('sure passes what is there and names what is missing', () => {
  assert.deepEqual([sure(0, 'n'), sure('', 's'), sure(false, 'b')], [0, '', false]);
  assert.throws(() => sure(null, 'the page'), /Missing: the page/);
  assert.throws(() => sure(undefined, 'the page'), /Missing: the page/);
});

test('one gives the only row of an answer', () => {
  assert.deepEqual(one({ rows: [{ n: 0 }] }), { n: 0 });
  assert.throws(() => one({ rows: [] }), /without the row/);
});

test('an address that is not one is never connected to', () => {
  for (const ip of ['', 'localhost', '1.2.3', '8.8.8.8.8', '8.8.8.256', '::1::', '::ffff:1.2.3', 'example.com']) assert.equal(blockedAddress(ip), true, ip);
  for (const ip of ['::ffff:127.0.0.1', '::ffff:10.0.0.1']) assert.equal(blockedAddress(ip), true, ip);
  assert.equal(blockedAddress('8.8.8.8'), false);
});

test('a run kept without its tries says so', () => {
  const row: RunRow = { id: 'r-1', at: '2027-01-01T00:00:00Z', kind: 'eval', trigger: 'hand', mode: 'eval', company: 'acme', model: null, usd: 0, calls: 0, tokens: { in: 0, out: 0 }, verdict: null, reason: 'it did', result: 'pass' };
  assert.match(report([row]), /\| not recorded \|/);
  assert.match(report([{ ...row, tries: ['first', 'second'] }]), /\| first; second \|/);
});
