// Finds, for each company, a page about how it works (its culture link, issue #66), its news
// and release feeds (issue #67) and where its headquarters is (issue #64). Writes
// data/company_links.json; sync.ts loads it into companies.links. Run weekly; no AI involved.
//   culture  the company site's own culture / values / handbook / "life at" page
//   feeds    RSS or Atom feeds the site announces (blog, news, changelog, releases)
//   hq       { city, country, lat, lon } from Wikidata, matched by the company's website

import { getHtml, postFormJson } from './http.ts';
import { decodeEntities, elements, stripTags } from './text.ts';
import { itemAt } from './sure.ts';
import type { Day } from '../../web/types.ts';

interface Anchor { url: string; text: string; path: string }
/** An item of an RSS or Atom feed. */
export interface FeedItem { title: string; url: string; published: Day | null }
/** What enrichSite finds. */
export interface SiteLinks { culture: string | null; feeds: string[]; error?: string }
/** A company's headquarters as Wikidata has it. */
export interface FoundHeadquarters { city: string | null; country: string | null; lat: number | null; lon: number | null; wikidata: string }
type Cell = { value: string };
/** A row of the Wikidata answer. Only site and item are always there. */
interface WikidataRow { site: Cell; item: Cell; hqLabel?: Cell; countryLabel?: Cell; hqCountryLabel?: Cell; coord?: Cell; hqCoord?: Cell; countryCoord?: Cell }

// What the link says, and where it leads.
const CULTURE = [
  // Best first: a page about how the company works beats a generic about page.
  { says: /\bculture\b|\bour values\b|\bvalues\b|\bhandbook\b|\bmanifesto\b|\bhow we work\b|\blife at\b|\bworking at\b/i,
    path: /\/(culture|values|our-values|company-values|handbook|manifesto|how-we-work|life-at[\w-]*|working-at[\w-]*|team-culture)\/?$/i },
  { says: /\babout( us)?\b|\bour story\b|\bwho we are\b|\bcompany\b/i,
    path: /\/(about|about-us|company|our-story|who-we-are)\/?$/i },
];

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const site = (h: string) => h.split('.').slice(-2).join('.');

const hrefIn = (attrs: string) => /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
/** The attributes of every <link> tag. After the last > there is none (text.ts, #489). */
const linkTags = (s: string) => [...s.slice(0, s.lastIndexOf('>') + 1).matchAll(/<link\b([^>]*)>/gi)].map((m) => itemAt(m, 1));

function anchors(html: string, base: string): Anchor[] {
  const out: Anchor[] = [];
  for (const a of elements(html, 'a')) {
    const href = hrefIn(a.attrs);
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) continue;
    let url: URL;
    try { url = new URL(decodeEntities(href), base); } catch { continue; }
    if (!/^https?:$/.test(url.protocol)) continue;
    url.hash = '';
    const text = decodeEntities(stripTags(a.inner)).replace(/\s+/g, ' ').trim();
    out.push({ url: url.href, text, path: url.pathname });
  }
  return out;
}

/** The site's culture page (or failing that, its about page), or null. */
export function cultureLink(html: string, baseUrl: string): string | null {
  const s = site(host(baseUrl));
  const own = anchors(html, baseUrl).filter((a) => site(host(a.url)) === s && a.text.length <= 40 && !/\b(blog|careers?|jobs?)\b/i.test(a.path));
  for (const [i, { says, path }] of CULTURE.entries()) {
    const hit = own.find((a) => says.test(a.text) && path.test(a.path))
      ?? own.find((a) => path.test(a.path))
      ?? (i === 0 ? own.find((a) => says.test(a.text)) : null);
    if (hit) return hit.url;
  }
  return null;
}

/** RSS / Atom feeds announced with <link rel="alternate">. */
export function announcedFeeds(html: string, baseUrl: string): string[] {
  const out: string[] = [];
  for (const a of linkTags(html)) {
    if (!/\brel\s*=\s*["']?alternate/i.test(a) || !/application\/(rss|atom)\+xml/i.test(a)) continue;
    const href = hrefIn(a);
    if (!href || /comments/i.test(href)) continue;
    try { out.push(new URL(decodeEntities(href), baseUrl).href); } catch { /* skip */ }
  }
  return [...new Set(out)];
}

/** Links to the site's blog, news, changelog or release notes. */
export function newsPages(html: string, baseUrl: string): string[] {
  const s = site(host(baseUrl));
  const hits = anchors(html, baseUrl).filter((a) => site(host(a.url)) === s
    && /^\/?(blog|news|newsroom|press|changelog|releases?|release-notes|updates|whats-new)\/?$/i.test(a.path.replace(/^\/[a-z]{2}(-[a-z]{2})?\//i, '/')));
  return [...new Set(hits.map((a) => a.url))].slice(0, 3);
}

const tag = (xml: string, name: string) => {
  const [e] = elements(xml, name);
  return e ? stripTags(decodeEntities(e.inner.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1'))).replace(/\s+/g, ' ').trim() : null;
};

/** Items of an RSS or Atom feed: [{ title, url, published }] (published as YYYY-MM-DD or null). */
export function parseFeed(xml: string, feedUrl: string): FeedItem[] | null {
  if (!/<(rss|feed|rdf:RDF)\b/i.test(xml)) return null;
  const items: FeedItem[] = [];
  for (const { inner: body } of elements(xml, 'item|entry')) {
    const title = tag(body, 'title');
    const links = linkTags(body).filter((a) => hrefIn(a)), rel = (a: string) => /\brel\s*=\s*["']([^"']*)/i.exec(a)?.[1]?.toLowerCase();
    const at = links.find((a) => rel(a) === 'alternate') ?? links.find((a) => !rel(a));
    let link = (at && hrefIn(at))
      ?? tag(body, 'link') ?? tag(body, 'guid');
    if (!title || !link) continue;
    try { link = new URL(decodeEntities(link.trim()), feedUrl).href; } catch { continue; }
    if (!/^https?:/.test(link)) continue;
    const when = tag(body, 'pubDate') ?? tag(body, 'published') ?? tag(body, 'updated') ?? tag(body, 'dc:date');
    const d = when ? new Date(when) : null;
    items.push({ title: title.slice(0, 300), url: link, published: d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null });
  }
  return items;
}

const COMMON_FEEDS = ['/feed', '/blog/feed', '/rss.xml', '/blog/rss.xml', '/feed.xml', '/blog/feed.xml', '/atom.xml', '/index.xml', '/blog/index.xml'];

async function isFeed(url: string) {
  try {
    const { html } = await getHtml(url, { maxBytes: 400_000, timeoutMs: 10000 });
    return (parseFeed(html, url)?.length ?? 0) > 0;
  } catch { return false; }
}

/** Culture link and feeds for one company. */
export async function enrichSite(company: { website?: string | null }): Promise<SiteLinks> {
  const out: SiteLinks = { culture: null, feeds: [] };
  if (!company.website) return out;
  let html: string, finalUrl: string;
  try {
    ({ html, finalUrl } = await getHtml(company.website, { timeoutMs: 15000 }));
  } catch (err) {
    out.error = String((err as Error).message).slice(0, 200);
    return out;
  }
  out.culture = cultureLink(html, finalUrl);
  const feeds = new Set<string>(announcedFeeds(html, finalUrl));
  // A feed announced on the blog or changelog page, if the front page has none.
  if (!feeds.size) {
    for (const p of newsPages(html, finalUrl)) {
      try {
        const sub = await getHtml(p, { timeoutMs: 10000 });
        for (const f of announcedFeeds(sub.html, sub.finalUrl)) feeds.add(f);
      } catch { /* skip */ }
      if (feeds.size) break;
    }
  }
  if (!feeds.size) {
    for (const p of COMMON_FEEDS) {
      const u = new URL(p, finalUrl).href;
      if (await isFeed(u)) { feeds.add(u); break; }
    }
  }
  // Keep feeds on the company's own site, at most three.
  const s = site(host(finalUrl));
  const twin = (f: string) => f.replace(/\.(xml|atom|rss)$/, '');
  out.feeds = [...feeds].filter((f) => site(host(f)) === s || /(substack|medium|ghost|github)\.(com|io)$/.test(host(f)))
    .filter((f, i, all) => all.findIndex((g) => twin(g) === twin(f)) === i) // an .atom twin of an .rss feed
    .slice(0, 3);
  return out;
}

/** Website spellings to look up on Wikidata (it stores whichever the editor typed). */
export function websiteVariants(url: string): string[] {
  let u: URL;
  try { u = new URL(url); } catch { return []; }
  const h = u.hostname.replace(/^www\./, '');
  const out: string[] = [];
  for (const scheme of ['https', 'http']) for (const w of ['', 'www.']) for (const slash of ['', '/']) out.push(`${scheme}://${w}${h}${slash}`);
  return out;
}

const WIKIDATA = 'https://query.wikidata.org/sparql';

/** { companyId: { city, country, lat, lon, wikidata } } for the companies Wikidata knows. */
export async function headquarters(companies: { id: string; website?: string | null }[], { batch = 25 }: { batch?: number } = {}): Promise<Record<string, FoundHeadquarters>> {
  const bySite = new Map<string, string>();
  for (const c of companies) for (const v of websiteVariants(c.website ?? '')) bySite.set(v, c.id);
  const sites = [...bySite.keys()];
  const found: Record<string, FoundHeadquarters> = {};
  for (let i = 0; i < sites.length; i += batch * 8) {
    const chunk = sites.slice(i, i + batch * 8);
    const query = `SELECT ?site ?item ?hqLabel ?countryLabel ?hqCountryLabel ?coord ?hqCoord ?countryCoord WHERE {
      VALUES ?site { ${chunk.map((s) => `<${s.replace(/[<>"\s]/g, '')}>`).join(' ')} }
      ?item wdt:P856 ?site .
      OPTIONAL { ?item p:P159 ?st . ?st ps:P159 ?hq . OPTIONAL { ?st pq:P625 ?coord } OPTIONAL { ?hq wdt:P625 ?hqCoord } OPTIONAL { ?hq wdt:P17 ?hqCountry } }
      OPTIONAL { ?item wdt:P17 ?country . OPTIONAL { ?country wdt:P625 ?countryCoord } }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }`;
    let rows: WikidataRow[];
    try {
      // POST: a batch of website spellings is too long for a GET address.
      const res = await postFormJson(WIKIDATA, { query, format: 'json' }, { timeoutMs: 60000, headers: { accept: 'application/sparql-results+json' } }) as { results: { bindings: WikidataRow[] } };
      await new Promise((r) => setTimeout(r, 1000)); // be gentle with the public endpoint
      rows = res.results.bindings;
    } catch (err) {
      console.error(`wikidata batch ${i / (batch * 8)} failed: ${(err as Error).message}`);
      continue;
    }
    for (const r of rows) {
      const id = bySite.get(r.site.value);
      if (!id) continue; // a site that was not asked about
      const point = (r.coord ?? r.hqCoord ?? r.countryCoord)?.value;
      const m = point && /Point\(([-\d.]+) ([-\d.]+)\)/.exec(point);
      const cand: FoundHeadquarters = {
        city: r.hqLabel?.value && !/^Q\d+$/.test(r.hqLabel.value) ? r.hqLabel.value : null,
        country: r.hqCountryLabel?.value ?? r.countryLabel?.value ?? null,
        lat: m ? Math.round(Number(m[2]) * 100) / 100 : null,
        lon: m ? Math.round(Number(m[1]) * 100) / 100 : null,
        wikidata: r.item.value.replace('http://www.wikidata.org/entity/', ''),
      };
      if (cand.lat === null || !cand.country) continue;
      const score = (x: FoundHeadquarters) => (x.city ? 2 : 0) + (x.country ? 1 : 0);
      if (!found[id] || score(cand) > score(found[id])) found[id] = cand;
    }
  }
  return found;
}
