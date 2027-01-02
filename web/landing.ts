// Start page (#181): if you keep opening the same page first, offer to open the app there.
//
// The first place you go after the app opens is noted for each visit (in this browser only,
// localStorage). When it is the same page in 3 of your last 4 visits, a small prompt asks whether
// to make it your start page. Save, and the app opens there from then on; Not now, and that page
// is not offered again for 30 days. Change or clear it any time from the prompt's own link in
// Preferences (startPageField). The phone layout and the desktop keep their own start pages,
// since their pages differ (phone tabs vs desktop views).

import { h } from './dom.ts';
import { activeEl } from './keepfocus.ts';

/** The first pages of the last visits, newest last, and until when (ms) a page is not offered. */
export interface StartRecord { start: string | null; firsts: string[]; snoozed?: Record<string, number> }
export type LandingKind = 'desktop' | 'phone';
type StartRecords = Partial<Record<LandingKind, StartRecord>>;
export interface LandingContext { kind: LandingKind; label: (key: string) => string; valid: (key: string) => boolean }
export type Landing = ReturnType<typeof createLanding>;

const KEY = 'borderless.start';
export const WINDOW_MS = 60_000;      // a "first page" is one chosen within a minute of opening
export const HISTORY = 4;             // visits looked at
export const NEEDED = 3;              // times the same page must come first
export const SNOOZE_MS = 30 * 864e5;  // Not now: ask again about that page after 30 days

function load(): StartRecords {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {};
    return typeof x === 'object' ? x : {};
  } catch { return {}; }
}
function saveAll(x: StartRecords) { try { localStorage.setItem(KEY, JSON.stringify(x)); } catch { /* private mode */ } }
const slot = (all: StartRecords, kind: LandingKind): StartRecord => (all[kind] ??= { start: null, firsts: [], snoozed: {} });

/**
 * Pure: whether to offer `key` as the start page, given the record of first pages. Exported for tests.
 * rec: { start, firsts: [key…] newest last, snoozed: { key: until ms } }
 */
export function shouldOffer(rec: StartRecord, key: string | null | undefined, now = Date.now()) {
  if (!key || rec.start === key) return false;
  if ((rec.snoozed?.[key] ?? 0) > now) return false;
  const last = rec.firsts.slice(-HISTORY);
  return last.filter((k) => k === key).length >= NEEDED;
}

/**
 * ctx: { kind: 'desktop' | 'phone', label(key) → page name, go(key), valid(key) → bool }.
 * Returns { start() → the saved start page or null, noteFirst(key), current(), set(key|null), pages }.
 */
export function createLanding(ctx: LandingContext) {
  const opened = Date.now();
  let noted = false, toast: HTMLElement | null = null, from: HTMLElement | null = null;

  function start() {
    const s = slot(load(), ctx.kind).start;
    return s && ctx.valid(s) ? s : null;
  }

  /** Call on every navigation; only the first one within a minute of opening counts. */
  function noteFirst(key: string) {
    if (noted || !key || Date.now() - opened > WINDOW_MS) return;
    noted = true;
    const all = load(), rec = slot(all, ctx.kind);
    if (rec.start) return; // already chosen; nothing to learn
    rec.firsts = [...rec.firsts, key].slice(-HISTORY);
    saveAll(all);
    if (shouldOffer(rec, key)) offer(key);
  }

  function set(key: string | null) {
    const all = load(), rec = slot(all, ctx.kind);
    rec.start = key || null;
    if (!key) rec.firsts = [];
    saveAll(all);
  }

  function close() {
    const inside = toast?.contains(document.activeElement);
    toast?.remove(); toast = null;
    document.removeEventListener('keydown', onKey);
    if (inside && from?.isConnected) from.focus({ preventScroll: true });
    from = null;
  }
  /** Escape puts it away for this visit, from wherever the focus is (#541). A popup over it goes first. */
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) close(); };
  function offer(key: string) {
    close();
    const name = ctx.label(key);
    from = activeEl();
    // Beside the page, not over it: a part of it that is read out, and not a dialog that takes the focus.
    toast = h('div', { class: 'startpage-offer', role: 'region', 'aria-label': 'Start page' },
      h('p', { role: 'status' }, 'Hey, we noticed you usually go to ', h('strong', null, name), ' first. Open the app there every time?'),
      h('div', { class: 'row' },
        h('button', { class: 'sg sm primary', type: 'button', onclick: () => { set(key); close(); } }, 'Save as start page'),
        h('button', { class: 'sg sm', type: 'button', onclick: () => {
          const all = load(), rec = slot(all, ctx.kind);
          rec.snoozed = { ...rec.snoozed, [key]: Date.now() + SNOOZE_MS };
          saveAll(all); close();
        } }, 'Not now')),
      h('p', { class: 'mut' }, 'Change it any time in Preferences.'));
    (document.querySelector('.floats') ?? document.body).append(toast); // with the other notices at the bottom (#540)
    document.addEventListener('keydown', onKey);
  }

  /** A select for Preferences: the saved start page, or the default. */
  function field(pages: readonly (readonly [key: string, label: string, ...unknown[]])[]) {
    const cur = slot(load(), ctx.kind).start ?? '';
    const sel = h('select', { class: 'inp', id: 'pr-start', onchange: (e: Event & { target: HTMLSelectElement }) => set(e.target.value || null) },
      h('option', { value: '' }, 'Default (where you left off)'),
      pages.map(([k, t]) => h('option', { value: k, selected: k === cur }, t)));
    return h('label', { class: 'fld', for: 'pr-start' }, h('span', { class: 'lbl' }, 'Start page'), sel,
      h('span', { class: 'mut hint' }, 'The page the app opens on in this browser.'));
  }

  return { start, noteFirst, set, field, close };
}
