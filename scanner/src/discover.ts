// Finds which job board each company uses.
//
// Order of evidence, strongest first:
//   1. The jobs URL in companies.json is itself a board URL (boards.greenhouse.io/acme).
//   2. The careers page, or a jobs page it links to, embeds or links a board.
//   3. A guessed board name (from the company id, name or domain) answers on
//      Greenhouse, Lever or Ashby AND the board names the company. Guesses that cannot
//      be tied to the company are dropped, since a slug like "pilot" can belong to anyone.
// Companies with no board keep their careers page; the hourly scan stores its text and
// the browser has Claude read it (PROJECT.md §15.2, §15.4).
// A page that links to many employers' boards (a directory, a wall of customer logos) says nothing
// about whose board is whose, so only the ones named like the company count (ownboards.ts, #237).
// data/job_board_overrides.json holds hand-checked corrections, applied last.

import { findBoards, fetchJobs, PLATFORMS } from './ats/index.ts';
import { getHtml, getJson } from './http.ts';
import { keepOwnBoards, isDirectory, boardKey } from './ownboards.ts';
import { itemAt } from './sure.ts';
import { jobsLinks } from './text.ts';
import { isHomepage, careersAddress, landedOn } from './pageroles.ts';
import type { Day, StatusError } from '../../web/types.ts';
import type { BoardEntry, BoardOverride, BoardRef, FoundBoard, SeedCompany } from './types.ts';

/** A board found for a company. `jobs` is null when it could not be read. */
export interface DiscoveredBoard extends BoardRef { foundVia: string; evidence: string | null; jobs: number | null }
/** What a check of a company's site found. */
export interface Discovery {
  boards: DiscoveredBoard[];
  page: { url: string; finalUrl: string } | null;
  /** Unverified name matches, for a person to look at. */
  guesses?: FoundBoard[];
  errors: string[];
}
/** An entry of data/job_boards.json fresh from a check: its boards are always listed. */
export type CheckedEntry = BoardEntry & { boards: FoundBoard[] };

const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

function slugGuesses(company: SeedCompany) {
  const out = new Set([company.id, company.id.replace(/-/g, ''), norm(company.name)]);
  try {
    const host = new URL(company.website ?? '').hostname.replace(/^www\./, '');
    out.add(itemAt(host.split('.'), 0));
  } catch { /* no website */ }
  return [...out].filter((s) => s && s.length >= 3);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const companyNames = (company: SeedCompany) =>
  [company.name, ...(company.aliases ?? [])].map((n) => String(n ?? '').trim()).filter((n) => n.length >= 3);

/** Greenhouse boards carry the employer's name: it must match, not merely contain, the company name. */
export function sameName(company: SeedCompany, boardName: string | null | undefined): boolean {
  const b = norm(boardName);
  return companyNames(company).some((n) => {
    const c = norm(n);
    return c.length >= 3 && (b === c || ((b.startsWith(c) || c.startsWith(b)) && Math.min(b.length, c.length) / Math.max(b.length, c.length) >= 0.6));
  });
}

/**
 * Lever and Ashby feeds carry no employer name, so the posting text has to name the company
 * as a whole word. URLs are excluded: they contain the guessed slug and would always match.
 */
export function textNamesCompany(company: SeedCompany, texts: (string | null | undefined)[]): string | null {
  const hay = texts.join('\n').slice(0, 200_000);
  return companyNames(company).find((n) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(n)}($|[^\\p{L}\\p{N}])`, 'iu').test(hay)) ?? null;
}

function companyDomains(company: SeedCompany) {
  const out = new Set<string>();
  for (const u of [company.website, ...(company.additional_websites ?? [])]) {
    try { out.add(new URL(u ?? '').hostname.replace(/^www\./, '').toLowerCase()); } catch { /* skip */ }
  }
  return [...out];
}

/**
 * Tries guessed board names. A guess counts as found only when the board both names the
 * company AND mentions the company's own domain (in posting URLs or text): a matching
 * name alone produced wrong boards in testing (Ghost, Float, Calibre, Lightspeed are
 * all other companies' boards). Name-only matches come back as `guesses` for review.
 */
async function probe(company: SeedCompany, errors: string[]) {
  // "Not found" is an answer; anything else means this place could not be checked.
  const failed = (platform: string, token: string, err: unknown) => {
    const { status = 0 } = err as StatusError;
    if (!(status >= 400 && status < 500 && status !== 429)) errors.push(`${platform}/${token}: ${(err as Error).message}`);
  };
  const domains = companyDomains(company);
  const hits: FoundBoard[] = [];
  const guesses: FoundBoard[] = [];
  for (const token of slugGuesses(company)) {
    const candidates: (BoardRef & { named: string; texts: (string | undefined)[] })[] = [];
    try {
      const meta = await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}`, { timeoutMs: 10000 }) as { name?: string | null; content?: string | null };
      if (sameName(company, meta.name)) {
        const jobs = await fetchJobs('greenhouse', token).catch(() => []);
        candidates.push({ platform: 'greenhouse', token, named: `board name "${meta.name}"`, texts: [meta.content ?? '', ...jobs.map((j) => `${j.url}\n${j.description}`)] });
      }
    } catch (err) { failed('greenhouse', token, err); }
    for (const platform of ['lever', 'ashby']) {
      try {
        const jobs = await fetchJobs(platform, token);
        const named = jobs.length ? textNamesCompany(company, jobs.slice(0, 8).map((j) => `${j.title}\n${j.description}`)) : null;
        // Board URLs contain the guessed token, so only the posting text counts here.
        if (named) candidates.push({ platform, token, named: `postings mention "${named}"`, texts: jobs.map((j) => j.description) });
      } catch (err) { failed(platform, token, err); }
    }
    for (const c of candidates) {
      const hay = c.texts.join('\n').toLowerCase();
      const domain = domains.find((d) => new RegExp(`(^|[^a-z0-9.-])${escapeRe(d)}([^a-z0-9-]|$)`, 'i').test(hay));
      if (domain) hits.push({ platform: c.platform, token: c.token, evidence: `${c.named}; mentions ${domain}` });
      else guesses.push({ platform: c.platform, token: c.token, evidence: `${c.named}; does not mention ${domains.join(' or ') || 'the company domain'}` });
    }
    if (hits.length) break;
  }
  return { hits, guesses };
}

/** Pages to look for openings on, in order: the careers page, other careers links on the company's own site, the front page. */
export function careersPages(company: SeedCompany): string[] {
  const { careers_url: first, other_jobs_urls: others = [] } = company.careers ?? {};
  const own = companyDomains(company);
  const onSite = others.filter((u) => {
    try { const host = new URL(u).hostname.toLowerCase(); return own.some((d) => host === d || host.endsWith(`.${d}`)); } catch { return false; }
  });
  return [...new Set([first, ...onSite, company.website].filter(Boolean))] as string[];
}

/**
 * Returns { boards: [{platform, token, foundVia, evidence, jobs}], page: {url, finalUrl} | null,
 *           guesses: [unverified name matches], errors: [] }.
 * Keeps looking past a board that is empty or unreadable (seed URLs go stale), and returns
 * the boards that have openings, or, if none do, the readable empty ones.
 */
export async function discoverCompany(company: SeedCompany, override: BoardOverride | null = null): Promise<Discovery> {
  const errors: string[] = [];
  const seen = new Map<string, DiscoveredBoard>();
  const careers = company.careers ?? {};
  const blocked = new Set([...(override?.remove ?? []), ...(override?.reject ?? [])].map((k) => k.toLowerCase()));
  let page: Discovery['page'] = null;
  let guesses: FoundBoard[] = [];
  const held: FoundBoard[] = [];

  async function consider(found: FoundBoard[], foundVia: string) {
    const { boards, held: others } = keepOwnBoards(company, found, foundVia);
    held.push(...others);
    for (const b of boards) {
      const key = `${b.platform}:${b.token.toLowerCase()}`;
      if (seen.has(key) || blocked.has(key)) continue;
      try {
        const jobs = await fetchJobs(b.platform, b.token, { preview: true });
        seen.set(key, { platform: b.platform, token: b.token, foundVia, evidence: b.evidence ?? null, jobs: jobs.total });
      } catch (err) {
        errors.push(`${b.platform}/${b.token}: ${(err as Error).message}`);
        seen.set(key, { platform: b.platform, token: b.token, foundVia, evidence: b.evidence ?? null, jobs: null });
      }
    }
  }
  // Career sites hosted on Teamtailor under the company's own domain load Teamtailor's CDN.
  const boardsIn = (html: string, finalUrl: string) => {
    const boards = findBoards(`${finalUrl} ${html}`);
    if (/teamtailor-cdn\.com/.test(html)) {
      try {
        const host = new URL(finalUrl).host;
        if (!host.toLowerCase().endsWith('.teamtailor.com') && host.toLowerCase() !== 'teamtailor.com') {
          boards.push({ platform: 'teamtailor', token: host });
        }
      } catch { /* bad url */ }
    }
    return boards;
  };
  const hasOpenings = () => [...seen.values()].some((b) => (b.jobs ?? 0) > 0);

  // 1. Jobs URLs from the seed data.
  const listed = [careers.careers_url, ...(careers.other_jobs_urls ?? [])].filter(Boolean);
  await consider(findBoards(listed.join(' ')), 'jobs_url');

  // 2. The careers page (falling back to the homepage when the seed URL is dead), then one hop of links.
  if (!hasOpenings()) {
    for (const url of careersPages(company)) {
      // The other careers links are read only when the first one is gone.
      const other = url !== careers.careers_url && url !== company.website;
      if (other && page) continue;
      try {
        const { html, finalUrl } = await getHtml(url);
        // A front page is not a careers page, even when the careers link redirects there.
        if (!page && !isHomepage(finalUrl)) page = { url, finalUrl };
        if (isDirectory(finalUrl, company)) continue; // it lists other employers too
        await consider(boardsIn(html, finalUrl), url === careers.careers_url || other ? 'careers_page' : 'homepage');
        if (hasOpenings()) break;
        const links = jobsLinks(html, finalUrl);
        await consider(findBoards(links.join(' ')), 'careers_page_link');
        for (const link of links.slice(0, 4)) {
          if (hasOpenings()) break;
          try {
            const sub = await getHtml(link, { timeoutMs: 15000 });
            if (!page && !isHomepage(sub.finalUrl) && careersAddress(sub.finalUrl)) page = { url: link, finalUrl: sub.finalUrl };
            await consider(boardsIn(sub.html, sub.finalUrl), 'linked_page');
          } catch (err) { errors.push(`link ${link}: ${(err as Error).message}`); }
        }
        if (hasOpenings()) break;
      } catch (err) {
        errors.push(`page ${url}: ${(err as Error).message}`);
      }
    }
  }

  // 3. Name guesses, keeping only the platform with the most openings.
  if (!hasOpenings()) {
    const p = await probe(company, errors);
    guesses = p.guesses;
    await consider(p.hits, 'name_probe');
  }

  const all = [...seen.values()].flatMap((b) => (b.jobs === null ? [] : [{ ...b, jobs: b.jobs }]));
  const open = all.filter((b) => b.jobs > 0);
  let boards = open.length ? open : all;
  const probed = boards.filter((b) => b.foundVia === 'name_probe');
  if (probed.length > 1 && probed.length === boards.length) {
    boards = probed.sort((a, b) => b.jobs - a.jobs).slice(0, 1);
  }
  const kept = new Set(boards.map((b) => `${b.platform}:${b.token}`.toLowerCase()));
  // Boards held back are kept with the guesses, for a person to look at.
  const seenHeld = new Set<string>();
  for (const b of held) {
    if (seenHeld.has(boardKey(b)) || blocked.has(boardKey(b)) || seenHeld.size >= 10) continue;
    seenHeld.add(boardKey(b));
    guesses.push({ platform: b.platform, token: b.token, evidence: `linked from the company's page with ${held.length} boards of other names` });
  }
  guesses = guesses.filter((g) => !kept.has(`${g.platform}:${g.token}`.toLowerCase()));
  return { boards, page, guesses, errors };
}

export const KNOWN_PLATFORMS = Object.keys(PLATFORMS);

/**
 * Applies a hand-checked override from data/job_board_overrides.json:
 *   add:    [{platform, token, note}]  boards confirmed by hand (usually accepted name guesses)
 *   remove: ["platform:token"]         boards found on the page that are not this company's
 *   reject: ["platform:token"]         name guesses checked and found to be another company
 * Added boards are read once so the stored job count is real. Reviewed guesses (added or
 * rejected) drop out of the unverified list.
 */
export async function applyOverride(result: Discovery, override: BoardOverride | null | undefined): Promise<Discovery> {
  if (!override) return result;
  const lower = (list: string[]) => new Set((list ?? []).map((k) => k.toLowerCase()));
  const drop = lower([...(override.remove ?? []), ...(override.reject ?? [])]);
  const reviewed = lower([...(override.reject ?? []), ...(override.add ?? []).map((a) => `${a.platform}:${a.token}`)]);
  const key = (b: BoardRef) => `${b.platform}:${b.token}`.toLowerCase();
  const boards = result.boards.filter((b) => !drop.has(key(b)));
  for (const a of override.add ?? []) {
    if (boards.some((b) => key(b) === key(a))) continue;
    let jobs: number | null = null;
    try { jobs = (await fetchJobs(a.platform, a.token, { preview: true })).total; } catch (err) { result.errors.push(`${a.platform}/${a.token}: ${(err as Error).message}`); }
    boards.push({ platform: a.platform, token: a.token, foundVia: 'manual', evidence: a.note ?? null, jobs });
  }
  return { ...result, boards, guesses: (result.guesses ?? []).filter((g) => !reviewed.has(key(g))) };
}

/** A company's entry in data/job_boards.json, from a discovery result. */
export function boardEntry(company: { name: string }, r: Discovery, checkedOn: Day): CheckedEntry {
  return {
    name: company.name,
    checked_on: checkedOn,
    boards: r.boards.map((b) => ({ platform: b.platform, token: b.token, found_via: b.foundVia, evidence: b.evidence ?? null, open_jobs: b.jobs })),
    unverified_guesses: r.guesses ?? [],
    careers_page: r.page ? { url: r.page.url, final_url: landedOn(r.page.url, r.page.finalUrl) } : null,
    errors: r.errors,
  };
}

const isFinal = (e: string) => /HTTP (404|410)\b/.test(e);
/**
 * The weekly re-check's new entry for a company, keeping what worked before where this check could
 * not tell (#247): a board or page that failed to answer is not one that is gone. A board that
 * answers "not found" goes the second time in a row. `override` is the hand-checked correction,
 * which always wins.
 */
export function keepLastGood(company: SeedCompany, prev: BoardEntry | null | undefined, entry: CheckedEntry, override: BoardOverride | null = null): CheckedEntry {
  if (!prev) return entry;
  const have = new Set(entry.boards.map(boardKey));
  const drop = new Set([...(override?.remove ?? []), ...(override?.reject ?? [])].map((k) => k.toLowerCase()));
  const errors = entry.errors ?? [];
  const pageFailed = errors.some((e) => /^(page|discovery failed)/.test(e) && !isFinal(e));
  const linkFailed = errors.some((e) => e.startsWith('link ') && !isFinal(e));
  const nothingBetter = entry.boards.every((b) => b.found_via === 'name_probe');
  const kept: FoundBoard[] = [];
  for (const b of keepOwnBoards(company, prev.boards ?? []).boards) {
    const key = boardKey(b);
    if (have.has(key) || drop.has(key)) continue;
    const own = errors.filter((e) => e.toLowerCase().startsWith(`${key.replace(':', '/')}: `));
    if (own.length) {
      if (own.some((e) => !isFinal(e))) kept.push(b);
      else if (!b.misses) kept.push({ ...b, misses: 1 });
    } else if (nothingBetter && b.found_via !== 'name_probe' && (pageFailed || (linkFailed && b.found_via === 'linked_page'))) kept.push(b);
  }
  const page = !entry.careers_page && prev.careers_page && pageFailed ? prev.careers_page : entry.careers_page;
  if (!kept.length && page === entry.careers_page) return entry;
  return { ...entry, boards: [...entry.boards, ...kept], careers_page: page, kept_from: prev.kept_from ?? prev.checked_on };
}
