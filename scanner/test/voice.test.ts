// What people say, as commands (web/voice.ts, #447).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchNames, needsYes, numberOf, parseCommand } from '../../web/voice.ts';

test('numbers, as digits and as words', () => {
  for (const [said, n] of [['12', 12], ['twelve', 12], ['twenty one', 21], ['Twenty-one', 21], ['one hundred and four', 104], ['two hundred thirty', 230], ['zero', 0]] as const) assert.equal(numberOf(said), n, said);
  for (const said of ['', 'one twenty', 'twenty twenty', 'five five', 'hundred', 'read', '1234', 'for', 'constructor']) assert.equal(numberOf(said), null, said);
  assert.equal(numberOf('for', { alone: true }), 4);
});

test('a number presses it, with or without a verb, and with what dictation adds', () => {
  for (const said of ['12', 'Twelve.', 'open twelve', 'Click on 12!', 'number twelve', 'please press number 12']) assert.deepEqual(parseCommand(said), { kind: 'number', n: 12 }, said);
  assert.deepEqual(parseCommand('To.'), { kind: 'number', n: 2 });
});

test('the other commands', () => {
  assert.deepEqual(parseCommand('Scroll down.'), { kind: 'scroll', to: 'down', where: null });
  assert.deepEqual(parseCommand('panel down'), { kind: 'scroll', to: 'down', where: 'panel' });
  assert.deepEqual(parseCommand('scroll to the top'), { kind: 'scroll', to: 'top', where: null });
  assert.deepEqual(parseCommand('Type: remote support, please.'), { kind: 'type', text: 'remote support, please.' });
  for (const [said, kind] of [['Close.', 'close'], ['Go back', 'back'], ['Stop.', 'stop'], ['What can I say?', 'help'], ['Yes.', 'yes'], ['No', 'no'], ['done', 'done'], ['hide numbers', 'numbers']]) assert.equal(parseCommand(said)?.kind, kind, said);
  assert.equal(parseCommand(' … '), null);
});

test('a name, and which one of several', () => {
  assert.deepEqual(parseCommand('Quick apply'), { kind: 'name', words: 'quick apply', n: null });
  assert.deepEqual(parseCommand('read two'), { kind: 'name', words: 'read', n: 2 });
  assert.deepEqual(parseCommand('read number twenty one'), { kind: 'name', words: 'read', n: 21 });
});

test('names: the same words first, then names that start with them, then names that hold them', () => {
  const names = ['⚡ Quick apply', 'Read', 'Read', 'Open posting ↗', 'Customize résumé', 'Ready to apply'];
  assert.deepEqual(matchNames(names, 'read'), [1, 2]);
  assert.deepEqual(matchNames(names, 'open posting'), [3]);
  assert.deepEqual(matchNames(names, 'click quick apply'), [0]);
  assert.deepEqual(matchNames(names, 'customize resume'), [4]);
  assert.deepEqual(matchNames(names, 'apply'), [0, 5]);
  assert.deepEqual(matchNames(names, 'nothing like it'), []);
});

test('what takes something away or sends it on is asked about first', () => {
  for (const n of ['Erase everything', '✕ Clear 2 filters', 'Delete', 'I sent it', 'Looks right: fill the form for me', 'Sign out']) assert.equal(needsYes(n), true, n);
  for (const n of ['Read', 'Open posting ↗', '⚡ Quick apply', 'Profile', '☆ Save']) assert.equal(needsYes(n), false, n);
});
