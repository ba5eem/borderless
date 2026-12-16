// Finds which job board each company uses.
//
// Order of evidence, strongest first:
//   1. The jobs URL in companies.json is itself a board URL (boards.greenhouse.io/acme).
//   2. The careers page, or a jobs page it links to, embeds or links a board.
//   3. A guessed board name (from the company id, name or domain) answers on
//      Greenhouse, Lever or Ashby AND the board names the company. Guesses that cannot
//      be tied to the company are dropped, since a slug like "pilot" can belong to anyone.
// Companies with no board keep their careers page; the nightly scan stores its text and
// the browser has Claude read it (PROJECT.md §15.2, §15.4).
// data/job_board_overrides.json holds hand-checked corrections, applied last.

import { findBoards, fetchJobs, PLATFORMS } from './ats/index.js';
import { getHtml, getJson } from './http.js';
import { jobsLinks } from './text.js';
import { isHomepage, careersAddress } from './pageroles.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

function slugGuesses(company) {
  const out = new Set([company.id, company.id.replace(/-/g, ''), norm(company.name)]);
  try {
    const host = new URL(company.website).hostname.replace(/^www\./, '');
    out.add(host.split('.')[0]);
  } catch { /* no website */ }
  return [...out].filter((s) => s && s.length >= 3);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const companyNames = (company) =>
  [company.name, ...(company.aliases ?? [])].map((n) => String(n ?? '').trim()).filter((n) => n.length >= 3);

/** Greenhouse boards carry the employer's name: it must match, not merely contain, the company name. */
export function sameName(company, boardName) {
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
export function textNamesCompany(company, texts) {
  const hay = texts.join('\n').slice(0, 200_000);
  return companyNames(company).find((n) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(n)}($|[^\\p{L}\\p{N}])`, 'iu').test(hay)) ?? null;
}

function companyDomains(company) {
  const out = new Set();
  for (const u of [company.website, ...(company.additional_websites ?? [])]) {
    try { out.add(new URL(u).hostname.replace(/^www\./, '').toLowerCase()); } catch { /* skip */ }
  }
  return [...out];
}

/**
 * Tries guessed board names. A guess counts as found only when the board both names the
 * company AND mentions the company's own domain (in posting URLs or text): a matching
 * name alone produced wrong boards in testing (Ghost, Float, Calibre, Lightspeed are
 * all other companies' boards). Name-only matches come back as `guesses` for review.
 */
async function probe(company) {
  const domains = companyDomains(company);
  const hits = [];
  const guesses = [];
  for (const token of slugGuesses(company)) {
    const candidates = [];
    try {
      const meta = await getJson(`https://boards-api.greenhouse.io/v1/boards/${token}`, { timeoutMs: 10000 });
      if (sameName(company, meta.name)) {
        const jobs = await fetchJobs('greenhouse', token).catch(() => []);
        candidates.push({ platform: 'greenhouse', token, named: `board name "${meta.name}"`, texts: [meta.content ?? '', ...jobs.map((j) => `${j.url}\n${j.description}`)] });
      }
    } catch { /* not on Greenhouse */ }
    for (const platform of ['lever', 'ashby']) {
      try {
        const jobs = await fetchJobs(platform, token);
        const named = jobs.length ? textNamesCompany(company, jobs.slice(0, 8).map((j) => `${j.title}\n${j.description}`)) : null;
        // Board URLs contain the guessed token, so only the posting text counts here.
        if (named) candidates.push({ platform, token, named: `postings mention "${named}"`, texts: jobs.map((j) => j.description) });
      } catch { /* not on this platform */ }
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

/**
 * Returns { boards: [{platform, token, foundVia, evidence, jobs}], page: {url, finalUrl} | null,
 *           guesses: [unverified name matches], errors: [] }.
 * Keeps looking past a board that is empty or unreadable (seed URLs go stale), and returns
 * the boards that have openings, or, if none do, the readable empty ones.
 */
export async function discoverCompany(company, override = null) {
  const errors = [];
  const seen = new Map();
  const careers = company.careers ?? {};
  const blocked = new Set([...(override?.remove ?? []), ...(override?.reject ?? [])].map((k) => k.toLowerCase()));
  let page = null;
  let guesses = [];

  async function consider(boards, foundVia) {
    for (const b of boards) {
      const key = `${b.platform}:${b.token.toLowerCase()}`;
      if (seen.has(key) || blocked.has(key)) continue;
      try {
        const jobs = await fetchJobs(b.platform, b.token, { preview: true });
        seen.set(key, { platform: b.platform, token: b.token, foundVia, evidence: b.evidence ?? null, jobs: jobs.total });
      } catch (err) {
        errors.push(`${b.platform}/${b.token}: ${err.message}`);
        seen.set(key, { platform: b.platform, token: b.token, foundVia, evidence: b.evidence ?? null, jobs: null });
      }
    }
  }
  // Career sites hosted on Teamtailor under the company's own domain load Teamtailor's CDN.
  const boardsIn = (html, finalUrl) => {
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
  const hasOpenings = () => [...seen.values()].some((b) => b.jobs > 0);

  // 1. Jobs URLs from the seed data.
  const listed = [careers.careers_url, ...(careers.other_jobs_urls ?? [])].filter(Boolean);
  await consider(findBoards(listed.join(' ')), 'jobs_url');

  // 2. The careers page (falling back to the homepage when the seed URL is dead), then one hop of links.
  if (!hasOpenings()) {
    for (const url of [...new Set([careers.careers_url, company.website].filter(Boolean))]) {
      try {
        const { html, finalUrl } = await getHtml(url);
        // A front page is not a careers page, even when the careers link redirects there.
        if (!page && !isHomepage(finalUrl)) page = { url, finalUrl };
        await consider(boardsIn(html, finalUrl), url === careers.careers_url ? 'careers_page' : 'homepage');
        if (hasOpenings()) break;
        const links = jobsLinks(html, finalUrl);
        await consider(findBoards(links.join(' ')), 'careers_page_link');
        for (const link of links.slice(0, 4)) {
          if (hasOpenings()) break;
          try {
            const sub = await getHtml(link, { timeoutMs: 15000 });
            if (!page && !isHomepage(sub.finalUrl) && careersAddress(sub.finalUrl)) page = { url: link, finalUrl: sub.finalUrl };
            await consider(boardsIn(sub.html, sub.finalUrl), 'linked_page');
          } catch (err) { errors.push(`link ${link}: ${err.message}`); }
        }
        if (hasOpenings()) break;
      } catch (err) {
        errors.push(`page ${url}: ${err.message}`);
      }
    }
  }

  // 3. Name guesses, keeping only the platform with the most openings.
  if (!hasOpenings()) {
    const p = await probe(company);
    guesses = p.guesses;
    await consider(p.hits, 'name_probe');
  }

  const all = [...seen.values()].filter((b) => b.jobs !== null);
  const open = all.filter((b) => b.jobs > 0);
  let boards = open.length ? open : all;
  const probed = boards.filter((b) => b.foundVia === 'name_probe');
  if (probed.length > 1 && probed.length === boards.length) {
    boards = [probed.sort((a, b) => b.jobs - a.jobs)[0]];
  }
  const kept = new Set(boards.map((b) => `${b.platform}:${b.token}`.toLowerCase()));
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
export async function applyOverride(result, override) {
  if (!override) return result;
  const lower = (list) => new Set((list ?? []).map((k) => k.toLowerCase()));
  const drop = lower([...(override.remove ?? []), ...(override.reject ?? [])]);
  const reviewed = lower([...(override.reject ?? []), ...(override.add ?? []).map((a) => `${a.platform}:${a.token}`)]);
  const key = (b) => `${b.platform}:${b.token}`.toLowerCase();
  const boards = result.boards.filter((b) => !drop.has(key(b)));
  for (const a of override.add ?? []) {
    if (boards.some((b) => key(b) === key(a))) continue;
    let jobs = null;
    try { jobs = (await fetchJobs(a.platform, a.token, { preview: true })).total; } catch (err) { result.errors.push(`${a.platform}/${a.token}: ${err.message}`); }
    boards.push({ platform: a.platform, token: a.token, foundVia: 'manual', evidence: a.note ?? null, jobs });
  }
  return { ...result, boards, guesses: (result.guesses ?? []).filter((g) => !reviewed.has(key(g))) };
}

/** A company's entry in data/job_boards.json, from a discovery result. */
export function boardEntry(company, r, checkedOn) {
  return {
    name: company.name,
    checked_on: checkedOn,
    boards: r.boards.map((b) => ({ platform: b.platform, token: b.token, found_via: b.foundVia, evidence: b.evidence ?? null, open_jobs: b.jobs })),
    unverified_guesses: r.guesses ?? [],
    careers_page: r.page ? { url: r.page.url, final_url: r.page.finalUrl } : null,
    errors: r.errors,
  };
}
