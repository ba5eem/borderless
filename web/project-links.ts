// The addresses of the projects in a résumé (#566). Each project is a link to the real thing, and the address comes
// from the person only: as it is written in their résumés, behind words in an uploaded file, or as they typed it here.
// One that is not known stays unknown and is asked for; none is worked out or guessed. Web addresses only.

import { linksIn } from './resume-file.ts';
import type { Career } from './career.ts';
import type { DocLink, ResumeLink, ResumeParts } from './types.ts';

/** A résumé, or what was confirmed here: its words, and the addresses behind words in its file. */
export interface Source { text: string; links?: DocLink[] }
/** One address, and what stands beside it. anchor: the words that are the link; many: others share its line. */
interface Known { url: string; line: string; anchor: string; many: boolean }

const TITLE = /\b(?:projects?|portfolio|open[- ]source|selected works?|side work|apps)\b/i;
const SHARED = /^(?:github|gitlab|bitbucket|linkedin|behance|dribbble|medium|x|twitter|youtube|facebook|instagram)\.(?:com|org|net)$/;
const words = (s: string) => s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
/** Words that are on a link without saying what it goes to. */
const PLAIN = /^(?:(?:view|visit|see|open|try|the|it|my|on|live|source|public) )*(?:link|website|web|site|page|live|demo|app|code|repo|repository|source|github|gitlab|bitbucket|app store|google play|play store|here|url|project|case study|view|visit)?$/;
const has = (text: string, name: string) => ` ${text} `.includes(` ${name} `);

/** A web address as it goes in a link: http or https, with a real host. null for anything else. Pure. */
export function webUrl(s: unknown): string | null {
  const t = String(s ?? '').trim();
  if (!t || /\s/.test(t)) return null;
  const scheme = /^[a-z][a-z\d+.-]*:/i.exec(t)?.[0].toLowerCase();
  if (scheme && !/^https?:$/.test(scheme) && !/^[\w-]+(?:\.[\w-]+)+:\d/.test(t)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && /^[^.].*\.[^.\d][^.]*$/.test(u.hostname) && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}
/** Two ways to write one address are one: http or https, with www or a last slash. */
const sameKey = (url: string) => url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, '');

/** What a line of a projects section calls the project: what stands before its first colon, dash, bracket or comma. Pure. */
export function projectName(item: string): string {
  const t = item.replace(/\s+/g, ' ').trim(), cut = /\s[-–—|·]\s|[–—:|(,]/.exec(t), head = (cut?.index ? t.slice(0, cut.index) : t).trim();
  return head.length <= 80 && head.split(' ').length <= 8 ? head.replace(/[.;]+$/, '') : head.split(' ').slice(0, 6).join(' ');
}
/** The projects in a résumé, and whether the line itself has a web address, which is a link already. Pure. */
export function projectsIn(r: Pick<ResumeParts, 'other'>): { name: string; item: string; shown: boolean }[] {
  const seen = new Set<string>();
  return r.other.filter((s) => TITLE.test(s.title)).flatMap((s) => s.items).flatMap((item) => {
    const name = projectName(item), key = words(name);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ name, item, shown: linksIn(item).some((l) => webUrl(l.href)) }];
  });
}

/** Every web address one source gives. */
function knownIn({ text, links = [] }: Source): Known[] {
  const out: Known[] = [], rows = text.split('\n').map((l) => l.trim()).filter(Boolean);
  rows.forEach((row, i) => {
    const found = linksIn(row).filter((l) => webUrl(l.href)), rest = words(found.reduce((t, l) => t.replace(l.text, ' '), row));
    // An address on a line of its own, or after “Live:”, belongs to the line above it.
    const line = PLAIN.test(rest) ? rows[i - 1] ?? '' : row;
    for (const l of found) out.push({ url: l.href, line, anchor: '', many: new Set(found.map((x) => sameKey(x.href))).size > 1 });
  });
  for (const l of links) out.push({ url: l.url, line: l.line, anchor: l.text, many: links.some((x) => x.line === l.line && sameKey(x.url) !== sameKey(l.url)) });
  return out;
}
/** How surely an address is the project's: 3 its name is the link, 2 the address has its name, 1 it is what the line of the project gives, 0 not. */
function fits(k: Known, name: string, others: string[]): number {
  const anchor = words(k.anchor), line = words(k.line);
  if (anchor && has(anchor, name)) return 3;
  const u = new URL(k.url), bare = name.replaceAll(' ', '');
  // A profile at a place many share is the person, not a project: github.com/jordan, but not github.com/jordan/atlas.
  const host = u.hostname.replace(/^www\./, ''), path = u.pathname.split('/').filter(Boolean), own = SHARED.test(host) ? path.slice(1) : [...host.split('.').slice(0, -1), ...path];
  if (bare.length > 2 && own.some((p) => words(p) === name || words(p).replaceAll(' ', '') === bare)) return 2;
  if (!own.length && !u.search) return 0;
  // Words that name something else are about that, as in “Atlas, on Mapbox”. So is a line with more projects than this one.
  if (!PLAIN.test(anchor) && !linksIn(k.anchor).length) return 0;
  return ` ${line} `.startsWith(` ${name} `) && !others.some((o) => o !== name && !has(name, o) && has(line, o)) && (!k.many || !!anchor) ? 1 : 0;
}
/** The address the person's own sources give for a project, the first source first; null when none does. Pure. */
export function addressOf(name: string, sources: Source[], others: string[] = []): string | null {
  const key = words(name), rest = others.map(words).filter(Boolean);
  if (key.length < 2) return null;
  let best: { url: string; n: number } | null = null;
  for (const k of sources.flatMap(knownIn)) { const n = fits(k, key, rest); if (n > (best?.n ?? 0)) best = { url: k.url, n }; }
  return best && webUrl(best.url);
}

const ABOUT = (name: string) => `Address of ${name}`;
/** What to keep in the career profile for an address typed here: what it is about, and the words that go to later résumés. */
export const addressFact = (name: string, url: string): [about: string, text: string] => [ABOUT(name), `${name}: ${url}`];
/** The address you typed for a project, here or for an earlier résumé. Pure. */
export function toldAddress(c: Pick<Career, 'facts'>, name: string): string | null {
  const key = words(ABOUT(name)), f = Object.values(c.facts).find((x) => words(x.about) === key);
  return f ? webUrl(/\S+$/.exec(f.text)?.[0]) : null;
}

/**
 * The résumé with a link for each project whose address is known: what you typed here first, then what the AI put with it, if
 * your sources have that address and do not give it to something else, then what your sources say. Everything else the AI gave is dropped. Pure.
 */
export function withProjectLinks<R extends Pick<ResumeParts, 'other' | 'links'>>(r: R, sources: Source[], career: Pick<Career, 'facts'> = { facts: {} }): R {
  const all = projectsIn({ other: r.other ?? [] }), names = all.map((p) => p.name), known = sources.flatMap(knownIn), given = Array.isArray(r.links) ? r.links : [];
  const links = all.flatMap(({ name }): ResumeLink[] => {
    const key = words(name), rest = names.map(words).filter((o) => o !== key);
    const said = given.find((l) => words(String(l?.text ?? '')) === key), url = said && webUrl(said.url), at = url ? known.filter((k) => sameKey(k.url) === sameKey(url)) : [];
    const theirs = at.length && !at.some((k) => rest.some((o) => fits(k, o, []) > 0)) && near(sources, key, at.map((k) => sameKey(k.url)));
    const to = toldAddress(career, name) ?? addressOf(name, sources, names) ?? (theirs ? at[0]?.url : null);
    return to ? [{ text: name, url: to }] : [];
  });
  const { links: _, ...rest } = r;
  return { ...rest, ...(links.length ? { links } : {}) } as R;
}
/** Is the project named in the few lines up to one of these addresses? That is how far its own lines go. */
function near(sources: Source[], name: string, urls: string[]): boolean {
  return sources.some(({ text, links = [] }) => {
    const rows = text.split('\n').filter((l) => l.trim());
    return rows.some((row, i) => (linksIn(row).some((l) => urls.includes(sameKey(l.href))) || links.some((l) => urls.includes(sameKey(l.url)) && words(l.line) === words(row)))
      && rows.slice(Math.max(0, i - 5), i + 1).some((x) => has(words(x), name)));
  });
}
