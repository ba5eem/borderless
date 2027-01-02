// The desktop layout: starts it, draws its parts and keeps its address. The parts are in files of their own: header.ts, desktop-nav.ts,
// charts.ts, matrix.ts and company-panel.ts; moving between them is moves.ts. What it shares with the phone is services.ts.

import { have, need } from './parts.ts';
import { areaOf } from './nav.ts';
import { asideEl, desktopHandoff, goBack, goView, mainEl, noteAddress, noteEl, panelOf, place, select, set, showCompany, topEl } from './moves.ts';
import { chat } from './talk.ts';
import { away, filtered, jobsView, nothing, S, whileDrawing } from './companies.ts';
import { buildHeader, headerEl, onSearch, renderHeader, renderNote, searchDrawn } from './header.ts';
import { C, companyOf, inTime, P, whenIdle } from './data.ts';
import { companyEvidence, evidenceShort } from './evidence.ts';
import { createFilters, createServices, motive, openState } from './services.ts';
import { createDesktopNav } from './desktop-nav.ts';
import { createLayout } from './layout.ts';
import { createThemes } from './themes.ts';
import { createViews, VIEWS } from './views.ts';
import { currentId } from './merged.ts';
import { daysPanel, demandPanel, watchPanel } from './charts.ts';
import { drawAside, globe, onTracked, renderAside } from './company-panel.ts';
import { drawn, render, startDrawing, useShell } from './shell.ts';
import { h, mountDialog } from './dom.ts';
import { handoff, handoffDone, notices } from './layout-switch.ts';
import { installTips } from './tips.ts';
import { INTEL_VIEWS } from './intel.ts';
import { keepFocus, putChildren } from './keepfocus.ts';
import { landing } from './start-page.ts';
import { matrix } from './matrix.ts';
import { mine, tracker } from './mine.ts';
import { monLabel } from './constants.ts';
import { RELEASED, VERSION } from './version.js';
import { itemAt } from './sure.ts';
import { seenEl } from './seen.ts';
import type { Boot, Services } from './services.ts';
import type { Company } from './types.ts';
import type { createTour } from './tour.ts';
import type { IntelView } from './intel.ts';
import type { Shell } from './shell.ts';

const shell: Shell = {
  phone: false, set, show: goView, view: () => S.view, area: () => areaOf(S.view), roots: () => [], sheetOpen: () => false, handoff: desktopHandoff,
  draw: () => { searchDrawn(); keepFocus([headerEl, noteEl, need('nav').el, topEl, mainEl, asideEl], () => whileDrawing(drawPage)); },
  open(id, cat) { if (cat && cat !== 'all') S.roleCat = cat; select(id); },
  company: () => (panelOf() === 'company' ? S.sel : null),
  redrawCompany: renderAside, onTracked,
  onDetail: (id) => { if (S.sel === id) renderAside(); },
  onPulse(start) {
    // The company it opened on by itself is chosen again.
    if (C.some((c) => c.id === S.sel) && !(start && !place.picked)) return;
    S.sel = filtered()[0]?.id ?? null;
    if (start) noteAddress();
  },
};
/** What services.ts made; there before the page is drawn. */
let made: Services;
const views = createViews({ select: (id) => select(id), isWatched: (id) => !!mine.watch[id], selected: () => S.sel, more: render, nothing, monthLabel: (i) => monLabel(itemAt(P.months, i)), evidence: (c) => evidenceShort(companyEvidence(c, P.asOf)), seen: seenEl });

/** boot.ts: shows the page. */
export async function start(boot: Boot) {
  useShell(shell);
  createFilters(shell);
  await openState(boot);
  if (handoff?.view) S.view = handoff.view;
  else if (S.view !== 'compare') S.view = landing.start() ?? S.view;
  installTips();
  const layout = createLayout({ onChange: render, onShowTop: () => { const n = need('nav'); if (!n.prefs.charts) n.setCharts(true); } });
  have({ layout });
  await inTime(layout.load());
  openCompany();
  addEventListener('popstate', comeBack);
  tracker.onChange(() => { if (drawn && panelOf() === 'next') renderAside(); });
  const tour = lazyTour(() => ({ S, set, select, companies: () => C, isWatched: (id) => !!mine.watch[id] }));
  made = await createServices(shell, { tour });
  views.ahead = () => [made.ahead.view()];
  const themes = createThemes({ onChange: () => globe.redraw() });
  have({ themes });
  await made.ready(S.view);
  const nav = createDesktopNav(made, layout, themes);
  have({ nav });
  onSearch(drawSearch);
  boot.app.replaceChildren(buildHeader(), noteEl, nav.el, layout.editBar, topEl, h('div', { class: 'body' }, mainEl, layout.splitter, asideEl), notices(), footer());
  mountDialog(...made.dialogs(), layout.dialog, themes.dialog);
  startDrawing();
  made.opened();
  render();
  restoreView();
  boot.catchUp();
  await made.settle();
  // The number on Watchlist needs each watched employer's roles and news: fetched once, when the page has nothing else to do (#529).
  whenIdle().then(() => made.intel.watchlist.warm()).then(() => keepFocus([nav.el], () => nav.render())).catch(() => {});
}
/** The company the page opens on: the address names it, or what was open before a reload, or it is the first of the list. */
function openCompany() {
  let fromHash = '';
  try { fromHash = decodeURIComponent(location.hash.slice(1)); } catch { fromHash = ''; }
  if (handoff?.sel) fromHash = handoff.sel;
  fromHash = currentId(fromHash) ?? fromHash;
  S.sel = companyOf(fromHash)?.id ?? filtered()[0]?.id ?? null;
  place.picked = S.sel === fromHash;
  place.here = !!handoff?.sel && areaOf(S.view) !== 'discover';
  history.replaceState({ view: S.view }, '', S.sel ? '#' + encodeURIComponent(S.sel) : location.pathname + location.search);
  if (S.sel && !filtered().some((c) => c.id === S.sel)) place.pinned = S.sel; // a shared link opens that company
}
/** The browser's Back and Forward. */
function comeBack(e: PopStateEvent) {
  if (e.state?.view && e.state.view !== S.view) goView(e.state.view, { push: false });
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { /* ignore */ }
  if (place.pinned !== null && (!id || id === place.back?.id)) goBack();
  else if (C.some((c) => c.id === id) && id !== S.sel) select(id, { push: false });
}
/** After a breakpoint crossing: the same rows in view and the same thing focused (#149). */
function restoreView() {
  const s = handoff;
  handoffDone();
  if (!s) return;
  if (s.anchor) {
    const i = filtered().findIndex((c) => c.id === s.anchor);
    if (i >= S.lim) { S.lim = Math.ceil((i + 1) / 60) * 60; render(); }
    mainEl.querySelector(`[data-co="${CSS.escape(s.anchor)}"]`)?.scrollIntoView({ block: 'start' });
  }
  const f = s.focus ?? '';
  const el: HTMLElement | null = f === 'search' ? document.querySelector<HTMLElement>('header .search') : f.startsWith('co:') ? mainEl.querySelector(`[data-co="${CSS.escape(f.slice(3))}"]:is(button), [data-co="${CSS.escape(f.slice(3))}"] [data-co-open]`)
    : f.startsWith('area:') ? need('nav').el.querySelector(`[data-area="${CSS.escape(f.slice(5))}"]`) : null;
  el?.focus({ preventScroll: true });
}


/** Only what a search changes: the header's numbers, the note and the list; the charts and the company beside it when they are about others now. */
function drawSearch() {
  if (chat.isOpen) { render(); return; }
  searchDrawn();
  keepFocus([headerEl, noteEl, topEl, mainEl, asideEl], () => {
    const list = filtered(), before = S.sel;
    openShown(list);
    renderHeader();
    renderNote(list);
    if (charted && !(list.length === charted.length && list.every((c, i) => c === charted?.[i]))) renderCharts(list);
    renderMain(list);
    if (S.sel !== before || !S.sel) drawAside();
  });
}

/** Every part of the desktop page, for the state as it is. */
function drawPage() {
  const list = filtered();
  openShown(list);
  renderHeader();
  renderNote(list);
  renderCharts(list);
  need('nav').render();
  renderMain(list);
  drawAside();
}
function openShown(list: Company[]) {
  // A filter that hides the open company opens the first one it shows instead, so the
  // panel never describes a company the list no longer has (issues #68, #69).
  // With no match at all the panel says so rather than keep the last company (#136).
  // One you just hid stays open, so you can note its limit or take it back (#296).
  if (!jobsView() && S.sel !== place.pinned && !list.some((c) => c.id === S.sel) && !(away(S.sel) && place.picked)) {
    showCompany(list[0]?.id ?? null);
    noteAddress();
    asideEl.scrollTop = 0;
  }
}
/** The companies the charts above the list are about, while they are shown. */
let charted: Company[] | null = null;
function renderCharts(list: Company[]) {
  // The charts belong to Discover and fold away there; folding never changes the saved layout.
  const charts = areaOf(S.view) === 'discover' && (need('nav').prefs.charts || need('layout').editing);
  const panels = charts ? need('layout').arrange('top', { demand: () => demandPanel(list), watch: watchPanel, days: () => daysPanel(list) }) : [];
  charted = panels.length ? list : null;
  topEl.hidden = !panels.length;
  // A variable, not an inline grid, so the narrow-screen rule can still stack the panels (#101).
  topEl.style.setProperty('--top-cols', panels.map(([id]) => (id === 'demand' ? 'minmax(0, 1.35fr)' : 'minmax(0, 1fr)')).join(' '));
  topEl.replaceChildren(...panels.map(([, make]) => make()));
  need('layout').decorate(topEl, 'top');
}
function renderMain(list: Company[]) {
  mainEl.setAttribute('aria-label', S.view === 'matches' ? 'Roles matched to your profile' : S.view === 'opportunities' ? 'Open roles across employers' : S.view === 'applications' ? 'Your applications' : [...VIEWS, ...INTEL_VIEWS].find(([k]) => k === S.view)?.[2] ?? 'Company hiring matrix');
  const { ai, intel, opps } = made;
  const body = S.view === 'matches' ? ai.matches.view((m) => m.view()) : S.view === 'opportunities' ? opps.view((o) => o.view()) : S.view === 'applications' ? appsView()
    : intel.views[S.view as IntelView] ? intel.views[S.view as IntelView](list) : views[S.view]?.(list) ?? matrix(list);
  // The Claude key prompt and run status sit with the roles they are about, not above every view.
  const runbar = areaOf(S.view) === 'opportunities' ? ai.bar : null;
  putChildren(mainEl, ([runbar, body] as unknown[]).flat(Infinity).filter(Boolean) as Node[]);
}

/** The Applications area: the workspace (applications.ts) with Stats and Focus in the bar. */
function appsView() {
  return h('div', { class: 'apps-view' },
    h('div', { class: 'vhead' }, h('strong', null, 'Applications'), h('span', { class: 'mut' }, ' · kept in this browser only. Only roles you confirm count as applied; opening or saving one never does.')),
    made.area.view(({ apps }) => { apps.render(); return apps.el; }));
}

/** The tour, loaded when it starts: from Help, or a /?tour link. */
function lazyTour(ctx: () => Parameters<typeof createTour>[0]) {
  let t: ReturnType<typeof createTour> | null = null;
  const get = async () => (t ??= (await import('./tour.ts')).createTour(ctx()));
  return {
    start: async () => (await get()).start(),
    maybeAutoStart: async () => (new URLSearchParams(location.search).has('tour') ? (await get()).maybeAutoStart() : false),
  };
}

function footer() {
  return h('footer', { class: 'appfoot' },
    h('span', { class: 'pr' }, h('span', null, 'Free'), h('span', null, 'No AI required'), h('span', null, 'No tracking'), h('span', null, 'Open source')),
    h('nav', { 'aria-label': 'Site' },
      h('button', { class: 'lk', type: 'button', onclick: () => need('help').open() }, 'Help'),
      h('a', { href: '/features' }, 'Features'),
      h('a', { href: '/about' }, 'About'),
      h('a', { href: '/privacy' }, 'Privacy'),
      h('a', { href: '/terms' }, 'Terms'),
      h('a', { href: 'https://github.com/ba5eem/borderless', target: '_blank', rel: 'noopener noreferrer' }, 'Source')),
    motive,
    h('span', { class: 'by' }, 'Built by ', h('a', { href: 'https://cyclebyte.dev', target: '_blank', rel: 'noopener' }, 'Cyclebyte')),
    h('a', { class: 'ver', href: '/changelog', title: `Borderless v${VERSION}, released ${RELEASED}. See what is new.` }, `v${VERSION}`));
}
