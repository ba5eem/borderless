// What is there of New issue (#176) before it is opened: its place in the More menu, its keys, and the list of all shortcuts.
// The form with its picker and pictures (issue.ts) is for who is signed in, and loads the first time it is asked for (#530).

import { BABY_SHORTCUT } from './babymode.ts';
import { h } from './dom.ts';
import { isIssueShortcut, isPickShortcut, PICK_SHORTCUT, SHORTCUT, SUBMIT_SHORTCUT } from './issue-keys.ts';

export interface IssueMenuContext { signedIn: () => boolean; form: { open(how?: 'pick'): unknown } }

export function createIssueMenu(ctx: IssueMenuContext) {
  const form = ctx.form;
  // In the More menu, with its shortcut beside it; only while signed in.
  const menuItem = h('button', { class: 'sg sm menu-kbd', type: 'button', title: 'Report a bug or suggest something: filed as a GitHub issue', hidden: true, onclick: () => form.open() },
    '+ New issue', h('kbd', null, SHORTCUT));

  // ⌨ Keyboard shortcuts, also in the More menu (#214).
  const keys = h('dialog', { class: 'settings keys-dlg', 'aria-label': 'Keyboard shortcuts' });
  function openKeys() {
    const row = (k: string, t: string) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, t));
    keys.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '⌨ Keyboard shortcuts'), h('button', { class: 'jb', type: 'button', onclick: () => keys.close() }, 'Close')),
      h('div', { class: 'sform' }, h('section', null, h('table', { class: 'keys' }, h('tbody', null,
        ctx.signedIn() ? row(SHORTCUT, 'New issue') : null,
        ctx.signedIn() ? row(SUBMIT_SHORTCUT, 'File the issue (in the New issue popup)') : null,
        ctx.signedIn() ? row(PICK_SHORTCUT, 'Pick parts of the page for a new issue; click them, then press Enter') : null,
        row(BABY_SHORTCUT, 'Turn Baby mode on or off: use Borderless by voice'),
        row('Esc', 'Close a popup or menu; leave picking on the page'),
        row('Tab / Shift+Tab', 'Move between buttons and fields'))),
      ctx.signedIn() ? null : h('p', { class: 'mut hint' }, 'Sign in to file issues from the app.'))));
    keys.showModal();
  }
  const keysItem = h('button', { class: 'sg sm', type: 'button', title: 'The keyboard shortcuts', onclick: openKeys }, '⌨ Keyboard shortcuts');

  /** Shows the menu item only while signed in. */
  function sync() { menuItem.hidden = !ctx.signedIn(); }

  // ⌥⇧I opens the form and ⌥⇧P starts picking, anywhere in the app while signed in (#214, #259).
  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', (e) => {
      if (!(isIssueShortcut(e) || isPickShortcut(e)) || !ctx.signedIn() || document.documentElement.classList.contains('picking')) return;
      e.preventDefault();
      if (isPickShortcut(e)) void form.open('pick'); else void form.open();
    });
  }

  return { menuItem, keysItem, keys, open: () => form.open(), sync };
}
