// Report a listing that should not be here (a hybrid role, a dead link, a duplicate...).
// For the signed-in owner, the server files a GitHub issue for it, labelled from-app, bad-listing and
// listing:<reason> (scanner/src/reports.js). Otherwise, or if the server has no GitHub token,
// the dialog offers a pre-filled GitHub issue to send from your own account.
// The role is then marked as reported in this browser and hidden from the roles lists.

import { h, safeUrl } from './dom.js';

const REPO = 'ba5eem/borderless';
// Keep in step with REASONS in scanner/src/reports.js.
export const REASONS = [
  ['hybrid', 'Hybrid', 'It asks for days in an office'],
  ['onsite', 'Office or on-site', 'Not remote at all'],
  ['country_limited', 'Remote, but one country or region only', 'And it was not flagged as limited'],
  ['closed', 'Closed or dead link', 'The posting is gone'],
  ['duplicate', 'Duplicate', 'The same role is listed more than once'],
  ['not_a_job', 'Not a real job', 'A talent pool, a general application, spam'],
  ['wrong_category', 'Wrong role type', 'Filed under the wrong kind of role'],
  ['other', 'Something else', 'Say what in the note'],
];
const LABEL = Object.fromEntries(REASONS.map(([k, l]) => [k, l]));

/** A GitHub "new issue" link with the report filled in, for when the server cannot file it. */
export function issueLink(job, reason, note) {
  const code = (v) => (v ? '`' + String(v).replace(/`/g, "'").replace(/\s+/g, ' ') + '`' : '–');
  const body = [
    `Reported from the app as **${LABEL[reason]}**.`, '',
    `- Role: ${code(job.title)}`, `- Company: ${code(job.companyName ?? job.company)}`, `- Posting: ${safeUrl(job.url) ?? '–'}`,
    job.id !== null && job.id !== undefined && !job.source ? `- Borderless posting id: ${code(job.id)}` : null,
    '', note ? `Note: ${note}` : null,
  ].filter((l) => l !== null).join('\n');
  const q = new URLSearchParams({ title: `Bad listing (${reason.replace(/_/g, ' ')}): ${job.title ?? 'untitled role'} at ${job.companyName ?? job.company ?? 'unknown company'}`.slice(0, 240), body, labels: `from-app,bad-listing,listing:${reason}` });
  return `https://github.com/${REPO}/issues/new?${q}`;
}

let dialog = null;
function open(job, { tracker, onChange }) {
  if (!dialog) { dialog = h('dialog', { class: 'settings report', 'aria-label': 'Report a listing' }); document.body.append(dialog); }
  const Q = { reason: tracker.get(job)?.reported?.reason ?? 'hybrid', note: '', busy: false, msg: null };
  const done = () => { onChange?.(); };
  const tracked = job.id !== null && job.id !== undefined && !job.source;

  async function send() {
    if (Q.reason === 'other' && !Q.note.trim()) { Q.msg = h('p', { class: 'rmsg bad', role: 'alert' }, 'Say what is wrong in the note.'); return render(); }
    Q.busy = true; Q.msg = null; render();
    const payload = tracked ? { id: job.id, reason: Q.reason, note: Q.note }
      : { title: job.title, url: job.url, company: job.company ?? undefined, companyName: job.companyName, location: job.location, workplace: job.workplace, source: job.source, reason: Q.reason, note: Q.note };
    let status = 0, data = null;
    try {
      const r = await fetch('/api/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), credentials: 'same-origin' });
      status = r.status;
      data = await r.json().catch(() => null);
    } catch { status = 0; }
    Q.busy = false;
    if ((status === 200 || status === 201) && data?.issue) {
      tracker.setReported(job, { reason: Q.reason, at: new Date().toISOString(), issue: data.issue.url, number: data.issue.number });
      done();
      return render();
    }
    const why = status === 401 || status === 403 ? 'Issues are filed automatically only for the signed-in owner.'
      : status === 503 ? `This server could not file it (${data?.error ?? 'no GitHub token'}).`
        : status === 429 ? data?.error ?? 'Too many reports this hour.'
          : status === 400 || status === 404 ? data?.error ?? 'The server refused the report.' : 'The server could not be reached.';
    Q.msg = h('p', { class: 'rmsg bad', role: 'alert' }, why, ' ',
      status === 400 || status === 404 || status === 429 ? null : h('a', { href: issueLink(job, Q.reason, Q.note.trim()), target: '_blank', rel: 'noopener noreferrer',
        onclick: () => { tracker.setReported(job, { reason: Q.reason, at: new Date().toISOString(), issue: null }); done(); setTimeout(render, 0); } }, 'Open a pre-filled GitHub issue ↗'));
    render();
  }

  function render() {
    const rep = tracker.get(job)?.reported;
    const head = h('div', { class: 'shead' }, h('h2', null, rep ? 'Reported' : 'Report this listing'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close'));
    const what = h('p', { class: 'rjob' }, h('strong', null, job.title ?? 'Untitled role'), job.companyName ? h('span', { class: 'mut' }, ` · ${job.companyName}`) : null);
    if (rep) {
      dialog.replaceChildren(head, h('div', { class: 'rbody' }, what,
        h('p', null, `Reported as “${LABEL[rep.reason] ?? rep.reason}”. `, safeUrl(rep.issue) ? h('a', { href: safeUrl(rep.issue), target: '_blank', rel: 'noopener noreferrer' }, `Issue #${rep.number} ↗`) : 'Sent through GitHub in your own name.'),
        h('p', { class: 'mut hint' }, 'It is hidden from your roles lists in this browser. Everyone else stops seeing it once the cause is fixed.'),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: () => dialog.close() }, 'Done'),
          h('button', { class: 'sg', type: 'button', title: 'Show the role again in this browser. The GitHub issue stays open.', onclick: () => { tracker.setReported(job, null); done(); dialog.close(); } }, 'Show it again'))));
      return;
    }
    dialog.replaceChildren(head, h('form', { class: 'rbody', onsubmit: (e) => { e.preventDefault(); if (!Q.busy) send(); } },
      what,
      h('fieldset', { class: 'rwhy' }, h('legend', { class: 'h' }, 'What is wrong with it?'),
        REASONS.map(([k, label, hint]) => h('label', { class: 'ropt' + (Q.reason === k ? ' on' : '') },
          h('input', { type: 'radio', name: 'report-reason', value: k, checked: Q.reason === k, onchange: () => { Q.reason = k; Q.msg = null; render(); dialog.querySelector('input:checked')?.focus(); } }),
          h('span', null, h('span', { class: 'rl' }, label), h('span', { class: 'mut rh' }, hint))))),
      h('label', { class: 'fld' }, h('span', { class: 'lbl h' }, Q.reason === 'other' ? 'Note' : 'Note (optional)'),
        h('textarea', { class: 'inp rnote', rows: '2', maxlength: '500', placeholder: 'e.g. “3 days a week in the Austin office”', value: Q.note, oninput: (e) => { Q.note = e.target.value; } })),
      Q.msg,
      h('div', { class: 'row' },
        h('button', { class: 'sg on', type: 'submit', disabled: Q.busy }, Q.busy ? 'Sending…' : 'Send report'),
        h('button', { class: 'sg', type: 'button', onclick: () => dialog.close() }, 'Cancel'),
        h('span', { class: 'mut hint' }, 'Opens an issue on the Borderless repository, tagged from-app.'))));
  }

  render();
  if (!dialog.open) dialog.showModal();
}

/** The Report button of a job row. Shows as pressed once you have reported the role. */
export function reportButton(job, ctx) {
  const rep = ctx.tracker.get(job)?.reported;
  return h('button', { class: 'jb rep', type: 'button', 'aria-pressed': String(!!rep),
    title: rep ? `You reported this as “${LABEL[rep.reason] ?? rep.reason}”. Click for the issue.` : 'Should this role not be here? Report it (hybrid, office, dead link…) and an issue is opened for it.',
    onclick: () => open(job, ctx) }, rep ? '⚑ Reported' : '⚑ Report');
}
