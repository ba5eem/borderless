// Which jobs Chat (#418) lists, and in which order: what you kept, then the ones that fit you best, in the order
// of "Help me choose" (choose.ts). Pure.

import { saidNo, undecided } from '../insights.ts';
import { milestones, localDay, hiddenByYou } from '../tracker.ts';
import { fold } from '../query.ts';
import type { Option } from '../choose.ts';
import type { Chats } from './talks.ts';
import type { Day, Job, JobRecord, TrackerData } from '../types.ts';

export type Tab = 'all' | 'kept' | 'applied' | 'passed';
export const TABS: [Tab, string][] = [['all', 'All'], ['kept', 'Kept'], ['applied', 'Applied']];
export interface Row { key: string; job: Job; r: JobRecord | null; option: Option | null }
export const PAGE = 20;

export const isKept = (r: JobRecord | null | undefined) => undecided(r) && !!r.savedAt;
/** Passed here, or "Not for me" and "decided against it" elsewhere. */
export const isPassed = (r: JobRecord | null | undefined): r is JobRecord => !!r && !r.appliedAt && !hiddenByYou(r) && r.decision?.reason === 'decided';

export interface ListInput { order: Option[]; T: Partial<TrackerData>; tab: Tab; find?: string; limit?: number; /** Stays listed wherever it belongs. */ at?: string | null }
export function rowsOf({ order, T, tab, find = '', limit = PAGE, at = null }: ListInput): { rows: Row[]; more: number; passed: number } {
  const jobs = T.jobs ?? {}, byKey = new Map(order.map((o) => [o.key, o])), late = (f: 'savedAt' | 'appliedAt') => (a: JobRecord, b: JobRecord) => String(b[f] ?? '').localeCompare(String(a[f] ?? ''));
  const of = (r: JobRecord): Row => { const o = byKey.get(r.key) ?? null; return { key: r.key, job: o?.job ?? r, r, option: o }; };
  const all = Object.values(jobs).filter((r) => r.title), kept = all.filter(isKept).sort(late('savedAt')).map(of), passed = all.filter(isPassed);
  let rows: Row[];
  if (tab === 'kept') rows = kept;
  else if (tab === 'applied') rows = all.filter((r) => r.appliedAt && !hiddenByYou(r)).sort(late('appliedAt')).map(of);
  else if (tab === 'passed') rows = passed.sort((a, b) => String(b.decision?.at).localeCompare(String(a.decision?.at))).map(of);
  else {
    const first = new Set(kept.map((k) => k.key));
    rows = [...kept, ...order.filter((o) => !first.has(o.key)).map((o): Row => ({ key: o.key, job: o.job, r: jobs[o.key] ?? null, option: o })).filter((x) => !x.r || x.key === at || (!saidNo(x.r) && !hiddenByYou(x.r)))];
  }
  const words = fold(find).split(/\s+/).filter(Boolean);
  if (words.length) rows = rows.filter((x) => { const t = fold(`${x.job.companyName} ${x.job.title} ${x.job.location ?? ''}`); return words.every((w) => t.includes(w)); });
  return { rows: rows.slice(0, limit), more: Math.max(0, rows.length - limit), passed: passed.length };
}

export interface Tally { today: number; kept: number; sent: number; waiting: number; interviews: number }
/** What you looked at today and where the rest stands. */
export function tally(T: Partial<TrackerData>, chats: Pick<Chats, 'seen'>, day: Day): Tally {
  const jobs = Object.values(T.jobs ?? {}), sent = jobs.filter((r) => r.appliedAt).map(milestones);
  return { today: Object.values(chats.seen).filter((at) => localDay(at) === day).length, kept: jobs.filter(isKept).length, sent: sent.length, waiting: sent.filter((m) => m.waiting).length, interviews: sent.filter((m) => m.interview).length };
}
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
export const tallyText = (t: Tally): string => [`You looked at ${n(t.today, 'job')} today.`, t.kept ? `${n(t.kept, 'job')} kept.` : '', t.sent ? `${n(t.sent, 'application')} sent, ${t.waiting} with no answer yet.` : 'Nothing sent so far.', t.interviews ? `${n(t.interviews, 'interview')}.` : ''].filter(Boolean).join(' ');
