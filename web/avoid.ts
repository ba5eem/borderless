// Employers you want to see less of (#296), kept in this browser only, in the tracker's record:
//   T.away[companyId]   = { at }           hidden: out of every list until you show it again
//   T.limits[companyId] = { max, days }    how often it lets one person apply, as you enter it
//
// Hiding here is yours alone. Taking an employer out for everyone is the owner's edit (admin.ts).

import { h, fmtDay } from './dom.ts';
import { toast } from './issue.ts';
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
const dayOf = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);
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
  const full = inside.length >= limit.max;
  return { ...limit, used: inside.length, undated: at.filter(Number.isNaN).length, full, next: full ? dayOf(inside[limit.max - 1] + limit.days * DAY) : null };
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

/** The button and the limit for a company's own page. c: { id, name }; button: the class its neighbours use. */
export function companyChoices(c: Named, tracker: Tracker, { redraw, cls = 'jb' }: { redraw: () => void; cls?: string }) {
  const away = !!tracker.data.away?.[c.id], limit = tracker.data.limits?.[c.id], s = limitOf(tracker, c.id);
  const show = () => { tracker.setAway(c.id, false); redraw(); };
  const button = away ? h('button', { class: cls, type: 'button', onclick: show }, 'Show again')
    : h('button', { class: cls, type: 'button', title: 'Leave this employer and its roles out of every list, in this browser only. You can bring it back.', onclick: () => hideCompany(tracker, c, redraw) }, 'Hide');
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
