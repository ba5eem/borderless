// Other ways to look at the companies than the month-by-month matrix (issue #85):
//   Ranking    companies as bars, by open roles, with the roles that are new in 30 days
//   Role types open roles per role type across the companies shown, and how many companies
//   Cards      one card per company with a 12-month sparkline
// All of them use the same filters and sort as the matrix.

import { flagEl } from './flags.ts';
import { startupEl } from './startup.ts';
import { h } from './dom.ts';
import { CATEGORIES } from './categories.ts';
import { PLATFORM } from './jobui.ts';
import type { Kid } from './dom.ts';
import type { Company } from './types.ts';

export interface ViewsContext {
  select: (id: string) => void;
  isWatched: (id: string) => boolean;
  /** The company in the panel. */
  selected: () => string | null;
  /** Draws again, with more rows. */
  more: () => void;
  monthLabel: (i: number) => string;
  /** Why none of its roles would be listed for you (#410), or null. */
  nothing?: (c: Company) => string | null;
  evidence?: ((c: Company) => Kid) | null;
  /** The mark of a company opened today (seen.ts). */
  seen?: (id: string) => Kid;
}
/** Each view by its key: the elements it shows for the companies the filters let through. */
export type Views = Record<string, ((list: Company[]) => Kid[]) | undefined>;

/**
 * How recently a company's newest role was first seen (#205): red in the last hour, yellow in
 * the last 6 hours, green in the last day. → { cls, tip } or null.
 */
export function postedGlow(c: Pick<Company, 'newAt'> | null | undefined, now = Date.now()) {
  const t = c?.newAt ? Date.parse(c.newAt) : NaN;
  if (!Number.isFinite(t)) return null;
  const age = now - t;
  if (age < 0 || age >= 864e5) return null;
  const tip = age < 36e5 ? 'New role in the last hour' : age < 216e5 ? 'New role in the last 6 hours' : 'New role in the last day';
  return { cls: age < 36e5 ? 'glow-1h' : age < 216e5 ? 'glow-6h' : 'glow-1d', tip };
}

export const VIEWS: [key: string, label: string, tip: string][] = [
  ['matrix', 'Matrix', 'Every company, month by month'],
  ['rank', 'Ranking', 'Companies as bars: open roles now, and how many are new in 30 days'],
  ['types', 'Role types', 'Open roles per role type across the companies shown'],
  ['cards', 'Cards', 'One card per company with its last 12 months'],
  ['ahead', 'Look ahead', 'Pick a month to come: who posted the most then, so you can prepare in time'],
];

export function createViews({ select, isWatched, selected, more, monthLabel, nothing = () => null, evidence = null, seen = () => null }: ViewsContext): Views {
  const lim = { rank: 60, cards: 48 };

  function rank(list: Company[]) {
    const rows = list.flatMap((c) => (c.open === null || c.open === undefined ? [] : [{ c, open: c.open }])).sort((a, b) => (b.open - a.open) || ((b.c.new30 ?? 0) - (a.c.new30 ?? 0)) || a.c.name.localeCompare(b.c.name));
    const max = Math.max(1, ...rows.map((x) => x.open));
    const unknown = list.length - rows.length;
    return [
      h('div', { class: 'vhead' }, h('strong', null, `${rows.length} companies by open roles`), h('span', { class: 'mut' }, ' · bar = open now; green part = new in the last 30 days'),
        unknown ? h('span', { class: 'mut' }, ` · ${unknown} without a readable board left out`) : null),
      h('div', { class: 'rank', role: 'group', 'aria-label': 'Companies by open roles' }, rows.slice(0, lim.rank).map(({ c, open }) => {
        const nw = Math.min(open, c.new30 ?? 0), none = nothing(c);
        return h('button', { class: 'rk' + (none ? ' none' : '') + (c.id === selected() ? ' sel' : '') + (isWatched(c.id) ? ' w' : ''), 'data-co': c.id, 'data-co-open': '', type: 'button', onclick: () => select(c.id),
          title: `${c.name}: ${open} open now${c.new30 !== null && c.new30 !== undefined ? `, ${c.new30} new in 30 days` : ''}${c.tracked === 'page' ? ' (read off the careers page)' : ''}${none ? `. ${none}` : ''}` },
        h('span', { class: 'nm', 'data-co-name': c.name }, seen(c.id), isWatched(c.id) ? '★ ' : '', c.name, startupEl(c), flagEl(c.hq)),
        h('span', { class: 'bar' }, h('span', { class: 'old', style: { width: ((open - nw) / max * 100) + '%' } }), h('span', { class: 'nw', style: { width: (nw / max * 100) + '%' } })),
        h('span', { class: 'm n' }, open), h('span', { class: 'm n nwn' }, nw ? `+${nw}` : ''));
      })),
      rows.length > lim.rank ? h('button', { class: 'sg more', type: 'button', onclick: () => { lim.rank += 60; more(); } }, `Show 60 more of ${rows.length - lim.rank}`) : null,
    ];
  }

  function types(list: Company[]) {
    const agg = CATEGORIES.map((k) => ({ ...k, roles: 0, cos: [] as [Company, number][] }));
    const byKey = new Map(agg.map((a) => [a.key as string, a]));
    for (const c of list) for (const [k, n] of Object.entries(c.cats ?? {})) { const a = byKey.get(k); if (a && n) { a.roles += n; a.cos.push([c, n]); } }
    const rows = agg.filter((a) => a.roles).sort((a, b) => b.roles - a.roles);
    const max = Math.max(1, ...rows.map((a) => a.roles));
    return [
      h('div', { class: 'vhead' }, h('strong', null, `Open roles by role type`), h('span', { class: 'mut' }, ` · ${list.length} companies shown · read from job titles, no AI. Click a type to see who is hiring for it.`)),
      h('div', { class: 'rank types' }, rows.map((a) => h('details', { class: 'tp' },
        h('summary', { title: `${a.label}: ${a.roles} open roles at ${a.cos.length} companies` },
          h('span', { class: 'nm' }, a.label), h('span', { class: 'bar' }, h('span', { class: 'old', style: { width: (a.roles / max * 100) + '%' } })),
          h('span', { class: 'm n' }, a.roles), h('span', { class: 'm n mut' }, `${a.cos.length} co`)),
        h('div', { class: 'tpc' }, a.cos.sort((x, y) => y[1] - x[1]).slice(0, 30).map(([c, n]) => h('button', { class: 'co', type: 'button', onclick: () => select(c.id) }, `${c.name} · ${n}`, seen(c.id))))))),
      rows.length ? null : h('p', { class: 'empty' }, 'No open roles among the companies shown.'),
    ];
  }

  function spark(c: Company) {
    if (!c.monthTotals) return h('span', { class: 'spk unk', title: 'No readable job board: months unknown' });
    const max = Math.max(1, ...c.monthTotals);
    return h('span', { class: 'spk', title: 'Roles posted per month, last 12 months' }, c.monthTotals.map((n, i) => h('i', { style: { height: Math.max(n ? 8 : 2, n / max * 100) + '%' }, title: `${monthLabel(i)}: ${n}` })));
  }

  function cards(list: Company[]) {
    return [
      h('div', { class: 'vhead' }, h('strong', null, `${list.length} companies`), h('span', { class: 'mut' }, ' · same order as the matrix')),
      h('div', { class: 'cards' }, list.slice(0, lim.cards).map((c) => { const none = nothing(c), glow = none ? null : postedGlow(c); return h('button', { class: 'card' + (none ? ' none' : '') + (c.id === selected() ? ' sel' : '') + (isWatched(c.id) ? ' w' : '') + (glow ? ' ' + glow.cls : ''), 'data-co': c.id, 'data-co-open': '', title: none ?? glow?.tip, type: 'button', onclick: () => select(c.id) },
        h('div', { class: 'ct' }, h('span', { class: 'nm', 'data-co-name': c.name }, isWatched(c.id) ? '★ ' : '', c.name, startupEl(c), flagEl(c.hq)), seen(c.id), h('span', { class: 'm big' }, c.open ?? '?')),
        h('div', { class: 'mut cm' }, c.new30 ? h('span', { class: 'nwn' }, `+${c.new30} new · `) : null, c.ats.length ? c.ats.map((k) => PLATFORM[k] ?? k).join(', ') : 'careers page', c.size !== 'unknown' ? ` · ${c.size}` : ''),
        evidence ? h('div', { class: 'mut cm', title: 'Where the company says it hires, the source date and its confidence (#143)' }, evidence(c)) : null,
        spark(c)); })),
      list.length > lim.cards ? h('button', { class: 'sg more', type: 'button', onclick: () => { lim.cards += 48; more(); } }, `Show 48 more of ${list.length - lim.cards}`) : null,
    ];
  }

  return { rank, types, cards };
}
