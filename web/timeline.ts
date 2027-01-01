// Your applications over time (#267): a line for each, from the day you applied to the last thing
// that happened (a rejection, an invite, an offer) or to today while you wait. From the dated
// events in the tracker; an application with no date is counted, not drawn.

import { h, fmtDay } from './dom.ts';
import { eventsOf, currentOutcome, eventLabel, outcomeText, OUTCOME_LABEL } from './tracker.ts';
import type { JobEventType, JobRecord, RejectWhy } from './types.ts';

/** Something that happened, at a time in ms; x places it on the line, 0 to 1. */
export interface TimelineMark { type: JobEventType; at: number; x: number; /** The reason that came with a no. */ why?: RejectWhy }
export interface TimelineRow { r: JobRecord; start: number; end: number; open: boolean; days: number; marks: TimelineMark[]; x0: number; x1: number }
export interface Timeline { from: number; to: number; rows: TimelineRow[]; undated: number; ticks: { x: number; label: string }[] }
export interface TimelineOptions { nameOf: (r: JobRecord) => string; coOf: (r: JobRecord) => string | null | undefined; now?: number; animate?: boolean; lim?: number }

const DAY = 86400000;
/** What each mark is: its shape and its word, never colour alone. */
export const MARKS: Record<JobEventType, [shape: string, word: string]> = {
  submitted: ['●', 'Applied'], follow_up: ['│', 'Followed up'], interview: ['◆', OUTCOME_LABEL.interview], offer: ['★', OUTCOME_LABEL.offer], rejected: ['✕', OUTCOME_LABEL.rejected], no_reply: ['○', OUTCOME_LABEL.no_reply], withdrawn: ['◌', OUTCOME_LABEL.withdrawn],
};
const WORDS = Object.fromEntries(Object.entries(MARKS).map(([k, [, word]]) => [k, word]));
/** The legend: ✕ stands for every kind of no, whatever the reason, so it does not say one of them (#426). */
const legend = (k: string, word: string) => (k === 'rejected' ? 'Turned down' : word);
const ENDS = new Set<string>(['rejected', 'offer', 'no_reply', 'withdrawn']);

/**
 * records → { from, to, rows: [{ r, start, end, open, days, marks: [{ type, at, x }], x0, x1 }], ticks: [{ x, label }], undated }
 * x is 0 to 1 across the whole window. Newest application first.
 */
export function timelineModel(records: JobRecord[], now = Date.now()): Timeline {
  const apps = records.filter((r) => r.appliedAt);
  const rows: TimelineRow[] = [];
  let undated = 0;
  for (const r of apps) {
    const ev = eventsOf(r).map((e) => ({ type: e.type, at: Date.parse(e.at ?? ''), ...(e.why ? { why: e.why } : {}) })).filter((e) => Number.isFinite(e.at) && MARKS[e.type]);
    const start = ev.find((e) => e.type === 'submitted')?.at;
    if (start === undefined) { undated++; continue; }
    const marks = ev.filter((e) => e.at >= start - DAY).sort((a, b) => a.at - b.at);
    const cur = currentOutcome(eventsOf(r)), open = !ENDS.has(cur);
    const end = open ? Math.max(now, start) : Math.max(start, ...marks.map((m) => m.at));
    rows.push({ r, start, end, open, days: Math.round((end - start) / DAY), marks } as TimelineRow); // x, x0 and x1 come below, once the window is known
  }
  rows.sort((a, b) => b.start - a.start);
  if (!rows.length) return { rows, ticks: [], undated, from: now, to: now };
  const to = Math.max(now, ...rows.map((x) => x.end)), first = Math.min(...rows.map((x) => x.start));
  const from = Math.min(first, to - 14 * DAY), span = to - from;
  const x = (t: number) => (t - from) / span;
  for (const q of rows) { q.x0 = x(q.start); q.x1 = x(q.end); for (const m of q.marks) m.x = Math.max(q.x0, x(m.at)); }
  // A tick at each month's start, thinned to six at most.
  const ticks: Timeline['ticks'] = [], d = new Date(from);
  d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() + 1);
  for (; d.getTime() < to; d.setMonth(d.getMonth() + 1)) ticks.push({ x: x(d.getTime()), label: d.toLocaleString('en-US', { month: 'short' }) + (d.getMonth() === 0 ? ` ${d.getFullYear()}` : '') });
  const every = Math.ceil(ticks.length / 6);
  return { from, to, rows, undated, ticks: ticks.filter((t, i) => i % every === 0 && t.x < 0.8) };
}

const iso = (t: number) => new Date(t).toISOString();
/** The view. nameOf(r), coOf(r) give the words; lim caps the rows drawn. */
export function timelineView(records: JobRecord[], { nameOf, coOf, now = Date.now(), animate = true, lim = 100 }: TimelineOptions) {
  const M = timelineModel(records, now);
  if (!M.rows.length) return h('p', { class: 'mut apps-empty' }, M.undated ? `${M.undated} application${M.undated === 1 ? ' has' : 's have'} no date, so there is nothing to draw yet.` : 'No applications yet. Each one you mark applied gets a line here, from the day you applied to what came back.');
  const waiting = M.rows.filter((x) => x.open).length;
  return h('div', { class: 'tl' + (animate ? ' grow' : '') },
    h('p', { class: 'mut' }, `${M.rows.length} application${M.rows.length === 1 ? '' : 's'}, ${waiting} still open. A solid line has ended; a dashed one is still waiting.`),
    h('div', { class: 'tlk', 'aria-hidden': 'true' }, Object.entries(MARKS).map(([k, [g, t]]) => h('span', null, h('i', { class: 'tm-' + k }, g), ' ', legend(k, t)))),
    h('div', { class: 'tlaxis', 'aria-hidden': 'true' }, h('span'), h('div', null, M.ticks.map((t) => h('span', { style: { left: `${t.x * 100}%` } }, t.label)), h('span', { class: 'now' }, 'today'))),
    h('ol', { class: 'tlrows' }, M.rows.slice(0, lim).map((q, i) => {
      const words = q.marks.map((m) => `${eventLabel(m, WORDS)} ${fmtDay(iso(m.at))}`).join(', ') + (q.open ? `, ${q.days} day${q.days === 1 ? '' : 's'} so far` : `, ${q.days} day${q.days === 1 ? '' : 's'} in all`);
      const came = outcomeText(eventsOf(q.r));
      return h('li', { title: words },
        h('div', { class: 'tln' }, h('strong', null, coOf(q.r) || nameOf(q.r)), h('span', { class: 'mut' }, coOf(q.r) ? nameOf(q.r) : ''), came ? h('span', { class: 'tlo tm-' + currentOutcome(eventsOf(q.r)) }, came) : null),
        h('div', { class: 'tlt' }, h('span', { class: 'vh' }, words),
          h('i', { class: 'ln' + (q.open ? ' open' : ''), 'aria-hidden': 'true', style: { left: `${q.x0 * 100}%`, width: `max(2px, ${(q.x1 - q.x0) * 100}%)`, animationDelay: `${Math.min(i, 12) * 50}ms` } }),
          q.marks.map((m) => h('i', { class: 'mk tm-' + m.type, 'aria-hidden': 'true', style: { left: `${m.x * 100}%` } }, MARKS[m.type][0]))));
    })),
    M.rows.length > lim ? h('p', { class: 'mut' }, `The latest ${lim} of ${M.rows.length}.`) : null,
    M.undated ? h('p', { class: 'mut' }, `${M.undated} more ha${M.undated === 1 ? 's' : 've'} no date and ${M.undated === 1 ? 'is' : 'are'} not drawn.`) : null);
}
