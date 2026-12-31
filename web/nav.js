// Top-level navigation (#147): five task areas instead of a row of a dozen view buttons.
//   Discover       Matrix, Ranking, Role types, Cards, Look ahead: employers first, with the charts folded
//   Watchlist      what changed at the employers you watch
//   Opportunities  open roles across employers, and ✦ Matches (the scored variant)
//   Applications   saved, preparing, submitted and follow-ups, with Stats and Focus
//   Intelligence   Compare, Trends, Skills
// Settings, theme, layout, owner tools and help sit in one "More" menu; New jobs stays out as a
// notification. The phone layout (mobile.js) uses the same areas as its tabs (#149).
//
// The area is always the one the current view belongs to, so a view set from anywhere (the tour,
// a shared Compare link) shows the right tab. Which view you last used in each area, and whether
// the charts are open, are remembered in this browser (localStorage, nothing personal); the saved
// layout (layout.js) is never touched by folding the charts.

import { h } from './dom.js';

export const AREAS = [
  ['discover', 'Discover', 'Employers and their hiring, month by month. Matrix, Ranking, Role types, Cards or Look ahead.'],
  ['watchlist', 'Watchlist', 'What changed at the employers you watch since you last looked'],
  ['opportunities', 'Opportunities', 'Open roles across every employer, and ✦ Matches scored against your profile'],
  ['applications', 'Applications', 'Roles you saved, are preparing, applied to and need to follow up on, with Stats and Focus'],
  ['intelligence', 'Intelligence', 'Compare employers, hiring trends and the skills that keep coming up'],
];
export const AREA_VIEWS = {
  discover: ['matrix', 'rank', 'types', 'cards', 'ahead'],
  watchlist: ['watchlist'],
  opportunities: ['opportunities', 'matches'],
  applications: ['applications'],
  intelligence: ['compare', 'trends', 'skills'],
};
/** Phone tabs from before the areas, still in bookmarks and the iOS app. */
export const LEGACY_TABS = { pulse: 'discover', matrix: 'discover', matches: 'opportunities' };

export const areaOf = (view) => Object.keys(AREA_VIEWS).find((a) => AREA_VIEWS[a].includes(view)) ?? 'discover';

const KEY = 'borderless.nav';
/** Saved navigation with anything unknown dropped: { pick: { area: view }, charts }. */
export function cleanPrefs(x) {
  const pick = {};
  for (const [a, views] of Object.entries(AREA_VIEWS)) if (views.includes(x?.pick?.[a])) pick[a] = x.pick[a];
  return { pick, charts: x?.charts === true };
}
/** The view an area opens on: the one you used last there, else its first. */
export const viewFor = (area, prefs) => prefs.pick[area] ?? AREA_VIEWS[area]?.[0] ?? 'matrix';
export function loadPrefs() {
  try { return cleanPrefs(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return cleanPrefs(null); }
}
export function savePrefs(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode: not remembered */ }
}

/**
 * A disclosure that pops over the page (a menu or the extra filters): closes on Escape, on a
 * click outside it, and after a click on one of its buttons when `closeOnClick`.
 */
export function popover(summary, kids, { cls = '', label, closeOnClick = false } = {}) {
  const panel = h('div', { class: 'pop', role: 'group', 'aria-label': label });
  const sum = h('summary', { class: 'sg sm', 'aria-label': label }, summary);
  const el = h('details', { class: 'popd ' + cls }, sum, panel);
  panel.append(...[kids].flat().filter(Boolean));
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.open) { e.stopPropagation(); el.open = false; sum.focus(); } });
  if (closeOnClick) panel.addEventListener('click', (e) => { if (e.target.closest('button, a')) el.open = false; });
  document.addEventListener('click', (e) => { if (el.open && !el.contains(e.target)) el.open = false; });
  return Object.assign(el, { panel, summaryEl: sum });
}

/**
 * The desktop navigation bar. ctx:
 *   view()            the current view key
 *   go(view)          switch to a view (app.js keeps history, scroll and the company panel)
 *   subs              { view: [label, tip] } for the views shown as options inside an area
 *   label(area)       extra text for an area tab (the Watchlist's unread count), or null
 *   tools(area)       elements shown at the right of the bar for an area (Charts, Stats, Focus…)
 *   notify            elements always shown (New jobs)
 *   menu              elements in the More menu, in order
 * Returns { el, render, prefs, remember(view), setCharts(on) }.
 */
export function createNav(ctx) {
  const prefs = loadPrefs();
  const tabs = new Map();
  const tabsEl = h('nav', { class: 'areas', 'aria-label': 'Areas' }, AREAS.map(([k, t, tip]) => {
    const n = h('span', { class: 'm n' });
    const b = h('button', { class: 'area', type: 'button', title: tip, 'data-area': k, onclick: () => ctx.go(viewFor(k, prefs)) }, t, n);
    tabs.set(k, { b, n });
    return b;
  }));
  const subBtns = new Map();
  const subEl = h('div', { class: 'segs subviews', role: 'group', 'aria-label': 'View' });
  const toolsEl = h('span', { class: 'navtools' });
  const menu = popover('☰ More', ctx.menu, { cls: 'navmenu', label: 'More: settings, theme, layout, help', closeOnClick: true });
  const el = h('div', { class: 'viewbar nav' }, tabsEl, subEl, toolsEl, h('span', { class: 'grow' }), ctx.notify, menu);
  let shownArea = null;

  function sub(v) {
    if (!subBtns.has(v)) {
      const [t, tip] = ctx.subs[v] ?? [v, ''];
      subBtns.set(v, h('button', { class: 'sg sm', type: 'button', title: tip, 'data-view': v, onclick: () => ctx.go(v) }, t));
    }
    return subBtns.get(v);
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
    toolsEl.replaceChildren(...[ctx.tools?.(area)].flat().filter(Boolean));
  }

  return {
    el, render, prefs, menu,
    remember(view) { prefs.pick[areaOf(view)] = view; savePrefs(prefs); },
    setCharts(on) { prefs.charts = !!on; savePrefs(prefs); },
  };
}

// ---------- crossing the phone breakpoint (#149) ----------
// Rotating a tablet or resizing a window reloads the page in the other layout. What you were
// doing goes along for this tab only (sessionStorage): the filters (job system included), the
// area and view, the company you opened on purpose, where the list was scrolled to and what had
// the keyboard focus.
const HANDOFF = 'borderless.filters';
export function keepHandoff(state) {
  try { sessionStorage.setItem(HANDOFF, JSON.stringify(state)); } catch { /* private mode */ }
}
export function takeHandoff() {
  try {
    const s = JSON.parse(sessionStorage.getItem(HANDOFF) ?? 'null');
    sessionStorage.removeItem(HANDOFF);
    return s && typeof s === 'object' ? s : null;
  } catch { return null; }
}
/** The saved filters that still fit the shared state S: same keys, same types. */
export function filtersFrom(saved, S, keys) {
  const out = {};
  for (const k of keys) if (saved && typeof saved[k] === typeof S[k]) out[k] = saved[k];
  return out;
}
