// Whether a job board found on a page belongs to the company (issue #237).
//
// A careers page usually links one board, sometimes a parent company's under another name, and
// that is right (Gatsby to Netlify). But directories, portfolios and walls of customer logos link
// to many employers' boards, and taking those gave one company 408 of them. So past a couple,
// only boards named like the company count.

import { itemAt } from './sure.ts';
import type { BoardRef, JobBoards, SeedCompany } from './types.ts';

/** What of a company its boards are matched on. */
export type NamedCompany = Pick<SeedCompany, 'id' | 'name' | 'aliases' | 'website' | 'additional_websites'>;

const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
export const boardKey = (b: BoardRef): string => `${b.platform}:${b.token}`.toLowerCase();

/** This many boards with another name may come from a company's pages (a parent, a sister brand). */
export const MAX_OTHER_NAMES = 2;
/** How a board was found that already ties it to the company. */
const TRUSTED = new Set<string | null | undefined>(['jobs_url', 'manual', 'name_probe']);

/** Sites that list many employers. A page there is not the company's own careers page. */
const DIRECTORIES = /(^|\.)(ycombinator\.com|workatastartup\.com|wellfound\.com|angel\.co|linkedin\.com|indeed\.com|glassdoor\.com|builtin\.com|themuse\.com|remoteok\.com|weworkremotely\.com|remotive\.com|himalayas\.app|otta\.com|welcometothejungle\.com|crunchbase\.com)$/i;
export function isDirectory(url: string, company: Pick<SeedCompany, 'website'> | null = null): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (!DIRECTORIES.test(host)) return false;
    // A directory can be a listed employer itself; its own site is then its careers page.
    const own = company?.website ? new URL(company.website).hostname.toLowerCase().replace(/^www\./, '') : null;
    return !(own && (host === own || host.endsWith(`.${own}`)));
  } catch { return false; }
}

/** Whether a board's name looks like the company's: its id, name, an alias or its domain. */
export function namedLike(company: NamedCompany, board: BoardRef): boolean {
  const names = [company.id, company.name, ...(company.aliases ?? [])];
  for (const u of [company.website, ...(company.additional_websites ?? [])]) {
    try { names.push(itemAt(new URL(u ?? '').hostname.replace(/^www\./, '').split('.'), 0)); } catch { /* no website */ }
  }
  const token = norm(board.token), tenant = norm(itemAt(String(board.token).split(/[/.]/), 0));
  return names.map(norm).some((n) => n && (n === token || n === tenant || (n.length > 2 && token.includes(n)) || (tenant.length > 2 && n.includes(tenant))));
}

/**
 * Splits boards into the company's own and those held back. `via` is how all of them were found;
 * without it each board's own found_via counts (an entry of data/job_boards.json).
 */
export function keepOwnBoards<B extends BoardRef & { found_via?: string | null }>(company: NamedCompany, boards: B[], via: string | null = null): { boards: B[]; held: B[] } {
  const own: B[] = [], others: B[] = [], held: B[] = [];
  for (const b of boards) {
    if (TRUSTED.has(via ?? b.found_via) || namedLike(company, b)) own.push(b);
    // A job system's board of its own ("gem:gem") comes from its script or its "powered by" link.
    else if (norm(b.platform) === norm(b.token)) held.push(b);
    else others.push(b);
  }
  if (others.length > MAX_OTHER_NAMES) return { boards: own, held: [...held, ...others] };
  const kept = new Set([...own, ...others]);
  return { boards: boards.filter((b) => kept.has(b)), held };
}

/** data/job_boards.json's `companies` with boards of other employers and hand-removed ones left out. */
export function ownEntries(companies: NamedCompany[], jobBoards: JobBoards, overrides: Record<string, { remove?: string[]; reject?: string[] }> = {}): JobBoards {
  const byId = new Map(companies.map((c) => [c.id, c]));
  const out: JobBoards = {};
  for (const [id, e] of Object.entries(jobBoards)) {
    const o: { remove?: string[]; reject?: string[] } = (Object.hasOwn(overrides, id) ? overrides[id] : null) ?? {};
    const drop = new Set([...(o.remove ?? []), ...(o.reject ?? [])].map((k) => k.toLowerCase()));
    const company = byId.get(id);
    const boards = (company ? keepOwnBoards(company, e.boards ?? []).boards : e.boards ?? []).filter((b) => !drop.has(boardKey(b)));
    out[id] = boards.length === (e.boards ?? []).length ? e : { ...e, boards };
  }
  return out;
}
