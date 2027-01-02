// Saved searches (#151): name the filters you use, apply them again in one click, edit or delete
// them. A search keeps who matches (query, status, role type, stack, size, remote model, job
// system, the watchlist, hiring and ATS toggles) and the sort; a layout (layout.ts) keeps how the
// page looks. A search may name a layout to use with it, but using a layout never changes a
// search. Eligibility is not copied into a search: it always comes from your preferences.
//
// Kept in this browser only: saved searches in IndexedDB (kv `savedSearches`, so they are in
// backups), the filters in use in localStorage so a reload shows the same results. Neither is
// ever put in a link.

import { h, num } from './dom.ts';
import { confirmAction, promptInput } from './ask.ts';
import { EFFORT_FILTERS } from './effort.ts';
import * as store from './store.ts';
import type { AppState, Company, Filters, IsoTime } from './types.ts';
import type { Layout } from './layout.ts';

declare module './store.ts' {
  interface KvSchema { savedSearches: Record<string, SavedSearch>; }
}

type FilterKey = keyof Filters;
/** A named search. `filters` holds what differed from the defaults, and may come from an older version. */
export interface SavedSearch { id: string; name: string; filters: Partial<Filters>; layout: string | null; createdAt: IsoTime | null; updatedAt: IsoTime | null }
/** A saved filter that was left out, and why. */
export interface MissingFilter { key: string; value: unknown; why: 'unknown' | 'damaged' | 'gone' }
export interface SearchesContext {
  S: AppState;
  FILTERS: Filters;
  set: (patch: Partial<AppState>) => void;
  filtered: () => Company[];
  companies: () => Company[];
  labelOf?: (key: string, value: unknown) => string;
  layout?: () => Pick<Layout, 'viewNames' | 'useView'> | null;
}
export type Searches = ReturnType<typeof createSearches>;

export const SEARCH_KEYS: FilterKey[] = ['q', 'fStatus', 'fCat', 'fTech', 'fSize', 'fRemote', 'fAts', 'fWatch', 'fHiring', 'fListed', 'fAbroad', 'fStartup', 'fDiff', 'fDegree', 'fYears', 'fLetter', 'fTest', 'fTime', 'fMatch', 'fPlace', 'fAge', 'fDirect', 'sort'];
const KEY = 'savedSearches';
// The filters in use are each tab's own: what you narrow down in one must not change the list in another, so nothing listens
// for this key. It only says what the next page to open starts with.
const CURRENT = 'borderless.search';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const NAMES: Record<string, string> = { q: 'Search', fStatus: 'Worldwide status', fCat: 'Role type', fTech: 'Stack', fSize: 'Company size', fRemote: 'Remote model', fAts: 'Job system', fWatch: 'Watchlist', fWarn: 'ATS warning', fHiring: 'Hiring now', fListed: 'Roles for me', fAbroad: 'US citizens abroad', fStartup: 'Startups', ...Object.fromEntries(EFFORT_FILTERS.map(([k, name]) => [k, name])), fDirect: 'Applies direct', sort: 'Sort' };

/** A saved search with anything damaged put right, or null if it cannot be used at all. */
export function cleanSearch(x: unknown, id: unknown = (x as { id?: unknown } | null | undefined)?.id): SavedSearch | null {
  if (!isObj(x) || typeof id !== 'string' || !id) return null;
  const name = String(x.name ?? '').trim().slice(0, 80);
  if (!name) return null;
  return {
    id, name,
    filters: isObj(x.filters) ? { ...x.filters } : {},
    layout: typeof x.layout === 'string' && x.layout ? x.layout : null,
    createdAt: typeof x.createdAt === 'string' ? x.createdAt : null,
    updatedAt: typeof x.updatedAt === 'string' ? x.updatedAt : null,
  };
}

/**
 * The filters a saved search sets today. `defaults`: the app's FILTERS. `options`: for the keys
 * with a fixed set of values, the values that exist now (a Set). Anything the search holds that
 * this version does not know, or that no employer has any more, is left out and listed in
 * `missing` with the reason, so the person is told instead of seeing an empty list.
 */
export function resolveFilters<F extends Partial<Filters>>(saved: unknown, defaults: F, options: Record<string, Set<unknown> | undefined> = {}): { filters: F; missing: MissingFilter[] } {
  const filters = { ...defaults }, missing: MissingFilter[] = [];
  for (const [k, v] of Object.entries(isObj(saved) ? saved : {})) {
    if (!(k in defaults)) { missing.push({ key: k, value: v, why: 'unknown' }); continue; }
    if (typeof v !== typeof defaults[k as keyof F]) { missing.push({ key: k, value: v, why: 'damaged' }); continue; }
    if (v !== defaults[k as keyof F] && options[k] && !options[k].has(v)) { missing.push({ key: k, value: v, why: 'gone' }); continue; }
    filters[k as keyof F] = v as F[keyof F];
  }
  return { filters, missing };
}

/** The keys where `filters` differ from `defaults`, in a stable order. */
export const changedKeys = (filters: Partial<Filters>, defaults: Partial<Filters>) => SEARCH_KEYS.filter((k) => k in defaults && filters[k] !== undefined && filters[k] !== defaults[k]);

/** Only the filters that differ from the defaults: what a search stores. */
export const pickFilters = (S: Partial<Filters>, defaults: Partial<Filters>): Partial<Filters> => Object.fromEntries(changedKeys(S, defaults).map((k) => [k, S[k]]));

/** Whether the filters in use are the ones a search sets. */
export const sameFilters = (S: Partial<Filters>, saved: Partial<Filters> | null | undefined, defaults: Partial<Filters>) => SEARCH_KEYS.every((k) => !(k in defaults) || (S[k] ?? defaults[k]) === (saved?.[k] ?? defaults[k]));

/** Employers a set of companies holds: hiring now, no openings (a board read with nothing open) and coverage unknown. */
export function coverageSplit(list: { open?: number | null }[]) {
  let hiring = 0, zero = 0, unknown = 0;
  for (const c of list) { if (c.open === null || c.open === undefined) unknown++; else if (c.open > 0) hiring++; else zero++; }
  return { total: list.length, hiring, zero, unknown };
}

/**
 * ctx: { S, FILTERS, set(patch), filtered(), companies(), labelOf(key, value), layout() (layout.ts
 * or null on a phone) }. Returns { menu, dialog, chips(), apply(id), open(), load(), restore(), track() }.
 */
export function createSearches(ctx: SearchesContext) {
  const { S, FILTERS } = ctx;
  let saved: Record<string, SavedSearch> = {}, active: string | null = null, note = '', lastKey = '';
  const label = (k: string, v: unknown = S[k as FilterKey]) => ctx.labelOf?.(k, v) ?? `${NAMES[k] ?? k}: ${v}`;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('borderless-searches') : null;
  (channel as { unref?(): void } | null)?.unref?.(); // Node's, so a test can end
  // A change made in another tab. The dialog waits while a name is being typed in it.
  if (channel) channel.onmessage = () => load().then(() => { if (!dialog.querySelector<HTMLInputElement>('#ss-name')?.value) draw(); });
  const take = (x: unknown) => { saved = {}; if (isObj(x)) for (const [id, v] of Object.entries(x)) { const s = cleanSearch(v, id); if (s) saved[id] = s; } };
  /** Writes this one search, or its removal, into what is stored now: another tab may have saved others since (#461). */
  async function persist(id: string) {
    const mine = saved[id];
    try {
      await store.update('kv', KEY, (x) => {
        const all = { ...(isObj(x) ? x : {}) } as Record<string, SavedSearch>;
        if (mine) all[id] = mine; else delete all[id];
        take(all);
        return all;
      });
      channel?.postMessage('changed');
      syncMenu();
    } catch { note = 'Could not save: this browser is not keeping data right now.'; draw(); }
  }
  const list = () => Object.values(saved).sort((a, b) => a.name.localeCompare(b.name));

  // ---------- what exists now ----------
  function options() {
    const C = ctx.companies(), o: Record<'fStatus' | 'fCat' | 'fTech' | 'fSize' | 'fAts', Set<string>> = { fStatus: new Set(['all']), fCat: new Set(['all']), fTech: new Set(['all']), fSize: new Set(['all']), fAts: new Set(['all', 'none']) };
    for (const c of C) {
      if (c.status) o.fStatus.add(c.status);
      for (const k of Object.keys(c.cats ?? {})) o.fCat.add(k);
      for (const t of c.tech ?? []) o.fTech.add(t);
      if (c.size) o.fSize.add(c.size);
      for (const a of c.ats ?? []) o.fAts.add(a);
    }
    return { ...o, ...Object.fromEntries(EFFORT_FILTERS.map(([k, , list]) => [k, new Set(list.map(([v]) => v))])) };
  }
  /** The companies a set of filters shows, without changing what is on screen. */
  function preview(filters: Partial<Filters>) {
    const keep = Object.fromEntries(SEARCH_KEYS.map((k) => [k, S[k]]));
    Object.assign(S, filters);
    try { return ctx.filtered(); } finally { Object.assign(S, keep); }
  }

  // ---------- the filters in use, kept across reloads ----------
  /** Puts back the filters in use when the page was last left (call before the first render). */
  function restore() {
    try {
      const x = JSON.parse(localStorage.getItem(CURRENT) ?? 'null');
      if (!isObj(x)) return;
      const { filters } = resolveFilters(x.filters, FILTERS);
      Object.assign(S, filters);
      active = typeof x.active === 'string' ? x.active : null;
      lastKey = JSON.stringify([pickFilters(S, FILTERS), active]);
    } catch { /* blocked or damaged: start with no filters */ }
  }
  /** Notes the filters in use; call on every render. Cheap when nothing changed. */
  function track() {
    const cur = pickFilters(S, FILTERS), key = JSON.stringify([cur, active]);
    if (key === lastKey) return;
    lastKey = key;
    try { localStorage.setItem(CURRENT, JSON.stringify({ filters: cur, active })); } catch { /* private mode */ }
    syncMenu();
  }
  async function load() {
    let x: unknown;
    try { x = await store.get('kv', KEY); } catch { return; } // not readable now is not the same as none
    take(x);
    if (active && !saved[active]) active = null;
    syncMenu();
  }

  // ---------- using one ----------
  /** Applies a saved search: its filters and sort, then its layout if it names one. */
  function apply(id: string) {
    const s = saved[id];
    if (!s) return false;
    const { filters, missing } = resolveFilters(s.filters, FILTERS, options());
    active = id;
    const msgs = missing.map((m) => (m.why === 'unknown' ? `“${NAMES[m.key] ?? m.key}” is not a filter this version of Borderless knows, so it was left out.`
      : m.why === 'damaged' ? `The saved ${NAMES[m.key] ?? m.key} could not be read, so it was left out.`
        : `${NAMES[m.key] ?? m.key} “${label(m.key, m.value)}”: no employer in today’s data has it, so it was left out.`));
    if (s.layout) {
      const L = ctx.layout?.();
      if (L && !L.useView(s.layout)) msgs.push(`The layout “${s.layout}” no longer exists; the search was applied without it.`);
    }
    note = msgs.length ? `Applied “${s.name}”. ${msgs.join(' ')}` : '';
    ctx.set({ ...filters, lim: 60 });
    // Anything left out is explained in the dialog; otherwise it closes on the results.
    if (!msgs.length) { if (dialog.open) dialog.close(); } else { if (!dialog.open) dialog.showModal(); draw(); }
    return true;
  }
  /** Removes one applied filter (or puts the sort back). */
  const remove = (k: FilterKey) => ctx.set({ [k]: FILTERS[k], lim: 60 });
  /** Every filter and the sort back to the defaults, and no saved search in use. */
  function clearAll() { active = null; ctx.set({ ...FILTERS, lim: 60 }); }

  async function saveNew(name: string, layoutName?: string) {
    name = name.trim().slice(0, 80);
    if (!name) { note = 'Give the search a name first.'; return draw(); }
    const known = () => list().find((s) => s.name.toLowerCase() === name.toLowerCase());
    const had = known();
    if (had && !await confirmAction(`Replace the saved search “${had.name}”?`, { detail: 'It will keep the filters in use now.', yes: 'Replace' })) return;
    // Looked up again: another tab may have saved or deleted one while this was asked.
    const same = known(), now = new Date().toISOString();
    const id = same?.id ?? `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    saved[id] = { id, name, filters: pickFilters(S, FILTERS), layout: layoutName || null, createdAt: same?.createdAt ?? now, updatedAt: now };
    active = id; note = `Saved “${name}”.`;
    persist(id); syncMenu(); draw();
  }
  function update(id: string) {
    const s = saved[id];
    if (!s) return;
    saved[id] = { ...s, filters: pickFilters(S, FILTERS), updatedAt: new Date().toISOString() };
    active = id; note = `“${s.name}” now uses the filters in use.`;
    persist(id); syncMenu(); draw();
  }
  async function rename(id: string) {
    const name = saved[id] && (await promptInput('Name of this search', { value: saved[id].name, yes: 'Rename', required: true }))?.trim().slice(0, 80), s = saved[id];
    if (!name || !s) return; // or deleted in another tab meanwhile
    saved[id] = { ...s, name, updatedAt: new Date().toISOString() };
    persist(id); syncMenu(); draw();
  }
  function setLayout(id: string, v: string) {
    const s = saved[id];
    if (!s) return; // deleted in another tab since this was drawn
    saved[id] = { ...s, layout: v || null, updatedAt: new Date().toISOString() };
    persist(id); draw();
  }
  async function removeSearch(id: string) {
    if (!saved[id] || !await confirmAction(`Delete the saved search “${saved[id].name}”?`, { detail: 'The filters in use stay as they are.', yes: 'Delete', danger: true })) return;
    const s = saved[id];
    if (!s) return; // another tab did it meanwhile
    delete saved[id];
    if (active === id) active = null;
    note = `Deleted “${s.name}”.`;
    persist(id); syncMenu(); draw();
  }

  // ---------- the applied filters, each removable ----------
  /** A row of the filters in use, each with ×, and Clear all. Fresh element each call. */
  function chips() {
    const keys = changedKeys(S, FILTERS);
    if (!keys.length) return null;
    return h('span', { class: 'fchips', role: 'group', 'aria-label': 'Applied filters' },
      keys.map((k) => h('button', { class: 'fchip', type: 'button', title: `Remove: ${label(k)}`, 'aria-label': `Remove filter ${label(k)}`, onclick: () => remove(k) }, k === 'q' ? h('span', { 'data-private': '' }, label(k)) : label(k), h('span', { 'aria-hidden': 'true' }, ' ×'))),
      h('button', { class: 'lk', type: 'button', title: 'Every filter and the sort back to the start', onclick: clearAll }, 'Clear all'));
  }

  // ---------- menu button and dialog ----------
  const menu = h('button', { class: 'sg searches-btn', type: 'button', 'aria-haspopup': 'dialog', title: 'Saved searches: name the filters you use and apply them again', onclick: () => open() });
  function syncMenu() {
    const s = active && saved[active];
    const edited = s && !sameFilters(S, s.filters, FILTERS);
    menu.replaceChildren(...['⌕ Searches', s ? h('span', { class: 'm n' }, ' · ', h('span', { 'data-private': '' }, s.name), edited ? ' (edited)' : '') : Object.keys(saved).length ? h('span', { class: 'm n' }, ` ${Object.keys(saved).length}`) : null].filter(Boolean) as (Node | string)[]);
  }
  syncMenu();
  const dialog = h('dialog', { class: 'settings searches', 'aria-label': 'Saved searches' });
  dialog.addEventListener('close', () => { note = ''; });

  function summary(filters: Partial<Filters>) {
    const keys = changedKeys({ ...FILTERS, ...filters }, FILTERS);
    return keys.length ? keys.map((k) => label(k, filters[k])).join(' · ') : 'No filters: every employer';
  }
  function counts(filters: Partial<Filters>) {
    const r = coverageSplit(preview(resolveFilters(filters, FILTERS).filters));
    return `${num(r.total)} employer${r.total === 1 ? '' : 's'} · ${num(r.hiring)} hiring now · ${num(r.zero)} with no openings · ${num(r.unknown)} coverage unknown`;
  }

  function draw() {
    if (!dialog.open) return;
    const L = ctx.layout?.(), views = L ? L.viewNames() : [];
    const layoutPick = (cur: string | null, onchange: ((e: Event & { target: HTMLSelectElement }) => void) | null, id?: string) => (views.length || cur ? h('select', { class: 'se sm', id, 'aria-label': 'Layout to use with this search', onchange },
      h('option', { value: '' }, 'No layout'), [...new Set([...views, ...(cur ? [cur] : [])])].map((v) => h('option', { value: v, selected: v === cur }, views.includes(v) ? `Layout: ${v}` : `Layout: ${v} (missing)`))) : null);
    const name: HTMLInputElement = h('input', { class: 'inp', id: 'ss-name', placeholder: 'e.g. Support roles, hiring now', maxlength: '80', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); saveNew(name.value, pick?.value); } } });
    const pick = layoutPick('', null, 'ss-layout');
    const cur = pickFilters(S, FILTERS), act = active && saved[active];
    dialog.replaceChildren(h('div', { class: 'sform' },
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '⌕ Saved searches'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      note ? h('p', { class: 'snote', role: 'status' }, note) : null,
      h('section', null,
        h('h3', { class: 'h' }, 'Filters in use'),
        h('p', null, summary(cur)),
        h('p', { class: 'mut hint' }, counts(cur)),
        act && !sameFilters(S, act.filters, FILTERS) ? h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: () => update(act.id) }, 'Update ', h('span', { 'data-private': '' }, `“${act.name}”`), ' with these')) : null,
        h('label', { class: 'fld', for: 'ss-name' }, h('span', { class: 'lbl' }, 'Save them as a new search'), h('div', { class: 'row' }, name, pick,
          h('button', { class: 'sg on', type: 'button', onclick: () => saveNew(name.value, pick?.value) }, 'Save'))),
        h('p', { class: 'mut hint' }, 'A layout is optional: it only changes how the page looks. Using a layout on its own never changes a search.')),
      h('section', null,
        h('h3', { class: 'h' }, 'Your searches'),
        list().length ? h('ul', { class: 'sslist' }, list().map((s) => h('li', { class: s.id === active ? 'on' : '' },
          h('div', { class: 'ssn' }, h('button', { class: 'lk', type: 'button', onclick: () => apply(s.id) }, s.name), s.id === active ? h('span', { class: 'tag real' }, 'In use') : null),
          h('div', { class: 'mut' }, summary(s.filters)),
          h('div', { class: 'mut hint' }, counts(s.filters)),
          h('div', { class: 'row' },
            h('button', { class: 'jb', type: 'button', onclick: () => apply(s.id) }, 'Apply'),
            h('button', { class: 'jb', type: 'button', title: 'Replace its filters with the ones in use now', onclick: () => update(s.id) }, 'Use current filters'),
            h('button', { class: 'jb', type: 'button', onclick: () => rename(s.id) }, 'Rename'),
            layoutPick(s.layout, (e) => setLayout(s.id, e.target.value)),
            h('button', { class: 'jb', type: 'button', 'aria-label': `Delete search ${s.name}`, onclick: () => removeSearch(s.id) }, 'Delete'))))) : h('p', { class: 'mut' }, 'No saved searches yet. Set the filters you want, then save them above.'),
        h('p', { class: 'mut hint' }, 'Saved in this browser only and included in backups (⇅ Your data). Searches are never put in links you share. Where you can work comes from your preferences, not the search.'))));
  }
  function open() {
    note = '';
    if (!dialog.open) dialog.showModal();
    draw();
    dialog.querySelector<HTMLElement>('#ss-name')?.focus();
  }

  return { menu, dialog, chips, apply, open, load, restore, track, clearAll, get active() { return active; } };
}
