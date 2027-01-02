// What people say, as commands (web/voice.ts, #447).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestGuess, hintsFor, jobAction, keepNumbers, matchNames, needsYes, numberOf, numberWords, parseCommand } from '../../web/voice.ts';
import type { Command } from '../../web/voice.ts';

test('numbers, as digits and as words', () => {
  for (const [said, n] of [['12', 12], ['twelve', 12], ['twenty one', 21], ['Twenty-one', 21], ['one hundred and four', 104], ['two hundred thirty', 230], ['zero', 0]] as const) assert.equal(numberOf(said), n, said);
  for (const said of ['', 'one twenty', 'twenty twenty', 'five five', 'hundred', 'read', '1234', 'for', 'constructor']) assert.equal(numberOf(said), null, said);
  assert.equal(numberOf('for', { alone: true }), 4);
});

test('a number presses it, with or without a verb, and with what dictation adds', () => {
  assert.deepEqual(parseCommand('open twelve'), { kind: 'number', n: 12, open: true });
  for (const said of ['12', 'Twelve.', 'Click on 12!', 'number twelve', 'please press number 12']) assert.deepEqual(parseCommand(said), { kind: 'number', n: 12 }, said);
  assert.deepEqual(parseCommand('To.'), { kind: 'number', n: 2 });
});

test('the other commands', () => {
  assert.deepEqual(parseCommand('Scroll down.'), { kind: 'scroll', to: 'down', where: null });
  assert.deepEqual(parseCommand('panel down'), { kind: 'scroll', to: 'down', where: 'panel' });
  assert.deepEqual(parseCommand('scroll to the top'), { kind: 'scroll', to: 'top', where: null });
  assert.deepEqual(parseCommand('Type: remote support, please.'), { kind: 'type', text: 'remote support, please.' });
  for (const [said, kind] of [['Close.', 'close'], ['Go back', 'back'], ['Stop.', 'stop'], ['What can I say?', 'help'], ['Yes.', 'yes'], ['No', 'no'], ['done', 'done'], ['Show available commands.', 'help'], ['Show commands', 'help']]) assert.equal(parseCommand(said)?.kind, kind, said);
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
  for (const n of ['Erase everything', '✕ Clear 2 filters', 'Delete', 'I sent it', 'Looks right: fill the form for me', 'Sign out', 'Send report', 'Submit application', 'Yes, sent']) assert.equal(needsYes(n), true, n);
  for (const n of ['Read', 'Open posting ↗', '⚡ Quick apply', 'Profile', '☆ Save']) assert.equal(needsYes(n), false, n);
});

test('a job by its number, alone or with what to do with it (#500)', () => {
  for (const said of ['job 2', 'Job two.', 'select job 2', 'go to job number 2', 'Show actions for job 2', 'job to', 'role 2']) assert.deepEqual(parseCommand(said), { kind: 'job', n: 2, words: '' }, said);
  for (const [said, words, n] of [
    ['Open job 2', 'open', 2], ['Save job 3.', 'save', 3], ['Read job one', 'read', 1], ['Quick apply to job 2', 'quick apply', 2], ['Check requirements for job 3', 'check requirements', 3],
    ['customize job twenty one', 'customize', 21], ['please save the job 4', 'save', 4], ['save job for', 'save', 4], ['mark job 3 as applied', 'mark applied', 3], ['job 3 save', 'save', 3],
  ] as const) assert.deepEqual(parseCommand(said), { kind: 'job', n, words }, said);
  // Words that only look like it stay names.
  for (const said of ['job boards', 'new jobs', 'job']) assert.equal(parseCommand(said)?.kind, 'name', said);
});

test('numbers and actions are shown and hidden by saying so, not only flipped (#500)', () => {
  assert.deepEqual(parseCommand('numbers'), { kind: 'numbers', show: null });
  assert.deepEqual(parseCommand('Show numbers.'), { kind: 'numbers', show: true });
  assert.deepEqual(parseCommand('hide numbers'), { kind: 'numbers', show: false });
  assert.deepEqual(parseCommand('Show actions'), { kind: 'actions', show: true });
  assert.deepEqual(parseCommand('hide actions'), { kind: 'actions', show: false });
});

test('what was asked for a job, among the buttons it has (#500)', () => {
  const names = ['Backend Engineer', 'Open posting ↗', '⚡ Quick apply', 'Read', '☆ Save', '⏱ Prep', 'Customize résumé', 'Mark applied', '⚑ Report'];
  for (const [words, hit] of [['open', 3], ['open employer page', 1], ['employer website', 1], ['open posting', 1], ['quick apply', 2], ['apply', 2], ['read', 3], ['check requirements', 3], ['save', 4], ['prep', 5], ['customize', 6], ['customise', 6], ['mark applied', 7], ['report', 8]] as const) assert.deepEqual(jobAction(names, words), [hit], words);
  assert.deepEqual(jobAction(names, 'fly'), []);
  // Where it cannot be read here, open goes to the employer's page. One that is saved is not unsaved by “save”.
  assert.deepEqual(jobAction(['Open posting ↗', '☆ Save'], 'open'), [0]);
  assert.deepEqual(jobAction(['★ Saved'], 'save'), []);
});

test('a number stays with what it was given to (#500)', () => {
  const first = keepNumbers(new Map(), ['a', 'b', 'c']);
  assert.deepEqual([...first], [['a', 1], ['b', 2], ['c', 3]]);
  // Scrolled: what is still there keeps its number, what is new goes on counting, and what comes back has its old one.
  const then = keepNumbers(first, ['b', 'c', 'd']);
  assert.deepEqual(['b', 'c', 'd'].map((k) => then.get(k)), [2, 3, 4]);
  assert.equal(keepNumbers(then, ['a', 'b']).get('a'), 1);
  // One gone from the middle moves nobody.
  assert.equal(keepNumbers(first, ['a', 'c']).get('c'), 3);
  // While the list is being drawn there is nothing, and that forgets nothing.
  assert.equal(keepNumbers(keepNumbers(first, []), ['c']).get('c'), 3);
  // Another list starts at one, and so does one that has counted past the limit.
  assert.deepEqual([...keepNumbers(first, ['x', 'y'])], [['x', 1], ['y', 2]]);
  assert.deepEqual([...keepNumbers(first, ['c', 'd'], 3)], [['c', 1], ['d', 2]]);
});

test('a command as people say it, with words around it', () => {
  for (const said of ['open up job two', 'can you open job two', 'Okay, open job two.', 'open the second job', 'I want to open job 2', 'Hey, could you pull up the 2nd job for me, please?', 'open jobs two', "I'd like to open job two"])
    assert.deepEqual(parseCommand(said), { kind: 'job', n: 2, words: 'open' }, said);
  for (const said of ['open up two', 'open the second one', 'please open 2']) assert.deepEqual(parseCommand(said), { kind: 'number', n: 2, open: true }, said);
  assert.deepEqual(parseCommand('open employer page for job two'), { kind: 'job', n: 2, words: 'open employer page' });
  assert.deepEqual(parseCommand('read the second one'), { kind: 'name', words: 'read', n: 2 });
  for (const said of ['baby mode off', 'Turn off Baby Mode.', 'can you stop', 'hands-free off']) assert.deepEqual(parseCommand(said), { kind: 'stop' }, said);
  // A name on a button is left as it is.
  for (const said of ['ok', 'apply now', 'open employer page', 'company careers']) assert.deepEqual(parseCommand(said), { kind: 'name', words: said, n: null }, said);
});

test('a company by its number', () => {
  for (const said of ['open company two', 'open the second company', 'Open up company number 2.', 'open employer 2']) assert.deepEqual(parseCommand(said), { kind: 'company', n: 2, words: 'open' }, said);
  assert.deepEqual(parseCommand('company two'), { kind: 'company', n: 2, words: '' });
});

test('what is dictated into a field is not shortened to a command', () => {
  assert.equal(parseCommand('I want to close')?.kind, 'close');
  assert.equal(parseCommand('I want to close', { exact: true })?.kind, 'name');
  assert.equal(parseCommand('done', { exact: true })?.kind, 'done');
  // What changes a field is a command only in one, and only said alone (#526): “clear” is a button elsewhere, and answers begin with these words too.
  for (const said of ['clear', 'Clear that.', 'replace it']) assert.deepEqual(parseCommand(said, { exact: true }), { kind: 'clear' }, said);
  assert.deepEqual(parseCommand('Undo.', { exact: true }), { kind: 'undo' });
  assert.deepEqual(parseCommand('Replace it with Remote support', { exact: true }), { kind: 'replace', text: 'Remote support' });
  for (const said of ['Clear goals matter to me', 'Replace old systems with new ones', 'undo the damage']) assert.equal(parseCommand(said, { exact: true })?.kind, 'name', said);
  for (const said of ['clear', 'undo', 'replace it with remote']) assert.equal(parseCommand(said)?.kind, 'name', said);
});

test('what the browser is told to expect, and no more than it needs', () => {
  for (const [n, said] of [[2, 'two'], [20, 'twenty'], [21, 'twenty one'], [104, 'one hundred four']] as const) { assert.equal(numberWords(n), said); assert.equal(numberOf(said), n); }
  const hints = hintsFor({ jobs: [1, 2], companies: [3], names: ['⚡ Quick apply', 'Globex Anywhere', '↗', 'A very long title that nobody would ever say'] }), said = hints.map((x) => x.phrase);
  for (const p of ['open job two', 'company three', 'quick apply', 'globex anywhere', 'baby mode off']) assert.ok(said.includes(p), p);
  assert.ok(!said.includes('yes') && !said.includes('') && !said.some((p) => p.startsWith('a very')));
  assert.ok(hints.every((x) => x.boost > 0 && x.boost <= 10));
  assert.ok(hintsFor({ jobs: [], companies: [], names: [], asking: true }).some((x) => x.phrase === 'yes'));
  assert.deepEqual(hintsFor({ jobs: [1], companies: [1], names: ['Read'], writing: true }).map((x) => x.phrase), ['done', 'clear', 'undo']);
  assert.ok(hintsFor({ jobs: Array.from({ length: 300 }, (_, i) => i + 1), companies: [], names: [] }).length <= 200);
});

test('of several guesses, the first that can be done', () => {
  const works = (c: Command) => c.kind === 'job' && c.n === 2;
  assert.equal(bestGuess(['open job tube', 'open jobs 7', 'open job two'], works), 'open job two');
  assert.equal(bestGuess(['open job two', 'job 2'], works), 'open job two');
  assert.equal(bestGuess(['open job tube', 'hello'], works), 'open job tube');
});
