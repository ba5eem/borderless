// A view whose code loads when it is first shown (#530), so that the first visit downloads only what its screen needs.
// While it is on its way the view says so; when it does not come, it says that and has a button to try again. Popups are in
// ondemand.ts. After a deploy the old file is gone: build.ts notices that and offers the new version.

import { h } from './dom.ts';

export interface Later<T> {
  /** The part, once it is here. */
  readonly now: T | null;
  /** Fetches it before it is asked for, or for what is more than showing it. It rejects when the download fails; the next call tries again. */
  load(): Promise<T>;
  /** What `draw` makes of it, or that it is on its way, or that it did not come. */
  view<V>(draw: (it: T) => V): V | HTMLElement;
}

/** `drawAgain` draws the page again: it is called once the part is here, and when it did not come. */
export function later<T>(get: () => Promise<T>, drawAgain: () => void): Later<T> {
  let it: T | null = null, going: Promise<T> | null = null, asked = false, failed = false;
  const load = () => (going ??= get().then((x) => (it = x), (err) => { going = null; throw err; }));
  const ask = () => { asked = true; failed = false; load().catch((err) => { failed = true; console.warn(err); }).finally(() => { asked = false; drawAgain(); }); };
  return {
    get now() { return it; },
    load,
    view(draw) {
      if (it) return draw(it);
      if (!asked && !failed) ask();
      // As tall as the window, so what is under it does not come up and go down again.
      return failed ? h('div', { class: 'intel later' }, h('div', { class: 'wempty' }, h('p', { role: 'alert' }, 'This view could not be loaded. Check your connection.'), h('button', { class: 'jb', type: 'button', onclick: () => { ask(); drawAgain(); } }, 'Try again')))
        : h('div', { class: 'loading later', role: 'status' }, 'Loading…');
    },
  };
}
