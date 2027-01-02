// The company × month table of the desktop, and the two small measures the company's panel shows as well.

import { activeFilters, effort, FILTERS, nothing, S } from './companies.ts';
import { bucket, monLabel, monLetter, STATUS, statusCls } from './constants.ts';
import { companyEvidence } from './evidence.ts';
import { companyName, P } from './data.ts';
import { coverageText } from './jobui.ts';
import { flagEl } from './flags.ts';
import { fmtDay, h } from './dom.ts';
import { hiddenList } from './avoid.ts';
import { METRICS } from './effort.ts';
import { mine, stack, tracker } from './mine.ts';
import { postedGlow } from './views.ts';
import { render } from './shell.ts';
import { seenEl, seenSign } from './seen.ts';
import { select, set } from './moves.ts';
import { SORTS } from './listing.ts';
import { startupEl } from './startup.ts';
import { trackMonth } from './chart-data.ts';
import type { Company } from './types.ts';

type SelectEv = Event & { target: HTMLSelectElement };

export function freshness(c: Company) {
  if (!c.updated) return { w: 0, cls: '', tip: 'No dated worldwide evidence' };
  const y = +c.updated.slice(0, 4) + (+c.updated.slice(5, 7) - 1) / 12, now = +P.asOf.slice(0, 4) + (+P.asOf.slice(5, 7) - 1) / 12;
  const age = now - y;
  return { w: Math.min(100, Math.max(5, Math.round(100 - age / 9 * 100))), cls: age < 1 ? 'fresh' : age < 3 ? 'mid' : 'old', tip: `Worldwide evidence last updated ${c.updated}` };
}
export const pips = (on: number, n: number, cls = '') => Array.from({ length: n }, (_, i) => h('span', { class: `pp ${cls} ${i < on ? 'on' : ''}` }));

const RAMP_TEXT = ['0', '1', '2', '3–4', '5–8', '9–16', '17–32', '33–64', '65+'];
/** How hard it is to apply there, or the estimate you sort by (#501). */
function effortCell(c: Company) {
  const x = effort.cell(c, S.sort);
  return h('td', { class: 'c ef-td', title: x.tip, 'aria-label': x.tip }, x.value === null ? h('span', { class: 'mut m' }, x.text) : [h('i', { class: `ef-dot g${x.good}` }), h('b', { class: 'm' }, x.text), h('span', { class: 'mut' }, ` ${x.word}`)]);
}
export function matrix(list: Company[]) {
  const tm = trackMonth(P), maxOpen = 40;
  const unknownTip = (c: Company) => (c.tracked === 'page' ? 'No readable job board: only a careers page, checked every hour. Roles per month are not known.' : c.tracked === 'board' ? coverageText(c.coverage) : 'No job board or careers page could be reached');
  const openTip = (c: Company) => (c.tracked === 'page'
    ? (c.open === null ? 'No readable job board, and the careers page could not be read into a list of roles' : c.page?.none ? 'The careers page says there are no openings right now' : `${c.open} role${c.open === 1 ? '' : 's'} listed on the careers page (read without AI; no history)`)
    : c.open === null ? unknownTip(c) : `${c.open} open now` + (c.undated ? `, ${c.undated} with no posted date` : '') + (c.new30 ? `, ${c.new30} new in 30 days` : ''))
    + (c.open !== null && c.coverage ? ` · ${coverageText(c.coverage)}` : '');
  const rows = list.slice(0, S.lim).map((c) => {
    const f = freshness(c);
    // The whole row opens the company (issue #59); the name stays a real button for keyboards.
    const none = nothing(c), glow = none ? null : postedGlow(c);
    return h('tr', { 'data-co': c.id, class: (none ? 'none ' : '') + (c.id === S.sel ? 'sel ' : '') + (mine.watch[c.id] ? 'w ' : '') + (glow ? glow.cls + ' ' : '') + statusCls(c), title: none ?? glow?.tip, onclick: (e: MouseEvent & { target: Element }) => { if (!e.target.closest('button, a')) select(c.id); } },
      h('th', { scope: 'row' }, h('button', { class: 'rn', 'data-co-open': '', onclick: () => select(c.id), title: `${c.name} · ${STATUS[c.status ?? '']?.label ?? 'status unknown'}${c.conf ? `, ${c.conf} confidence` : ''}. ${none ? `${none} ` : ''}Click for details.` }, h('span', { class: 'cg' }), h('span', { class: 't', 'data-co-name': c.name }, c.name), startupEl(c), flagEl(c.hq), seenEl(c.id))),
      h('td', { class: 'pad', title: `${f.tip}. A longer bar is more recent. ${companyEvidence(c, P.asOf).notes.join(' ')}` }, h('div', { class: 'fr ' + f.cls }, h('span', { style: { width: f.w + '%' } }))),
      h('td', { class: 'c', title: c.size === 'unknown' ? 'Company size not known' : `Size: ${c.size} employees` }, pips(c.sizeIdx === 7 ? 0 : c.sizeIdx + 1, 7)),
      h('td', { class: 'c', title: !stack().length ? 'Add your skills in ⚙ Preferences to see the overlap' : c.tech.length ? `${c.overlap.length} of your stack tags: ${c.overlap.join(', ') || 'none'}` : 'No stack data for this company' }, pips(c.overlap.length, 4, 'op')),
      effortCell(c),
      P.months.map((ym, i) => {
        const n = c.months ? c.monthTotals?.[i] : undefined;
        if (n === undefined) return h('td', { class: 'mc', title: `${monLabel(ym)}: unknown. ${unknownTip(c)}` }, h('span', { class: 'hc unk' }));
        return h('td', { class: 'mc', title: `${monLabel(ym)}: ${n} role${n === 1 ? '' : 's'} posted (by the board's date; estimated from "posted N days ago" or the day first seen when it gives none)` + (ym < tm ? ` (only roles still open on ${P.trackingSince ? fmtDay(P.trackingSince) : 'the first scan'})` : '') },
          h('span', { class: 'hc r' + bucket(n) }));
      }),
      h('td', { class: 'pad', title: openTip(c) + (none ? `. ${none}` : '') },
        c.open === null ? h('div', { class: 'opn' }, h('span', { class: 'q m' }, '?')) :
          h('div', { class: 'opn' + (c.tracked === 'page' ? ' pg' : '') + (c.coverage?.state === 'stale' ? ' stale' : '') }, h('span', { class: 'track' }, h('span', { style: { width: Math.min(100, c.open / maxOpen * 100) + '%' } })), h('span', { class: 'm' }, c.open))));
  });
  const metric = METRICS[effort.shown(S.sort)];
  const head = h('tr', null,
    h('th', { scope: 'col', class: 'co' }, h('span', { class: 'coh' }, `Company · ${list.length}`,
      h('select', { class: 'se sm', 'aria-label': 'Sort rows', onchange: (e: SelectEv) => set({ sort: e.target.value }) },
        SORTS.map(([v, t]) => h('option', { value: v, selected: S.sort === v }, `by ${t}`))))),
    h('th', { scope: 'col', class: 'w8', title: 'How recent the evidence that the company hires worldwide is. Full bar = this year; short bar = years old.' }, 'Evidence'),
    h('th', { scope: 'col', class: 'w7', title: 'Company size: one pip per band, from 1–10 up to 10,000+ employees' }, 'Size'),
    h('th', { scope: 'col', class: 'w6', title: 'How many of your skills (⚙ Preferences) the company uses, up to 4 pips' }, 'Your stack'),
    h('th', { scope: 'col', class: 'w10', title: `${metric.tip} Made with fixed rules; open a company to see why.` }, metric.col),
    P.months.map((ym) => h('th', { scope: 'col', class: 'w3' + (ym === tm ? ' track-start' : ''), title: `${monLabel(ym)}: each square is roles posted that month. Brighter = more.` + (ym === tm ? ' Tracking began this month.' : '') }, monLetter(ym))),
    h('th', { scope: 'col', class: 'w8', title: 'Open roles right now: on the job board, or read off the careers page (dimmer bar)' }, 'Open'));
  return [
    h('table', { class: 'mx', 'aria-label': 'Company hiring matrix' }, h('thead', null, head), h('tbody', null, rows)),
    hiddenList(tracker, companyName, () => render()),
    list.length ? null : h('p', { class: 'empty' }, 'No companies match. ', activeFilters().length ? h('button', { class: 'lk', type: 'button', onclick: () => set({ ...FILTERS, lim: 60 }) }, 'Clear all filters') : null),
    h('div', { class: 'mfoot' },
      list.length > S.lim ? h('button', { class: 'sg', onclick: () => set({ lim: S.lim + 60 }) }, `Show 60 more of ${list.length - S.lim}`) : null,
      h('span', { class: 'ramp', title: 'Roles posted in the month' }, 'Roles posted per month (point at a square or click it for its number): ', RAMP_TEXT.map((t, i) => h('i', { class: 'r' + i, title: t })), ' 0 → 65+'),
      h('span', { class: 'ramp', title: 'Companies without a readable job board: the months are not known' }, h('i', { class: 'hc unk' }), ' unknown (no readable job board)'),
      h('span', null, seenSign(), ' opened today'),
      h('span', null, 'Grey row: open roles, but none to list for you with your Where choice. Point at it, or open it, to see why.'),
      h('span', null, `Months before ${monLabel(tm)} count only roles still open when tracking began.`)),
  ];
}
