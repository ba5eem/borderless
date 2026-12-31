// Hiring consistency, openings, closures and coverage (issue #160).
//
// Every number here is an event Borderless saw on a company's own job board: a role that
// appeared after the board's first read (an opening), one that came back after closing (a
// reopening) or one that went away (a closure). The first read is inventory, never openings.
// Each month says, in words as well as colour, whether it was fully observed, partly observed,
// not scanned at all, the month tracking began, or before tracking: a quiet month and a month
// nobody looked are different things.
//
// Listing counts are not hires, revenue or financial health, and the catalog growing is not an
// employer growing: none of those are inferred. Look ahead (season.ts, #262) shows last year's busy
// months as something that happened once; a seasonal pattern or forecast here stays off until a
// company has MIN_SEASONAL_MONTHS of history, and even then until the method is validated.

import { h, ext, fmtDay } from './dom.ts';
import { CATEGORIES } from './categories.ts';
import type { Kid } from './dom.ts';
import type { Company, CompanyHistory, HistoryMonth, HistoryRole, MonthTally } from './types.ts';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monLabel = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export const STATE_TEXT = {
  before: 'not tracked yet',
  first: 'first read',
  missing: 'no scan',
  partial: 'partly observed',
  full: 'observed',
};

/** A month's counts for one role family ('all' for every role). */
export function monthFor(m: MonthTally & { byCat?: HistoryMonth['byCat'] }, cat = 'all'): MonthTally {
  if (cat === 'all') return { opened: m.opened, reopened: m.reopened, closed: m.closed };
  const b: Partial<MonthTally> = m.byCat?.[cat] ?? {};
  return { opened: b.opened ?? 0, reopened: b.reopened ?? 0, closed: b.closed ?? 0 };
}

/**
 * Active months out of observed months, and the totals behind them. An observed month is one
 * with at least one day read (the first-read month included, but its inventory is not an
 * opening); a month with no scan at all is left out rather than counted as quiet.
 */
export function consistency(hist: CompanyHistory | null | undefined, cat = 'all') {
  const ms = hist?.monthly ?? [];
  const observed = ms.filter((m) => m.state !== 'before' && m.state !== 'missing');
  const active = observed.filter((m) => { const x = monthFor(m, cat); return x.opened + x.reopened > 0; });
  const sumOf = (k: keyof MonthTally) => observed.reduce((a, m) => a + monthFor(m, cat)[k], 0);
  return {
    observed: observed.length,
    complete: observed.filter((m) => m.state === 'full').length,
    active: active.length,
    missing: ms.filter((m) => m.state === 'missing').length,
    opened: sumOf('opened'), reopened: sumOf('reopened'), closed: sumOf('closed'),
    inventory: ms.reduce((a, m) => a + (m.inventory ?? 0), 0),
    first: ms.find((m) => m.state === 'first')?.month ?? null,
    start: hist?.start ?? null,
  };
}

export type Consistency = ReturnType<typeof consistency>;

/** The words for one month cell: never only a colour. */
export function monthText(m: HistoryMonth, cat = 'all'): string {
  if (m.state === 'before') return 'not tracked';
  if (m.state === 'missing') return 'no scan';
  const x = monthFor(m, cat);
  const parts: string[] = [];
  if (x.opened) parts.push(`+${x.opened}`);
  if (x.reopened) parts.push(`↺${x.reopened}`);
  if (x.closed) parts.push(`−${x.closed}`);
  if (!parts.length) parts.push('0');
  if (m.state === 'first') parts.push('first');
  else if (m.state === 'partial') parts.push(m.inProgress ? 'so far' : 'partial');
  return parts.join(' ');
}
export function monthTip(m: HistoryMonth, cat = 'all'): string {
  const x = monthFor(m, cat), fam = cat === 'all' ? '' : ` (${CAT_LABEL[cat] ?? cat})`;
  const days = `${m.observed} of ${m.tracked} tracked day${m.tracked === 1 ? '' : 's'} read` + (m.failed ? `, ${m.failed} failed` : '') + (m.none ? `, ${m.none} with no scan` : '') + (m.assumed ? ` (${m.assumed} from finished scans before reads were logged one by one)` : '');
  if (m.state === 'before') return `${monLabel(m.month)}: before Borderless tracked this job board.`;
  if (m.state === 'missing') return `${monLabel(m.month)}: no scan read this board. Unknown, not zero.`;
  return `${monLabel(m.month)}${fam}: ${x.opened} opened, ${x.reopened} reopened, ${x.closed} closed. ${days}.`
    + (m.state === 'first' ? ` Tracking began this month: the ${plural(m.inventory, 'role')} already open at the first read are inventory, not openings.` : '')
    + (m.state === 'partial' ? (m.inProgress ? ' This month is not over.' : ' Some days were not read, so the month may be missing openings.') : '')
    + (m.state === 'full' && !x.opened && !x.reopened ? ' Every day was read: a true zero.' : '');
}

/** "Opened roles in 3 of 5 observed months" with what it rests on. */
export function consistencySentence(k: Consistency, catLabel = ''): string {
  if (!k.observed) return 'No month observed yet.';
  const fam = catLabel ? ` ${catLabel}` : '';
  return `Opened${fam} roles in ${k.active} of ${plural(k.observed, 'observed month')}`
    + (k.complete < k.observed ? ` (${k.complete} fully observed)` : '')
    + `: ${plural(k.opened, 'opening')}, ${plural(k.reopened, 'reopening')}, ${plural(k.closed, 'closure')}.`
    + (k.missing ? ` ${plural(k.missing, 'month')} had no scan and ${k.missing === 1 ? 'is' : 'are'} left out.` : '');
}

/** A strip of 12 month cells with their words, for the company panel and the Trends view. */
export function monthStrip(hist: CompanyHistory, cat = 'all', { onPick, picked }: { onPick?: (month: string) => void; picked?: string | null } = {}) {
  // Months before tracking began are said once, not as a row of empty cells.
  const first = hist.monthly.findIndex((m) => m.state !== 'before');
  const shown = first < 0 ? [] : hist.monthly.slice(first);
  return h('div', { class: 'tstrip', role: 'group', 'aria-label': 'Openings by month' }, first > 0 ? h('div', { class: 'tm s-before' }, h('span', { class: 'tml' }, `${MON[+hist.monthly[0].month.slice(5, 7) - 1]}–${MON[+hist.monthly[first - 1].month.slice(5, 7) - 1]}`), h('span', { class: 'tmv m' }, 'not tracked')) : null,
    first < 0 ? h('div', { class: 'tm s-before' }, h('span', { class: 'tmv m' }, 'not read yet')) : null,
    shown.map((m) => {
    const x = monthFor(m, cat), n = x.opened + x.reopened;
    const attrs = { class: `tm s-${m.state}${n ? ' act' : ''}${picked === m.month ? ' on' : ''}`, title: monthTip(m, cat) };
    const kids = [h('span', { class: 'tml' }, MON[+m.month.slice(5, 7) - 1]), h('span', { class: 'tmv m' }, monthText(m, cat)), h('span', { class: 'vh' }, monthTip(m, cat))];
    return onPick && m.state !== 'before' && m.state !== 'missing'
      ? h('button', { ...attrs, type: 'button', 'aria-pressed': String(picked === m.month), onclick: () => onPick(m.month) }, kids)
      : h('div', attrs, kids);
  }));
}

const LIMITS_NOTE = 'Listings are not hires, revenue or financial health, and Borderless adds companies to its list over time: that growth is the catalog’s, not the employer’s. None of it is inferred here.';
function seasonNote(hist: CompanyHistory, k: Consistency) {
  const have = k.start ? Math.max(0, hist.monthly.filter((m) => m.state !== 'before').length) : 0;
  return `Seasonality and forecasts are not shown: they need at least ${hist.minSeasonalMonths} months of history and a validated method. This board has ${plural(have, 'month')}. Discover → Look ahead shows which months were busy last year, once.`;
}

/** The roles behind a month (or the whole window) for one company and role family. */
function supporting(hist: CompanyHistory, month: string | null, cat: string) {
  return hist.roles.filter((r) => (cat === 'all' || r.cats.includes(cat)) && r.events.some(([d, kind]) => (!month || d.startsWith(month)) && (kind !== 'opened' || !r.inventory)));
}
function roleList(rows: HistoryRole[], month: string | null) {
  if (!rows.length) return h('p', { class: 'mut note' }, 'No roles to list for this month.');
  return h('ul', { class: 'troles' }, rows.slice(0, 40).map((r) => h('li', null,
    ext(r.url, r.title) ?? r.title,
    h('span', { class: 'mut' }, ' · ', r.events.filter(([d]) => !month || d.startsWith(month)).map(([d, kind]) => `${kind === 'opened' && r.inventory ? 'first read' : kind} ${fmtDay(d)}`).join(', ')))),
  rows.length > 40 ? h('li', { class: 'mut' }, `and ${rows.length - 40} more`) : null);
}

export interface ConsistencyOptions {
  cat?: string;
  /** The month whose roles are shown, and what a click on one does. */
  picked?: string | null;
  pick?: (month: string) => void;
  retry?: () => void;
  sec?: string;
  title?: string;
  before?: Kid;
}
/**
 * The company panel's "Hiring consistency" section: replaces the placeholder signals with
 * what was observed, month by month, and what is deliberately not inferred.
 */
export function consistencySection(c: Pick<Company, 'tracked'>, hist: CompanyHistory | null, state: string, { cat = 'all', pick, picked, retry, sec = 'consistency', title = 'Hiring consistency', before = null }: ConsistencyOptions = {}) {
  const head: Kid[] = [h('div', { class: 'ph' }, h('h2', { class: 'h' }, title), h('span', { class: 'tag real', title: 'Openings and closures Borderless saw on the company’s own job board' }, 'Real')), before];
  if (title !== 'Hiring consistency') head.push(h('div', { class: 'lbl', style: { marginTop: '8px' } }, 'Hiring consistency'));
  if (c.tracked !== 'board') return h('section', { 'data-sec': sec }, head, h('p', { class: 'mut note' }, 'No job board, so there is no history of roles opening and closing. The careers page is still checked every hour.'), h('p', { class: 'mut note' }, LIMITS_NOTE));
  if (!hist) return h('section', { 'data-sec': sec }, head, state === 'failed' ? h('p', { class: 'mut note', role: 'alert' }, 'Could not load the history. ', h('button', { class: 'lk', type: 'button', onclick: retry }, 'Retry')) : h('div', { class: 'loading' }, 'Loading…'));
  const k = consistency(hist, cat);
  const rows = picked ? supporting(hist, picked, cat) : null;
  return h('section', { 'data-sec': sec }, head,
    h('p', { class: 'tsum' }, consistencySentence(k, cat === 'all' ? '' : CAT_LABEL[cat])),
    k.inventory ? h('p', { class: 'mut note' }, `${plural(k.inventory, 'role')} already open at the first read (${k.start ? fmtDay(k.start) : 'first scan'}) count as inventory, not openings.`) : null,
    monthStrip(hist, cat, { onPick: pick, picked }),
    h('p', { class: 'mut note tleg' }, '+ opened · ↺ reopened · − closed · “partial”: some days not read · “no scan”: unknown, not zero · “first”: tracking began. Click a month for its roles.'),
    rows ? [h('div', { class: 'lbl' }, `${monLabel(picked!)}: ${plural(rows.length, 'role')}`), roleList(rows, picked!)] : null,
    h('p', { class: 'mut note' }, `Last 30 days: ${hist.last30!.opened} new (${hist.last30!.reopened} reopened), ${hist.last30!.closed} closed: the same count as Ranking and the matrix’s Open column notes.`),
    h('p', { class: 'mut note' }, seasonNote(hist, k)),
    h('p', { class: 'mut note' }, LIMITS_NOTE));
}

/**
 * The Trends view: every watched employer (or the companies shown, up to a limit) month by
 * month, for one role family, with drill-down to the roles behind a cell.
 */
/** How many months at the start of the year were before tracking began. */
const lead = (x: CompanyHistory) => { const i = x.monthly.findIndex((m) => m.state !== 'before'); return i < 0 ? x.monthly.length : i; };

export interface TrendsOptions {
  companies: () => Company[];
  watched: (id: string) => boolean;
  /** The part of history.ts this uses. */
  history: { get(id: string, days?: number): CompanyHistory | null; state(id: string, days?: number): string; loadMany(ids: string[], days?: number): unknown };
  select: (id: string) => void;
  rerender: () => void;
  catalogNote?: () => string;
}
export function createTrends({ companies, watched, history, select, rerender, catalogNote }: TrendsOptions) {
  const T: { scope: string; cat: string; open: string | null; month: string | null } = { scope: 'watch', cat: 'all', open: null, month: null };
  const LIMIT = 30;

  function view(list: Company[], { stacked = false } = {}) {
    const pool = T.scope === 'watch' ? companies().filter((c) => watched(c.id)) : list;
    const boards = pool.filter((c) => c.tracked === 'board').slice(0, LIMIT);
    history.loadMany(boards.map((c) => c.id), 365);
    const hs = boards.map((c): [Company, CompanyHistory | null] => [c, history.get(c.id, 365)]);
    const ready = hs.filter(([, x]) => x) as [Company, CompanyHistory][];
    const months = ready[0]?.[1].months ?? [];
    const tot = ready.reduce((a, [, x]) => { const k = consistency(x, T.cat); a.o += k.opened; a.r += k.reopened; a.x += k.closed; a.obs += k.observed; return a; }, { o: 0, r: 0, x: 0, obs: 0 });
    const others = pool.length - boards.length;
    const seg = (key: 'scope', opts: [value: string, label: string, tip: string][]) => h('span', { class: 'segs' }, opts.map(([v, t, tip]) => h('button', { class: 'sg sm' + (T[key] === v ? ' on' : ''), type: 'button', 'aria-pressed': String(T[key] === v), title: tip, onclick: () => { T[key] = v; T.open = null; T.month = null; rerender(); } }, t)));
    const fams = CATEGORIES.filter((k) => ready.some(([, x]) => x.monthly.some((m) => m.byCat?.[k.key])));
    return h('div', { class: 'intel trends' },
      h('div', { class: 'vhead' }, h('strong', null, 'Trends · openings, reopenings and closures'),
        h('span', { class: 'mut' }, ' · from each company’s own job board, last 12 months'),
        h('span', { class: 'r' }, seg('scope', [['watch', '★ Watchlist', 'Companies you watch'], ['shown', 'Shown', 'Companies the filters show']]),
          h('select', { class: 'se sm', 'aria-label': 'Role family', onchange: (e: Event & { target: HTMLSelectElement }) => { T.cat = e.target.value; T.month = null; rerender(); } },
            h('option', { value: 'all' }, 'Every role family'), fams.map((k) => h('option', { value: k.key, selected: T.cat === k.key }, k.label))))),
      !pool.length ? h('p', { class: 'empty' }, T.scope === 'watch' ? 'Your watchlist is empty. Star companies (★ Watch) to see their trends here.' : 'No companies match the filters.') : null,
      pool.length && !boards.length ? h('p', { class: 'empty' }, 'None of these companies has a readable job board, so there is no opening history. Their careers pages are still checked every hour.') : null,
      // Phones: one card per company with its month strip, instead of a wide table.
      boards.length && stacked ? hs.map(([c, x]) => h('section', { class: 'ccard' }, h('div', { class: 'cch' }, h('button', { class: 'lk', type: 'button', onclick: () => select(c.id) }, c.name)),
        x ? [h('p', { class: 'tsum' }, consistencySentence(consistency(x, T.cat), T.cat === 'all' ? '' : CAT_LABEL[T.cat])),
          monthStrip(x, T.cat, { picked: T.open === c.id ? T.month : null, onPick: (m) => { T.month = T.open === c.id && T.month === m ? null : m; T.open = c.id; rerender(); } }),
          T.open === c.id && T.month ? roleList(supporting(x, T.month, T.cat), T.month) : null]
          : h('p', { class: 'mut' }, history.state(c.id, 365) === 'failed' ? 'Could not load' : 'Loading…'))) : null,
      boards.length && !stacked ? h('div', { class: 'ttab-wrap' }, h('table', { class: 'ttab' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Company'), months.map((m) => h('th', { scope: 'col', class: 'm' }, MON[+m.slice(5, 7) - 1])), h('th', { scope: 'col', title: 'Months with an opening or reopening, of months with at least one day read' }, 'Active / observed'))),
        h('tbody', null, hs.map(([c, x]) => {
          if (!x) return h('tr', null, h('th', { scope: 'row' }, c.name), h('td', { colspan: String(months.length + 1), class: 'mut' }, history.state(c.id, 365) === 'failed' ? 'Could not load' : 'Loading…'));
          const k = consistency(x, T.cat);
          return [h('tr', { class: T.open === c.id ? 'on' : '' },
            h('th', { scope: 'row' }, h('button', { class: 'lk', type: 'button', onclick: () => select(c.id), title: 'Open the company' }, c.name)),
            // The months before tracking began are one cell: unknown, said once.
            lead(x) ? h('td', { class: 'tc s-before', colspan: String(lead(x)), title: `Before Borderless read this job board: unknown, not zero.` }, h('span', { class: 'm' }, x.start ? `not tracked before ${monLabel(x.monthly[lead(x)]?.month ?? x.months.at(-1)!)}` : 'not read yet')) : null,
            x.monthly.slice(lead(x)).map((m) => h('td', { class: `tc s-${m.state}` + (T.open === c.id && T.month === m.month ? ' on' : ''), title: monthTip(m, T.cat) },
              m.state === 'before' || m.state === 'missing' ? h('span', { class: 'm' }, monthText(m, T.cat))
                : h('button', { class: 'm', type: 'button', 'aria-label': monthTip(m, T.cat), onclick: () => { T.month = T.open === c.id && T.month === m.month ? null : m.month; T.open = c.id; rerender(); } }, monthText(m, T.cat)))),
            h('td', { class: 'm' }, `${k.active} / ${k.observed}`)),
          T.open === c.id && T.month ? h('tr', { class: 'drill' }, h('td', { colspan: String(months.length + 2) },
            h('div', { class: 'lbl' }, `${c.name} · ${monLabel(T.month)}${T.cat === 'all' ? '' : ` · ${CAT_LABEL[T.cat]}`}`), roleList(supporting(x, T.month, T.cat), T.month))) : null];
        })))) : null,
      boards.length ? h('p', { class: 'mut note' }, `Inputs: ${plural(ready.length, 'company', 'companies')} with a job board${others ? `, ${others} without one (or past the first ${LIMIT}) left out` : ''}; ${tot.o} openings, ${tot.r} reopenings and ${tot.x} closures over ${plural(tot.obs, 'observed company-month')}. Window: ${months.length ? `${monLabel(months[0])} to ${monLabel(months.at(-1)!)}` : '12 months'}.`) : null,
      h('p', { class: 'mut note tleg' }, '+ opened · ↺ reopened · − closed · “partial”: some days not read · “so far”: this month · “no scan”: unknown, not zero · “first”: the first read, whose roles are inventory · “not tracked”: before Borderless read the board.'),
      h('p', { class: 'mut note' }, 'The matrix counts roles by the date each posting gives; this counts what Borderless saw open, reopen and close, so the two can differ in months before tracking began.'),
      h('p', { class: 'mut note' }, catalogNote?.() ?? '', ' ', LIMITS_NOTE, ` Seasonality and forecasts need at least ${ready[0]?.[1].minSeasonalMonths ?? 24} months of history and are not shown.`));
  }
  return { view };
}
