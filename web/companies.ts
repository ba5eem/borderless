// Which companies the filters show, in which order, and why a row is grey: one answer for the desktop, the phone, the charts
// and every part that asks. S is what you set; it is kept over a reload (searches.ts) and never sent anywhere.

import { appliesDirect, bySize, hiringShows, SORTS } from './listing.ts';
import { ABROAD_LABEL } from './uscitizen.ts';
import { byScore, EFFORT_FILTERS, EFFORT_SORTS, filtersOn, rolePasses } from './effort.ts';
import { CATEGORIES } from './categories.ts';
import { CAT_LABEL, REMOTE_FILTER, SIZES, STATUS } from './constants.ts';
import { createEffortUI } from './effort-ui.ts';
import { C, details, P } from './data.ts';
import { FOR_ME_LABEL, listedShows, nothingToList, whereTally } from './where.ts';
import { h } from './dom.ts';
import { isRemoteRole, PLATFORM } from './jobui.ts';
import { mine, tracker } from './mine.ts';
import { ai, need } from './parts.ts';
import { render } from './shell.ts';
import { STARTUP_LABEL } from './startup.ts';
import type { AppState, Company, Filters } from './types.ts';

export const FILTERS: Filters = { q: '', fStatus: 'all', fCat: 'all', fTech: 'all', fSize: 'all', fRemote: 'all', fAts: 'all', fWatch: false, fHiring: true, fListed: false, fAbroad: false, fStartup: false, fDiff: 'all', fDegree: 'all', fYears: 'all', fLetter: 'all', fTest: 'all', fTime: 'all', fMatch: 'all', fPlace: 'all', fAge: 'all', fDirect: false, sort: 'open' };
export const S: AppState = { ...FILTERS, view: 'matrix', sel: null, lim: 60, dem: 'shown', hideApplied: false, showClosed: false, roleCat: 'all', roleAge: null, showReported: false };
// Views that list roles rather than companies: the company panel follows your clicks there.
export const jobsView = () => S.view === 'matches' || S.view === 'opportunities' || S.view === 'applications';
export const activeFilters = () => (Object.keys(FILTERS) as (keyof Filters)[]).filter((k) => S[k] !== FILTERS[k]);

/** What the header says for "All", "Sourced"…: the companies there are before the status is chosen. */
export const poolOf = () => C.filter((c) => hiringShows(c, S) && listed(c) && !away(c.id));

/** How many companies use each tool, have open roles of each kind and apply through each job system: what the filters offer, most first. */
export function filterOptions() {
  const count = (of: (c: Company) => string[]) => { const n = new Map<string, number>(); for (const c of C) for (const k of of(c)) n.set(k, (n.get(k) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); };
  const cats = new Map(count((c) => Object.keys(c.cats ?? {})));
  return {
    techs: [['all', 'Any stack'], ...count((c) => c.tech).slice(0, 16).map(([t]): Option => [t, t])] as Option[],
    cats: [['all', 'Any role type'], ...CATEGORIES.filter((c) => cats.has(c.key)).map((c): Option => [c.key, `${c.label} · ${cats.get(c.key)}`])] as Option[],
    sizes: [['all', 'Any size'], ...SIZES.map((s): Option => [s, s])] as Option[],
    systems: [['all', 'Any job system'], ...count((c) => c.ats).map(([k, n]): Option => [k, `${PLATFORM[k] ?? k} · ${n}`]), ['none', 'Careers page only']] as Option[],
  };
}
type Option = [value: string, label: string];

function remoteMatches(c: Company) {
  if (S.fRemote === 'all') return true;
  if (S.fRemote === 'remote') return c.remote === 'fully_remote' || c.remote === 'remote_first';
  if (S.fRemote === 'unknown') return !c.remote;
  return c.remote === S.fRemote;
}

/** An employer you hid (avoid.ts, #296) is in no list. */
export const away = (id: string | null) => !!tracker.data.away?.[id ?? ''];
/**
 * With the grey ones left out (#421). An employer that turns grey only once its own roles are here stays while it is
 * open, so the company you just clicked does not vanish under you.
 */
export const listed = (c: Company) => !S.fListed || (c.id === S.sel && !nothingToList(c.reach, ai?.profile)) || listedShows(nothing(c), S);
// Is it worth applying? (#501) Worked out from the open roles, in this browser.
export const effort = createEffortUI({ ai: () => ai, today: () => P.asOf, companies: () => C, cat: () => S.fCat, detail: (id) => details.get(id), openPrefs: () => need('prefs').open(), redraw: render });
/** One of its roles passes every filter about applying. Until the roles are here nobody is left out, and the page says so. */
function rolesPass(c: Company) {
  const x = effort.index.of(c);
  return !x || x.roles.some((r) => rolePasses(r.role, r.score, S));
}
/** The employers the filters show, sorted. hiring: false leaves Hiring now out of it (Look ahead). */
export function filtered({ hiring = true } = {}) {
  const q = S.q.trim().toLowerCase(), byRoles = filtersOn(S).length > 0;
  const L = C.filter((c) => !away(c.id) && (!q || c.name.toLowerCase().includes(q) || c.id.includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q)))
    && (S.fStatus === 'all' || c.status === S.fStatus) && (S.fTech === 'all' || c.tech.includes(S.fTech))
    && (S.fSize === 'all' || c.size === S.fSize) && remoteMatches(c) && (S.fCat === 'all' || (c.cats?.[S.fCat] ?? 0) > 0)
    && (S.fAts === 'all' || (S.fAts === 'none' ? !c.ats.length : c.ats.includes(S.fAts)))
    && (!S.fWatch || mine.watch[c.id]) && (!hiring || hiringShows(c, S)) && listed(c) && (!S.fAbroad || c.us?.abroad) && (!S.fStartup || c.startup) && (!S.fDirect || appliesDirect(c)) && (!byRoles || rolesPass(c)));
  const score = EFFORT_SORTS[S.sort];
  if (score) return L.sort((a, b) => byScore(effort.index.of(a)?.[score.by] ?? null, effort.index.of(b)?.[score.by] ?? null, score.high) || a.name.localeCompare(b.name));
  const num = (v: number | null | undefined) => (v === null || v === undefined ? -1 : v);
  const by = ({
    open: (a, b) => num(b.open) - num(a.open),
    new: (a, b) => num(b.new30) - num(a.new30) || num(b.open) - num(a.open),
    recent: (a, b) => b.recent3 - a.recent3,
    fit: (a, b) => num(b.fit) - num(a.fit) || num(b.open) - num(a.open),
    updated: (a, b) => (b.updated || '').localeCompare(a.updated || ''),
    size: (a, b) => bySize(a, b),
    sizeUp: (a, b) => bySize(a, b, { smallest: true }),
    name: () => 0,
  } as Record<string, (a: Company, b: Company) => number>)[S.sort];
  return L.sort((a, b) => by?.(a, b) || a.name.localeCompare(b.name));
}

let checkedWorldwide = new Set<string>(); // employers with a role a check found open worldwide, read once per drawing
let noneFor: Map<Company, string | null> | null = null; // while the page is drawn, which asks several times for each row (#537)
/** Runs a drawing of the page: what it asks for every row is worked out once. */
export function whileDrawing(draw: () => void) {
  checkedWorldwide = ai?.worldwideAt() ?? new Set();
  noneFor = new Map();
  try { draw(); } finally { noneFor = null; }
}
/**
 * Why none of a company's open roles would be listed for you, or null (#410): its row is grey, so you can pass it by.
 * From the counts in the list; from its own roles once they are here.
 */
export function nothing(c: Company): string | null {
  if (!noneFor) return worthNothing(c);
  let none = noneFor.get(c);
  if (none === undefined) noneFor.set(c, none = worthNothing(c));
  return none;
}
function worthNothing(c: Company): string | null {
  const d = details.get(c.id);
  if (d?.open?.length && c.tracked === 'board') {
    const t = whereTally(ai?.profile);
    if (d.open.some((j) => isRemoteRole(j) && t.keep({ label: ai?.labelOf(j.id) ?? null, location: j.location, workplace: j.workplace, limit: j.facts?.limit ?? null }))) return null;
    return nothingToList(c.reach, ai?.profile) ?? 'None of its open roles is listed with your Where choice.';
  }
  return checkedWorldwide.has(c.id) ? null : nothingToList(c.reach, ai?.profile);
}

/** How a filter reads in the applied-filter chips and saved searches. */
export function filterLabel(k: string, v: string): string {
  const asked = EFFORT_FILTERS.find(([key]) => key === k);
  if (asked) return `${asked[1]}: ${asked[2].find(([o]) => o === v)?.[1] ?? v}`;
  return ({
    q: () => `“${String(v).trim()}”`, fStatus: () => STATUS[v]?.label ?? v, fCat: () => CAT_LABEL[v] ?? v, fTech: () => `Stack: ${v}`, fSize: () => `${v} employees`,
    fRemote: () => REMOTE_FILTER.find(([k2]) => k2 === v)?.[1] ?? v, fAts: () => (v === 'none' ? 'Careers page only' : PLATFORM[v] ?? v), fWatch: () => 'Watchlist', fHiring: () => (v ? 'Hiring now' : 'Including employers with nothing open'), fListed: () => FOR_ME_LABEL, fAbroad: () => ABROAD_LABEL, fStartup: () => STARTUP_LABEL, fDirect: () => 'Applies direct',
    sort: () => `Sorted by ${SORTS.find(([k2]) => k2 === v)?.[1] ?? v}`,
  } as Record<string, (() => string) | undefined>)[k]?.() ?? `${k}: ${v}`;
}
/** Said while a filter or sort needs the open roles and they are not here. */
export const effortWait = () => ((filtersOn(S).length || EFFORT_SORTS[S.sort]) && effort.state() !== 'ready' ? h('span', { class: 'mut' }, effort.waitText()) : null);
export const GREY_TIP = 'Only companies with a role listed for you. Leaves out the grey ones: none of their open roles is listed with your Where choice (office or hybrid, or limited to places you did not ask for). A search and your watchlist still find them.';
