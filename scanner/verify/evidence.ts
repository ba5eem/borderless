// What the verification loop may read, and what counts as proof (#302). Plain code, as in
// loop/evidence.ts: Claude asks for a page, this file reads it, and what Claude reports counts only
// when the words are found again on the company's own page by code that has never seen Claude.

import { getHtml, getJson } from '../src/http.ts';
import { htmlToText } from '../src/text.ts';
import { findBoards, PLATFORMS } from '../src/ats/index.ts';
import { boardKey } from '../src/ownboards.ts';
import { itemAt } from '../src/sure.ts';
import { isOwn } from '../loop/evidence.ts';
import { config as shared } from '../loop/log.ts';
import type { BoardRef, SeedCompany } from '../src/types.ts';
import type { Day } from '../../web/types.ts';

/** A page as it was read. `day` is when an article says it was written. */
export interface Page { url: string; finalUrl: string; day: Day | null; text: string; links: { url: string; text: string }[]; error?: undefined }
export interface Postings { total: number; roles: { title: string; location: string | null; workplace: string | null }[]; texts: { title: string; where: string }[]; text?: undefined; error?: undefined }
/** What could not be read, or was refused. */
export interface Failure { error: string; url?: string; text?: undefined }
/** Where pages and postings are read from: the live web, or a recording. */
export interface Source {
  page(url: string): Promise<Page>;
  postings(id: string): Promise<Postings>;
}
export type Proof = { ok: true; why?: undefined } | { ok: false; why: string };
/** A quote and the page it should be on. `boards` are the company's own. */
export interface Claim { company: SeedCompany; boards?: BoardRef[]; quote: unknown; page: Page | Failure | null | undefined }
export type Investigation = ReturnType<typeof investigation>;

const KEEP = 200_000, SHOW = 7_000;
const ABOUT = /remote|handbook|career|job|about|team|culture|values|life|work|hiring|location|blog|news|press|faq/i;
const WHERE = /\b(remote|worldwide|anywhere|globall?y?|countr|based|located|location|time ?zones?|office|hybrid|on-?site|region|europe|emea|apac|latam|americas?|united states|u\.?s\.?|canada|uk|reside|relocat|visa|sponsor|distributed|layoffs?|raised|series [a-e]\b|employees|people in)\b/i;
const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
export const flat = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-').replace(/[\s\u200b-\u200d\ufeff]+/g, ' ').trim();

/** The day a page says it was written: articles only, or null. */
export function pageDate(html: string): Day | null {
  const m = /(?:article:published_time|datePublished)["']?[^>]{0,40}?(?:content=|:)\s*["'](\d{4}-\d{2}-\d{2})/i.exec(html) ?? /content=["'](\d{4}-\d{2}-\d{2})[^"']*["'][^>]{0,60}article:published_time/i.exec(html);
  return m?.[1] ?? null;
}

/** Reads the live web and Borderless's public list. Evals and tests give recorded answers instead. */
export const live: Source = {
  async page(url) {
    const { html, finalUrl } = await getHtml(url, { timeoutMs: 15_000 });
    const links = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)]
      .map((m) => { try { return { url: new URL(itemAt(m, 1), finalUrl).href, text: htmlToText(m[2]).slice(0, 80) }; } catch { return null; } })
      .filter((l) => l && /^https?:/.test(l.url) && ABOUT.test(`${l.url} ${l.text}`)) as Page['links'];
    return { url, finalUrl, day: pageDate(html), text: htmlToText(html).slice(0, KEEP), links: [...new Map(links.map((l) => [l.url, l])).values()].slice(0, 40) };
  },
  /** Open roles as the site has them, and the start of a few of their texts. */
  async postings(id) {
    const c: { open?: { id: number; title: string; location?: string | null; workplace?: string | null }[] } = await getJson(`${shared.site}/api/companies/${encodeURIComponent(id)}`), open = c.open ?? [];
    const step = Math.max(1, Math.floor(open.length / 4)), some = open.filter((_, i) => i % step === 0).slice(0, 4);
    const { postings = [] }: { postings?: { title: string; description?: string | null }[] } = some.length ? await getJson(`${shared.site}/api/postings?ids=${some.map((r) => r.id).join(',')}`) : {};
    return { total: open.length, roles: open.slice(0, 40).map((r) => ({ title: r.title, location: r.location ?? null, workplace: r.workplace ?? null })), texts: postings.map((p) => ({ title: p.title, where: around(p.description ?? '', 1500) })) };
  },
};

/** The sentences that talk about place, up to `max` characters; the start of the text if none do. */
export function around(text: string, max = SHOW): string {
  if (text.length <= max) return text;
  let out = '';
  for (const s of text.split(/\n+|(?<=[.!?])\s+/)) if (WHERE.test(s)) { if (out.length + s.length > max) break; out += `${s.trim()}\n`; }
  return out.length > 200 ? out : text.slice(0, max);
}

/**
 * Whether an address speaks for the company: its own site, or a page of one of its own job boards.
 * boards: its entry in data/job_boards.json. A directory that writes about the company does not.
 */
export function speaksFor(company: SeedCompany, url: string, boards: BoardRef[] = []): boolean {
  if (isOwn(company, url)) return true;
  const mine = new Set(boards.filter((b) => Object.hasOwn(PLATFORMS, b.platform)).map(boardKey));
  return findBoards(url).some((b) => mine.has(boardKey(b)));
}

/** One company: remembers what was read, so that only links seen on the company's own pages are followed. */
export function investigation(company: SeedCompany, { source = live, boards = [], maxLookups = 6 }: { source?: Source; boards?: BoardRef[]; maxLookups?: number } = {}) {
  const pages: Page[] = [], failed: Failure[] = [];
  let lookups = 0, sample: Postings | null = null;
  const seen = (url: string) => pages.some((p) => speaksFor(company, p.finalUrl, boards) && p.links.some((l) => hostOf(l.url) === hostOf(url)));
  async function readPage(url: string): Promise<Page | Failure> {
    let u;
    try { u = new URL(url).href; } catch { return { error: 'not a URL' }; }
    if (!speaksFor(company, u, boards) && u !== company.careers?.careers_url && !seen(u)) return { error: 'refused: only the company\'s own site, its job boards, and sites its pages link to' };
    const had = pages.find((p) => p.url === u);
    if (had) return had;
    try { const p = await source.page(u); pages.push(p); return p; } catch (err) { const e = { url: u, error: String((err as Error).message).slice(0, 200) }; failed.push(e); return e; }
  }
  async function readPostings(): Promise<Postings | Failure> {
    try { return (sample ??= await source.postings(company.id)); } catch (err) { return { error: String((err as Error).message).slice(0, 200) }; }
  }
  return {
    company, boards, pages, failed, readPage, readPostings,
    async lookup(name: string, input: any): Promise<Page | Postings | Failure> {
      if (++lookups > maxLookups) return { error: 'no lookups left: report what you have' };
      if (name === 'read_company_page') return readPage(String(input?.url ?? ''));
      if (name === 'sample_open_postings') return input?.company_id === company.id ? readPostings() : { error: `refused: only ${company.id}` };
      return { error: 'no such lookup' };
    },
  };
}

/** The same first look for every company, before Claude is asked. */
export async function firstLook(inv: Investigation) {
  const urls = [...new Set([inv.company.careers?.careers_url, inv.company.website].filter(Boolean) as string[])].slice(0, 2);
  await Promise.all([inv.readPostings(), ...urls.map((u) => inv.readPage(u))]);
}

/** What Claude is shown: the sentences about place, not the whole page. */
export const shown = (x: Page | Postings | Failure) => (x.error || x.text === undefined ? x : { url: x.finalUrl, written: x.day ?? null, text: around(x.text), links: x.links.slice(0, 25) });

// What a quote has to say for each verdict. A true quote about something else proves nothing.
const SAYS: Record<string, RegExp> = {
  worldwide_confirmed: /\b(any|every|all) (?:country|countries|location|place|part of the world)|\banywhere\b|\bworldwide\b|\bworld-wide\b|\bglobally\b|across the (?:world|globe)|around the (?:world|globe)|wherever you|from wherever|no matter where|regardless of (?:where|location)|\blocation[- ](?:independent|agnostic)\b|\d+\+? (?:different )?countries/i,
  regional_only: /\b(only|must|based in|located in|reside|live in|living in|within|eligible|authori[sz]ed|hire in|hiring in|employ in|entit(?:y|ies) in|remote (?:in|from|within|-))\b/i,
  hybrid_or_onsite: /\b(hybrid|on-?site|in[- ](?:the |our |an )?office|in[- ]person|days (?:a|per) week|relocat\w+)\b/i,
};
// "Customers worldwide" is about the customers.
const NOT_HIRING = /\b(customers?|clients?|users?|merchants?|shops?|downloads?|audience|markets?|brands?|partners?)\b[^.]{0,40}\b(worldwide|globally|around the (?:world|globe)|across the (?:world|globe)|(?:in|from) (?:over |more than )?\d+\+? countries)|\b(?:ship|sell|serve|deliver)\w* (?:\w+ ){0,3}(?:worldwide|globally|anywhere)/i;

/**
 * Whether one page proves a verdict: { ok: true } or { ok: false, why }. page: read now, by whoever asks.
 * Claude's own opinion is no input beyond the quote and the address it names.
 */
export function proof({ company, boards = [], verdict, quote, page }: Claim & { verdict: string }): Proof {
  const no = (why: string): Proof => ({ ok: false, why }), q = flat(quote);
  const says = SAYS[verdict];
  if (!says) return no('this verdict is not proposed');
  const there = found({ company, boards, quote, page });
  if (!there.ok) return there;
  if (!says.test(q)) return no('the quote does not say that');
  if (verdict === 'worldwide_confirmed' && NOT_HIRING.test(q)) return no('the quote is about customers, not about hiring');
  return { ok: true };
}
/** Whether a quote is on the company's own page, word for word, and the page is not an old one. */
export function found({ company, boards = [], quote, page }: Claim): Proof {
  const no = (why: string): Proof => ({ ok: false, why }), q = flat(quote).replace(/^["'… ]+|["'… ]+$/g, '');
  if (!page || page.error) return no('the page could not be read');
  if (!speaksFor(company, (page as Page).finalUrl, boards)) return no('the page is not the company\'s own');
  if (q.length < 20 || String(quote).length > 250) return no('the quote is too short or too long');
  if (!flat(page.text).includes(q)) return no('the quote is not on the page');
  const { day } = page as Page;
  if (day && day < '2024-01-01') return no(`the page is from ${day}`);
  return { ok: true };
}
