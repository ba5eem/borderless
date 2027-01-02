// Loading the page again without losing your place: into the other layout when the window crosses the breakpoint, or onto a
// newer version of the site. Also the notices at the bottom of the window, where both offer it.

import { babyState } from './baby-host.ts';
import { MOBILE_Q } from './breakpoint.ts';
import { safeToReload, watchBuild } from './build.ts';
import { FILTERS, S } from './companies.ts';
import { LOCAL_MS } from './data.ts';
import { h } from './dom.ts';
import { tracker, writeMine } from './mine.ts';
import { filtersFrom, keepHandoff, takeHandoff } from './nav.ts';
import { layout } from './parts.ts';
import { shell } from './shell.ts';
import type { Handoff } from './nav.ts';
import type { Filters } from './types.ts';

// Phones and small tablets get the mobile layout (mobile.ts) over the same state. Crossing the
// breakpoint (#149) saves what is pending, then reloads the page in the other layout with the
// filters, area, opened company, scroll and focus of this tab (nav.ts).
// The notices at the bottom (app.css .bars, #539, #540): floats above, the banners under them. --bars is their height, for a page that scrolls behind them.
export const floats = h('div', { class: 'floats' });
const bars = h('div', { class: 'bars' }, floats);
export function notices() {
  new ResizeObserver(() => document.documentElement.style.setProperty('--bars', `${bars.offsetHeight}px`)).observe(bars);
  return bars;
}
/** Banners of a part that came later; they are empty until they have something to say. */
export const addNotices = (...banners: HTMLElement[]) => { bars.append(...banners); };
const KEEP = [...Object.keys(FILTERS), 'dem'] as (keyof Filters | 'dem')[];
/** What the page left for this one: taken by the layout that starts. */
export let handoff: Handoff | null = null;
/** Looks out for a newer version of the site. */
export let build: ReturnType<typeof watchBuild> | null = null;
async function flushSaves() {
  await Promise.race([Promise.all([writeMine(), tracker.flush?.()]).catch(() => {}), new Promise((r) => setTimeout(r, LOCAL_MS))]);
}
/** Loads the page again with this tab's filters, view and place: in the other layout after a crossing, or onto a new build. */
async function crossBreakpoint() {
  // A note being typed is in `mine` already; a debounced save would be lost by the reload.
  (document.activeElement as HTMLElement | null)?.blur?.();
  const state = shell?.handoff(), baby = babyState();
  keepHandoff({ f: Object.fromEntries(KEEP.map((k) => [k, S[k]])), ...state, ...(baby ? { baby } : {}) });
  await flushSaves();
  location.reload();
}
// What is under way is not thrown away because the window changed its size (#544): then a bar offers the other layout, and
// this one stays as long as you like. It waits under an open dialog, so what you do there comes first.
const barText = h('span');
const layoutBar = h('div', { class: 'build-bar', role: 'status' }, barText,
  h('button', { class: 'jb', type: 'button', onclick: () => { crossBreakpoint(); } }, 'Switch layout'), h('button', { class: 'lk', type: 'button', onclick: () => { layoutBar.remove(); } }, 'Not now'));
/** A field that loses nothing: the search goes along, and a choice was taken when it was made. */
const carried = (el: HTMLElement) => el.matches('select, [type=search], header .search, [type=checkbox], [type=radio], [type=range]');
function breakpointCrossed() {
  const phoneHere = !!shell?.phone;
  layoutBar.remove();
  if (MOBILE_Q.matches === phoneHere) return; // back to the width this layout is for
  if (safeToReload(document, carried) && !layout?.editing) { crossBreakpoint(); return; }
  barText.textContent = `The window is ${phoneHere ? 'wide enough for the full layout' : 'narrow enough for the phone layout'}. Switching loads the page again, which ends what is open or under way.`;
  floats.prepend(layoutBar);
}
/** The filters this tab had before it loaded itself again. */
export function restoreFilters() {
  handoff = takeHandoff();
  // Before areas the handoff was the filters alone.
  const f = handoff?.f ?? handoff;
  Object.assign(S, filtersFrom(f, S, KEEP));
}
/** Done with what the page left for this one. */
export const handoffDone = () => { handoff = null; };
/** From now on a window that crosses the breakpoint gets the other layout, and a tab left open across a deploy the new code, the same way (build.ts). */
export function watchLayout() {
  MOBILE_Q.addEventListener('change', breakpointCrossed);
  build = watchBuild({ reload: crossBreakpoint });
  floats.prepend(build.bar);
}
