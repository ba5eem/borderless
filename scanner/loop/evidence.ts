// What the loop may look at, and what counts as proof. Plain code: Claude asks for a page or a
// board, this file reads it. Everything that comes back is written by strangers, so it is only
// ever data: it goes to Claude as JSON marked untrusted, and proof is worked out here, not by Claude.

import { getHtml, getJson } from '../src/http.ts';
import { findBoards, fetchJobs, PLATFORMS } from '../src/ats/index.ts';
import { htmlToText } from '../src/text.ts';
import { textNamesCompany, sameName } from '../src/discover.ts';
import { namedLike, boardKey, isDirectory } from '../src/ownboards.ts';
import { itemAt } from '../src/sure.ts';
import type { BoardRef, SeedCompany } from '../src/types.ts';

export interface ReadPage { url: string; finalUrl: string; text: string; links: string[]; boards: BoardRef[]; error?: undefined }
export interface ReadBoard extends BoardRef { total: number; name: string | null; titles: string[]; texts: string[]; text?: undefined; error?: undefined }
/** A page or a board that could not be read, or was refused. */
export interface Failure { error: string; url?: string; platform?: string; token?: string; text?: undefined }
/** Where pages and boards are read from: the live web, or a recording. */
export interface Source {
  page(url: string): Promise<ReadPage>;
  board(platform: string, token: string): Promise<ReadBoard>;
}
export type Investigation = ReturnType<typeof investigation>;

export const TOKEN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}(\/[A-Za-z0-9_-]{1,80})?$/;
const KEEP_TEXT = 12_000, SHOW_TEXT = 5_000;
const bare = (u: string) => u.replace(/^https?:\/\//, '').replace(/[?#].*$/, '');
const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const hostOf = (u: string | null | undefined) => { try { return new URL(u ?? '').hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };

export const ownHosts = (company: Pick<SeedCompany, 'website' | 'additional_websites'>) => [company.website, ...(company.additional_websites ?? [])].map(hostOf).filter(Boolean) as string[];
export const isOwn = (company: Pick<SeedCompany, 'website' | 'additional_websites'>, url: string) => { const h = hostOf(url); return !!h && ownHosts(company).some((d) => h === d || h.endsWith(`.${d}`)); };

/** Reads the live web. Evals replace this with recorded answers (run.ts replay). */
export const live: Source = {
  async page(url) {
    const { html, finalUrl } = await getHtml(url, { timeoutMs: 15_000 });
    const hrefs = [...html.matchAll(/(?:href|src)\s*=\s*["']([^"'#]+)/gi)].map((m) => { try { return new URL(itemAt(m, 1), finalUrl).href; } catch { return null; } });
    const links = [...new Set(hrefs)].filter((u) => u !== null && /^https?:/.test(u) && !/\.(css|png|jpe?g|svg|webp|gif|ico|woff2?|mp4|webm)(\?|$)/i.test(u)
      && /job|career|hiring|recruit|apply|position|vacanc|work-with|join/i.test(u)).slice(0, 40).map((u) => String(u).slice(0, 300));
    return { url, finalUrl, text: htmlToText(html).slice(0, KEEP_TEXT), links, boards: findBoards(`${finalUrl} ${html}`).slice(0, 60) };
  },
  async board(platform, token) {
    const jobs = await fetchJobs(platform, token, { preview: true });
    const name = platform === 'greenhouse' ? (await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}`).catch(() => null))?.name ?? null : null;
    return { platform, token, total: jobs.total, name, titles: jobs.slice(0, 30).map((j) => j.title), texts: jobs.slice(0, 4).map((j) => (j.description ?? '').slice(0, 2500)) };
  },
};

/** One investigation: remembers what was read, so that only seen links are followed and only read boards proposed. */
export function investigation(company: SeedCompany, source: Source = live, { maxLookups = 8 }: { maxLookups?: number } = {}) {
  const pages: ReadPage[] = [], boards: ReadBoard[] = [], failed: Failure[] = [];
  let lookups = 0;
  async function readPage(url: string): Promise<ReadPage | Failure> {
    let u;
    try { u = new URL(url); } catch { return { error: 'not a URL' }; }
    // Only from the company's own pages: what a stranger's page links to is not the company's word (#392).
    const seen = pages.some((p) => isOwn(company, p.finalUrl) && p.links.some((l) => hostOf(l) === hostOf(u.href)));
    if (!isOwn(company, u.href) && u.href !== company.careers?.careers_url && !seen) return { error: 'refused: only the company\'s own site and sites its pages link to' };
    try { const p = await source.page(u.href); pages.push(p); return p; } catch (err) { const e = { url: u.href, error: String((err as Error).message).slice(0, 200) }; failed.push(e); return e; }
  }
  async function tryBoard(platform: string, token: string): Promise<ReadBoard | Failure> {
    if (!Object.hasOwn(PLATFORMS, platform) || !TOKEN.test(token)) return { error: 'refused: unknown platform or malformed token' };
    const had = boards.find((b) => boardKey(b) === boardKey({ platform, token }));
    if (had) return had;
    try { const b = await source.board(platform, token); boards.push(b); return b; } catch (err) { const e = { platform, token, error: String((err as Error).message).slice(0, 200) }; failed.push(e); return e; }
  }
  return {
    company, pages, boards, failed, readPage, tryBoard,
    /** A lookup Claude asked for: counted, so that it cannot go on for ever. */
    async lookup(name: string, input: any): Promise<ReadPage | ReadBoard | Failure> {
      if (++lookups > maxLookups) return { error: 'no lookups left: report what you have' };
      return name === 'read_page' ? readPage(String(input?.url ?? '')) : tryBoard(String(input?.platform ?? ''), String(input?.token ?? ''));
    },
    get lookups() { return Math.min(lookups, maxLookups); },
  };
}

/** The same first look for every board, before Claude is asked: the company's pages, and boards with its name. */
export async function firstLook(inv: Investigation) {
  const { company } = inv;
  const urls = [...new Set([company.careers?.careers_url, ...(company.careers?.other_jobs_urls ?? []), company.website].filter(Boolean) as string[])].slice(0, 4);
  await Promise.all(urls.map((u) => inv.readPage(u)));
  // When the known careers address is a dead board, the site's own careers page is one link away.
  const strip = (u: string) => u.replace(/[?#].*$/, '').replace(/\/$/, '');
  const have = new Set([...inv.pages.flatMap((p) => [p.url, p.finalUrl]), ...inv.failed.map((f) => f.url ?? '')].map(strip));
  const more = [...new Set(inv.pages.flatMap((p) => p.links).map(strip))]
    .filter((u) => isOwn(company, u) && !have.has(u) && /\/(careers?|jobs|work-with-us|join-us|open-positions)$/i.test(u)).sort().slice(0, 2);
  await Promise.all(more.map((u) => inv.readPage(u)));
  const names = [...new Set([company.id, company.id.replace(/-/g, ''), norm(company.name).replace(/ /g, ''), ownHosts(company)[0]?.split('.')[0]])].filter((s) => s && s.length >= 3 && TOKEN.test(s)) as string[];
  await Promise.all(names.flatMap((t) => ['greenhouse', 'lever', 'ashby', 'workable'].map((p) => inv.tryBoard(p, t))));
}

/** What Claude is shown of a page or a board. */
export function shown(x: ReadPage | ReadBoard | Failure) {
  if (x.error) return x;
  if (x.text !== undefined) return { ...x, text: x.text.slice(0, SHOW_TEXT), boards: x.boards.slice(0, 15), boards_on_page: x.boards.length };
  return { ...x, titles: (x as ReadBoard).titles.slice(0, 12), texts: (x as ReadBoard).texts.slice(0, 2).map((t) => t.slice(0, 900)) };
}

/**
 * Whether what was read proves that a board is this company's: a reason, or null. Claude's opinion
 * is not an input. A name alone is never proof: "Ghost" and "Float" boards belong to other companies.
 */
export function proof(inv: Investigation, platform: string, token: string): string | null {
  const { company } = inv;
  const board = inv.boards.find((b) => boardKey(b) === boardKey({ platform, token }));
  if (!board || !(board.total > 0)) return null;
  const own = inv.pages.filter((p) => isOwn(company, p.finalUrl) && !isDirectory(p.finalUrl, company));
  const linked = own.find((p) => p.boards.some((b) => boardKey(b) === boardKey(board)));
  if (linked && namedLike(company, board)) return `${bare(linked.finalUrl)} links to it and the board carries the company's name`;
  const titles = [...new Set(board.titles.map(norm))].filter((t) => t.length >= 12);
  for (const p of own) {
    const text = ` ${norm(p.text)} `;
    const same = titles.filter((t) => text.includes(` ${t} `));
    if (same.length >= 2 && same.length >= titles.length / 2) return `${same.length} of its ${titles.length} listed titles are on ${bare(p.finalUrl)}`;
  }
  const named = board.name ? sameName(company, board.name) : !!textNamesCompany(company, board.texts);
  const hay = board.texts.join('\n').toLowerCase();
  const domain = ownHosts(company).find((d) => new RegExp(`(^|[^a-z0-9.-])${d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9-]|$)`).test(hay));
  return named && domain ? `its postings name the company and ${domain}` : null;
}
