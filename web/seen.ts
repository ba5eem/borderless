// A small eye beside the companies you opened today (#569), so that a list you search again and again says which you have looked
// at. From what the tracker counts already (which companies you opened, and when); gone the next day, the day where you are.
//
// The place for it is always there, so a name does not move when it comes. It is set in the lists as they stand, as most of
// what changes it does not draw them again: coming back to the phone's list, another tab, midnight.

import { h } from './dom.ts';
import { localDay } from './browser-safe.ts';
import { tracker } from './mine.ts';
import { shell } from './shell.ts';

const NS = 'http://www.w3.org/2000/svg';
/** What a row says that is read out as one thing. */
const WORDS = ', opened today';

function eye() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M1.2 8C2.9 5 5.2 3.5 8 3.5S13.1 5 14.8 8C13.1 11 10.8 12.5 8 12.5S2.9 11 1.2 8Z', 'M8 6a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z']) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

/** The sign by itself, for the line that says what it means. */
export const seenSign = () => h('span', { class: 'seen on', 'aria-hidden': 'true' }, eye());
/** The mark of a company in a list, and its place while there is none. */
export const seenEl = (id: string) => h('span', { class: 'seen' + (tracker.viewedToday(id) ? ' on' : ''), 'data-seen': id, role: 'img', 'aria-label': 'Opened today', title: 'You opened this company today' }, eye());
/** For a row with an aria-label, which is read in place of what is in it. */
export const seenLabel = (id: string, label: string) => label.replace(WORDS, '') + (tracker.viewedToday(id) ? WORDS : '');

/** Sets every mark on the page as it is now. */
export function markSeen() {
  for (const root of [document, ...(shell?.roots() ?? [])]) {
    for (const el of root.querySelectorAll<HTMLElement>('[data-seen]')) {
      const id = el.dataset.seen ?? '', row = el.closest('button[aria-label]');
      el.classList.toggle('on', tracker.viewedToday(id));
      row?.setAttribute('aria-label', seenLabel(id, row.getAttribute('aria-label') ?? ''));
    }
  }
}

/** Keeps them true: what another tab opened, and the next day. */
export function watchSeen() {
  let day = localDay();
  const look = () => { if (day === localDay()) return; day = localDay(); markSeen(); };
  tracker.onChange(markSeen);
  setInterval(look, 30_000);
  // A computer that slept through midnight.
  document.addEventListener('visibilitychange', look);
  addEventListener('focus', look);
}
