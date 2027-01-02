// The charts above the list on the desktop. Their numbers are in chart-data.ts, for the phone as well.

import { C, P } from './data.ts';
import { confirmAction } from './ask.ts';
import { dailyOf, demandOf, trackMonth, watchedOf } from './chart-data.ts';
import { flagEl } from './flags.ts';
import { fmtDay, h } from './dom.ts';
import { mine, save } from './mine.ts';
import { monLabel, monLetter } from './constants.ts';
import { render } from './shell.ts';
import { S } from './companies.ts';
import { suggest } from './setup-start.ts';
import { select, set } from './moves.ts';
import { startupEl } from './startup.ts';
import type { Company } from './types.ts';

export const REAL_TIP = 'Real: counted from the companies’ own job boards, read every hour, not estimated';

export function demandPanel(list: Company[]) {
  const rows = S.dem === 'watch' ? C.filter((c) => mine.watch[c.id]) : list;
  const { by, totals, max, boards } = demandOf(P, rows), tm = trackMonth(P);
  return h('section', { 'aria-label': 'Roles posted per month', 'data-sec': 'demand' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Roles posted per month · by department'),
      h('span', { class: 'r' }, h('span', { class: 'segs' }, ([['watch', 'Watchlist'], ['shown', 'All shown']] as const).map(([k, t]) =>
        h('button', { class: 'sg sm' + (S.dem === k ? ' on' : ''), 'aria-pressed': String(S.dem === k), title: k === 'watch' ? 'Only companies on your watchlist' : 'Every company the filters show', onclick: () => set({ dem: k }) }, t))), h('span', { class: 'tag real', title: REAL_TIP }, 'Real'))),
    h('div', { class: 'dem' }, P.months.map((ym, i) => {
      const partial = ym < tm, total = totals[i] ?? 0, here = by[i] ?? [];
      return h('div', { class: 'col' + (partial ? ' partial' : ''), title: `${monLabel(ym)}: ${total} roles posted` + P.depts.map((d, k) => (here[k] ? `\n${d.label}: ${here[k]}` : '')).join('') + (partial ? `\nOnly roles still open on ${P.trackingSince ? fmtDay(P.trackingSince) : 'the first scan'} are known for this month.` : '') },
        h('span', { class: 'm t' }, total || ''),
        h('div', { class: 'stack', style: { height: Math.round(total / max * 82) + '%' } }, P.depts.map((d, k) => h('span', { class: d.key, style: { height: total ? ((here[k] ?? 0) / total * 100).toFixed(1) + '%' : '0' } }))));
    })),
    h('div', { class: 'm mut axis' }, P.months.map((ym) => h('span', null, monLetter(ym)))),
    h('div', { class: 'legend' }, P.depts.map((d) => h('span', { title: `${d.label}: sorted by job title, then the board’s department` }, h('span', { class: 'sw ' + d.key }), d.label)),
      h('span', { class: 'mut' }, `${boards} job boards · faded = only roles still open when tracking began`)));
}

export function watchPanel() {
  const all = watchedOf(C, mine);
  const rows = all.slice(0, 8);
  const max = Math.max(1, ...rows.map((c) => c.open ?? 0));
  return h('section', { 'aria-label': 'Watchlist', 'data-sec': 'watch' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Watchlist · open roles now'), h('span', { class: 'r' },
      Object.keys(mine.watch).length ? h('button', { class: 'lk sm', type: 'button', title: 'Un-star every company on your watchlist', onclick: async () => {
        const ids = Object.keys(mine.watch);
        if (!await confirmAction(`Remove all ${ids.length} companies from your watchlist?`, { yes: 'Remove all', danger: true })) return;
        for (const id of ids) delete mine.watch[id];
        save(); render();
      } }, 'Clear') : null,
      h('span', { class: 'tag real', title: REAL_TIP }, 'Real'))),
    rows.length ? h('div', { class: 'wl' },
      rows.map((c) => h('button', { onclick: () => select(c.id), title: c.open === null ? `${c.name}: open roles not known (no readable job board)` : c.tracked === 'page' ? `${c.name}: ${c.open} open, read off the careers page` : `${c.name}: ${c.open} open, ${c.new7} new in 7 days` },
        h('span', { class: 'nm' }, c.name, startupEl(c), flagEl(c.hq)),
        h('span', { class: 'track' }, h('span', { style: { width: c.open ? Math.max(2, c.open / max * 100) + '%' : '0' } })),
        h('span', { class: 'm n' }, c.open ?? '?'),
        h('span', { class: 'm n nw' }, c.new7 ? '+' + c.new7 : '')))) : suggest(C, (id) => { mine.watch[id] = true; save({ now: true }); set({}); }),
    h('div', { class: 'mut note' }, 'Open roles on each company’s own job board; green = new this week. Saved in this browser only. ',
      all.length ? h('button', { class: 'lk', type: 'button', onclick: () => set({ view: 'watchlist' }) }, all.length > rows.length ? `All ${all.length} and what changed →` : 'What changed →') : null));
}

export function daysPanel(list: Company[]) {
  const { by: D, max, opened: nw, closed: rm } = dailyOf(P, list);
  return h('section', { 'aria-label': 'Daily changes', 'data-sec': 'days' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Daily changes · 14 days'), h('span', { class: 'tag real', title: REAL_TIP }, 'Real')),
    h('div', { class: 'days' }, P.days.map((d, i) => {
      const before = P.trackingSince && d < P.trackingSince, base = d === P.trackingSince, [opened, closed] = D[i] ?? [0, 0];
      const tip = before ? `${fmtDay(d)}: before tracking began` : base ? `${fmtDay(d)}: first scan, ${closed} closed (roles open on the first scan are not counted as new)` : `${fmtDay(d)}: ${opened} new, ${closed} closed`;
      return h('div', { class: 'd' + (before ? ' before' : '') + (base ? ' base' : ''), title: tip },
        h('div', { class: 'up' }, h('span', { class: 'm' }, opened || ''), h('span', { class: 'b', style: { height: Math.round(opened / max * 82) + '%' } })),
        h('div', { class: 'zero' }),
        h('div', { class: 'dn' }, h('span', { class: 'b', style: { height: Math.round(closed / max * 70) + '%' } }), h('span', { class: 'm' }, closed || '')));
    })),
    h('div', { class: 'm mut ends' }, h('span', null, fmtDay(P.days[0])), h('span', null, 'today')),
    h('div', { class: 'note' }, h('span', { style: { color: 'var(--green2)' } }, `▲ new roles ${nw}`), ' · ', h('span', { style: { color: 'var(--red2)' } }, `▼ closed ${rm}`), ' ',
      h('span', { class: 'mut' }, P.trackingSince && P.trackingSince > (P.days[0] ?? '') ? `· tracking began ${fmtDay(P.trackingSince)}` : 'across companies shown')));
}
