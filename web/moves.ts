// Moving about on the desktop: which company and which view are open, the way back, and the places of the page they show in.

import { areaOf, AREA_VIEWS } from './nav.ts';
import { chat } from './talk.ts';
import { filtered, FILTERS, jobsView, S } from './companies.ts';
import { h } from './dom.ts';
import { landing } from './start-page.ts';
import { layout, nav } from './parts.ts';
import { render } from './shell.ts';
import { tracker } from './mine.ts';
import type { AppState } from './types.ts';

// The places of the page, in their order: what the filters show in a line, the charts, the list, and the side panel.
export const noteEl = h('div', { class: 'fnote', role: 'status' });
export const topEl = h('div', { class: 'top' });
export const mainEl = h('section', { class: 'main', 'data-pane': 'list', 'aria-label': 'Company hiring matrix' });
export const asideEl = h('aside', { 'data-pane': 'panel', 'aria-label': 'Company detail' });
/** Roles shown before “Show more”: the rest of the panel stays within reach below them. */
export const ROLES_FIRST = 15;

// Opening a company the filters hide (from the Watchlist, New jobs, Stats...) is a visit on
// purpose (issue #136): it stays open with a way back to the list as it was, until the filters
// change. Browser Back returns too.
// Beside the list of employers the panel is the one you picked. Elsewhere that is so only once you open one there (#434).
export const place = {
  /** You chose the company that is open; the page did not. */
  picked: false,
  /** The company open though the filters hide it. */
  pinned: null as string | null,
  back: null as { id: string | null; scroll: number } | null,
  /** A company opened outside Discover. */
  here: false,
};
/** Another company than before is in the panel, which starts from its top again. */
export function showCompany(id: string | null) { S.sel = id; S.roleLim = ROLES_FIRST; S.showClosed = false; }
/** The address says which company is open. */
export const noteAddress = () => history.replaceState(history.state, '', S.sel ? '#' + encodeURIComponent(S.sel) : location.pathname + location.search);
export function select(id: string, { push = true } = {}) {
  chat.leave(); // it was asked for from Chat
  // The company the page opened on by itself is one you looked at once you press it (#569).
  if (S.sel !== id || !tracker.viewedToday(id)) tracker.viewCompany(id);
  if (S.sel !== id) asideEl.scrollTop = 0;
  const outside = !jobsView() && !filtered().some((c) => c.id === id);
  if (outside && id !== place.pinned) {
    if (place.pinned === null) place.back = { id: S.sel, scroll: mainEl.scrollTop };
    place.pinned = id;
  } else if (!outside) { place.pinned = null; place.back = null; }
  place.here = areaOf(S.view) !== 'discover';
  showCompany(id); place.picked = true;
  if (outside && push) history.pushState({ view: S.view }, '', '#' + encodeURIComponent(id));
  else history.replaceState(history.state, '', '#' + encodeURIComponent(id));
  render();
  if (window.matchMedia('(max-width: 1100px)').matches) asideEl.scrollIntoView({ behavior: 'smooth' });
}
/** Back to the list and the company that was open before an out-of-filter visit. */
export function goBack() {
  const b = place.back;
  place.pinned = null; place.back = null; place.here = false;
  showCompany(b?.id ?? null);
  noteAddress();
  render();
  if (b) mainEl.scrollTop = b.scroll;
  mainEl.querySelector<HTMLElement>('tr.sel .rn')?.focus({ preventScroll: true });
}
/**
 * Switches view or area (#147). Filters, the open company and its panel stay; each view keeps
 * its own scroll, and browser Back returns to the view before.
 */
const viewScroll: Record<string, number> = {};
export function goView(view: string, { push = true } = {}) {
  chat.leave(); // it was asked for from Chat
  if (view === S.view) return;
  if (push) landing.noteFirst(view);
  viewScroll[S.view] = mainEl.scrollTop;
  nav?.remember(view);
  if (push) history.pushState({ view }, '', location.href);
  set({ view });
  mainEl.scrollTop = viewScroll[view] ?? 0;
}
/** The name at the top left (#338): the view the app opens on, from its top. Filters stay as you set them. */
export function goHome() {
  goView(landing.start() ?? AREA_VIEWS.discover[0]);
  mainEl.scrollTop = 0;
}
export function set(patch: Partial<AppState>) {
  if (Object.keys(patch).some((k) => k in FILTERS)) { place.pinned = null; place.back = null; }
  // The tour and links set a view directly; remember it as if chosen (#147).
  if (patch.view && patch.view !== S.view) nav?.remember(patch.view);
  if ('fAge' in patch) S.roleAge = null; // and so does the posting age
  if (patch.fCat !== undefined) S.roleCat = patch.fCat; // the role type you filter by carries into the company panel (#150)
  if (patch.view && patch.view !== S.view) { place.here = false; asideEl.scrollTop = 0; }
  Object.assign(S, patch); render();
}
/** What the side panel holds: a company; what to do next, in Career and Applications (#403); or nothing, and the page has the whole width. */
export function panelOf(): 'company' | 'next' | 'none' {
  const area = areaOf(S.view);
  return area === 'discover' || place.here || layout?.editing ? 'company' : area === 'career' || area === 'applications' ? 'next' : 'none';
}
/** What the desktop was showing: the company only if you opened it, the first row in view. */
export function desktopHandoff() {
  const top = mainEl.getBoundingClientRect().top;
  const anchor = [...mainEl.querySelectorAll<HTMLElement>('[data-co]')].find((r) => r.getBoundingClientRect().bottom > top + 30)?.dataset.co ?? null;
  const a = document.activeElement as HTMLElement | null;
  const focus = a?.matches?.('header .search') ? 'search' : a?.closest?.('[data-co]') ? `co:${a.closest<HTMLElement>('[data-co]')?.dataset.co}` : a?.dataset?.area ? `area:${a.dataset.area}` : null;
  return { view: S.view, area: areaOf(S.view), sel: place.picked || place.pinned ? S.sel : null, anchor, focus, lim: S.lim };
}
