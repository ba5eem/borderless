// The Where filter's controls (worldwide first): one row of buttons. The choice made in a list (Opportunities, Matches,
// New jobs) or in Preferences is saved in the profile, in this browser only, and holds for every list. The one in a
// company's panel is for the panel alone (#510): panelWhere below. The rule itself is in filters.ts (reachKind, whereShows).

import { h, num } from './dom.ts';
import { whereOf, reachKind, whereShows, homeOn, WHERE_KINDS } from './filters.ts';
import { citizenOf, countryLabel, isUSCitizen } from './seeker.ts';
import type { Filters, PlacedJob, ReachCounts, SomeProfile, Where } from './types.ts';

type P = SomeProfile | null | undefined;
/** Where a role can be done from, for you (filters.ts). */
export type Reach = ReturnType<typeof reachKind>;
/** How many roles the Where filter hid, by kind. */
export interface WhereHidden { us: number; home: number; unstated: number; elsewhere: number }

/** The countries roles can be limited to and still be yours, in a word or two for the button. */
export function homeName(profile: P): string | null {
  const lives = String(profile?.livesIn ?? '').trim();
  // "United States" and "US" are one country (#385). Anything but one country's name stays as typed.
  const at = citizenOf({ citizenship: lives });
  const names = [...new Set([...citizenOf(profile), ...(at.length === 1 ? at : lives ? [lives] : [])].map((c) => (c === lives && at.length !== 1 ? c : countryLabel(c))))];
  return !names.length ? null : names.length > 2 ? 'your countries' : names.join(' & ');
}

/**
 * Counts roles by kind and returns { keep(job) → bool, keepKind(kind) → bool, hidden: { us, home, unstated, elsewhere } }.
 * keepKind is for a list that keeps each role's kind (Opportunities, #477).
 */
export function whereTally(profile: P) {
  const hidden: WhereHidden = { us: 0, home: 0, unstated: 0, elsewhere: 0 };
  const shows = new Map<Reach, boolean>();
  function keepKind(k: Reach): boolean {
    if (!shows.has(k)) shows.set(k, whereShows(k, profile));
    if (shows.get(k)) return true;
    hidden[k as keyof WhereHidden]++;
    return false;
  }
  return { hidden, keepKind, keep: (job: PlacedJob) => keepKind(reachKind(job, profile)) };
}

/**
 * The control: Worldwide only / Anywhere, and in Worldwide only the switches that add US-only
 * roles, roles limited to your own countries and roles that do not say. `hidden` (from whereTally)
 * adds counts. update(patch) saves the profile (ai-ui.ts updateProfile).
 */
export function whereControl(profile: P, update: (patch: { where: Where }) => unknown, hidden: WhereHidden | null = null, { compact = false, chips = false } = {}) {
  const w = whereOf(profile);
  const set = (patch: Partial<Where>) => update({ where: { ...w, ...patch } });
  const count = (v: number | undefined, on: boolean) => (hidden && w.mode !== 'anywhere' && !on && v ? ` · ${num(v)}` : '');
  const n = (k: 'us' | 'unstated') => count(hidden?.[k], w[k]);
  const name = homeName(profile), home = name ? `${name}-only` : 'Your country';
  // For a US citizen "US-only" and "your own countries" are one question, so one switch (#255).
  const us = isUSCitizen(profile), homeIsOn = us ? homeOn(profile) : w.home;
  // chips: the phone layout's buttons, which show their state from aria-pressed.
  const btn = (on: boolean, label: string, title: string, onclick: () => void) => h('button', { class: (chips ? 'chip sm' : 'sg sm') + (on && !chips ? ' on' : ''), type: 'button', 'aria-pressed': String(on), title, onclick }, label);
  return h('span', { class: 'where-ctl' + (compact ? ' compact' : ''), role: 'group', 'aria-label': 'Where the role can be done from' },
    h('span', { class: chips ? 'chips' : 'segs' },
      btn(w.mode === 'worldwide', 'Worldwide only', 'Only roles open from anywhere in the world. Turn on more with the + buttons.', () => set({ mode: 'worldwide' })),
      btn(w.mode === 'anywhere', 'Anywhere', 'Every remote role, wherever it can be done from', () => set({ mode: 'anywhere' }))),
    w.mode === 'worldwide' ? h('span', { class: chips ? 'chips' : 'segs' },
      us ? null : btn(w.us, `+ US-only${n('us')}`, 'Also show roles limited to the United States (for US citizens and green card holders). Many also ask you to live there.', () => set({ us: !w.us })),
      btn(homeIsOn, `+ ${home}${count(hidden?.home, homeIsOn)}`, name ? `Also show roles limited to ${name}, or to a region it is in. Some also ask you to live there.` : 'Also show roles limited to a country of yours: set your citizenship in ⚙ Preferences', () => set(us ? { home: !homeIsOn, us: !homeIsOn } : { home: !w.home })),
      btn(w.unstated, `+ Not stated${n('unstated')}`, 'Also show roles whose posting does not say where they can be done from', () => set({ unstated: !w.unstated }))) : null);
}

/**
 * A Where choice for one company's panel (#510): picked there, it changes what the panel lists and nothing else. It goes
 * when the choice for every list changes, so the panel never stays behind that.
 */
export function panelWhere() {
  let own: Where | null = null, over = '';
  const saved = (profile: P) => JSON.stringify(whereOf(profile));
  return {
    /** Your profile with the panel's choice, where it has its own. */
    profile(profile: P): P { if (own && over !== saved(profile)) own = null; return own ? { ...profile, where: own } : profile; },
    set(profile: P, where: Where) { over = saved(profile); own = JSON.stringify(where) === over ? null : where; },
    /** The panel's own choice, or null while it follows the lists. */
    own: () => own,
    clear() { own = null; },
  };
}

/**
 * Why none of an employer's open roles would be listed with this Where choice (#410), or null when one would be or it
 * is not known. Pulse counts roles for someone who says nothing about themselves, so a role limited to some place
 * counts as possibly yours as soon as you ask for your own countries. Pure.
 */
export function nothingToList(reach: ReachCounts | null | undefined, profile: P): string | null {
  if (!reach) return null;
  // Roles in an office are none to Borderless (#511), so they are not counted here.
  const { worldwide, unstated, us, elsewhere } = reach, n = worldwide + unstated + us + elsewhere, w = whereOf(profile), placed = us + elsewhere;
  if (!n || worldwide || w.mode === 'anywhere' || (w.unstated && unstated) || (w.us && us) || (homeOn(profile) && placed)) return null;
  const parts = ([[us, 'US-only'], [elsewhere, 'limited to some countries or regions'], [unstated, 'not saying where']] as const).filter(([v]) => v).map(([v, t]) => `${num(v)} ${t}`);
  return `${n === 1 ? 'Its only open role is not' : `None of its ${num(n)} open roles is`} listed as open worldwide: ${parts.join(', ')}.`;
}

/** The button that leaves them out, named for what stays (#433). */
export const FOR_ME_LABEL = 'Roles for me';
/** Whether the list shows an employer whose row is grey for the reason `none` (#421). A search and the watchlist look at every employer, as with Hiring now. */
export const listedShows = (none: string | null, S: Pick<Filters, 'fListed' | 'q' | 'fWatch'>) => !S.fListed || !none || !!S.q.trim() || S.fWatch;

/** One line saying what the Where filter hid, or null. */
export function whereNote(profile: P, hidden: WhereHidden): string | null {
  const w = whereOf(profile);
  if (w.mode === 'anywhere') return null;
  const parts = Object.entries(hidden).filter(([, v]) => v).map(([k, v]) => `${num(v)} ${WHERE_KINDS[k as keyof WhereHidden]}`);
  if (!parts.length) return null;
  const total = Object.values(hidden).reduce((a, b) => a + b, 0);
  return `Worldwide only: ${num(total)} hidden (${parts.join(', ')}).`;
}
