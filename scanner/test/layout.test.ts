// How wide the company panel may be (web/layout.ts, #423).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { panelMax, cleanLayout, PANEL_MIN, LIST_MIN } from '../../web/layout.ts';

test('the company panel may take the window but for a strip of the list', () => {
  assert.equal(panelMax(1920), 1920 - LIST_MIN);
  assert.ok(panelMax(1920) > 760, 'the old fixed limit');
  assert.equal(panelMax(200), PANEL_MIN);
});

test('a saved width stays as it was chosen, also one wider than the window it is opened in next', () => {
  assert.equal(cleanLayout({ asideW: 1500 }).asideW, 1500);
  assert.equal(cleanLayout({ asideW: 10 }).asideW, PANEL_MIN);
  assert.equal(cleanLayout({ asideW: 'wide' }).asideW, 400);
});
