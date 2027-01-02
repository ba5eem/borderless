// A tab left open across a deploy reloads onto the new code (web/build.ts, /api/build).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webBuild } from '../src/server.ts';
import { askOnceMore, repeat, safeToReload } from '../../web/build.ts';
import { hold } from '../../web/modes.ts';

test('the build id changes with any script, stylesheet or page in web/, and only with those', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-build-'));
  try {
    fs.writeFileSync(path.join(dir, 'app.js'), 'a');
    fs.mkdirSync(path.join(dir, 'owner'));
    fs.writeFileSync(path.join(dir, 'owner', 'x.js'), 'x');
    const first = webBuild(dir);
    assert.match(first, /^[\w-]{12}$/);
    assert.equal(webBuild(dir), first);
    fs.writeFileSync(path.join(dir, 'shot.jpg'), 'not code');
    assert.equal(webBuild(dir), first);
    fs.writeFileSync(path.join(dir, 'owner', 'x.js'), 'y');
    const second = webBuild(dir);
    assert.notEqual(second, first);
    fs.writeFileSync(path.join(dir, 'app.css'), 'body{}');
    assert.notEqual(webBuild(dir), second);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a reload waits while a dialog is open or a field is being typed in', () => {
  const doc = (open: boolean, tagName = 'BODY', isContentEditable = false) => ({ querySelector: () => (open ? {} : null), activeElement: { tagName, isContentEditable } }) as unknown as Document;
  assert.equal(safeToReload(doc(false)), true);
  assert.equal(safeToReload(doc(true)), false);
  assert.equal(safeToReload(doc(false, 'INPUT')), false);
  assert.equal(safeToReload(doc(false, 'TEXTAREA')), false);
  assert.equal(safeToReload(doc(false, 'DIV', true)), false);
  assert.equal(safeToReload(doc(false, 'BUTTON')), true);
});

test('a reload waits for what the phone layout has open or typed in, for the tour, a pick and Baby mode, and for an AI at work (#544)', () => {
  interface Here { open?: string; sheet?: boolean; inner?: string }
  const doc = ({ open = '', sheet = false, inner }: Here) => ({
    querySelector: (sel: string) => (sel === '.mb-host' ? { shadowRoot: { querySelector: () => (sheet ? {} : null) } } : open && sel.includes(open) ? {} : null),
    activeElement: inner ? { tagName: 'DIV', shadowRoot: { activeElement: { tagName: inner, id: 'field' } } } : null,
  }) as unknown as Document;
  assert.equal(safeToReload(doc({})), true);
  assert.equal(safeToReload(doc({ sheet: true })), false, 'a sheet');
  assert.equal(safeToReload(doc({ inner: 'TEXTAREA' })), false, 'a field in the shadow root');
  assert.equal(safeToReload(doc({ inner: 'TEXTAREA' }), (el) => el.id === 'field'), true, 'a field that goes along');
  assert.equal(safeToReload(doc({ inner: 'BUTTON' })), true);
  for (const open of ['.tour:not([hidden])', '.picker', '.hf']) assert.equal(safeToReload(doc({ open })), false, open);
  const one = hold(), two = hold();
  one(); one();
  assert.equal(safeToReload(doc({})), false, 'one is still at work');
  two();
  assert.equal(safeToReload(doc({})), true);
});

test('open tabs do not ask the server in step: each wait is up to a fifth shorter or longer (#347)', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const at = [0, 1, 0.5];
  let n = 0;
  const stop = repeat(() => n++, 1000, () => at.shift() ?? 0.5);
  t.mock.timers.tick(799); assert.equal(n, 0);
  t.mock.timers.tick(1); assert.equal(n, 1);
  t.mock.timers.tick(1199); assert.equal(n, 1);
  t.mock.timers.tick(2); assert.equal(n, 2);
  stop();
  t.mock.timers.tick(5000); assert.equal(n, 2);
});

test('a layout that is gone because a new version went live is asked for once more, and not again and again (#346, #530)', () => {
  let state: unknown = { view: 'matrix' }, loads = 0;
  const had = { history: globalThis.history, location: globalThis.location };
  Object.assign(globalThis, { history: { get state() { return state; }, replaceState: (s: unknown) => { state = s; } }, location: { reload: () => { loads++; } } });
  try {
    assert.deepEqual([askOnceMore(), loads, state], [true, 1, { view: 'matrix', again: true }]);
    assert.deepEqual([askOnceMore(), loads], [false, 1], 'then the page says what is wrong');
  } finally { Object.assign(globalThis, had); }
});
