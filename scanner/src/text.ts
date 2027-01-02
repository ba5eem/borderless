// Minimal HTML → text helpers. Good enough for job descriptions and careers pages;
// no DOM parser needed.

import { itemAt } from './sure.ts';

// The named characters of Latin-1 from 160 (nbsp) to 255, in order: the accented letters, £ and ¥ (#488).
const LATIN1 = `nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest
  Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig
  agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml`.split(/\s+/);
const NAMED: Record<string, string> = {
  ...Object.fromEntries(LATIN1.map((name, i) => [name, String.fromCharCode(160 + i)])),
  // A soft hyphen only says where a word may break: kept, it would hide the word from every rule that looks for it.
  shy: '', nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', minus: '−', rsquo: '’', lsquo: '‘', sbquo: '‚', rdquo: '”', ldquo: '“', bdquo: '„', lsaquo: '‹', rsaquo: '›', hellip: '…', bull: '•',
  euro: '€', trade: '™', OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ',
};

const named = (e: string) => (Object.hasOwn(NAMED, e) ? NAMED[e] : undefined);

export function decodeEntities(s: unknown): string {
  return String(s ?? '').replace(/\u0000/g, '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m: string, e: string) => {
    if (e.startsWith('#')) {
      const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    // &Uuml; and &uuml; are two letters; &AMP; is only a loud &amp;.
    return named(e) ?? named(e.toLowerCase()) ?? m;
  });
}

// Pages come from anyone and are up to 3 MB. A pattern like /<!--[\s\S]*?-->/ starts over at every opening and
// runs to the end of the page each time, so a page of openings that never close took hours (#489). What closes
// a tag is looked for here instead, and once it is not there it is not looked for again.

/** indexOf, for positions that only move forward: each part of the text is searched once. Capital letters count as small ones. */
function ahead(text: string): (what: string, from: number) => number {
  const low = text.replace(/[A-Z]+/g, (x) => x.toLowerCase()), next = new Map<string, number>(); // toLowerCase() on the whole would move places: İ becomes two
  return (what, from) => {
    let i = next.get(what);
    if (i === undefined || (i >= 0 && i < from)) next.set(what, i = low.indexOf(what, from));
    return i;
  };
}

/** The text without what `open` starts and `close` ends. One that never closes stays. */
function without(text: string, open: RegExp, close: (m: RegExpExecArray) => string): string {
  const find = ahead(text);
  let out = '', at = 0;
  for (let m; (m = open.exec(text));) {
    const end = close(m), i = find(end, open.lastIndex);
    if (i < 0) continue;
    out += `${text.slice(at, m.index)} `;
    at = open.lastIndex = i + end.length;
  }
  return out + text.slice(at);
}

/** Replaces tags. After the last > there is none, and looking there would cost a run to the end from every <. */
function replaceTags(text: string, tag: RegExp, by: string): string {
  const end = text.lastIndexOf('>') + 1;
  return text.slice(0, end).replace(tag, by) + text.slice(end);
}
/** The text without its tags, a space for each. */
export const stripTags = (html: string): string => replaceTags(html, /<[^>]+>/g, ' ');

export interface Element { name: string; attrs: string; inner: string }
/**
 * The elements with these names (`a|h[1-5]`), each from its opening tag to the first closing one, in
 * order. `want` leaves one out before it is taken, so what is inside it is still looked at.
 */
export function* elements(html: string, names: string, want: (name: string, attrs: string) => boolean = () => true): Generator<Element> {
  const find = ahead(html), open = new RegExp(`<(${names})\\b`, 'gi');
  for (let m; (m = open.exec(html));) {
    const name = itemAt(m, 1).toLowerCase(), end = find('>', open.lastIndex);
    if (end < 0) return;
    const attrs = html.slice(open.lastIndex, end), close = find(`</${name}>`, open.lastIndex = end + 1);
    if (close < 0 || !want(name, attrs)) continue;
    open.lastIndex = close + name.length + 3;
    yield { name, attrs, inner: html.slice(end + 1, close) };
  }
}

export function htmlToText(html: unknown): string {
  if (!html) return '';
  let text = String(html).replace(/\u0000/g, '');
  text = without(text, /<(script|style|noscript|svg|template)/gi, (m) => `</${itemAt(m, 1).toLowerCase()}>`);
  text = without(text, /<!--/g, () => '-->');
  text = replaceTags(text, /<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr|li|h[1-6])\b[^>]*>/gi, '\n');
  return decodeEntities(stripTags(text))
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const MULTI_PART_TLDS = new Set(['co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'com.br', 'co.in', 'com.sg', 'co.za', 'com.mx']);

function siteDomain(hostname: string) {
  const parts = hostname.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return MULTI_PART_TLDS.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

/** Same-site links whose text or href looks like a jobs page. */
export function jobsLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  let base: URL;
  try { base = new URL(baseUrl); } catch { return []; }
  const baseDomain = siteDomain(base.hostname);
  const link = (attrs: string) => [...attrs.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)].at(-1)?.[1];
  for (const a of elements(String(html), 'a', (_, attrs) => !!link(attrs))) {
    const label = htmlToText(a.inner).toLowerCase();
    const href = link(a.attrs);
    if (!href) continue;
    if (/\bopening[- ]keynote\b/i.test(`${href} ${label}`)) continue;
    if (!/\b(jobs?|careers?|openings?|open[- ]roles?|positions?|vacanc\w*|join[- ]us|join[- ]our[- ]team|hiring|work[- ]with[- ]us)\b/i.test(`${href} ${label}`)) continue;
    try {
      const u = new URL(href, base);
      if (!/^https?:$/.test(u.protocol)) continue;
      if (siteDomain(u.hostname) !== baseDomain) continue;
      u.hash = '';
      if (u.href !== base.href) out.add(u.href);
    } catch { /* bad href */ }
  }
  return [...out];
}
