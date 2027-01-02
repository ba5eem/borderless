// Look ahead (#262) and "when they hire" (#263): which employers posted the most, for them, in a
// calendar month last year, so you can prepare before it comes round again. No AI.
//
// What it rests on: the months in Pulse, roles by the date each posting gives, for the last 12
// months. That is one year, so a busy month is something that happened once, not a season that
// was shown to repeat; and months before tracking began count only roles still open, so they
// run low. To keep that from always pointing at the latest months, a company's month is compared
// with the same month across every employer. Everything shown says so.

import { h, ext, num } from './dom.ts';
import type { Kid } from './dom.ts';
import { itemAt } from './sure.ts';
import { startupEl } from './startup.ts';
import { CAT_LABEL } from './constants.ts';
import type { Company, Pulse } from './types.ts';

type Months = Pick<Company, 'monthTotals'>;
/** One month of an employer's year: the roles posted and how that compares with the usual. */
export interface MonthShare { i: number; n: number; share: number; lift: number; busy: boolean }
export interface HiringYear { total: number; months: MonthShare[]; busy: MonthShare[] }
export interface AheadRow extends MonthShare { c: Company; total: number }
export interface AheadContext {
  companies(): Company[];
  pulse(): Pulse;
  pool(): Company[];
  select(id: string): void;
  watched(id: string): boolean;
  toggleWatch(id: string): void;
  /** The mark of a company opened today (seen.ts). */
  seen?(id: string): Kid;
  rerender(): void;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (ym: string) => MONTHS[+ym.slice(5, 7) - 1] ?? ym;
export const monthName = (ym: string) => `${monthOf(ym)} ${ym.slice(0, 4)}`;
const nextYear = (ym: string) => `${+ym.slice(0, 4) + 1}${ym.slice(4)}`;
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

/** Fewer roles than this in a year says nothing about when an employer hires. */
export const MIN_ROLES = 5;
const BUSY = 1.4;      // times the usual share for the month
const PRIOR = 6;       // roles' worth of "like everyone else" added to each employer

/** The next 12 calendar months, each with the month a year before that it is read from. */
export const monthsAhead = (months: string[]) => months.map((ym, i) => ({ i, ym: nextYear(ym), from: ym }));

/** The usual share of a year's roles in each month, across employers with enough of them. */
export function usualShares(companies: Months[]): number[] | null {
  const use = companies.map((c) => c.monthTotals).filter((t) => t != null).filter((t) => sum(t) >= MIN_ROLES), first = use[0];
  if (!first) return null;
  // Each month across the employers that have that month.
  return first.map((_, i) => { const shares = use.flatMap((t) => { const n = t[i]; return n === undefined ? [] : [n / sum(t)]; }); return sum(shares) / shares.length; });
}

/** One employer's year: per month the roles posted and how that compares with the usual. Null when there is too little to say. */
export function yearOf(c: Months, usual: number[] | null): HiringYear | null {
  const t = c.monthTotals;
  if (!t || !usual || sum(t) < MIN_ROLES) return null;
  const total = sum(t);
  const months = t.map((n, i) => {
    const u = usual[i] ?? 0, lift = u > 0 ? ((n + PRIOR * u) / (total + PRIOR)) / u : 0;
    return { i, n, share: n / total, lift, busy: n >= 2 && lift >= BUSY };
  });
  return { total, months, busy: months.filter((m) => m.busy).sort((a, b) => b.lift - a.lift) };
}

/** Employers for one month, the likeliest first: busier than usual for them, then by how many roles. */
export function aheadList(companies: Company[], usual: number[], i: number): AheadRow[] {
  const out: AheadRow[] = [];
  for (const c of companies) {
    const y = yearOf(c, usual), m = y?.months[i];
    if (!y || !m?.n) continue;
    out.push({ c, ...m, total: y.total });
  }
  const score = (x: AheadRow) => x.lift * Math.log2(1 + x.n);
  return out.sort((a, b) => (Number(b.busy) - Number(a.busy)) || score(b) - score(a) || a.c.name.localeCompare(b.c.name));
}

const why = (x: AheadRow, from: string) => `${x.n} of its ${x.total} roles in the last 12 months were posted in ${monthName(from)}${x.busy ? `, about ${x.lift.toFixed(1)} times what is usual for that month` : ''}.`;
const LIMITS = 'One year of data: a busy month happened once, and may not repeat. Months before tracking began count only roles still open, so each month is compared with the same month at every other employer. A plan for what to prepare, not a forecast.';

/** Links to read before you apply: about and culture, careers, website. */
const readLinks = (c: Company) => [ext(c.culture, 'About and culture'), ext(c.careers, 'Careers'), ext(c.site, 'Website')].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]));

/** The bars of a year with the busy months marked. */
function yearBars(y: HiringYear, months: string[], at = -1) {
  const max = Math.max(1, ...y.months.map((m) => m.n));
  return h('div', { class: 'yb', role: 'img', 'aria-label': y.busy.length ? `Busiest: ${y.busy.map((m) => monthOf(itemAt(months, m.i))).join(', ')}` : 'No month stands out' },
    y.months.map((m) => h('span', { class: (m.busy ? 'b' : '') + (m.i === at ? ' at' : ''), title: `${monthName(itemAt(months, m.i))}: ${m.n} role${m.n === 1 ? '' : 's'}` },
      h('i', { style: { height: `${m.n ? Math.max(8, m.n / max * 100) : 2}%` } }), h('b', null, monthOf(itemAt(months, m.i)).slice(0, 1)))));
}

/** When they hire, in one line (#438). */
export function hiringKey(c: Months, companies: Months[], pulse: Pick<Pulse, 'months'>): string {
  const y = yearOf(c, usualShares(companies));
  if (!y) return 'Too few dated roles to say when';
  const names = y.busy.slice(0, 2).map((m) => monthOf(itemAt(pulse.months, m.i)));
  return names.length ? `Busiest in ${names.join(' and ')}` : 'No busier month than others';
}

/** "When they hire", for the company panel (#263). Null when there is no history to speak of. */
export function whenTheyHire(c: Months, companies: Months[], pulse: Pick<Pulse, 'months'>) {
  const y = yearOf(c, usualShares(companies));
  if (!y) return null;
  const next = [...y.busy].sort((a, b) => a.i - b.i)[0]; // index 0 is the calendar month that comes next
  const name = (m: MonthShare) => monthOf(itemAt(pulse.months, m.i));
  return h('div', { class: 'when' },
    yearBars(y, pulse.months),
    h('p', null, next
      ? [`Posted more than usual in `, h('strong', null, y.busy.slice(0, 3).map(name).join(', ')), '. ', next.i <= 1 ? `${name(next)} is close: start preparing now.` : `Next is ${monthName(nextYear(itemAt(pulse.months, next.i)))}: start preparing a month or two before.`]
      : 'No month stands out against what is usual for other employers, so there is no better time to wait for.'),
    h('p', { class: 'mut note' }, LIMITS));
}

/**
 * The Look ahead view. ctx: { companies() (every company, for what is usual), pulse(), pool()
 * (what the filters show, employers with nothing open included), select(id), watched(id),
 * toggleWatch(id), rerender }.
 */
export function createAhead(ctx: AheadContext) {
  const A = { i: 0, lim: 30 };
  function view() {
    const P = ctx.pulse(), months = monthsAhead(P.months), m = months[A.i] ?? itemAt(months, 0);
    const usual = usualShares(ctx.companies());
    const rows = usual ? aheadList(ctx.pool(), usual, m.i) : [];
    const busy = rows.filter((x) => x.busy).length;
    return h('div', { class: 'intel ahead' },
      h('div', { class: 'vhead' }, h('strong', null, `Look ahead · ${monthName(m.ym)}`),
        h('span', { class: 'mut' }, ` · employers that posted the most in ${monthName(m.from)}, for them, so you can prepare in time`)),
      h('div', { class: 'segs amonths', role: 'group', 'aria-label': 'Month to look ahead to' }, months.map((x) => h('button', { class: 'sg sm' + (x.i === m.i ? ' on' : ''), type: 'button', 'aria-pressed': String(x.i === m.i), title: monthName(x.ym),
        onclick: () => { A.i = x.i; A.lim = 30; ctx.rerender(); } }, `${monthOf(x.ym).slice(0, 3)} ${x.ym.slice(2, 4)}`))),
      h('p', { class: 'mut note' }, LIMITS),
      rows.length ? h('p', { class: 'tsum' }, busy ? `${num(busy)} employer${busy === 1 ? '' : 's'} posted clearly more than usual that month; ${num(rows.length - busy)} more posted at least one role.` : `No employer stands out for this month; ${num(rows.length)} posted at least one role.`) : null,
      h('ul', { class: 'alist-ahead' }, rows.slice(0, A.lim).map((x) => {
        const c = x.c, year = yearOf(c, usual), cats = Object.entries(c.cats ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
        return h('li', { class: 'ac' + (x.busy ? ' busy' : ''), 'data-co': c.id },
          h('div', { class: 'ach' }, h('button', { class: 'lk nm', 'data-co-open': '', 'data-co-name': c.name, type: 'button', title: 'Open the company, with ideas for what to prepare', onclick: () => ctx.select(c.id) }, c.name), startupEl(c), ctx.seen?.(c.id),
            x.busy ? h('span', { class: 'tag real' }, 'Busy month') : null,
            h('span', { class: 'm mut' }, c.open === null || c.open === undefined ? 'open now: unknown' : `${num(c.open)} open now`),
            h('button', { class: 'jb', type: 'button', 'aria-pressed': String(ctx.watched(c.id)), onclick: () => { ctx.toggleWatch(c.id); ctx.rerender(); } }, ctx.watched(c.id) ? '★ Watched' : '★ Watch')),
          year ? yearBars(year, P.months, x.i) : null,
          h('p', null, why(x, m.from)),
          h('p', { class: 'mut' }, cats.length ? `Hires for now: ${cats.map(([k, n]) => `${CAT_LABEL[k] ?? k} (${n})`).join(', ')}. ` : null, 'Read up: ', readLinks(c)));
      })),
      rows.length > A.lim ? h('button', { class: 'sg more', type: 'button', onclick: () => { A.lim += 30; ctx.rerender(); } }, `Show 30 more of ${num(rows.length - A.lim)}`) : null,
      rows.length ? null : h('p', { class: 'empty' }, `None of the companies shown has enough history for ${monthName(m.ym)}. Try another month, or clear a filter.`));
  }
  return { view };
}
