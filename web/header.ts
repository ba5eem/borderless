// The desktop's header: search, filters and their numbers, and the line under it that says what they leave out.

import { ABROAD_LABEL, ABROAD_TIP } from './uscitizen.ts';
import { activeFilters, away, effortWait, filtered, FILTERS, filterOptions, GREY_TIP, jobsView, nothing, poolOf, S } from './companies.ts';
import { AGE_NAME, AGE_TIP, AGES } from './age.ts';
import { C, P } from './data.ts';
import { EFFORT_FILTERS } from './effort.ts';
import { fmtDay, h } from './dom.ts';
import { FOR_ME_LABEL } from './where.ts';
import { goHome, noteEl, place, set } from './moves.ts';
import { growthEl } from './growth.ts';
import { need } from './parts.ts';
import { popover } from './nav.ts';
import { REMOTE_FILTER, STATUS, TYPING_MS } from './constants.ts';
import { STARTUP_LABEL, STARTUP_TIP } from './startup.ts';
import type { Company } from './types.ts';
import type { EffortSelect } from './effort.ts';

type InputEv = Event & { target: HTMLInputElement };
type SelectEv = Event & { target: HTMLSelectElement };
/** The keys of S that are on or off. */
type Toggle = 'fWatch' | 'fHiring' | 'fListed' | 'fAbroad' | 'fStartup' | 'fDirect';

/** The parts of the header that change. */
interface Header {
  segs: HTMLDivElement; togs: HTMLDivElement; clear: HTMLButtonElement; count: HTMLSpanElement; growth: HTMLSpanElement; moreN: HTMLSpanElement;
  sels: [el: HTMLSelectElement, key: FilterSelect][];
  more: ReturnType<typeof popover>;
  direct: HTMLInputElement;
}
type FilterSelect = 'fTech' | 'fSize' | 'fRemote' | 'fAts' | 'fCat' | EffortSelect;
export const headerEl = h('header');
let hdr: Header;
export function buildHeader() {
  const searches = need('searches');
  const sels: Header['sels'] = [];
  const sel = (label: string, key: FilterSelect, opts: [value: string, label: string][]) => {
    const el = h('select', { class: 'se', 'aria-label': label, onchange: (e: SelectEv) => set({ [key]: e.target.value, lim: 60 }) },
      opts.map(([v, t]) => h('option', { value: v, selected: S[key] === v }, t)));
    sels.push([el, key]);
    return el;
  };
  const offer = filterOptions();
  hdr = {
    segs: h('div', { class: 'segs', role: 'group', 'aria-label': 'Worldwide status' }),
    togs: h('div', { class: 'segs', 'data-tour': 'toggles' }),
    clear: h('button', { class: 'sg clear', type: 'button', onclick: () => searches.clearAll() }),
    sels,
    count: h('span', { class: 'm mut asof' }),
    growth: h('span', { class: 'growth-slot' }),
    moreN: h('span', { class: 'm n' }),
    direct: h('input', { type: 'checkbox', checked: S.fDirect, onchange: (e: InputEv) => set({ fDirect: e.target.checked, lim: 60 }) }),
  } as Header;
  // Stack, size, remote model and job system fold into "Filters" (#147); the note under the
  // header still names every filter that is on.
  hdr.more = popover(['Filters', hdr.moreN], [
    h('span', { title: 'Tech tags on the company list' }, sel('Tech stack', 'fTech', offer.techs)),
    h('span', { title: 'Company size band (employees)' }, sel('Company size', 'fSize', offer.sizes)),
    h('span', { title: 'How the company says it works. Hybrid companies are not listed: Borderless is remote-only.' }, sel('Remote model', 'fRemote', REMOTE_FILTER)),
    h('span', { title: 'The job system applications go through (Greenhouse, Lever, Ashby…), from the board Borderless reads or the careers link' },
      sel('Job system', 'fAts', offer.systems)),
    h('label', { class: 'chk', title: 'You apply on the employer’s own job board or careers page, not through somebody else’s platform' }, hdr.direct, ' Applies direct to the employer'),
    h('div', { class: 'lbl', title: 'An employer shows when one of its roles passes all of these. Read from the postings with fixed rules; the company’s “Is it worth applying?” shows how.' }, 'Has a role with'),
    ...EFFORT_FILTERS.filter(([key]) => key !== 'fAge').map(([key, name, opts]) => h('span', { title: name }, sel(name, key, opts))),
  ], { cls: 'morefilt', label: 'More filters: stack, size, remote model, job system, and what applying asks' });
  headerEl.replaceChildren(
    h('a', { class: 'brand', href: '/', title: 'Back to the first view', onclick: (e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); goHome(); } }, 'BORDERLESS ', h('span', null, 'PULSE')),
    hdr.growth,
    h('input', { type: 'search', class: 'search', 'aria-label': 'Search companies', placeholder: `Search ${C.length} companies`, value: S.q, oninput: (e: InputEv) => searchFor(e.target.value), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing && typed) drawSearch(); } }),
    hdr.segs,
    h('span', { title: 'Companies with open roles of this kind right now. Read from job titles, no AI.' },
      sel('Role type', 'fCat', offer.cats)),
    // How new a role must be, in view: an old posting is the first thing to leave out (#512).
    h('span', { class: 'hage', title: AGE_TIP }, sel(AGE_NAME, 'fAge', AGES)),
    hdr.more,
    hdr.togs,
    hdr.clear,
    searches.menu,
    hdr.count);
  return headerEl;
}
export function renderHeader() {
  const pool = poolOf();
  const n = (k: string) => pool.filter((c) => c.status === k).length;
  hdr.segs.replaceChildren(...([['all', 'All', pool.length], ...Object.entries(STATUS).map(([k, v]): [string, string, number] => [k, v.tiny, n(k)])] as [string, string, number][]).map(([k, t, cnt]) =>
    h('button', { class: 'sg' + (S.fStatus === k ? ' on' : ''), 'aria-pressed': String(S.fStatus === k), title: STATUS[k]?.label ?? 'All companies', onclick: () => set({ fStatus: k, lim: 60 }) }, t, ' ', h('span', { class: 'm n' }, cnt))));
  const tog = (key: Toggle, label: string, title: string) => h('button', { class: 'sg' + (S[key] ? ' on' : ''), 'aria-pressed': String(S[key]), title, onclick: () => set({ [key]: !S[key], lim: 60 }) }, label);
  hdr.togs.replaceChildren(tog('fWatch', '★ Watchlist', 'Only companies you watch'), tog('fHiring', 'Hiring now', 'On: only companies with open roles right now, on their job board or read off their careers page. Off: also the ones with none, or none that could be read. A search and your watchlist always look at every company.'), tog('fListed', FOR_ME_LABEL, GREY_TIP), tog('fAbroad', ABROAD_LABEL, ABROAD_TIP), tog('fStartup', STARTUP_LABEL, STARTUP_TIP));
  for (const [el, key] of hdr.sels) if (el.value !== S[key]) el.value = S[key];
  const search = document.querySelector<HTMLInputElement>('header .search');
  if (search && search.value !== S.q) search.value = S.q;
  const act = activeFilters();
  hdr.direct.checked = S.fDirect;
  const adv = (['fTech', 'fSize', 'fRemote', 'fAts', 'fDirect', ...EFFORT_FILTERS.map(([k]) => k).filter((k) => k !== 'fAge')] as const).filter((k) => S[k] !== FILTERS[k]).length;
  hdr.moreN.textContent = adv ? ` ${adv}` : '';
  hdr.more.summaryEl.classList.toggle('on', adv > 0);
  hdr.clear.textContent = act.length ? `✕ Clear ${act.length} filter${act.length === 1 ? '' : 's'}` : 'No filters';
  hdr.clear.disabled = !act.length;
  hdr.clear.title = act.length ? 'Reset search, status, role type, posting age, stack, size, remote model, job system, what applying asks, toggles and sort' : 'Nothing to clear';
  hdr.growth.replaceChildren(growthEl(P.catalog, C.length));
  hdr.count.textContent = `as of ${fmtDay(P.asOf)} ${P.asOf.slice(0, 4)}`;
  hdr.count.title = P.lastScan ? `Last scan finished ${new Date(P.lastScan.finishedAt ?? '').toLocaleString()}` : 'No scan has finished yet';
}

/** "Showing 41 of 569 companies" and each applied filter with × under the header (#151). */
export function renderNote(list: Company[]) {
  const act = activeFilters();
  // The bar is always there, one line high, so adding a filter never pushes the page down (#194).
  noteEl.hidden = false;
  // The grey rows, and the way to leave them out (#421).
  const grey = S.fListed || jobsView() ? 0 : list.filter(nothing).length;
  const hide = grey ? h('span', null, h('span', { class: 'mut' }, `${grey} in grey ${grey === 1 ? 'has' : 'have'} no role for you. `), h('button', { class: 'lk', type: 'button', title: GREY_TIP, onclick: () => set({ fListed: true, lim: 60 }) }, 'Hide them')) : null;
  if (!act.length) {
    // Employers with nothing open are left out from the start (#261): say how many, and the way to them.
    const quiet = C.filter((c) => !away(c.id)).length - list.length;
    noteEl.replaceChildren(h('span', { class: 'mut' }, `Showing ${list.length} companies with open roles`, quiet ? ` · ${quiet} more have none, or none that could be read. ` : ''),
      ...(quiet ? [h('button', { class: 'lk', type: 'button', onclick: () => set({ fHiring: false, lim: 60 }) }, 'Show them too')] : []), ...(hide ? [hide] : []));
    return;
  }
  // The search box finds companies; a role title finds its roles in Opportunities (#150).
  const roles = S.q.trim() && S.view !== 'opportunities' ? rolesNamed(S.q) : null;
  noteEl.replaceChildren(...[h('strong', null, `Showing ${list.length} of ${C.length} companies`), need('searches').chips(),
    roles?.roles ? h('button', { class: 'lk', type: 'button', title: 'Search open roles by this title across every employer', onclick: () => { need('opps').now?.search(S.q.trim()); set({ q: '', view: 'opportunities', lim: 60 }); } },
      `${roles.roles} role${roles.roles === 1 ? '' : 's'} titled `, h('span', { 'data-private': '' }, `“${S.q.trim()}”`), ` at ${roles.employers} employer${roles.employers === 1 ? '' : 's'} →`) : null, effortWait(), hide].filter(Boolean) as Node[]);
}

/** The roles a title would find. Search roles may still have to load: the line is drawn again with them. */
function rolesNamed(q: string) {
  const opps = need('opps');
  if (!opps.now) opps.load().then(() => renderNote(filtered()), () => {});
  return opps.now?.count(q) ?? null;
}

// ---------- searching (#529) ----------
let drawSearch: () => void = () => {};
/** desktop.ts: how a search is drawn. */
export const onSearch = (draw: () => void) => { drawSearch = draw; };
let typed: ReturnType<typeof setTimeout> | undefined;
/** What is typed counts at once, for a reload and for anything else that draws the page; only the drawing waits for a pause. */
function searchFor(q: string) {
  place.pinned = null; place.back = null; // a filter changed, as in set()
  S.q = q; S.lim = 60;
  need('searches').track();
  clearTimeout(typed); typed = setTimeout(drawSearch, TYPING_MS);
}
/** Any drawing of the page has the search in it. */
export function searchDrawn() { clearTimeout(typed); typed = undefined; }
