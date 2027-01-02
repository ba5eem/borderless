// The addresses of the projects in a résumé (#566). Each project is a link to the real thing, and the address comes
// from the person only: as it is written in their résumés, behind words in an uploaded file, or as they typed it here.
// One that is not known stays unknown and is asked for; none is worked out or guessed. Web addresses only.

import { isHeading, isProjects, linksIn, projectName } from './resume-file.ts';
import type { Career } from './career.ts';
import type { DocLink, ResumeLink, ResumeParts } from './types.ts';

/** A résumé, or what was confirmed here: its words, and the addresses behind words in its file. */
export interface Source { text: string; links?: DocLink[] }
/**
 * One address as it stands in a source. line: the line whose project it may be; before and after: what is around it there; anchor: the words that
 * are the link ('' for an address written out, null when the file does not say); below: it is on its own, under that line; named: under a heading for projects.
 */
interface Known { url: string; line: string; before: string; after: string; anchor: string | null; below: boolean; named: boolean }

const words = (s: string) => s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
/** Words that are on a link without saying what it goes to. */
const LABEL = '(?:(?:view|visit|see|open|try|the|live|source|public|project) )*(?:link|website|site|page|live|demo|app|code|repo|repository|source|github|gitlab|bitbucket|app store|google play|play store|url|project|case study)';
const PLAIN = new RegExp(`^${LABEL}$`);
/** A place where many people have a page of their own, and their projects under it. */
const SHARED = /^(?:github|gitlab|bitbucket|linkedin|behance|dribbble|medium|x|twitter|youtube|facebook|instagram)\.(?:com|org|net)$/;
const has = (text: string, name: string) => ` ${text} `.includes(` ${name} `);
// A heading ends the part before it: only what stands under one for projects is taken for a project.
const OTHER_PART = /^(?:(?:work|professional|relevant|other|career|technical|core|key|executive|volunteer|additional|personal) )*(?:experience|employment|work history|history|education|skills|summary|profile|objective|about me|certificat\w*|certifications|qualifications|languages|tools|technologies|interests|hobbies|references|awards|honou?rs|achievements|volunteering|publications|contact|training|courses|memberships|activities|patents|information|details)(?: (?:and )?[a-z]+)?$/;
const MARK = /^\s*(?:[-–—*•▪●◦‣·]|\d+[.)])\s+/;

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

/** The projects in a résumé. shown: its line says its own address already, which is a link by itself. Pure. */
export function projectsIn(r: Pick<ResumeParts, 'other'>): { name: string; item: string; shown: boolean }[] {
  const seen = new Set<string>(), items = r.other.filter((s) => isProjects(s.title)).flatMap((s) => s.items), names = items.map((x) => words(projectName(x)));
  return items.flatMap((item) => {
    const name = projectName(item), key = words(name);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ name, item, shown: knownIn({ text: `Projects\n${item.replace(/\s+/g, ' ')}` }).some((k) => sureOf(k, key, names)) }];
  });
}

/** Every web address one source gives, with where it stands. */
function knownIn({ text, links = [] }: Source): Known[] {
  const out: Known[] = [], rows = text.split('\n').filter((l) => l.trim()).map((l) => l.replace(MARK, '').trim());
  let on = false;
  const under = rows.map((row) => { if (row.length <= 50 && !linksIn(row).length) { const t = row.replace(/:$/, ''); if (isHeading(t)) on = true; else if (OTHER_PART.test(words(t))) on = false; } return on; });
  rows.forEach((row, i) => {
    for (const l of linksIn(row)) {
      if (!webUrl(l.href)) continue;
      const before = row.slice(0, l.at), after = row.slice(l.at + l.text.length), below = i > 0 && !words(after) && (!words(before) || PLAIN.test(words(before)));
      out.push({ url: l.href, line: below ? rows[i - 1] ?? '' : row, before, after, anchor: '', below, named: !!under[i] });
    }
  });
  for (const l of links) {
    const anchor = l.text.replace(/\s+/g, ' ').trim(), key = words(anchor), given = l.line.replace(MARK, '').replace(/\s+/g, ' ').trim();
    // Words on a line of their own come with the line above. A label like “Live demo” is about that one, a name only about itself.
    const apart = !!key && !given.includes(anchor) && rows.some((row) => words(row) === key), below = apart && PLAIN.test(key) && rows.some((row, i) => words(row) === key && words(rows[i - 1] ?? '') === words(given));
    const line = apart && !below ? anchor : given, at = anchor ? line.indexOf(anchor) : -1, lost = !anchor || (at < 0 ? !below : line.includes(anchor, at + 1));
    // The same line in two parts of the résumé says nothing sure.
    const mine = rows.flatMap((row, i) => (words(row) === words(line) ? [i] : [])), named = mine.length > 0 && mine.every((i) => under[i]);
    out.push({ url: l.url, line, before: at < 0 ? '' : line.slice(0, at), after: at < 0 ? '' : line.slice(at + anchor.length), anchor: lost ? null : anchor, below, named });
  }
  return out;
}
/** What a line calls its project: what stands before its first address, cut like the name of an item. */
const nameIn = (line: string) => { const [l] = linksIn(line); return words(projectName(l ? line.slice(0, l.at).replace(/[\s([|·:–—-]+$/, '') : line)); };
/** Whether the address has the project's name: its own host, or its own page at a place many share. */
function saysName(url: string, name: string): 'host' | 'page' | null {
  const u = new URL(url), host = u.hostname.replace(/^www\./, ''), bare = name.replaceAll(' ', ''), is = (p: string) => words(p).replaceAll(' ', '') === bare;
  if (bare.length < 3) return null;
  if (SHARED.test(host)) return u.pathname.split('/').filter(Boolean).slice(1).some(is) ? 'page' : null;
  return host.split('.').slice(0, -1).some(is) ? 'host' : null;
}
/** A page at a place many share that is the person's own, and no project's: github.com/jordan. */
const profile = (url: string) => { const u = new URL(url); return SHARED.test(u.hostname.replace(/^www\./, '')) && u.pathname.split('/').filter(Boolean).length < 2 && !u.search; };
const OPENS = /(?:^|[([|·:–—]|\s-)\s*$/, CLOSES = /^\s*(?:$|[)\]|·;–—]|-\s|\.$)/, LABELED = new RegExp(`(?:^|[([|·:;.–—]|\\s-)\\s*${LABEL}\\s*[:–—-]?\\s*$`, 'i');
const OF = /\b(?:from|of|on|with|for|by|via|using|uses|to|and|in|like|at|as|than|or|over|against|into|the|an?)\s*$/i;
/**
 * Whether an address is surely this project's. Most addresses on a project's line are its own, but some are of what it is built on or for
 * (“a map with data from openstreetmap.org”), so the line has to be this project's and the address has to stand where only its own would:
 * on the name itself, right after the name, after a label such as “Live demo”, or with the project's name in it. Everything else is for the person to say.
 */
function sureOf(k: Known, name: string, others: string[]): boolean {
  const line = words(k.line);
  if (!k.named || nameIn(k.line) !== name || others.some((o) => o && o !== name && !has(name, o) && has(line, o))) return false;
  if (k.anchor === null) return false;
  const anchor = words(k.anchor), written = !anchor || linksIn(k.anchor).length > 0;
  if (!written && anchor === name) return !words(k.before) && !k.below;
  if (profile(k.url)) return false;
  if (!written) return PLAIN.test(anchor) && (k.below || (OPENS.test(k.before) && CLOSES.test(k.after)));
  if (!CLOSES.test(k.after)) return false;
  if (k.below ? PLAIN.test(words(k.before)) : words(k.before) === name || LABELED.test(k.before)) return true;
  // The name a second time may be of something else that is called the same.
  const said = saysName(k.url, name), rest = k.below ? k.line : k.before;
  if (!said || (` ${words(rest)} `.split(` ${name} `).length > 2)) return false;
  return k.below || OPENS.test(k.before) ? !(k.below && OF.test(k.line)) : said === 'host' && !OF.test(k.before);
}
const list = (names: string[]) => [...new Set(names.map(words).filter(Boolean))];
const sureOnes = (name: string, sources: Source[], others: string[]) => { const key = words(name), rest = list(others); return key.length < 2 ? [] : sources.flatMap(knownIn).filter((k) => sureOf(k, key, rest)).flatMap((k) => webUrl(k.url) ?? []); };
/** The address the person's own sources surely give for a project, the first source first; null when none does. Pure. */
export const addressOf = (name: string, sources: Source[], others: string[] = []): string | null => sureOnes(name, sources, others)[0] ?? null;
/** An address that stands with a project and may be its own, or that of something it uses: to be offered, never used by itself. One behind words that say something else is not offered. Pure. */
export function maybeAddress(name: string, sources: Source[]): string | null {
  const key = words(name), all = key.length < 2 ? [] : sources.flatMap(knownIn).filter((k) => { const a = words(k.anchor ?? ''); return !profile(k.url) && (!a || a === key || PLAIN.test(a) || linksIn(k.anchor ?? '').length > 0); });
  const k = all.find((x) => nameIn(x.line) === key && !!saysName(x.url, key)) ?? all.find((x) => nameIn(x.line) === key) ?? all.find((x) => words(x.anchor ?? '') === key);
  return k ? webUrl(k.url) : null;
}

const ABOUT = (name: string) => `Address of ${name}`;
/** What to keep in the career profile for an address typed here: what it is about, and the words that go to later résumés. */
export const addressFact = (name: string, url: string): [about: string, text: string] => [ABOUT(name), `${name}: ${url}`];
/** What to keep when a project is to have no link: no words, so nothing of it goes to a résumé or an AI. */
export const noAddressFact = (name: string): [about: string, text: string] => [ABOUT(name), ''];
/** What you said about a project's address, here or for an earlier résumé: the address, 'none' when it is to have no link, null when you said nothing. Pure. */
export function toldAddress(c: Pick<Career, 'facts'>, name: string): string | null {
  const key = words(ABOUT(name)), f = Object.values(c.facts).find((x) => words(x.about) === key);
  return f ? (f.text.trim() ? webUrl(/\S+$/.exec(f.text)?.[0]) : 'none') : null;
}

/**
 * The résumé with a link for each project whose address is sure: what you said here first, else what your sources surely give, where
 * the AI's choice decides between two of them. An address the AI gives that is not one of those is dropped. Pure.
 */
export function withProjectLinks<R extends Pick<ResumeParts, 'other' | 'links'>>(r: R, sources: Source[], career: Pick<Career, 'facts'> = { facts: {} }): R {
  const all = projectsIn({ other: r.other ?? [] }), names = all.map((p) => p.name), given = Array.isArray(r.links) ? r.links : [];
  const links = all.flatMap(({ name }): ResumeLink[] => {
    const told = toldAddress(career, name), sure = told ? [] : sureOnes(name, sources, names), picked = webUrl(given.find((l) => words(String(l?.text ?? '')) === words(name))?.url);
    const to = told ?? sure.find((u) => picked && sameKey(u) === sameKey(picked)) ?? sure[0];
    return to && to !== 'none' ? [{ text: name, url: to }] : [];
  });
  const { links: _, ...rest } = r;
  return { ...rest, ...(links.length ? { links } : {}) } as R;
}
/** The web addresses a text has that none of the sources gives: the AI must not write one of its own. Pure. */
export function strangeAddresses(text: string, sources: Source[]): string[] {
  const known = new Set(sources.flatMap(({ text: t, links = [] }) => [...linksIn(t).map((l) => l.href), ...links.map((l) => l.url)]).map(sameKey));
  return [...new Set(linksIn(text).filter((l) => webUrl(l.href) && !known.has(sameKey(l.href))).map((l) => l.text))];
}
