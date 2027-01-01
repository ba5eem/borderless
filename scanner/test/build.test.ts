// A tab left open across a deploy reloads onto the new code (web/build.ts, /api/build).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { webBuild } from '../src/server.ts';
import { repeat, safeToReload } from '../../web/build.ts';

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
