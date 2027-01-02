// A tab left open across a deploy keeps running the code it loaded, so a fix (a filter, a count)
// never reaches it until a reload. This asks the server which build it serves (/api/build, a hash
// of web/) when the tab comes back into view and every few minutes, and once it changes:
//   - coming back to the tab with nothing open, being typed or under way: reload onto the new code at once,
//     keeping the view and filters (the same handoff as crossing the phone breakpoint);
//   - otherwise: a bar with a Reload button, and the reload waits for the next return to the tab.
// A part that loads on demand is a file of the build this tab came with (js/). When the server no longer has
// it, there is a new build, so that is asked at once (#346).
// While stale, `stale` is true so popups such as New jobs wait rather than show old results.

import { h } from './dom.ts';
import { activeEl } from './keepfocus.ts';
import { underHold } from './modes.ts';

const EVERY_MS = 10 * 60_000;

/**
 * Runs fn about every ms, each wait up to a fifth shorter or longer, so that tabs opened or
 * reloaded together do not go on asking the server together (#347). → stop()
 */
export function repeat(fn: () => void, ms: number, random = Math.random): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const next = () => { timer = setTimeout(() => { next(); fn(); }, ms * (0.8 + 0.4 * random())); };
  next();
  return () => clearTimeout(timer);
}

async function fetchBuild(): Promise<string | null> {
  try {
    const r = await fetch('/api/build', { cache: 'no-store' });
    if (!r.ok) return null;
    const d = await r.json();
    return typeof d?.build === 'string' && d.build ? d.build : null;
  } catch { return null; }
}

/** What is open over the page: a dialog, the tour, the tool that picks parts for an issue, or Baby mode. */
const OPEN = 'dialog[open], .tour:not([hidden]), .picker, .hf';
/**
 * Nothing would be lost by reloading now: nothing open over the page, no field being typed in and nothing held. The phone
 * layout is in a shadow root, so its sheets and fields are looked for there (#544). `carried`: this field goes along.
 */
export function safeToReload(doc: Document = document, carried: (field: HTMLElement) => boolean = () => false): boolean {
  if (underHold() || doc.querySelector(OPEN) || doc.querySelector('.mb-host')?.shadowRoot?.querySelector('.sheet.open')) return false;
  const a = activeEl(doc);
  return !(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !carried(a));
}

/**
 * The page came just as a new version went live, and a file it names is gone already (#346): it is asked for once more, and no
 * more than once. theme.js does the same for the first script. → whether it is on its way
 */
export function askOnceMore(): boolean {
  if (history.state?.again) return false;
  history.replaceState({ ...history.state, again: true }, '');
  location.reload();
  return true;
}

export interface BuildOptions { reload: () => unknown; fetchFn?: () => Promise<string | null>; doc?: Document; every?: number }
/**
 * Starts watching. reload() saves what is pending and reloads (layout-switch.ts). Returns { bar, stale }.
 * fetchFn and doc are for tests.
 */
export function watchBuild({ reload, fetchFn = fetchBuild, doc = document, every = EVERY_MS }: BuildOptions = {} as BuildOptions) {
  let loaded: string | null = null, stale = false, reloading = false;
  const bar = h('div', { class: 'build-bar', role: 'status', hidden: '' },
    h('span', null, 'Borderless was updated. Reload to get the latest filters and fixes.'),
    h('button', { class: 'jb', type: 'button', onclick: () => go() }, 'Reload'));

  function go() {
    if (reloading) return;
    reloading = true;
    Promise.resolve(reload()).catch(() => { reloading = false; });
  }

  async function check({ returning = false } = {}) {
    const b = await fetchFn();
    if (!b) return;
    if (loaded === null) { loaded = b; return; }
    if (b === loaded) return;
    stale = true;
    if (returning && safeToReload(doc)) return go();
    bar.hidden = false;
  }

  check();
  if (typeof PerformanceObserver !== 'undefined') {
    const gone = (e: PerformanceEntry) => (e as PerformanceResourceTiming).responseStatus === 404 && /\/js\/[^/]+\.js$/.test(e.name);
    new PerformanceObserver((list) => { if (list.getEntries().some(gone)) check(); }).observe({ type: 'resource' });
  }
  const stop = repeat(() => { if (doc.visibilityState === 'visible') check(); }, every);
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState !== 'visible') return;
    if (stale && safeToReload(doc)) return go();
    check({ returning: true });
  });

  return { bar, get stale() { return stale; }, check, stop };
}
