// The side panel in the Career and Applications areas (#403, #434): what to do next, from your own applications, where
// Discover shows the company you picked. Facts only: each line is counted from what this browser keeps.

import { dayPlus, followUpDue } from './app-lists.ts';
import { fmtDay, h } from './dom.ts';
import { applications } from './stats.ts';
import { eventsOf, localDay, outcomeText } from './tracker.ts';
import type { Wanted } from './career-stats.ts';
import type { Kid } from './dom.ts';
import type { Day, JobRecord, TrackerData } from './types.ts';

/** Days without an answer before an application is named here. */
export const QUIET_DAYS = 14;
const SHOWN = 5;

export interface NextSteps { sent: number; due: JobRecord[]; quiet: { r: JobRecord; days: number }[]; latest: JobRecord[]; noResume: number; missing: Wanted[] }
/** What the panel shows. Pure. */
export function nextSteps(T: Partial<TrackerData>, wanted: Wanted[], today: Day = localDay()): NextSteps {
  const apps = applications(T), when = (r: JobRecord) => (r.appliedAt && r.appliedAt !== 'unknown' ? localDay(r.appliedAt) : null);
  const days = (d: Day) => Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86400000);
  const due = Object.values(T.jobs ?? {}).filter((r) => followUpDue(r, today)).sort((a, b) => (a.followUp?.due ?? '').localeCompare(b.followUp?.due ?? ''));
  // One with a follow-up set is already looked after.
  const planned = new Set(Object.values(T.jobs ?? {}).filter((r) => r.followUp).map((r) => r.key));
  const quiet = apps.flatMap((a) => { const on = when(a.r); return a.m.waiting && on && !a.keys.some((k) => planned.has(k)) ? [{ r: a.r, days: days(on) }] : []; }).filter((x) => x.days >= QUIET_DAYS).sort((a, b) => a.days - b.days);
  return {
    sent: apps.length, due, quiet,
    latest: apps.map((a) => a.r).filter(when).sort((a, b) => String(b.appliedAt).localeCompare(String(a.appliedAt))).slice(0, SHOWN),
    noResume: apps.filter((a) => !a.keys.some((k) => T.jobs?.[k]?.docs?.resume)).length,
    missing: wanted.filter((w) => !w.have && w.said === null).slice(0, SHOWN),
  };
}

export interface CareerAsideContext {
  /** Beside the Career page, else beside Applications, which needs no way to itself nor to the parts of the other page. */
  onCareer: boolean;
  companyName(id: string): string;
  /** Opens the Applications area on one of its tabs. */
  openApps(tab: 'due' | 'submitted'): void;
  openRoles(): void;
  remind(key: string, day: Day): void;
  answer(skill: string, have: boolean): void;
  goTo(id: string): void;
}
export function careerAside(x: NextSteps, read: number, ctx: CareerAsideContext): HTMLElement[] {
  const name = (r: JobRecord) => r.title ?? 'A role', co = (r: JobRecord) => r.companyName ?? (r.company ? ctx.companyName(r.company) : '');
  const item = (r: JobRecord, note: Kid, ...act: Kid[]) => h('li', null, h('div', null, h('strong', null, name(r)), co(r) ? h('span', { class: 'mut' }, ` · ${co(r)}`) : null), h('div', { class: 'mut' }, note), ...act);
  const sec = (title: string, ...kids: Kid[]) => h('section', null, h('h3', { class: 'h' }, title), ...kids);
  const all = (n: number, tab: 'due' | 'submitted') => h('button', { class: 'lk', type: 'button', onclick: () => ctx.openApps(tab) }, `${n > SHOWN ? `See all ${n}` : ctx.onCareer ? 'Open' : 'Show in the list'}${ctx.onCareer ? ' in Applications' : ''}`);
  const out: HTMLElement[] = [h('div', { class: 'hdr' }, h('h2', null, 'What to do next'), h('p', { class: 'mut note' }, 'From your own applications and answers, in this browser.'))];
  if (!x.sent && !x.due.length) out.push(sec('Start here', h('p', null, 'No applications yet. Mark a role as applied, or add one you sent elsewhere, and this panel shows who to write to and what employers ask you for.'),
    h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: () => ctx.openRoles() }, 'Find open roles'), ctx.onCareer ? h('button', { class: 'sg', type: 'button', onclick: () => ctx.openApps('submitted') }, 'Open Applications') : null)));
  if (x.due.length) out.push(sec(`Follow-ups due (${x.due.length})`, h('ul', { class: 'ca-list' }, x.due.slice(0, SHOWN).map((r) => item(r, r.followUp ? `Due ${fmtDay(r.followUp.due)}` : null))), all(x.due.length, 'due')));
  if (x.quiet.length) out.push(sec(`No answer for ${QUIET_DAYS} days or more (${x.quiet.length})`,
    h('ul', { class: 'ca-list' }, x.quiet.slice(0, SHOWN).map(({ r, days }) => item(r, `Sent ${days} days ago`, h('button', { class: 'lk', type: 'button', 'aria-label': `Remind me tomorrow to follow up on ${name(r)}`, onclick: () => ctx.remind(r.key, dayPlus(1)) }, 'Remind me tomorrow to follow up')))), all(x.quiet.length, 'submitted')));
  if (x.missing.length) out.push(sec('Asked for, and not in your résumés', h('p', { class: 'mut note' }, `Counted in the ${read} posting${read === 1 ? '' : 's'} of yours that could be read. Have you used these?`),
    h('ul', { class: 'ca-list' }, x.missing.map((w) => h('li', null, h('div', null, h('strong', null, w.label), h('span', { class: 'mut' }, ` · ${w.n} of ${read}`)),
      h('div', null, h('button', { class: 'lk', type: 'button', 'aria-label': `I have used ${w.label}`, onclick: () => ctx.answer(w.label, true) }, 'I have'), ' · ', h('button', { class: 'lk', type: 'button', 'aria-label': `I have not used ${w.label} yet`, onclick: () => ctx.answer(w.label, false) }, 'Not yet')))))));
  if (x.latest.length) out.push(sec('Latest applications', h('ul', { class: 'ca-list' }, x.latest.map((r) => item(r, `${r.appliedAt ? fmtDay(localDay(r.appliedAt)) : 'Day not known'} · ${outcomeText(eventsOf(r)) || 'Waiting'}`))), all(x.sent, 'submitted')));
  if (x.noResume) out.push(sec('Which résumé did you send?', h('p', null, `${x.noResume} of your ${x.sent} application${x.sent === 1 ? '' : 's'} ${x.noResume === 1 ? 'does' : 'do'} not say. Pick it on the application, and Borderless can show which lines bring answers.`), all(0, 'submitted')));
  if (ctx.onCareer) out.push(sec('On this page', h('ul', { class: 'ca-list' }, ([['cp-disc', 'How your words come across'], ['cp-skills', 'Your skills'], ['cp-insights', 'How you work'], ['cp-search', 'Your search so far']] as const).map(([id, t]) => h('li', null, h('button', { class: 'lk', type: 'button', onclick: () => ctx.goTo(id) }, t))))));
  return out;
}
