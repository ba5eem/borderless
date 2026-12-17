// New issue (#176): a signed-in user writes a bug, idea or question in the app and the server
// files it as a GitHub issue with its own token (POST /api/issues, scanner/src/reports.js). The
// button only shows while signed in; the page it was written from goes with it.

import { h } from './dom.js';

const KINDS = [['bug', 'Bug'], ['idea', 'Idea'], ['question', 'Question']];

/** ctx: { signedIn() → bool, page() → where in the app, e.g. "matrix" or a company id }. */
export function createIssueForm(ctx) {
  const dialog = h('dialog', { class: 'settings issue-dlg', 'aria-label': 'New issue' });
  const button = h('button', { class: 'sg sm issue-btn', type: 'button', title: 'Report a bug or suggest something: filed as a GitHub issue', hidden: true, onclick: () => open() }, '+ New issue');
  let busy = false;

  function draw(note = '', done = null) {
    const kind = h('select', { class: 'inp', id: 'is-kind', 'aria-label': 'Kind' }, KINDS.map(([k, t]) => h('option', { value: k }, t)));
    const title = h('input', { class: 'inp', id: 'is-title', maxlength: 120, required: true, placeholder: 'Short summary', autocomplete: 'off' });
    const body = h('textarea', { class: 'inp', id: 'is-body', rows: 7, maxlength: 5000, placeholder: 'What happened, what you expected, or what you would like' });
    const status = h('p', { class: 'snote', role: 'status', hidden: !note }, note);
    const submit = h('button', { class: 'sg on', type: 'submit' }, 'File issue');
    const form = h('form', { class: 'sform', onsubmit: async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true; submit.disabled = true; status.hidden = false; status.textContent = 'Filing…';
      try {
        const r = await fetch('/api/issues', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind: kind.value, title: title.value, body: body.value, page: ctx.page?.() ?? '' }) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || `The server answered ${r.status}`);
        draw('', data.issue);
      } catch (err) {
        status.textContent = `Not filed: ${err.message}`;
        submit.disabled = false;
      } finally { busy = false; }
    } },
      status,
      h('section', null,
        h('label', { class: 'fld', for: 'is-kind' }, h('span', { class: 'lbl' }, 'Kind'), kind),
        h('label', { class: 'fld', for: 'is-title' }, h('span', { class: 'lbl' }, 'Title'), title),
        h('label', { class: 'fld', for: 'is-body' }, h('span', { class: 'lbl' }, 'Description'), body),
        h('div', { class: 'row' }, submit, h('span', { class: 'mut hint' }, 'Filed as a public GitHub issue. Don’t include personal details.'))));
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, 'New issue'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      done ? h('div', { class: 'sform' }, h('section', null,
        h('p', null, `Filed as issue #${done.number}. Thank you.`),
        h('p', null, h('a', { href: done.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open it on GitHub ↗')),
        h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: () => draw() }, 'File another'))))
        : form);
    if (!done) setTimeout(() => title.focus(), 0);
  }

  function open() {
    if (!ctx.signedIn()) return;
    draw();
    if (!dialog.open) dialog.showModal();
  }
  /** Shows the button only while signed in. */
  function sync() { button.hidden = !ctx.signedIn(); }

  return { button, dialog, open, sync };
}
