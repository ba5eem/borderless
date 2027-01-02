// A section of a company's panel as one line: its name and the one thing worth knowing, with the
// rest behind it (#436, #437, #438). Used by the desktop panel and the phone's company page.

import { h } from './dom.ts';
import type { Kid } from './dom.ts';
import type { Company, CompanyDetail } from './types.ts';

// Open or folded, by section, for every company until the page is left. Noted at the click too:
// `toggle` comes later, and a redraw may come first.
const opened = new Set<string>();
const note = (id: string, open: boolean) => { opened[open ? 'add' : 'delete'](id); };

/** Folds a finished section: its heading and `key` stay in sight, everything else opens with a click. */
export function foldSection(sec: HTMLElement, key: Kid, { open = false } = {}): HTMLElement {
  const head = sec.firstElementChild, title = head?.matches('h2') ? head : head?.querySelector('h2');
  if (!head || !title) return sec; // without a heading there is nothing to fold it behind
  const id = title.textContent; // two sections of the phone's page are both called evidence in data-sec
  const tag = head === title ? null : head.querySelector('.tag');
  const details = h('details', { class: 'fold', open: open || opened.has(id), ontoggle: (e: Event & { currentTarget: HTMLDetailsElement }) => { if (e.currentTarget.isConnected) note(id, e.currentTarget.open); } },
    h('summary', { onclick: (e: MouseEvent & { currentTarget: HTMLElement }) => note(id, !(e.currentTarget.parentElement as HTMLDetailsElement).open) },
      title, h('span', { class: 'fold-key' }, key), tag));
  if (head !== title && !head.childElementCount) head.remove();
  details.append(h('div', { class: 'fold-body' }, [...sec.childNodes].filter((n) => n !== title)));
  sec.replaceChildren(details);
  return sec;
}

// ---------- the one line of each section. Pure: nothing known is said as not known. ----------
const count = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** "54 open roles", or "5 of 54 open roles" when some are not listed. Remote ones: the others count nowhere (#511). */
export const rolesTitle = (shown: number | null, all: number | null | undefined) => {
  if (all === null || all === undefined) return 'Open roles · number not known';
  return shown === null || shown === all ? count(all, 'open role') : `${shown.toLocaleString('en-US')} of ${count(all, 'open role')}`;
};
export const activityKey = (c: Pick<Company, 'new30' | 'closed30'>) => `${c.new30 ?? '?'} new and ${c.closed30 ?? '?'} closed in 30 days`;
export function profileKey(c: Pick<Company, 'size' | 'tech' | 'overlap'>, remote: string | undefined, hasStack: boolean): string {
  return [c.size && `${c.size} people`, remote, hasStack && c.tech.length ? `${c.overlap.length} of your skills in its stack` : null].filter(Boolean).join(' · ') || 'Nothing collected yet';
}
export function signalsKey(c: Pick<Company, 'tracked'>, months: { observed: number; active: number } | null): string {
  if (c.tracked !== 'board') return 'No job board, so no history';
  return months?.observed ? `Opened roles in ${months.active} of ${count(months.observed, 'month')} read` : 'How steadily it hires';
}
export function newsKey(d: Pick<CompanyDetail, 'news'> | null | undefined, wait: string): string {
  return d ? d.news?.[0]?.title ?? 'Nothing found' : wait;
}
