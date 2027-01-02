// Where a role came from, for the label next to it (issue #156). Roles from a company's own job
// board carry no source and get no label. Roles found with an MCP search provider carry
// `research:<provider id>` and the provider's display name; roles found before providers existed
// carry `hiringcafe`. A provider that has since been removed, or a name that looks like an
// address or a token, falls back to a neutral label: only a short display name is ever kept.
//
// Research results may be kept only for their provider's retention period (expiresAt, #120). A
// tracked role from a provider that you never saved, prepared, applied to or wrote a note on goes
// when that runs out; the ones you acted on stay in your private records, with the attribution.

import type { Job, JobRecord, TrackerData } from './types.ts';

/** The parts of a role that say where it came from. */
export type Sourced = Pick<Job, 'source' | 'sourceName' | 'sourceLabel'>;

const PRESET_NAMES: Record<string, string> = { himalayas: 'Himalayas', jobicy: 'Jobicy', hiringcafe: 'HiringCafe', jobradar: 'JobRadar', workable: 'Workable Jobs', devglobaljobs: 'Dev Global Jobs' };
const FALLBACK = 'External search';

/** A display name safe to keep and show: short, plain, no address or token. */
export function cleanSourceName(s: unknown): string | null {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!t || t.length > 40 || /[/:@?=#\\]|\.[a-z]{2,}\b|\b(sk|pk|ghp|xox)[-_]|[A-Za-z0-9_-]{24,}/i.test(t)) return null;
  return t;
}

/**
 * The label for a role's source, or null for a role from a company's own board:
 * { name, tip }. Works on a tracker record, a New jobs item or a job passed to the actions.
 */
export function sourceInfo(r: Sourced | null | undefined): { name: string; tip: string } | null {
  const src = typeof r?.source === 'string' ? r.source : r?.source ? 'hiringcafe' : '';
  if (!r || !src) return null;
  if (src === 'you') return { name: 'Added by you', tip: 'An application you made elsewhere and entered yourself' };
  if (src === 'hiringcafe') return { name: 'HiringCafe', tip: 'Found on HiringCafe with your Claude key; not tracked by Borderless' };
  const id = src.startsWith('research:') ? src.slice(9) : src;
  const name = cleanSourceName(r.sourceName) ?? PRESET_NAMES[id] ?? FALLBACK;
  const label = cleanSourceName(r.sourceLabel);
  return { name, tip: `${label ? `Found ${label}` : name === FALLBACK ? 'Found with a job search you added' : `Found via ${name}`}; not tracked by Borderless` };
}

/** True for a role from a company's own board (no external source). */
export const isNative = (r: Sourced | null | undefined) => !r?.source;

/** Whether you did anything with a tracked role beyond opening it. */
export const actedOn = (r: JobRecord) => !!(r.savedAt || r.appliedAt || r.autoAppliedAt || r.prepMs || r.prepAt || r.note || r.followUp || r.events?.length || r.reported || r.hiddenAt);

/**
 * Drops tracked roles from a provider whose retention ran out and that you never acted on, and
 * forgets their links in the opens log (the open itself still counts). Returns the number dropped.
 */
export function pruneExpiredJobs(T: Partial<TrackerData> | null | undefined, now = Date.now()): number {
  const gone = new Set<string>(), jobs = T?.jobs ?? {};
  for (const [k, r] of Object.entries(jobs)) {
    if (r?.source && r.expiresAt && Date.parse(r.expiresAt) < now && !actedOn(r)) { delete jobs[k]; gone.add(k); }
  }
  if (gone.size) for (const o of T?.opens ?? []) if (gone.has(o.key)) o.key = 'expired';
  return gone.size;
}
