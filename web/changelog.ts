// The /changelog page (#326): what is new in this version, then every version before it on one
// line of time. The entries are in changelog-data.ts.

import { h } from './dom.ts';
import { CHANGES, KINDS } from './changelog-data.ts';
import type { Kind, Release } from './changelog-data.ts';

const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const id = (r: Release) => `v${r.version}`;
const ORDER = Object.keys(KINDS) as Kind[];

/** The changes of one version: new things first, then better ones, then repairs. */
const items = (r: Release) => h('ul', { class: 'cl-items' }, ORDER.flatMap((k) => r.items.filter(([kind]) => kind === k))
  .map(([kind, text]) => h('li', null, h('b', { class: 'cl-k k-' + kind }, KINDS[kind]), h('span', null, text))));

const now = document.getElementById('now'), past = document.getElementById('past');
const [latest, ...older] = CHANGES;
if (now && past && latest) {
  now.replaceChildren(h('article', { class: 'cl-now', id: id(latest) },
    h('header', null, h('span', { class: 'cl-v' }, latest.version), h('div', null, h('h2', null, latest.title), h('p', { class: 'cl-d' }, h('span', { class: 'cl-live' }, 'This version'), ' ', h('time', { datetime: latest.date }, day(latest.date))))),
    items(latest)));

  // One heading for each day, so that a day with many versions reads as one.
  const days = [...new Set(older.map((r) => r.date))];
  past.replaceChildren(...days.map((d) => h('section', { class: 'cl-day', 'aria-label': day(d) },
    h('h3', { class: 'cl-date' }, h('time', { datetime: d }, day(d))),
    h('ol', null, older.filter((r) => r.date === d).map((r) => h('li', { class: 'cl-r' + (r.version.endsWith('.0') ? ' big' : ''), id: id(r) },
      h('a', { class: 'cl-v', href: '#' + id(r), 'aria-label': `Link to version ${r.version}` }, r.version),
      h('div', null, h('h4', null, r.title), items(r))))))));
  // The entries are drawn after the page loads, so a link to one is followed here.
  if (location.hash.startsWith('#v')) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
