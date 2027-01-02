// Popups whose code loads when they are first opened (web/ondemand.ts, #279).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page } from './fake-dom.ts';
import { until } from './make.ts';

const d = page();
const { onDemand } = await import('../../web/ondemand.ts');
const { h } = await import('../../web/dom.ts');

test('nothing loads before it is opened; then once, in its place on the page, with what it was asked', async () => {
  let loads = 0;
  const popup = onDemand(async () => { loads++; return { dialog: h('dialog', { id: 'p' }), open: (a: number, b: string) => `${a}${b}` }; }), placed = () => d.body.querySelectorAll('#dialogs dialog');
  assert.deepEqual([loads, placed().length], [0, 0]);
  const both = await Promise.all([popup.open(1, 'a'), popup.open(2, 'b')]);
  assert.deepEqual([both, loads, placed().map((x) => x.id)], [['1a', '2b'], 1, ['p']], 'pressed twice while it loads');
  assert.equal(await popup.open(3, 'c'), '3c');
  assert.deepEqual([loads, placed().length], [1, 1]);
});

test('a failed download says so, and the next press tries again', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let loads = 0;
  const placed = d.body.querySelectorAll('#dialogs dialog').length;
  const popup = onDemand(async () => { if (!loads++) throw new Error('offline'); return { dialog: h('dialog', null), open: async () => 'open' }; });
  assert.equal(await popup.open(), undefined);
  assert.match(d.body.get('.toast').textContent, /could not be loaded.*try again/);
  assert.equal(d.body.querySelectorAll('#dialogs dialog').length, placed);
  assert.equal(await popup.open(), 'open');
  assert.equal(loads, 2);
});

test('an error while it opens is told too, and the popup is not loaded a second time', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  for (const e of d.body.querySelectorAll('.toast')) e.remove();
  let loads = 0;
  const popup = onDemand(async () => { loads++; return { dialog: h('dialog', null), open: async () => { throw new Error('broke'); } }; });
  await popup.open(); await popup.open();
  await until(() => d.body.querySelectorAll('.toast').length === 2);
  assert.deepEqual([loads, warn.mock.callCount()], [1, 2]);
});
