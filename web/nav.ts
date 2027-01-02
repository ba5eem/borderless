// Top-level navigation (#147): six task areas instead of a row of a dozen view buttons.
//   Discover       Matrix, Ranking, Role types, Cards, Look ahead: employers first, with the charts folded
//   Watchlist      what changed at the employers you watch
//   Opportunities  open roles across employers, and ✦ Matches (the scored variant)
//   Applications   saved, preparing, submitted and follow-ups, with Stats and Focus
//   Career         your profile: how your words come across, your skills, what your search says (#398)
//   Intelligence   Compare, Trends, Skills, Hiring systems
// Settings, theme, layout, owner tools and help sit in one "More" menu; New jobs stays out as a
// notification. The phone layout (mobile.ts) uses the same areas as its tabs (#149).
//
// The area is always the one the current view belongs to, so a view set from anywhere (the tour,
// a shared Compare link) shows the right tab. Which view you last used in each area, and whether
// the charts are open, are remembered in this browser (localStorage, nothing personal); the saved
// layout (layout.ts) is never touched by folding the charts.

import { h } from './dom.ts';
import type { Kid } from './dom.ts';

export type Area = 'discover' | 'watchlist' | 'opportunities' | 'applications' | 'career' | 'intelligence';
/** The view last used in each area, and whether the charts are open. */
export interface NavPrefs { pick: Partial<Record<Area, string>>; charts: boolean }

export const AREAS: [area: Area, label: string, tip: string][] = [
  ['discover', 'Discover', 'Employers and their hiring, month by month. Matrix, Ranking, Role types, Cards or Look ahead.'],
  ['watchlist', 'Watchlist', 'What changed at the employers you watch since you last looked'],
  ['opportunities', 'Opportunities', 'Open roles across every employer, and ✦ Matches scored against your profile'],
  ['applications', 'Applications', 'Roles you saved, are preparing, applied to and need to follow up on, with Stats and Focus'],
  ['career', 'Career', 'Your career profile: how your résumés and LinkedIn come across, your skills, and what your own search says so far'],
  ['intelligence', 'Intelligence', 'Compare employers, hiring trends and the skills that keep coming up'],
];
export const AREA_VIEWS: Record<Area, [first: string, ...rest: string[]]> = {
  discover: ['matrix', 'rank', 'types', 'cards', 'ahead'],
  watchlist: ['watchlist'],
  opportunities: ['opportunities', 'matches'],
  applications: ['applications'],
  career: ['profile'],
  intelligence: ['compare', 'trends', 'skills', 'platforms'],
};
/** Phone tabs from before the areas, still in bookmarks and the iOS app. */
export const LEGACY_TABS: Record<string, Area> = { pulse: 'discover', matrix: 'discover', matches: 'opportunities' };

export const areaOf = (view: string): Area => (Object.keys(AREA_VIEWS) as Area[]).find((a) => AREA_VIEWS[a].includes(view)) ?? 'discover';

const KEY = 'borderless.nav';
/** Saved navigation with anything unknown dropped: { pick: { area: view }, charts }. */
export function cleanPrefs(x: { pick?: Record<string, any> | null; charts?: unknown } | null | undefined): NavPrefs {
  const pick: NavPrefs['pick'] = {};
  for (const [a, views] of Object.entries(AREA_VIEWS) as [Area, string[]][]) { const view = x?.pick?.[a]; if (views.includes(view)) pick[a] = view; }
  return { pick, charts: x?.charts === true };
}
/** The view an area opens on: the one you used last there, else its first. */
export const viewFor = (area: Area, prefs: NavPrefs): string => prefs.pick[area] ?? AREA_VIEWS[area]?.[0] ?? 'matrix';
export function loadPrefs() {
  try { return cleanPrefs(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return cleanPrefs(null); }
}
export function savePrefs(p: NavPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode: not remembered */ }
}
/** Notes the view last used in an area, and leaves the rest as another tab stored it (#553). */
export function keepView(area: Area, view: string) { const was = loadPrefs(); savePrefs({ ...was, pick: { ...was.pick, [area]: view } }); }

/**
 * A disclosure that pops over the page (a menu or the extra filters): closes on Escape, on a
 * click outside it, and after a click on one of its buttons when `closeOnClick`.
 */
export function popover(summary: Kid, kids: Kid, { cls = '', label, closeOnClick = false }: { cls?: string; label?: string; closeOnClick?: boolean } = {}) {
  const panel = h('div', { class: 'pop', role: 'group', 'aria-label': label });
  const sum = h('summary', { class: 'sg sm', 'aria-label': label }, summary);
  const el = h('details', { class: 'popd ' + cls }, sum, panel);
  panel.append(...[kids].flat().filter(Boolean) as Node[]);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.open) { e.stopPropagation(); el.open = false; sum.focus(); } });
  // Before the button acts: a dialog it opens gives the focus back to the menu, as the button is out of sight by then (#473).
  if (closeOnClick) panel.addEventListener('click', (e) => { if ((e.target as Element).closest('button, a')) sum.focus({ preventScroll: true }); }, true);
  if (closeOnClick) panel.addEventListener('click', (e) => { if ((e.target as Element).closest('button, a')) el.open = false; });
  document.addEventListener('click', (e) => { if (el.open && !el.contains(e.target as Node)) el.open = false; });
  return Object.assign(el, { panel, summaryEl: sum });
}

export interface NavContext {
  view: () => string;
  go: (view: string) => void;
  subs: Record<string, [label: string, tip: string]>;
  label?: (area: Area) => string | number | null | undefined;
  tools?: (area: Area) => Kid;
  notify: Kid;
  menu: Kid;
  /** The charts were shown or folded in another tab. */
  redraw?: () => void;
}
export type Nav = ReturnType<typeof createNav>;
/**
 * The desktop navigation bar. ctx:
 *   view()            the current view key
 *   go(view)          switch to a view (moves.ts keeps history, scroll and the company panel)
 *   subs              { view: [label, tip] } for the views shown as options inside an area
 *   label(area)       extra text for an area tab (the Watchlist's unread count), or null
 *   tools(area)       elements shown at the right of the bar for an area (Charts, Stats, Focus…)
 *   notify            elements always shown (New jobs)
 *   menu              elements in the More menu, in order
 * Returns { el, render, prefs, remember(view), setCharts(on) }.
 */
export function createNav(ctx: NavContext) {
  const prefs = loadPrefs();
  const tabs = new Map<Area, { b: HTMLButtonElement; n: HTMLElement }>();
  const tabsEl = h('nav', { class: 'areas', 'aria-label': 'Areas' }, AREAS.map(([k, t, tip]) => {
    const n = h('span', { class: 'm n' });
    const b = h('button', { class: 'area', type: 'button', title: tip, 'data-area': k, onclick: () => ctx.go(viewFor(k, prefs)) }, t, n);
    tabs.set(k, { b, n });
    return b;
  }));
  const subBtns = new Map<string, HTMLButtonElement>();
  const subEl = h('div', { class: 'segs subviews', role: 'group', 'aria-label': 'View' });
  const toolsEl = h('span', { class: 'navtools' });
  const menu = popover('☰ More', ctx.menu, { cls: 'navmenu', label: 'More: settings, theme, layout, help', closeOnClick: true });
  const el = h('div', { class: 'viewbar nav' }, tabsEl, subEl, toolsEl, h('span', { class: 'grow' }), ctx.notify, menu);
  let shownArea: Area | null = null;

  function sub(v: string) {
    let b = subBtns.get(v);
    if (!b) {
      const [t, tip] = ctx.subs[v] ?? [v, ''];
      subBtns.set(v, b = h('button', { class: 'sg sm', type: 'button', title: tip, 'data-view': v, onclick: () => ctx.go(v) }, t));
    }
    return b;
  }

  function render() {
    const view = ctx.view(), area = areaOf(view);
    for (const [k, { b, n }] of tabs) {
      b.classList.toggle('on', k === area);
      if (k === area) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      const extra = ctx.label?.(k);
      n.textContent = extra ? ` ${extra}` : '';
    }
    // Rebuilt only when the area changes, so the button you just pressed keeps the focus.
    if (shownArea !== area) {
      shownArea = area;
      const views = AREA_VIEWS[area];
      subEl.replaceChildren(...(views.length > 1 ? views.map(sub) : []));
      subEl.hidden = views.length < 2;
    }
    for (const [v, b] of subBtns) { b.classList.toggle('on', v === view); b.setAttribute('aria-pressed', String(v === view)); }
    toolsEl.replaceChildren(...[ctx.tools?.(area)].flat().filter(Boolean) as Node[]);
  }

  // Whether the charts show is one choice for every tab. The view last used in an area is each tab's own, and only the next
  // page to open starts from it (#553).
  addEventListener('storage', (e) => { if (e.key !== KEY) return; const { charts } = loadPrefs(); if (charts !== prefs.charts) { prefs.charts = charts; ctx.redraw?.(); } });
  return {
    el, render, prefs, menu,
    remember(view: string) { prefs.pick[areaOf(view)] = view; keepView(areaOf(view), view); },
    setCharts(on: boolean) { prefs.charts = !!on; savePrefs({ ...loadPrefs(), charts: prefs.charts }); },
  };
}

// ---------- crossing the phone breakpoint (#149) ----------
// Rotating a tablet or resizing a window reloads the page in the other layout. What you were
// doing goes along for this tab only (sessionStorage): the filters (job system included), the
// area and view, the company you opened on purpose, where the list was scrolled to and what had
// the keyboard focus.
const HANDOFF = 'borderless.filters';
export interface Handoff {
  /** The filters. A handoff from before the areas was these alone. */
  f?: Record<string, unknown>;
  view?: string | null;
  area?: string | null;
  sel?: string | null;
  /** The first company in view. */
  anchor?: string | null;
  focus?: string | null;
  lim?: number;
  /** Baby mode was on. Who cannot use their hands could not turn it on again. */
  baby?: 'on' | 'listening';
}
export function keepHandoff(state: Handoff) {
  try { sessionStorage.setItem(HANDOFF, JSON.stringify(state)); } catch { /* private mode */ }
}
export function takeHandoff(): Handoff | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(HANDOFF) ?? 'null');
    sessionStorage.removeItem(HANDOFF);
    return s && typeof s === 'object' ? s : null;
  } catch { return null; }
}
/** The saved filters that still fit the shared state S: same keys, same types. */
export function filtersFrom<T extends object>(saved: object | null | undefined, S: T, keys: readonly string[]): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys as (keyof T)[]) if (saved && typeof (saved as T)[k] === typeof S[k]) out[k] = (saved as T)[k];
  return out;
}
