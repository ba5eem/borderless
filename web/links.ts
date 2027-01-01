// The official link, job system, dates and facts of postings that a list shows without them
// (issues #152, #168): the compact /api/open index has titles only, so Matches and Opportunities
// ask for the rows on screen in small batches, and Apply asks for one when it is pressed.
// Public job data only; nothing about you is sent.

import { fmtDay, safeUrl } from './dom.ts';
import type { Day, PostingBrief, UntrackedRoles } from './types.ts';

type Id = number | string | null | undefined;
export interface BriefOptions { fetcher?: (url: string) => Promise<Response> }

const BATCH = 100;
const briefs = new Map<number, PostingBrief>();   // posting id → brief
const failed = new Set<number>();   // ids the server did not return (closed and gone, or a bad id)
const waiting = new Map<number, Promise<void>>();  // posting id → promise of its brief
let listeners = new Set<() => void>();

/** What is known about a posting's link and facts, or undefined while it is not loaded. */
export const briefOf = (id: Id) => briefs.get(Number(id));
export const linkOf = (id: Id) => safeUrl(briefs.get(Number(id))?.url) ?? null;
/** Why a role is not known to be open (#487): it closed, or nobody reads its board any more. null while it is open. */
export const notOpen = (closedOn: Day | null | undefined, trackedUntil: Day | null | undefined): string | null => (closedOn ? `Closed ${fmtDay(closedOn)}`
  : trackedUntil ? `No longer tracked: last seen on its job board ${fmtDay(trackedUntil)}, so whether it is still open is not known` : null);
/** Whether a lookup was made and came back without this posting. */
export const lookupFailed = (id: Id) => failed.has(Number(id));
/** Called after a batch arrives, so a view can repaint. Returns an unsubscribe function. */
export function onBriefs(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }

async function fetchBatch(ids: number[], fetcher: NonNullable<BriefOptions['fetcher']>) {
  const r = await fetcher(`/api/postings/brief?ids=${ids.join(',')}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { postings } = await r.json() as { postings: PostingBrief[] };
  for (const p of postings) briefs.set(Number(p.id), p);
  for (const id of ids) if (!briefs.has(id)) failed.add(id);
}

/**
 * Loads the briefs of these posting ids that are not known yet, a batch at a time. Resolves to
 * the number newly loaded; a failed request leaves the ids unknown so they can be asked again.
 */
export async function loadBriefs(ids: Id[], { fetcher = (u) => fetch(u) }: BriefOptions = {}): Promise<number> {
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
  if (!n && results.every((x) => x.status === 'rejected')) throw (results[0] as PromiseRejectedResult).reason;
  return n;
}

/**
 * The official link of one posting, loading it if needed. Resolves to the link or null when the
 * posting has none or could not be looked up; never throws.
 */
export async function resolveLink(id: Id, opts?: BriefOptions): Promise<string | null> {
  if (id === null || id === undefined) return null;
  if (!briefs.has(Number(id))) await loadBriefs([id], opts).catch(() => {});
  return linkOf(id);
}

// Every role whose board is not read any more (#487). The whole list is fetched and looked through here, because asking
// about single roles would tell the server which ones you saved.
const AGAIN_MS = 3_600_000, RETRY_MS = 60_000;
let untracked = new Map<number, Day>(), askAfter = 0;
export const untrackedSince = (id: Id) => untracked.get(Number(id)) ?? null;
/** Fetches that list when it is not here or an hour old. Resolves to whether a new one came; never throws. */
export async function loadUntracked({ fetcher = (u) => fetch(u), now = Date.now() }: BriefOptions & { now?: number } = {}): Promise<boolean> {
  if (now < askAfter) return false;
  askAfter = now + RETRY_MS;
  try {
    const r = await fetcher('/api/postings/untracked');
    if (!r.ok) return false;
    untracked = new Map((await r.json() as UntrackedRoles).roles);
    askAfter = now + AGAIN_MS;
    return true;
  } catch { return false; } // nothing is said then; asked again in a minute
}

/** For tests: forget everything loaded. */
export function resetBriefs() { untracked = new Map(); askAfter = 0; briefs.clear(); failed.clear(); waiting.clear(); listeners = new Set(); }
