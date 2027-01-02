// Report a listing that should not be here (a hybrid role, a dead link, a duplicate...).
// For the signed-in owner, the server files a GitHub issue for it, labelled from-app, bad-listing and
// listing:<reason> (scanner/src/reports.ts). Visitors do not see the button (#199). If the session
// has run out or the server has no GitHub token, the dialog shows a draft to send from your own GitHub account, to the repository the server
// names (GITHUB_REPO, through /health). The role is marked reported only once the server filed
// the issue or you say you sent the draft; hiding it here without reporting is its own button.

import { h, safeUrl, mountDialog } from './dom.ts';
import { jobKey } from './tracker.ts';
import { resolveLink } from './links.ts';
import type { Tracker } from './tracker.ts';
import type { Job } from './types.ts';

export interface ReportContext {
  tracker: Tracker;
  onChange?: () => unknown;
  /** The reason the dialog starts with. */
  reason?: string | null;
}
/** What the server says about a report: the issue it filed, or why it did not. */
interface ReportReply { status: number; data: { issue?: { url: string; number: number }; error?: string } | null }
interface ReportResult extends ReportReply { ok: boolean; reason: string; note: string }
interface ReportForm {
  reason: string;
  note: string;
  fail: { status: number; error?: string } | null;
  error: string | null;
  drafted: boolean;
  includeLink: boolean;
}

export const DEFAULT_REPO = 'ba5eem/borderless';
// owner/name as GitHub allows them; no '.' or '..' that could step out of the path.
const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.\.?$)[\w.-]{1,100}$/;
// Keep in step with REASONS in scanner/src/reports.ts.
export const REASONS: [key: string, label: string, hint: string][] = [
  ['hybrid', 'Hybrid', 'It asks for days in an office'],
  ['onsite', 'Office or on-site', 'Not remote at all'],
  ['country_limited', 'Remote, but one country or region only', 'And it was not flagged as limited'],
  ['closed', 'Closed or dead link', 'The posting is gone'],
  ['duplicate', 'Duplicate', 'The same role is listed more than once'],
  ['not_a_job', 'Not a real job', 'A talent pool, a general application, spam'],
  ['wrong_category', 'Wrong role type', 'Filed under the wrong kind of role'],
  ['other', 'Something else', 'Say what in the note'],
];
const LABEL: Record<string, string> = Object.fromEntries(REASONS.map(([k, l]) => [k, l]));

/** The repository pre-filled issues go to: `repo` if it looks like owner/name, else Borderless's own. */
export const validRepo = (repo: unknown): string => (typeof repo === 'string' && REPO_RE.test(repo) ? repo : DEFAULT_REPO);
let repoP: Promise<string> | null = null;
export const serverRepo = () => (repoP ??= fetch('/health').then((r) => r.json()).then((d) => validRepo(d?.reports?.repo)).catch(() => { repoP = null; return DEFAULT_REPO; }));

// Roles found with your own research (job.source) are private: their link stays out of a public
// draft unless you add it (issue #112).
const privateRole = (job: Job) => !!job.source;
const tracked = (job: Job) => job.id !== null && job.id !== undefined && !job.source;

/** The public issue you would send yourself: everything it shares is here, so the dialog can show it. */
export function issueDraft(job: Job, reason: string, note: string, { includeLink = !privateRole(job) }: { includeLink?: boolean } = {}) {
  const code = (v: unknown) => (v ? '`' + String(v).replace(/`/g, "'").replace(/\s+/g, ' ') + '`' : '–');
  const body = [
    `Reported from the app as **${LABEL[reason]}**.`, '',
    `- Role: ${code(job.title)}`, `- Company: ${code(job.companyName ?? job.company)}`,
    `- Posting: ${includeLink ? safeUrl(job.url) ?? '–' : 'link left out (a private search result)'}`,
    tracked(job) ? `- Borderless posting id: ${code(job.id)}` : null,
    '', note ? `Note: ${note}` : null,
  ].filter((l) => l !== null).join('\n');
  return {
    title: `Bad listing (${reason.replace(/_/g, ' ')}): ${job.title ?? 'untitled role'} at ${job.companyName ?? job.company ?? 'unknown company'}`.slice(0, 240),
    body,
    labels: ['from-app', 'bad-listing', `listing:${reason}`],
  };
}

/** A GitHub "new issue" link with the report filled in, for when the server cannot file it. */
export function issueLink(job: Job, reason: string, note: string, { repo = DEFAULT_REPO, includeLink }: { repo?: string; includeLink?: boolean } = {}) {
  const d = issueDraft(job, reason, note, { includeLink });
  const q = new URLSearchParams({ title: d.title, body: d.body, labels: d.labels.join(',') });
  return `https://github.com/${validRepo(repo)}/issues/new?${q}`;
}

const postReport = async (payload: object): Promise<ReportReply> => {
  try {
    const r = await fetch('/api/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), credentials: 'same-origin' });
    return { status: r.status, data: await r.json().catch(() => null) };
  } catch { return { status: 0, data: null }; }
};

// Reports on their way to the server, by role, so reopening a role while it sends shows that.
const sending = new Map<string, { reason: string; note: string; promise: Promise<ReportResult> }>();
export const isSending = (job: Job) => sending.has(jobKey(job));

/**
 * Sends a report for `job` with the reason and note as they are now (issue #139): changing the
 * form afterwards, or opening another role, does not change what was sent or where the answer
 * goes. On success the role is marked reported with the reason sent and the issue's link.
 */
export function submitReport(job: Job, { reason, note }: { reason: string; note?: string | null }, { tracker, post = postReport }: { tracker: Pick<Tracker, 'setReported'>; post?: typeof postReport }): Promise<ReportResult> {
  const key = jobKey(job);
  if (sending.has(key)) return sending.get(key)!.promise;
  const snap = { reason, note: String(note ?? '').trim() };
  const payload = tracked(job) ? { id: job.id, reason: snap.reason, note: snap.note }
    : { title: job.title, url: job.url, company: job.company ?? undefined, companyName: job.companyName, location: job.location, workplace: job.workplace, source: job.source, reason: snap.reason, note: snap.note };
  const promise = (async () => {
    try {
      const { status, data } = await post(payload);
      const ok = (status === 200 || status === 201) && !!data?.issue;
      if (ok) tracker.setReported(job, { reason: snap.reason, at: new Date().toISOString(), issue: safeUrl(data!.issue!.url), number: data!.issue!.number });
      return { ok, status, data, ...snap };
    } finally { sending.delete(key); }
  })();
  sending.set(key, { ...snap, promise });
  return promise;
}

// The form of each role you started reporting, kept while the page is open, so a failed send
// or a closed dialog does not lose it. The dialog shows one role at a time (`shown`).
const forms = new Map<string, ReportForm>();
let dialog: HTMLDialogElement | null = null, shown: { key: string; render: () => void } | null = null;
const rerender = (key: string) => { if (shown?.key === key && dialog?.open) shown.render(); };

function open(job: Job, { tracker, onChange, reason: preset = null }: ReportContext) {
  if (!dialog) { dialog = h('dialog', { class: 'settings report', 'aria-label': 'Report a listing' }); mountDialog(dialog); }
  const key = jobKey(job);
  // A list without links (Matches, Opportunities) still drafts with the official link (#152).
  if (!safeUrl(job.url) && tracked(job)) resolveLink(job.id).then((u) => { if (u) { job = { ...job, url: u }; rerender(key); } });
  const inflight = sending.get(key);
  const F: ReportForm = forms.get(key) ?? { reason: inflight?.reason ?? tracker.get(job)?.reported?.reason ?? preset ?? 'hybrid', note: inflight?.note ?? '', fail: null, error: null, drafted: false, includeLink: false };
  forms.set(key, F);
  const done = () => { onChange?.(); };
  let repo = DEFAULT_REPO;
  serverRepo().then((r) => { repo = r; rerender(key); });

  async function send() {
    if (F.reason === 'other' && !F.note.trim()) { F.error = 'Say what is wrong in the note.'; return render(); }
    F.error = null; F.fail = null; F.drafted = false;
    const p = submitReport(job, F, { tracker });
    render();
    settle(p);
  }
  async function settle(p: Promise<ReportResult>) {
    const res = await p;
    if (res.ok) forms.delete(key);
    else { F.fail = { status: res.status, error: res.data?.error }; F.reason = res.reason; F.note = res.note; }
    done();
    rerender(key);
  }
  if (inflight) settle(inflight.promise);

  const close = () => dialog!.close();
  const btn = (label: string, onclick: () => void, on = false, title: string | null = null) => h('button', { class: 'sg' + (on ? ' on' : ''), type: 'button', title, onclick }, label);
  const hideHere = () => btn('Just hide it here', () => { tracker.setHidden(job, true); done(); close(); }, false, 'Hide the role in this browser without reporting it');

  // When the server could not file it: the draft you can send yourself, shown in full first.
  function draftBlock() {
    const d = issueDraft(job, F.reason, F.note.trim(), { includeLink: !privateRole(job) || F.includeLink });
    if (F.drafted) {
      return h('div', { class: 'rmsg' }, h('p', null, 'Did you submit the issue on GitHub?'),
        h('div', { class: 'row' },
          btn('Yes, I submitted it', () => { tracker.setReported(job, { reason: F.reason, at: new Date().toISOString(), issue: null, manual: true }); forms.delete(key); done(); render(); }, true),
          btn('Not yet', () => { F.drafted = false; render(); }), hideHere()));
    }
    return h('div', { class: 'rdraft' },
      h('p', { class: 'mut hint' }, 'You can send it from your own GitHub account instead. It goes to ', h('strong', null, `github.com/${repo}`), ' and is public. It will say:'),
      h('pre', { class: 'rpre' }, `${d.title}\n\n${d.body}\n\nLabels: ${d.labels.join(', ')}`),
      privateRole(job) && safeUrl(job.url) ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: F.includeLink, onchange: (e: Event & { target: HTMLInputElement }) => { F.includeLink = e.target.checked; render(); } }), ' Include the posting link (it came from your own search)') : null,
      h('div', { class: 'row' },
        h('a', { class: 'sg on', href: issueLink(job, F.reason, F.note.trim(), { repo, includeLink: !privateRole(job) || F.includeLink }), target: '_blank', rel: 'noopener noreferrer',
          onclick: () => { F.drafted = true; setTimeout(() => rerender(key), 0); } }, 'Open the draft on GitHub ↗'),
        hideHere()));
  }

  function render() {
    if (shown?.key !== key) return;
    const r = tracker.get(job), rep = r?.reported;
    const busy = sending.has(key);
    const head = h('div', { class: 'shead' }, h('h2', null, rep ? 'Reported' : 'Report this listing'), h('button', { class: 'jb', type: 'button', onclick: close }, 'Close'));
    const what = h('p', { class: 'rjob' }, h('strong', null, job.title ?? 'Untitled role'), job.companyName ? h('span', { class: 'mut' }, ` · ${job.companyName}`) : null);
    const again = btn('Show it again', () => { tracker.setHidden(job, false); done(); close(); }, false, 'Show the role again in this browser. A GitHub issue stays as it is.');
    if (rep) {
      dialog!.replaceChildren(head, h('div', { class: 'rbody' }, what,
        h('p', null, `Reported as “${LABEL[rep.reason] ?? rep.reason}”. `, safeUrl(rep.issue) ? h('a', { href: safeUrl(rep.issue), target: '_blank', rel: 'noopener noreferrer' }, `Issue #${rep.number} ↗`)
          : rep.manual ? 'You said you sent it through GitHub in your own name.' : 'A pre-filled GitHub issue was opened for it; it may not have been sent.'),
        h('p', { class: 'mut hint' }, 'It is hidden from your roles lists in this browser. Everyone else stops seeing it once the cause is fixed.'),
        h('div', { class: 'row' }, btn('Done', close, true), again)));
      return;
    }
    const st = F.fail?.status;
    const why = !F.fail ? null : st === 401 || st === 403 ? 'Issues are filed automatically only for the signed-in owner.'
      : st === 503 ? `This server could not file it (${F.fail.error ?? 'no GitHub token'}).`
        : st === 429 ? F.fail.error ?? 'Too many reports this hour.'
          : st === 400 || st === 404 ? F.fail.error ?? 'The server refused the report.' : 'The server could not be reached.';
    dialog!.replaceChildren(head, h('form', { class: 'rbody', onsubmit: (e: SubmitEvent) => { e.preventDefault(); if (!sending.has(key)) send(); } },
      what,
      r?.hiddenAt ? h('p', { class: 'mut hint' }, 'Hidden in this browser. ', h('button', { class: 'lk', type: 'button', onclick: () => { tracker.setHidden(job, false); done(); render(); } }, 'Show it again')) : null,
      // Disabled while sending, so what is sent is what you see.
      h('fieldset', { class: 'rwhy', disabled: busy }, h('legend', { class: 'h' }, 'What is wrong with it?'),
        REASONS.map(([k, label, hint]) => h('label', { class: 'ropt' + (F.reason === k ? ' on' : '') },
          h('input', { type: 'radio', name: 'report-reason', value: k, checked: F.reason === k, onchange: () => { F.reason = k; F.error = null; F.drafted = false; render(); dialog!.querySelector<HTMLInputElement>('input:checked')?.focus(); } }),
          h('span', null, h('span', { class: 'rl' }, label), h('span', { class: 'mut rh' }, hint))))),
      h('label', { class: 'fld' }, h('span', { class: 'lbl h' }, F.reason === 'other' ? 'Note' : 'Note (optional)'),
        h('textarea', { class: 'inp rnote', rows: '2', maxlength: '500', disabled: busy, placeholder: 'e.g. “3 days a week in the Austin office”', value: F.note, oninput: (e: Event & { target: HTMLTextAreaElement }) => { F.note = e.target.value; F.drafted = false; } })),
      F.error ? h('p', { class: 'rmsg bad', role: 'alert' }, F.error) : null,
      why ? h('p', { class: 'rmsg bad', role: 'alert' }, why) : null,
      F.fail && ![400, 404, 429].includes(st!) ? draftBlock() : null,
      h('div', { class: 'row' },
        h('button', { class: 'sg on', type: 'submit', disabled: busy }, busy ? 'Sending…' : F.fail ? 'Try again' : 'Send report'),
        btn('Cancel', close),
        h('span', { class: 'mut hint' }, `Opens an issue on github.com/${repo}, tagged from-app.`))));
  }

  shown = { key, render };
  render();
  if (!dialog.open) dialog.showModal();
}

/** The Report button of a job row. Shows as pressed once you have reported the role. */
/** The report dialog on its own, for layouts with their own buttons (the phone, #149). */
export const openReport = (job: Job, ctx: ReportContext) => open(job, ctx);

// Reporting is for signed-in users only (#199): services.ts says when that changes.
let signedIn = false;
export function setReportsAllowed(on: unknown) { signedIn = !!on; }
export const reportsAllowed = () => signedIn;

export function reportButton(job: Job, ctx: ReportContext) {
  if (!signedIn) return null;
  const rep = ctx.tracker.get(job)?.reported;
  return h('button', { class: 'jb rep', type: 'button', 'aria-pressed': String(!!rep),
    title: rep ? `You reported this as “${LABEL[rep.reason] ?? rep.reason}”. Click for the issue.` : 'Should this role not be here? Report it (hybrid, office, dead link…) and an issue is opened for it.',
    onclick: () => open(job, ctx) }, rep ? '⚑ Reported' : '⚑ Report');
}
