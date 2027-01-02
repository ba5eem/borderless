// How many applications went out today, this week and this month, beside the goals you set (#339),
// with a word of support for where you are. At the top of Applications. Goals live with Focus (focus.ts),
// which has the daily one; each is your choice, and with quiet mode on there are only the numbers.
// Counted from the applications you confirmed, in this browser only.

import { h } from './dom.ts';
import { localDay, sameRoles } from './tracker.ts';
import type { Kid } from './dom.ts';
import type { Day, TrackerData } from './types.ts';

/** Applications to aim for in each; 0 for no goal. */
export interface Goals { day: number; week: number; month: number }
export type Span = keyof Goals;
export const SPANS: [Span, string, string][] = [['day', 'Today', 'today'], ['week', 'This week', 'this week'], ['month', 'This month', 'this month']];
export const MAX_GOAL: Goals = { day: 100, week: 300, month: 1000 };

const plus = (d: Day, n: number): Day => { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
/** The Monday of a day's week. */
const monday = (d: Day) => plus(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));

export interface Counts {
  day: number; week: number; month: number; total: number;
  /** Each day of this week, Monday first; null for the days to come. */
  week7: (number | null)[];
  /** Weeks in a row with an application, this one included once it has one. */
  weeks: number;
  /** By the same day of the month before. */
  lastMonth: number;
  /** Days left, today included. */
  left: { week: number; month: number };
}
/** The numbers. The same role tracked twice is one application, and one with no known day is only in the total. Pure. */
export function countsOf(jobs: TrackerData['jobs'] | undefined, today: Day = localDay()): Counts {
  const sent = sameRoles(Object.values(jobs ?? {}).filter((r) => r.appliedAt)).map(([r]) => (!r?.appliedAt || r.appliedAt === 'unknown' ? null : localDay(r.appliedAt)));
  const by = new Map<Day, number>();
  for (const d of sent) if (d && d <= today) by.set(d, (by.get(d) ?? 0) + 1);
  const from = (a: Day, b: Day) => [...by].reduce((n, [d, x]) => n + (d >= a && d <= b ? x : 0), 0);
  const mon = monday(today), first = `${today.slice(0, 8)}01`, before = `${plus(first, -1).slice(0, 8)}01`;
  const length = (m: Day) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  let weeks = 0;
  for (let w = from(mon, today) ? mon : plus(mon, -7); from(w, plus(w, 6)); w = plus(w, -7)) weeks++;
  return { day: by.get(today) ?? 0, week: from(mon, today), month: from(first, today), total: sent.length,
    week7: Array.from({ length: 7 }, (_, i) => { const d = plus(mon, i); return d > today ? null : by.get(d) ?? 0; }), weeks,
    lastMonth: from(before, `${before.slice(0, 8)}${String(Math.min(+today.slice(8), length(before))).padStart(2, '0')}`),
    left: { week: 7 - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7), month: length(first) - +today.slice(8) + 1 } };
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const n = (x: number) => WORDS[x] ?? String(x), Cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
const apps = (x: number) => `${n(x)} application${x === 1 ? '' : 's'}`;
/** One or two sentences for where you are: what is done first, then what is left. Never a reproach. Pure. */
export function cheer(c: Counts, g: Goals): { head: string; text: string; done: Span | null } {
  const hit = (s: Span) => g[s] > 0 && c[s] >= g[s], to = (s: Span) => g[s] - c[s];
  const mark = [500, 250, 200, 150, 100, 75, 50, 25, 10].find((m) => c.day > 0 && c.total >= m && c.total - c.day < m);
  const big = mark ? ` That also makes ${mark} in all.` : '';
  if (hit('month') && c.day) return { done: 'month', head: 'Congratulations: you reached your goal for the month.', text: `${Cap(apps(c.month))} this month.${big} Whatever comes back, you did the part that is yours to do.` };
  if (hit('week') && c.day) return { done: 'week', head: 'Congratulations: this week’s goal is done.', text: `${Cap(apps(c.week))} since Monday.${big} ${g.month && to('month') > 0 ? `${Cap(n(to('month')))} more for the month, and no need to do them today.` : 'Take the rest of the week at your own pace.'}` };
  if (hit('day')) return { done: 'day', head: 'Congratulations: today’s goal is done.', text: `${c.day > g.day ? `${Cap(n(c.day))} sent, ${n(c.day - g.day)} more than you planned.` : `${Cap(apps(c.day))} sent.`}${big} ${g.week && to('week') > 0 ? `${Cap(n(to('week')))} more this week, and tomorrow is soon enough.` : 'Close the laptop and do something good for yourself.'}` };
  if (g.day && c.day) return { done: null, head: `You’ve made it this far: ${n(c.day)} today.`, text: `${Cap(n(to('day')))} more and today’s goal is done.${big}` };
  if (hit('month')) return { done: 'month', head: 'Your goal for the month is done.', text: 'Anything you send now is extra. Following up counts too.' };
  if (hit('week')) return { done: 'week', head: 'Your goal for this week is done.', text: 'Rest, prepare for an interview, or follow up on one you sent.' };
  for (const s of ['week', 'month'] as const) {
    if (!g[s]) continue;
    const left = to(s), days = c.left[s], per = Math.ceil(left / days), name = s === 'week' ? 'this week' : 'this month';
    if (c[s]) return { done: null, head: `You’ve made it this far: ${n(c[s])} ${name}.`, text: `${Cap(n(left))} more to your goal${days > 1 ? `: about ${n(per)} a day` : ', and today is the last day of it'}.${big}` };
    return { done: null, head: s === 'week' ? 'A new week.' : 'A new month.', text: `About ${n(per)} a day gets you to ${g[s]}. The first one is the hardest.` };
  }
  if (g.day) return { done: null, head: 'Today is still open.', text: `${Cap(apps(g.day))} to go. Start with the role you like most.` };
  if (c.day) return { done: null, head: `${Cap(apps(c.day))} sent today.`, text: `That is real progress.${big} Set a goal if you would like something to aim for.` };
  return { done: null, head: c.total ? 'One good application is a good day.' : 'Your first application starts the count.', text: 'Set a goal if you would like something to aim for.' };
}

const pct = (a: number, b: number) => (b ? Math.round(a / b * 100) : 0);
const svg = (tag: string, attrs: Record<string, string>) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
/** A ring that fills up to 100%; the number is in its middle. */
function ring(have: number, goal: number) {
  const R = 30, C = 2 * Math.PI * R, part = goal ? Math.min(1, have / goal) : 0, s = svg('svg', { viewBox: '0 0 72 72', 'aria-hidden': 'true' });
  s.append(svg('circle', { class: 'g-track', cx: '36', cy: '36', r: String(R) }));
  if (part) s.append(svg('circle', { class: 'g-fill', cx: '36', cy: '36', r: String(R), 'stroke-dasharray': `${(C * part).toFixed(1)} ${C.toFixed(1)}`, transform: 'rotate(-90 36 36)' }));
  return h('div', { class: 'g-ring' }, s, h('span', { class: 'g-n' }, String(have)));
}

export interface GoalsOptions { jobs(): TrackerData['jobs'] | undefined; goals(): Goals; setGoals(g: Goals): void; quiet(): boolean }
export function createGoals({ jobs, goals, setGoals, quiet }: GoalsOptions) {
  const el = h('section', { class: 'goals', 'aria-label': 'Applications sent, and your goals' });
  let editing = false, drawn = '';
  /** Goals met when it was last drawn: one met since then gets its moment. */
  let met: Set<Span> | null = null;

  const card = ([s, name]: [Span, string, string], c: Counts, g: Goals, fresh: boolean): Kid => {
    const goal = g[s], have = c[s], done = goal > 0 && have >= goal;
    return h('li', { class: `g-card${done ? ' done' : ''}${fresh ? ' fresh' : ''}${goal ? '' : ' none'}` }, ring(have, goal),
      h('div', { class: 'g-t' }, h('h3', null, name),
        h('p', null, goal ? [h('strong', null, `${pct(have, goal)}%`), ` · ${have} of ${goal}`] : h('strong', null, `${have} sent`)),
        s === 'week' ? h('div', { class: 'g-days', role: 'img', 'aria-label': `By day, from Monday: ${c.week7.filter((x) => x !== null).join(', ')}` }, c.week7.map((x, i) => h('span', { class: x === null ? 'next' : x ? 'yes' : '' }, h('i', { style: { height: `${x ? Math.min(16, 4 + x * 3) : 2}px` } }), 'MTWTFSS'[i])))
          : h('p', { class: 'mut' }, s === 'day' ? done ? 'Goal reached ✓' : goal ? `${goal - have} to go` : 'No goal set'
            : c.lastMonth || have ? `${c.lastMonth || 'None'} by this day last month` : goal ? `${goal} to go` : 'No goal set')));
  };
  function form(g: Goals) {
    const field = (s: Span, label: string) => { const i = h('input', { class: 'inp n', id: `g-${s}`, type: 'number', min: '0', max: String(MAX_GOAL[s]), value: g[s] ? String(g[s]) : '', placeholder: 'none' }); return [i, h('label', { for: `g-${s}` }, label, i)] as const; };
    const [day, dayF] = field('day', 'A day'), [week, weekF] = field('week', 'A week'), [month, monthF] = field('month', 'A month');
    const num = (i: HTMLInputElement, s: Span) => Math.min(MAX_GOAL[s], Math.max(0, Math.round(Number(i.value) || 0)));
    return h('form', { class: 'g-form', onsubmit: (e: SubmitEvent) => { e.preventDefault(); editing = false; drawn = ''; met = null; setGoals({ day: num(day, 'day'), week: num(week, 'week'), month: num(month, 'month') }); draw(); el.querySelector<HTMLElement>('.g-set')?.focus(); } },
      dayF, weekF, monthF, h('button', { class: 'sg on', type: 'submit' }, 'Save goals'), h('button', { class: 'sg', type: 'button', onclick: () => { editing = false; drawn = ''; draw(); } }, 'Cancel'),
      h('p', { class: 'mut hint' }, 'Applications to send. Leave one empty for no goal. A few that fit you well beat many that do not.'));
  }
  function draw() {
    if (editing && el.querySelector('.g-form')) return; // never under your typing
    const c = countsOf(jobs()), g = goals(), off = quiet(), key = JSON.stringify([c, g, off, editing]);
    if (key === drawn) return;
    drawn = key;
    const had = met, now = new Set(SPANS.map(([s]) => s).filter((s) => g[s] > 0 && c[s] >= g[s])), fresh = new Set(had && !off ? [...now].filter((s) => !had.has(s)) : []);
    met = now;
    const say = cheer(c, g);
    el.replaceChildren(h('ul', { class: 'g-cards' }, SPANS.map((s) => card(s, c, g, fresh.has(s[0])))),
      editing ? form(g) : h('div', { class: 'g-foot' },
        off ? h('span') : h('p', { role: 'status', class: say.done ? 'won' : '' }, h('strong', null, say.head), ' ', say.text, c.weeks > 1 ? h('span', { class: 'mut' }, ` ${Cap(n(c.weeks))} weeks in a row with an application.`) : null),
        h('button', { class: 'lk g-set', type: 'button', onclick: () => { editing = true; draw(); el.querySelector<HTMLElement>('#g-day')?.focus(); } }, g.day || g.week || g.month ? 'Change goals' : 'Set goals')));
  }
  return { el, draw };
}
