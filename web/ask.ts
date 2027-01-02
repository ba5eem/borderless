// Questions the page asks before it does something (#541): confirmAction() for yes or no, promptInput() for a line of
// text. In place of the browser's own confirm() and prompt(), which stop the whole page, ignore the theme and cannot be
// read or answered by Baby mode (handsfree.ts). Each is a <dialog> of its own, so it opens over one that is open
// already. Escape is a no, and the focus goes back to where it was.
//
// The page goes on while a question is open: after the answer, look again at what may have changed meanwhile.

import { h, mountDialog } from './dom.ts';
import { holdFocus } from './keepfocus.ts';

export interface Question {
  /** What follows from a yes, under the question. */
  detail?: string;
  /** What the button that does it says: the act itself ("Delete"), not "OK". */
  yes?: string;
  no?: string;
  /** It takes something away: the focus starts on the button that does not, so a stray Enter changes nothing. */
  danger?: boolean;
}
export interface TextQuestion extends Omit<Question, 'danger'> {
  /** Over the field. Without it the question names the field. */
  label?: string;
  value?: string;
  type?: 'text' | 'number';
  placeholder?: string;
  required?: boolean;
  /** Text to copy, not to change. */
  readOnly?: boolean;
}

let asked = 0;
/** Shows the question and waits. True when it was answered with the button that does it. */
function ask(question: string, { detail, yes, no = 'Cancel', danger = false }: Question, field?: { el: HTMLInputElement; label?: string }): Promise<boolean> {
  const id = `ask-${++asked}`, back = holdFocus();
  let said = false;
  const cancel = h('button', { class: 'sg', type: 'button', 'data-answer': 'no', onclick: () => dialog.close() }, no);
  const go = h('button', { class: `sg ${danger ? 'reset-btn' : 'on'}`, type: 'submit', 'data-answer': 'yes' }, yes);
  if (field) { field.el.id = `${id}-in`; if (!field.label) field.el.setAttribute('aria-labelledby', `${id}-q`); }
  const dialog: HTMLDialogElement = h('dialog', { class: 'ask-dlg', role: danger ? 'alertdialog' : null, 'aria-labelledby': `${id}-q`, 'aria-describedby': detail ? `${id}-d` : null },
    h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); said = true; dialog.close(); } },
      h('h2', { id: `${id}-q` }, question), detail ? h('p', { id: `${id}-d` }, detail) : null,
      field ? h('div', { class: 'fld' }, field.label ? h('label', { class: 'lbl', for: `${id}-in` }, field.label) : null, field.el) : null,
      h('div', { class: 'row' }, go, cancel)));
  return new Promise((done) => {
    // Every way out comes here: a button, Escape, and “close” or “back” in Baby mode.
    dialog.addEventListener('close', () => { dialog.remove(); back(); done(said); }, { once: true });
    mountDialog(dialog);
    dialog.showModal();
    if (field) { field.el.focus(); field.el.select(); } else (danger ? cancel : go).focus();
  });
}

/** Asks before something is done. Resolves to true only for a yes. */
export const confirmAction = (question: string, opts: Question & { yes: string }) => ask(question, opts);

/** Asks for a line of text. Resolves to what was written, which may be empty, or to null when it was cancelled. */
export async function promptInput(question: string, { label, value = '', type = 'text', placeholder, required = false, readOnly = false, yes = 'OK', ...opts }: TextQuestion = {}): Promise<string | null> {
  const el = h('input', { class: 'inp', type, value, placeholder, required, readonly: readOnly, min: type === 'number' ? 1 : null, autocomplete: 'off' });
  return await ask(question, { yes, ...opts }, { el, label }) ? el.value : null;
}
