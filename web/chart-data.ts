// The numbers behind the charts of Discover (#538): worked out once for the desktop and the phone, which draw them differently.

import { sum } from './constants.ts';
import type { Company, Mine, Pulse } from './types.ts';

/** The first month counted from its start to its end: in the ones before, only roles still open when tracking began are known. */
export const trackMonth = (P: Pick<Pulse, 'trackingSince' | 'months'>): string => (P.trackingSince ? P.trackingSince.slice(0, 7) : P.months.at(-1) ?? '');

/** Roles posted per month and department, at the companies that have a job board. */
export function demandOf(P: Pick<Pulse, 'months' | 'depts'>, rows: Pick<Company, 'months'>[]) {
  const by = P.months.map(() => P.depts.map(() => 0));
  let boards = 0;
  rows.forEach((c) => { if (!c.months) return; boards++; c.months.forEach((m, i) => { const at = by[i]; if (at) m.forEach((n, k) => { at[k] = (at[k] ?? 0) + n; }); }); });
  const totals = by.map(sum);
  return { by, totals, max: Math.max(1, ...totals), boards };
}

/** Roles that came and went on each of the last days. */
export function dailyOf(P: Pick<Pulse, 'days'>, rows: Pick<Company, 'daily'>[]) {
  const by = P.days.map((): [opened: number, closed: number] => [0, 0]);
  rows.forEach((c) => c.daily?.forEach(([n, x], i) => { const at = by[i]; if (at) { at[0] += n; at[1] += x; } }));
  return { by, max: Math.max(1, ...by.map(([n, x]) => Math.max(n, x))), opened: sum(by.map((d) => d[0])), closed: sum(by.map((d) => d[1])) };
}

/** The companies you watch. New roles first, so a small employer's first vacancy is not hidden behind big ones (#153). */
export const watchedOf = (companies: Company[], mine: Pick<Mine, 'watch'>): Company[] =>
  companies.filter((c) => mine.watch[c.id]).sort((a, b) => (b.new7 ?? 0) - (a.new7 ?? 0) || (b.open ?? -1) - (a.open ?? -1) || a.name.localeCompare(b.name));
