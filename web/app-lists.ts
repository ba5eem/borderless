// The roles you saved, are preparing, applied to and need to follow up on: which list each is in, and their order (#154).
// From the tracker's records alone; applications.ts draws them.

import { eventsOf, hiddenByYou, localDay, MANUAL, sameRoles } from './tracker.ts';
import type { JobRecord, TrackerData } from './types.ts';

export type Stage = 'saved' | 'preparing' | 'submitted';
/** One role in a list: its fullest record, and the others that are the same role. */
export interface AppItem { r: JobRecord; also: JobRecord[]; /** When it was applied to or saved, and its place among all records, for sorting. */ t?: string; i?: number }
export type AppLists = Record<Stage | 'due', AppItem[]>;

const DAY = 86400000;
const ASK_HOURS = 24;

/** The day `n` days after `from` (YYYY-MM-DD). */
export const dayPlus = (n: number, from = Date.now()) => localDay(from + n * DAY);

/** Which list a record is in, or null: saved, preparing, submitted. Follow-up due is across them. */
export function stageOf(r: JobRecord | null | undefined): Stage | null {
  if (!r || (hiddenByYou(r) && !r.appliedAt)) return null;
  if (r.appliedAt) return 'submitted';
  if (r.prepAt || (r.prepMs ?? 0) > 0) return 'preparing';
  if (r.savedAt) return 'saved';
  return null;
}
/** Whether its follow-up day has come. */
export const followUpDue = (r: Pick<JobRecord, 'followUp'> | null | undefined, today = localDay()) => !!(r?.followUp?.due && r.followUp.due <= today);

/** How the lists can be sorted (#306). */
export const APP_SORTS: [key: string, label: string][] = [['new', 'Newest first'], ['old', 'Oldest first'], ['active', 'Latest news first'], ['company', 'Company, A to Z']];
/**
 * When each record was applied to, saved or opened, for putting them in order (#337), in the order
 * they were entered. An application typed in by hand gives only the day, kept as noon; typed in on
 * that same day, it counts from when it was typed in. For one from before that was written down,
 * that is no earlier than the record entered just before it. Pure.
 */
export function orderOf(jobs: TrackerData['jobs'] | undefined): Map<string, { t: string; i: number }> {
  const out = new Map<string, { t: string; i: number }>();
  let latest = '';
  for (const [i, r] of Object.values(jobs ?? {}).entries()) {
    let t = String(r.appliedAt === 'unknown' ? '' : r.appliedAt ?? r.savedAt ?? r.opened ?? '');
    const entered = r.addedAt ?? (r.source === MANUAL ? latest : r.opened ?? r.savedAt ?? '');
    if (r.source === MANUAL && t) {
      const day = localDay(t);
      if (entered && localDay(entered) === day) t = entered;
      else if (!r.addedAt) t = new Date(`${day}T00:00:00`).toISOString(); // entered before anything else that day
    }
    if (entered > latest) latest = entered;
    out.set(r.key, { t, i });
  }
  return out;
}
/**
 * The list in that order. The time is when you applied, or saved it; one with no date goes last
 * either way, and of two at the same time the one entered later counts as newer. The list may be
 * in any order to begin with: each item brings its time and place (workspace), else its index.
 */
export function sorted<I extends { r: JobRecord; t?: string; i?: number }>(list: I[], by = 'new', coName = (r: JobRecord) => r.companyName ?? r.company ?? ''): I[] {
  const day = ({ r, t }: I) => t ?? String(r.appliedAt === 'unknown' ? '' : r.appliedAt ?? r.savedAt ?? r.opened ?? '');
  const news = (x: I) => eventsOf(x.r).filter((e) => e.type !== 'submitted').map((e) => e.at ?? '').concat(day(x)).sort().at(-1) ?? '';
  const of = by === 'active' ? news : day;
  const x = list.map((item, i) => ({ item, i: item.i ?? i, t: of(item) }));
  if (by === 'company') x.sort((a, b) => coName(a.item.r).localeCompare(coName(b.item.r)) || b.t.localeCompare(a.t) || b.i - a.i);
  else { const s = by === 'old' ? 1 : -1; x.sort((a, b) => Number(!a.t) - Number(!b.t) || s * a.t.localeCompare(b.t) || s * (a.i - b.i)); }
  return x.map((y) => y.item);
}

/** The workspace's lists from the tracker data: one entry per role (#154), the fullest record first. */
export function workspace(T: Partial<TrackerData>, today = localDay()): AppLists {
  const recs = Object.values(T.jobs ?? {}).filter((r) => stageOf(r) || r.followUp);
  const L: AppLists = { saved: [], preparing: [], submitted: [], due: [] }, order = orderOf(T.jobs);
  for (const g of sameRoles(recs)) {
    const [r, ...also] = g, st = stageOf(r);
    if (!r) continue;
    const item = { r, also, ...order.get(r.key) };
    if (st) L[st].push(item);
    if (g.some((x) => followUpDue(x, today))) L.due.push(item);
  }
  for (const k of ['saved', 'preparing', 'submitted'] as const) L[k] = sorted(L[k]);
  L.due.sort((a, b) => String(a.r.followUp?.due ?? '').localeCompare(String(b.r.followUp?.due ?? '')));
  return L;
}

/** Roles opened with Open posting ↗ in the last day and not marked yet: newest first. */
export function pendingAsks(T: Partial<TrackerData>, now = Date.now()) {
  return Object.values(T.jobs ?? {}).filter((r) => r.askAt && !r.appliedAt && now - Date.parse(r.askAt) < ASK_HOURS * 3600e3)
    .sort((a, b) => (b.askAt ?? '').localeCompare(a.askAt ?? ''));
}
