// Views whose code loads when they are first shown (web/later.ts, #530).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page, seen } from './fake-dom.ts';

page();
const { later } = await import('../../web/later.ts');
const { h } = await import('../../web/dom.ts');
const turn = () => new Promise((r) => setTimeout(r));
const draw = (x: { text: string }) => h('p', null, x.text);

test('a view says it is loading, loads once however often it is drawn, and is drawn again when it is here', async () => {
  let loads = 0, drawn = 0;
  const v = later(async () => { loads++; return { text: 'The list' }; }, () => { drawn++; });
  assert.deepEqual([loads, v.now], [0, null], 'nothing before it is shown');
  assert.equal(seen(v.view(draw)).textContent, 'Loading…');
  v.view(draw);
  await turn();
  assert.deepEqual([loads, drawn, seen(v.view(draw)).textContent], [1, 1, 'The list']);
});

test('fetched before it is shown, it is there at once; shown meanwhile, it is drawn when it comes', async () => {
  let drawn = 0;
  const early = later(async () => ({ text: 'The list' }), () => { drawn++; });
  await early.load();
  assert.deepEqual([seen(early.view(draw)).textContent, drawn], ['The list', 0]);
  const meanwhile = later(async () => ({ text: 'The list' }), () => { drawn++; }), going = meanwhile.load();
  assert.equal(seen(meanwhile.view(draw)).textContent, 'Loading…');
  await going; await turn();
  assert.deepEqual([drawn, seen(meanwhile.view(draw)).textContent], [1, 'The list']);
});

test('a download that failed says so once, and the button tries again', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let loads = 0, drawn = 0;
  const v = later(async () => { if (loads++ < 2) throw new Error('offline'); return { text: 'The list' }; }, () => { drawn++; });
  await assert.rejects(v.load(), /offline/);
  assert.equal(seen(v.view(draw)).textContent, 'Loading…', 'fetched ahead and failed: showing it is another try');
  await turn();
  assert.match(seen(v.view(draw)).textContent, /could not be loaded/);
  await turn();
  assert.deepEqual([loads, drawn], [2, 1], 'drawing it again does not ask again');
  seen(v.view(draw)).get('button').click();
  assert.equal(seen(v.view(draw)).textContent, 'Loading…');
  await turn();
  assert.deepEqual([loads, seen(v.view(draw)).textContent], [3, 'The list']);
});
