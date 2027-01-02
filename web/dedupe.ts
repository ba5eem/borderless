// Telling one opening from another across boards and providers (issue #166). Runs in the
// browser only: research results never go to the server to be compared.
//
// Two results are the same opening when they share an authoritative key:
//   - the requisition ID an applicant tracking system puts in its link (Greenhouse, Lever,
//     Ashby, Workable, SmartRecruiters, Workday, ...), or one the employer states;
//   - the application link itself, without tracking parameters.
// The same title at the same employer is only a hint for review: two openings with different
// requisition IDs or links (another team, another country) stay apart.

import type { IsoTime } from './types.ts';
import { itemAt } from './sure.ts';

/** What names an opening. */
export interface Opening { url?: string | null; companyName?: string | null; company?: string | null; requisitionId?: string | null }
/** One provider's copy of a role: its credit, link, rule and expiry. */
export interface RoleSource {
  source?: string | null;
  sourceName?: string | null;
  sourceLabel?: string | null;
  url?: string | null;
  platform?: string | null;
  expiresAt?: IsoTime | null;
  mode?: string | null;
  modeNote?: string | null;
}

const TRACKING = /^(utm_.*|ref|refs?rc|referr?er|source|src|gh_src|lever-(source|origin|via)|fbclid|gclid|dclid|msclkid|mc_[ce]id|_hs(enc|mi)|hsa_.*|igshid|trk|trkinfo|trackingid|tracking_id|campaign|cmp|share|si|feature|li_fat_id|via|from|origin|channel|medium|_ga|_gl)$/i;
// Hosts that list other employers' jobs: their link is a copy, not the employer's own posting.
const BOARD = /(^|\.)(himalayas\.app|jobicy\.com|hiringcafe\.com|jobradar\.ai|jobs\.workable\.com|devglobaljobs\.com|linkedin\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|remoteok\.com|weworkremotely\.com|remotive\.com|wellfound\.com|otta\.com|welcometothejungle\.com|builtin\.com|dice\.com)$/i;

const squash = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');

/** The application link without tracking parameters, fragment, "www." or a trailing /apply. */
export function canonicalLink(u: unknown): string | null {
  try {
    const x = new URL(String(u).trim());
    if (!/^https?:$/.test(x.protocol)) return null;
    x.hash = '';
    x.protocol = 'https:';
    x.hostname = x.hostname.toLowerCase().replace(/^www\./, '');
    for (const k of [...x.searchParams.keys()]) if (TRACKING.test(k)) x.searchParams.delete(k);
    x.searchParams.sort();
    x.pathname = x.pathname.replace(/\/+$/, '').replace(/\/apply$/i, '') || '/';
    return x.href.replace(/\/(\?|$)/, '$1');
  } catch { return null; }
}

/** The requisition an ATS link points at, as "ats:id", or null. */
export function requisitionKey(u: unknown): string | null {
  let x: URL;
  try { x = new URL(String(u).trim()); } catch { return null; }
  const host = x.hostname.toLowerCase().replace(/^www\./, '');
  const path = x.pathname;
  const q = (k: string) => x.searchParams.get(k);
  let m: RegExpExecArray | null;
  const jid = q('gh_jid');
  if (jid && /^\d+$/.test(jid)) return `greenhouse:${jid}`;
  if (/(^|\.)greenhouse\.io$/.test(host) && (m = /\/jobs\/(\d+)/.exec(path))) return `greenhouse:${m[1]}`;
  if (host === 'jobs.lever.co' && (m = /^\/[^/]+\/([0-9a-f-]{36})/i.exec(path))) return `lever:${itemAt(m, 1).toLowerCase()}`;
  if (host === 'jobs.ashbyhq.com' && (m = /^\/[^/]+\/([0-9a-f-]{36})/i.exec(path))) return `ashby:${itemAt(m, 1).toLowerCase()}`;
  if (host === 'apply.workable.com' && (m = /^\/([^/]+)\/j\/([0-9A-Z]{6,12})/i.exec(path))) return `workable:${itemAt(m, 1).toLowerCase()}:${itemAt(m, 2).toUpperCase()}`;
  if (host === 'jobs.smartrecruiters.com' && (m = /^\/([^/]+)\/(\d{6,})/.exec(path))) return `smartrecruiters:${itemAt(m, 1).toLowerCase()}:${m[2]}`;
  if (/\.myworkdayjobs\.com$/.test(host) && (m = /_((?:JR|R|REQ)?-?\d{3,}(?:-\d+)?)(?:-\d+)?$/i.exec(path.replace(/\/+$/, '')))) return `workday:${host.split('.')[0]}:${itemAt(m, 1).toUpperCase()}`;
  if (/\.bamboohr\.com$/.test(host) && (m = /\/(?:careers|jobs)\/(?:view\.php)?(\d+)?/.exec(path)) && (m[1] || q('id'))) return `bamboohr:${host.split('.')[0]}:${m[1] ?? q('id')}`;
  if (/\.recruitee\.com$/.test(host) && (m = /^\/o\/([^/]+)/.exec(path))) return `recruitee:${host.split('.')[0]}:${itemAt(m, 1).toLowerCase()}`;
  if (/\.teamtailor\.com$/.test(host) && (m = /\/jobs\/(\d+)/.exec(path))) return `teamtailor:${host.split('.')[0]}:${m[1]}`;
  if (/\.breezy\.hr$/.test(host) && (m = /^\/p\/([0-9a-f]{8,})/i.exec(path))) return `breezy:${itemAt(m, 1).toLowerCase()}`;
  return null;
}

/**
 * Every key that identifies an opening: { url, companyName | company, requisitionId }.
 * A stated requisition ID counts only together with the employer.
 */
export function dedupeKeys(p: Opening | null | undefined): string[] {
  const keys: string[] = [];
  const req = requisitionKey(p?.url);
  if (req) keys.push(`req:${req}`);
  const rid = squash(p?.requisitionId);
  const co = squash(p?.companyName ?? p?.company);
  if (rid && co && rid.length >= 3) keys.push(`rid:${co}:${rid}`);
  const link = canonicalLink(p?.url);
  if (link) keys.push(`link:${link}`);
  return keys;
}

/** Same employer and title: a hint that two openings may be one, never proof. */
export const similarKey = (company: unknown, title: unknown) => `${squash(company)}|${squash(title)}`;

/** 2 for the employer's own posting (its site or its ATS), 1 for a job board's copy. */
export function linkRank(u: string | null | undefined): 0 | 1 | 2 {
  try { return BOARD.test(new URL(u ?? '').hostname.toLowerCase()) ? 1 : 2; } catch { return 0; }
}

/**
 * Splits rows into groups of the same opening: rows sharing any key are one group. The result
 * does not depend on the order rows arrive in (groups are sorted by their smallest key).
 * keysOf(row) → string[].
 */
export function groupRows<R>(rows: R[], keysOf: (row: R) => string[]): R[][] {
  const parent = rows.map((_, i) => i);
  const find = (i: number) => { for (;;) { const up = parent[i] ?? i; if (up === i) return i; i = parent[i] = parent[up] ?? up; } };
  const owner = new Map<string, number>();
  rows.forEach((r, i) => {
    for (const k of keysOf(r)) {
      const first = owner.get(k);
      if (first === undefined) owner.set(k, i);
      else { const a = find(i), b = find(first); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); }
    }
  });
  const by = new Map<number, R[]>();
  rows.forEach((r, i) => { const g = find(i), same = by.get(g); if (same) same.push(r); else by.set(g, [r]); });
  const min = (g: R[]) => g.flatMap(keysOf).sort()[0] ?? '';
  return [...by.values()].sort((a, b) => (min(a) < min(b) ? -1 : min(a) > min(b) ? 1 : 0));
}

/**
 * The source an item shows first: the employer's own posting over a board's copy, then the
 * longest-kept, then by name, so the choice does not depend on which provider answered first.
 */
const endOf = (s: RoleSource) => (s.expiresAt ? Date.parse(s.expiresAt) || Infinity : Infinity);
export function primarySource<S extends RoleSource>(sources: S[]): S {
  return itemAt([...sources].sort((a, b) => (linkRank(b.url) - linkRank(a.url))
    || (endOf(b) === endOf(a) ? 0 : endOf(b) > endOf(a) ? 1 : -1)
    || String(a.source).localeCompare(String(b.source))), 0);
}

/** An item shown as its primary source, with every source's credit, link, rule and expiry kept. */
export function withSources<T extends { platform?: string | null }, S extends RoleSource>(item: T, sources: S[]) {
  const p = primarySource(sources);
  const ends = sources.map((s) => Date.parse(s.expiresAt ?? '')).filter(Number.isFinite);
  return {
    ...item, sources,
    url: p.url, source: p.source, sourceName: p.sourceName, sourceLabel: p.sourceLabel, platform: p.platform ?? item.platform,
    // The item lasts as long as its longest-kept source; each source goes on its own date.
    expiresAt: ends.length === sources.length ? new Date(Math.max(...ends)).toISOString() : null,
  };
}

/** Drops the sources whose retention ran out; null when none is left. Items without sources pass. */
export function pruneSources<T extends { platform?: string | null; sources?: RoleSource[] | null }>(item: T, now = Date.now()): T | null {
  if (!Array.isArray(item?.sources) || !item.sources.length) return item;
  const live = item.sources.filter((s) => !s.expiresAt || Date.parse(s.expiresAt) > now);
  if (!live.length) return null;
  return live.length === item.sources.length ? item : withSources(item, live);
}
