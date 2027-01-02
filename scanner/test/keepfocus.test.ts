// The keyboard stays where it was while the page is drawn again (web/keepfocus.ts, #473, #474).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { page, seen } from './fake-dom.ts';
import type { FakeDocument, FakeElement } from './fake-dom.ts';

let d: FakeDocument = page();
const { activeEl, holdFocus, keepFocus, putChildren, returnFromDialogs } = await import('../../web/keepfocus.ts');
const { h } = await import('../../web/dom.ts');

let list: HTMLElement;
beforeEach(() => { d = page(); list = h('div', null); d.body.append(seen(list)); });
const now = () => { const a = activeEl(); return a ? seen(a) : null; };
const at = (selector: string) => d.body.get(selector);
/** Rows of roles, each with a Save button and a link. */
const rows = (ids: string[], saved: string[] = []) => ids.map((id) => h('article', { 'data-job': id }, h('a', { href: `/${id}` }, `Role ${id}`), h('button', { 'data-act': 'save' }, saved.includes(id) ? '★ Saved' : '☆ Save'), h('button', null, 'Hide')));
const draw = (...kids: (Node | string)[]) => list.replaceChildren(...kids);

test('the same button of the same row, also when its words and the order changed', () => {
  draw(...rows(['1', '2', '3']));
  at('[data-job="2"] [data-act="save"]').focus();
  keepFocus([list], () => draw(...rows(['3', '2', '1'], ['2'])));
  assert.equal(now()!.textContent, '★ Saved');
  assert.equal(now()!.closest('[data-job]')!.dataset.job, '2');
});

test('a control is told by its name without the count in it', () => {
  draw(h('button', null, 'Open (12)'), h('button', null, 'Closed (3)'));
  at('button').focus();
  keepFocus([list], () => draw(h('button', null, 'Closed (4)'), h('button', null, 'Open (11)')));
  assert.equal(now()!.textContent, 'Open (11)');
});

test('the second of two that look alike stays the second', () => {
  draw(h('button', null, 'Remove'), h('button', null, 'Remove'), h('button', null, 'Remove'));
  seen(list).children[1].focus();
  keepFocus([list], () => draw(h('button', null, 'Remove'), h('button', null, 'Remove'), h('button', null, 'Remove')));
  assert.equal(now(), seen(list).children[1]);
});

test('what is gone gives way to what came in its place, and at the end to the one before', () => {
  draw(...rows(['1', '2']));
  at('[data-job="1"] a').focus();
  keepFocus([list], () => draw(...rows(['2'])));
  assert.equal(now()!.textContent, 'Role 2');
  draw(h('button', null, 'First'), h('button', null, 'Show more'));
  seen(list).children[1].focus();
  keepFocus([list], () => draw(h('button', null, 'First')));
  assert.equal(now()!.textContent, 'First');
});

test('a control that can take no focus is passed over', () => {
  draw(h('button', { id: 'go' }, 'Go'), h('button', null, 'Other'));
  at('#go').focus();
  keepFocus([list], () => draw(h('button', { id: 'go', disabled: true }, 'Go'), h('div', { inert: true }, h('button', null, 'Behind')), h('button', null, 'Other')));
  assert.equal(now()!.textContent, 'Other');
});

test('a text field keeps its caret', () => {
  draw(h('input', { id: 'q', type: 'search' }));
  at('#q').focus(); at('#q').setSelectionRange(2, 4);
  keepFocus([list], () => draw(h('input', { id: 'q', type: 'search' })));
  assert.deepEqual([now()!.id, now()!.selectionStart, now()!.selectionEnd], ['q', 2, 4]);
  draw(h('input', { id: 'c', type: 'checkbox' }));
  at('#c').focus(); at('#c').setSelectionRange(1, 1);
  keepFocus([list], () => draw(h('input', { id: 'c', type: 'checkbox' })));
  assert.equal(now()!.selectionStart, null, 'a box has none');
});

test('focus that is elsewhere, or that the drawing moved itself, is left alone', () => {
  const other = h('button', null, 'Elsewhere');
  d.body.append(seen(other)); draw(h('button', null, 'A'));
  seen(other).focus();
  assert.equal(keepFocus([list, null], () => { draw(h('button', null, 'A')); return 7; }), 7);
  assert.equal(now(), seen(other));
  seen(list).children[0].focus();
  keepFocus([list], () => { draw(h('button', null, 'A'), h('input', { id: 'new' })); at('#new').focus(); });
  assert.equal(now()!.id, 'new');
  now()!.blur();
  keepFocus([list], () => draw(h('button', null, 'A')));
  assert.equal(now(), null, 'nothing had it');
});

test('what opened a sheet gets the focus back, also when it was drawn again meanwhile', () => {
  draw(...rows(['1', '2']));
  at('[data-job="2"] [data-act="save"]').focus();
  const back = holdFocus(), sheet = h('input', { id: 'sheet' });
  d.body.append(seen(sheet)); seen(sheet).focus();
  keepFocus([list], () => draw(...rows(['2', '1'], ['2'])));
  assert.equal(now()!.id, 'sheet', 'you are still in the sheet');
  seen(sheet).remove();
  back();
  assert.deepEqual([now()!.textContent, now()!.closest('[data-job]')!.dataset.job], ['★ Saved', '2']);
});

test('a dialog gives the focus back to the new copy of its button; one still open keeps it', () => {
  returnFromDialogs();
  draw(h('button', { id: 'opens' }, 'Open'));
  at('#opens').focus();
  const dialog = seen(h('dialog', null, h('button', { id: 'inside' }, 'OK')));
  d.body.append(dialog); dialog.showModal(); at('#inside').focus();
  keepFocus([list], () => draw(h('button', { id: 'opens' }, 'Open')));
  const copy: FakeElement = at('#opens');
  at('#inside').blur();
  dialog.close();
  assert.equal(now(), copy);
});

test('a panel drawn again around the field you type in never takes that field out', () => {
  const field = h('textarea', { id: 'note' }), box = h('label', null, 'Note', field), panel = h('div', null, h('p', null, 'old'), box, h('p', null, 'old end'));
  d.body.append(seen(panel)); seen(field).focus();
  let moved = 0;
  const real = seen(box).remove.bind(box); seen(box).remove = () => { moved++; real(); };
  putChildren(panel, ['Before ', h('b', null, 'it'), box, h('p', null, 'after')]);
  assert.deepEqual([seen(panel).textContent, now(), moved], ['Before itNoteafter', seen(field), 0]);
  putChildren(panel, [h('p', null, 'gone')]);
  assert.equal(seen(panel).textContent, 'gone', 'not among the new ones: nothing to keep');
});
