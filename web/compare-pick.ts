// Which employers are being compared, and the button that adds one (#159): on every company's page, so it is here from the
// start. The comparison itself (compare.ts) loads when it is shown.

import { h } from './dom.ts';
import type { IntelContext } from './intel.ts';

export const MAX_COMPARE = 3;
const KEY = 'borderless.compare';
const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;

/** Company ids for a share link: only ids that look like public ids and exist, at most three. */
export function linkIds(raw: string | null | undefined, known: (id: string) => boolean): string[] {
  return [...new Set(String(raw ?? '').split(',').map((s) => s.trim().toLowerCase()))].filter((s) => ID.test(s) && known(s)).slice(0, MAX_COMPARE);
}
/** The share link for a selection: the page address with ?compare= and nothing else. */
export const shareUrl = (base: string, ids: string[]) => `${base}?compare=${ids.map(encodeURIComponent).join(',')}`;

export type ComparePick = ReturnType<typeof createComparePick>;
export function createComparePick({ companies, rerender }: Pick<IntelContext, 'companies' | 'rerender'>) {
  let ids: string[] = [];
  try { ids = JSON.parse(sessionStorage.getItem(KEY) ?? '[]'); } catch { ids = []; }
  if (!Array.isArray(ids)) ids = [];
  const keep = () => { try { sessionStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* private mode */ } };
  const byId = (id: string) => companies().find((c) => c.id === id);

  function add(id: string) { if (!ids.includes(id) && ids.length < MAX_COMPARE && byId(id)) { ids = [...ids, id]; keep(); } rerender(); }
  function remove(id: string) { ids = ids.filter((x) => x !== id); keep(); rerender(); }
  const has = (id: string) => ids.includes(id);
  /** From a shared link: replaces the selection. Returns whether anything was taken. */
  function fromLink(raw: string | null | undefined) {
    const got = linkIds(raw, (id) => !!byId(id));
    if (got.length) { ids = got; keep(); }
    return got.length > 0;
  }

  /** "＋ Compare" for a company panel or list row. */
  function toggleButton(id: string) {
    const on = has(id), full = !on && ids.length >= MAX_COMPARE;
    return h('button', { class: 'jb cmp', type: 'button', 'aria-pressed': String(on), disabled: full || null,
      title: on ? 'Remove from the comparison' : full ? `You can compare up to ${MAX_COMPARE} employers` : `Add to the comparison (${ids.length}/${MAX_COMPARE})`,
      onclick: () => (on ? remove(id) : add(id)) }, on ? `✓ Comparing (${ids.length})` : '＋ Compare');
  }

  return {
    add, remove, has, toggleButton, fromLink, ids: () => [...ids],
    /** The employers picked that are still there; the others are dropped. */
    here() { ids = ids.filter((id) => byId(id)); return ids.map(byId).filter((c) => c !== undefined); },
  };
}
