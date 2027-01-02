// The modes that take over the page do not run into each other (web/modes.ts, #545).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModes } from '../../web/modes.ts';
import type { Mode } from '../../web/modes.ts';

/** Each mode as the app has it: on, until it is left or ends by itself. */
function page() {
  const modes = createModes(), left: Mode[] = [], ends = new Map<Mode, () => void>();
  const start = (m: Mode) => { ends.set(m, modes.enter(m, () => { left.push(m); ends.get(m)!(); })); };
  return { modes, left, start, end: (m: Mode) => ends.get(m)!() };
}

test('the tour leaves Chat, and Chat ends the tour', () => {
  const p = page();
  p.start('chat'); p.start('tour');
  assert.deepEqual(p.left, ['chat']);
  assert.deepEqual([p.modes.on('chat'), p.modes.on('tour')], [false, true]);
  p.start('chat');
  assert.deepEqual(p.left, ['chat', 'tour']);
  assert.ok(p.modes.on('chat') && !p.modes.on('tour', 'help', 'pick'));
});

test('explaining a chart runs beside none of the others', () => {
  for (const other of ['pick', 'tour', 'chat'] as const) {
    const p = page();
    p.start('help'); p.start(other);
    assert.deepEqual(p.left, ['help'], other);
    p.start('help');
    assert.deepEqual(p.left, ['help', other]);
  }
});

test('parts of Chat can be picked for an issue: Chat stays, and is still there after', () => {
  const p = page();
  p.start('chat'); p.start('pick');
  assert.deepEqual(p.left, []);
  assert.ok(p.modes.on('chat') && p.modes.on('pick'));
  p.end('pick');
  assert.ok(p.modes.on('chat') && !p.modes.on('pick'));
});

test('a mode that ended is not left again, and an old end does not end a new start', () => {
  const p = page();
  p.start('tour'); p.end('tour'); p.start('chat');
  assert.deepEqual(p.left, []);
  const modes = createModes();
  const first = modes.enter('help', () => {});
  modes.enter('help', () => {});
  first();
  assert.ok(modes.on('help'), 'the second one is still on');
});
