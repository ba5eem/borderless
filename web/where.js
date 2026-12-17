// The Where filter's controls (worldwide first): one row of buttons shared by every list, so a
// choice made in one place holds everywhere. The rule itself is in filters.js (reachKind,
// whereShows); the choice is saved in the profile, in this browser only.

import { h, num } from './dom.js';
import { whereOf, reachKind, whereShows, WHERE_KINDS } from './filters.js';

/** Counts roles by kind and returns { keep(job) → bool, hidden: { us, home, unstated, elsewhere } }. */
export function whereTally(profile) {
  const hidden = { us: 0, home: 0, unstated: 0, elsewhere: 0 };
  return {
    hidden,
    keep(job) {
      const k = reachKind(job, profile);
      if (whereShows(k, profile)) return true;
      hidden[k]++;
      return false;
    },
  };
}

/**
 * The control: Worldwide only / Anywhere, and in Worldwide only the switches that add US-only
 * roles, roles limited to where you live and roles that do not say. `hidden` (from whereTally)
 * adds counts. update(patch) saves the profile (ai-ui.js updateProfile).
 */
export function whereControl(profile, update, hidden = null, { compact = false, chips = false } = {}) {
  const w = whereOf(profile);
  const set = (patch) => update({ where: { ...w, ...patch } });
  const n = (k) => (hidden && w.mode !== 'anywhere' && !w[k] && hidden[k] ? ` · ${num(hidden[k])}` : '');
  const home = profile?.livesIn ? `${profile.livesIn}-only` : 'Your country';
  // chips: the phone layout's buttons, which show their state from aria-pressed.
  const btn = (on, label, title, onclick) => h('button', { class: (chips ? 'chip sm' : 'sg sm') + (on && !chips ? ' on' : ''), type: 'button', 'aria-pressed': String(on), title, onclick }, label);
  return h('span', { class: 'where-ctl' + (compact ? ' compact' : ''), role: 'group', 'aria-label': 'Where the role can be done from' },
    h('span', { class: chips ? 'chips' : 'segs' },
      btn(w.mode === 'worldwide', 'Worldwide only', 'Only roles open from anywhere in the world. Turn on more with the + buttons.', () => set({ mode: 'worldwide' })),
      btn(w.mode === 'anywhere', 'Anywhere', 'Every remote role, wherever it can be done from', () => set({ mode: 'anywhere' }))),
    w.mode === 'worldwide' ? h('span', { class: chips ? 'chips' : 'segs' },
      btn(w.us, `+ US-only${n('us')}`, 'Also show roles limited to the United States (for US citizens and green card holders). Many also ask you to live there.', () => set({ us: !w.us })),
      btn(w.home, `+ ${home}${n('home')}`, profile?.livesIn ? `Also show roles limited to ${profile.livesIn} or its region` : 'Also show roles limited to where you work from: set your country in ⚙ Preferences', () => set({ home: !w.home })),
      btn(w.unstated, `+ Not stated${n('unstated')}`, 'Also show roles whose posting does not say where they can be done from', () => set({ unstated: !w.unstated }))) : null);
}

/** One line saying what the Where filter hid, or null. */
export function whereNote(profile, hidden) {
  const w = whereOf(profile);
  if (w.mode === 'anywhere') return null;
  const parts = Object.entries(hidden).filter(([, v]) => v).map(([k, v]) => `${num(v)} ${WHERE_KINDS[k]}`);
  if (!parts.length) return null;
  const total = Object.values(hidden).reduce((a, b) => a + b, 0);
  return `Worldwide only: ${num(total)} hidden (${parts.join(', ')}).`;
}
