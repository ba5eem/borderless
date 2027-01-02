// Employers you want to see less of (#296), kept in this browser only, in the tracker's record:
//   T.away[companyId]   = { at }           hidden: out of every list until you show it again
//   T.limits[companyId] = { max, days }    how often it lets one person apply, as you enter it
//
// Signed in, Hide first asks why (#504): "I don't want to see it" only hides; when something is wrong with the
// employer's listing it also files a GitHub issue, with what you write, the way "+ New issue" does.
//
// Hiding here is yours alone. Taking an employer out for everyone is the owner's edit (admin.ts).

import { h, fmtDay, mountDialog, safeUrl } from './dom.ts';
import { localDay, newId } from './browser-safe.ts';
import { sendIssue } from './issue-send.ts';
import { toast } from './toast.ts';
import { reportsAllowed } from './report-button.ts';
import type { Tracker } from './tracker.ts';
import type { ApplyLimit, Day, JobRecord } from './types.ts';

/** Where you stand with an employer's limit. */
export interface LimitState extends ApplyLimit {
  used: number;
  undated: number;
  full: boolean;
  next: Day | null;
}
type Named = { id: string; name: string };

const DAY = 86_400_000;
const whole = (v: unknown, max: number) => { const n = Math.floor(Number(v)); return n >= 1 && n <= max ? n : null; };
/** A limit as entered, or null when it is not one. */
export const cleanLimit = (max: unknown, days: unknown): ApplyLimit | null => { const m = whole(max, 99), d = whole(days, 3650); return m && d ? { max: m, days: d } : null; };

/**
 * Where you stand with a limit. apps: your applications to the employer. Applications without a
 * date cannot be counted and are said, not guessed. next: the day one falls out of the window.
 */
export function limitState(limit: ApplyLimit | null | undefined, apps: Pick<JobRecord, 'appliedAt'>[], now = Date.now()): LimitState | null {
  if (!limit) return null;
  const at = apps.map((r) => (r.appliedAt && r.appliedAt !== 'unknown' ? Date.parse(r.appliedAt) : NaN));
  const inside = at.filter((t) => t <= now && now - t < limit.days * DAY).sort((a, b) => b - a);
  const full = inside.length >= limit.max, first = inside[limit.max - 1];
  return { ...limit, used: inside.length, undated: at.filter(Number.isNaN).length, full, next: full && first !== undefined ? localDay(first + limit.days * DAY) : null };
}
/** The state in one line. */
export function limitText(s: LimitState | null | undefined): string {
  if (!s) return '';
  const undated = s.undated ? ` ${s.undated} more with no date ${s.undated === 1 ? 'is' : 'are'} not counted.` : '';
  return (s.full ? `Limit reached: ${s.used} of ${s.max} applications in ${s.days} days. You can apply again from ${fmtDay(s.next)}.` : `${s.used} of ${s.max} applications used in the last ${s.days} days.`) + undated;
}
export const limitOf = (tracker: Pick<Tracker, 'data' | 'forCompany'>, id: string) => limitState(tracker.data.limits?.[id], tracker.forCompany(id));

/** Hides an employer, with the way back in the message. */
export function hideCompany(tracker: Pick<Tracker, 'setAway'>, c: Named, after: () => void = () => {}) {
  tracker.setAway(c.id, true); after();
  toast(h('span', null, `${c.name} is hidden in this browser. `, h('button', { class: 'lk', type: 'button', onclick: () => { tracker.setAway(c.id, false); after(); } }, 'Undo')), { ms: 8000 });
}

// ---------- why you hide it (#504) ----------
/** What can be wrong with an employer here, and what the issue says about it. The first only hides. */
export const HIDE_REASONS: [key: string, label: string, hint: string][] = [
  ['mine', 'I don’t want to see it', 'Only hides it, in this browser'],
  ['not_real', 'Its jobs are not real', 'Scams, talent pools, or roles it does not hire for'],
  ['old', 'Its postings are years old', 'Listed as open, but long out of date'],
  ['broken', 'Its job board is broken', 'Links go nowhere, or the roles are not its own'],
  ['other', 'Something else is wrong', 'Say what in the note'],
];
/** The issue for an employer, as /api/issues takes it. */
export function companyIssue(c: Named, reason: string, note: string) {
  const label = HIDE_REASONS.find(([k]) => k === reason)?.[1] ?? reason, plain = (s: string) => s.replace(/`/g, "'").replace(/\s+/g, ' ').trim();
  return { kind: 'bug', tags: ['bad company'], title: `Bad company (${label.toLowerCase()}): ${plain(c.name)}`.slice(0, 120),
    body: `Hidden from the company page as **${label}**.\n\n- Company: \`${plain(c.name)}\`\n- Id: \`${plain(c.id)}\`\n\n${note.trim()}` };
}
interface HideForm { reason: string; note: string; /** Names the report to the server, so that trying again files it once. */ ref: string; again: boolean; error: string }
const hideForms = new Map<string, HideForm>(); // kept while the page is open, so a failed send loses nothing
let hideDialog: HTMLDialogElement | null = null, hideShown: string | null = null;

function askWhy(tracker: Pick<Tracker, 'setAway'>, c: Named, after: () => void) {
  const dialog = hideDialog ??= h('dialog', { class: 'settings report', 'aria-label': 'Hide a company' });
  mountDialog(dialog);
  hideShown = c.id;
  const F: HideForm = hideForms.get(c.id) ?? { reason: 'mine', note: '', ref: newId(), again: false, error: '' };
  hideForms.set(c.id, F);
  let busy = false;
  const mine = () => hideShown === c.id && dialog.open;
  const close = () => dialog.close();
  async function go() {
    if (F.reason === 'mine') { hideForms.delete(c.id); close(); hideCompany(tracker, c, after); return; }
    if (!F.note.trim()) { F.error = 'Say what is wrong: the note goes into the issue.'; draw(); dialog.querySelector('textarea')?.focus(); return; }
    busy = true; F.error = ''; draw();
    // Hidden whatever becomes of the report: that part needs nobody.
    tracker.setAway(c.id, true); after();
    try {
      const { issue } = await sendIssue({ ...companyIssue(c, F.reason, F.note), page: c.id, ref: F.ref, again: F.again });
      hideForms.delete(c.id);
      if (mine()) close();
      toast(h('span', null, `${c.name} is hidden, and reported as `, h('a', { href: safeUrl(issue.url), target: '_blank', rel: 'noopener noreferrer' }, `#${issue.number} ↗`)), { ms: 8000 });
    } catch (err) {
      F.again ||= !!(err as { lost?: boolean }).lost;
      F.error = `${c.name} is hidden here, but the issue was not filed: ${(err as Error).message}`;
      if (!mine()) toast(F.error, { ms: 8000 });
    } finally { busy = false; if (mine()) draw(); }
  }
  function draw() {
    const wrong = F.reason !== 'mine';
    dialog.replaceChildren(h('div', { class: 'shead' }, h('h2', null, `Hide ${c.name}?`), h('button', { class: 'jb', type: 'button', onclick: close }, 'Close')),
      h('form', { class: 'rbody', onsubmit: (e: SubmitEvent) => { e.preventDefault(); if (!busy) go(); } },
        h('p', { class: 'mut hint' }, 'It and its roles leave every list in this browser. You can bring it back.'),
        h('fieldset', { class: 'rwhy', disabled: busy }, h('legend', { class: 'h' }, 'Why?'),
          HIDE_REASONS.map(([k, label, hint]) => h('label', { class: 'ropt' + (F.reason === k ? ' on' : '') },
            h('input', { type: 'radio', name: 'hide-reason', value: k, checked: F.reason === k, onchange: () => { F.reason = k; F.error = ''; draw(); dialog.querySelector<HTMLInputElement>('input:checked')?.focus(); } }),
            h('span', null, h('span', { class: 'rl' }, label), h('span', { class: 'mut rh' }, hint))))),
        wrong ? h('label', { class: 'fld' }, h('span', { class: 'lbl h' }, 'What is wrong?'),
          h('textarea', { class: 'inp rnote', rows: '3', maxlength: '1000', disabled: busy, placeholder: 'e.g. “Every posting is from 2021 and the links are dead”', value: F.note, oninput: (e: Event & { target: HTMLTextAreaElement }) => { F.note = e.target.value; if (F.error) { F.error = ''; dialog.querySelector('.rmsg')?.remove(); } } })) : null,
        F.error ? h('p', { class: 'rmsg bad', role: 'alert' }, F.error) : null,
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit', disabled: busy }, busy ? 'Filing…' : wrong ? 'Hide and report' : 'Hide'),
          h('button', { class: 'sg', type: 'button', onclick: close }, 'Cancel'),
          wrong ? h('span', { class: 'mut hint' }, 'Opens a public GitHub issue with your note.') : null)));
  }
  draw();
  if (!dialog.open) dialog.showModal();
}

/** The button and the limit for a company's own page. c: { id, name }; button: the class its neighbours use. */
export function companyChoices(c: Named, tracker: Tracker, { redraw, cls = 'jb' }: { redraw: () => void; cls?: string }) {
  const away = !!tracker.data.away?.[c.id], limit = tracker.data.limits?.[c.id], s = limitOf(tracker, c.id);
  const show = () => { tracker.setAway(c.id, false); redraw(); };
  const button = away ? h('button', { class: cls, type: 'button', onclick: show }, 'Show again')
    : h('button', { class: cls, type: 'button', title: 'Leave this employer and its roles out of every list, in this browser only. You can bring it back.', onclick: () => (reportsAllowed() ? askWhy : hideCompany)(tracker, c, redraw) }, 'Hide');
  const max = h('input', { class: 'inp', type: 'number', min: '1', max: '99', value: limit?.max ?? 3, 'aria-label': 'Applications allowed' });
  const days = h('input', { class: 'inp', type: 'number', min: '1', max: '3650', value: limit?.days ?? 60, 'aria-label': 'In how many days' });
  const set = (l: ApplyLimit | null) => { tracker.setLimit(c.id, l); redraw(); };
  const note = [
    away ? h('p', { class: 'away-note', role: 'status' }, `You hid ${c.name}. It is left out of every list in this browser. `, h('button', { class: 'lk', type: 'button', onclick: show }, 'Show it again')) : null,
    h('details', { class: 'co-limit' + (s?.full ? ' full' : '') }, h('summary', null, s ? limitText(s) : 'Limits how often you can apply?'),
      h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); const l = cleanLimit(max.value, days.value); if (l) set(l); } },
        'At most ', max, ' applications in ', days, ' days ', h('button', { class: 'sg sm', type: 'submit' }, 'Save'),
        limit ? h('button', { class: 'lk', type: 'button', onclick: () => set(null) }, 'Remove') : null)),
  ];
  return { button, note };
}

// A redraw of the page leaves the list as you had it. Noted at the click too: `toggle` comes later, and a redraw may come first.
let listOpen = false;
/** The employers you hid, with the way back; null when there are none. */
export function hiddenList(tracker: Tracker, nameOf: (id: string) => string, redraw: () => void) {
  const ids = Object.keys(tracker.data.away ?? {});
  if (!ids.length) return null;
  return h('details', { class: 'away-list', open: listOpen, ontoggle: (e: Event & { target: HTMLDetailsElement }) => { if (e.target.isConnected) listOpen = e.target.open; } }, h('summary', { onclick: (e: MouseEvent & { currentTarget: HTMLElement }) => { listOpen = !(e.currentTarget.parentElement as HTMLDetailsElement).open; } }, `${ids.length} employer${ids.length === 1 ? '' : 's'} you hid`),
    h('ul', null, ids.map((id): [string, string] => [id, nameOf(id)]).sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => h('li', null, name, ' ', h('button', { class: 'lk', type: 'button', 'aria-label': `Show ${name} again`, onclick: () => { tracker.setAway(id, false); redraw(); } }, 'Show again')))));
}
