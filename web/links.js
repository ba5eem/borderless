// The official link, job system, dates and facts of postings that a list shows without them
// (issues #152, #168): the compact /api/open index has titles only, so Matches and Opportunities
// ask for the rows on screen in small batches, and Apply asks for one when it is pressed.
// Public job data only; nothing about you is sent.

import { safeUrl } from './dom.js';

const BATCH = 100;
const briefs = new Map();   // posting id → brief
const failed = new Set();   // ids the server did not return (closed and gone, or a bad id)
const waiting = new Map();  // posting id → promise of its brief
let listeners = new Set();

/** What is known about a posting's link and facts, or undefined while it is not loaded. */
export const briefOf = (id) => briefs.get(Number(id));
export const linkOf = (id) => safeUrl(briefs.get(Number(id))?.url) ?? null;
/** Whether a lookup was made and came back without this posting. */
export const lookupFailed = (id) => failed.has(Number(id));
/** Called after a batch arrives, so a view can repaint. Returns an unsubscribe function. */
export function onBriefs(fn) { listeners.add(fn); return () => listeners.delete(fn); }

async function fetchBatch(ids, fetcher) {
  const r = await fetcher(`/api/postings/brief?ids=${ids.join(',')}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { postings } = await r.json();
  for (const p of postings) briefs.set(Number(p.id), p);
  for (const id of ids) if (!briefs.has(id)) failed.add(id);
}

/**
 * Loads the briefs of these posting ids that are not known yet, a batch at a time. Resolves to
 * the number newly loaded; a failed request leaves the ids unknown so they can be asked again.
 */
export async function loadBriefs(ids, { fetcher = (u) => fetch(u) } = {}) {
  const want = [...new Set(ids.map(Number))].filter((id) => Number.isFinite(id) && !briefs.has(id) && !failed.has(id));
  const fresh = want.filter((id) => !waiting.has(id));
  for (let i = 0; i < fresh.length; i += BATCH) {
    const chunk = fresh.slice(i, i + BATCH);
    const p = fetchBatch(chunk, fetcher).finally(() => { for (const id of chunk) waiting.delete(id); });
    for (const id of chunk) waiting.set(id, p);
  }
  const all = [...new Set(want.map((id) => waiting.get(id)).filter(Boolean))];
  if (!all.length) return 0;
  const results = await Promise.allSettled(all);
  const n = want.filter((id) => briefs.has(id)).length;
  if (n) for (const fn of listeners) { try { fn(); } catch { /* a view's repaint */ } }
  if (!n && results.every((x) => x.status === 'rejected')) throw results[0].reason;
  return n;
}

/**
 * The official link of one posting, loading it if needed. Resolves to the link or null when the
 * posting has none or could not be looked up; never throws.
 */
export async function resolveLink(id, opts) {
  if (id === null || id === undefined) return null;
  if (!briefs.has(Number(id))) await loadBriefs([id], opts).catch(() => {});
  return linkOf(id);
}

/** For tests: forget everything loaded. */
export function resetBriefs() { briefs.clear(); failed.clear(); waiting.clear(); listeners = new Set(); }
