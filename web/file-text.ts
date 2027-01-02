// The words in a file (#294, #469, #566), read in the browser: text and Word files here, PDFs by pdf-text.ts. Apart from
// documents.ts, which keeps your files, so that the free scanners (/ats-scanner, /disc) read one and keep nothing.

import type { DocLink } from './types.ts';

export const MAX_FILE = 4 * 1024 * 1024;
const MAX_TEXT = 200_000;
export const ext = (name: string | null | undefined) => (/\.([a-z0-9]+)$/i.exec(name ?? '')?.[1] ?? '').toLowerCase();
/** Same text, tidy: Unix newlines, no trailing spaces, no runs of blank lines. */
export const tidy = (t: unknown) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT);

// ---------- text out of a .docx (a zip with word/document.xml in it, and its page headers and footers beside it) ----------
async function inflate(bytes: Uint8Array<ArrayBuffer>, limit: number) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { await reader.cancel(); throw new Error('The document is too large to read.'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
/** One file out of a zip, by its name or the first one a test picks, or null. */
export async function unzipOne(buf: ArrayBuffer, want: string | ((name: string) => boolean), limit = 20 * 1024 * 1024) {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = -1;
  for (let i = b.length - 22; i >= 0 && i >= b.length - 65_600; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) return null;
  let at = v.getUint32(end + 16, true);
  for (let k = v.getUint16(end + 10, true); k > 0 && at + 46 <= b.length && v.getUint32(at, true) === 0x02014b50; k--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), nl = v.getUint16(at + 28, true), xl = v.getUint16(at + 30, true), cl = v.getUint16(at + 32, true), local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(b.subarray(at + 46, at + 46 + nl));
    if (typeof want === 'string' ? name === want : want(name)) {
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = b.subarray(from, from + size);
      return method === 0 ? data : method === 8 ? inflate(data, limit) : null;
    }
    at += 46 + nl + xl + cl;
  }
  return null;
}
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(Math.min(0x10ffff, parseInt(d ?? x, d ? 10 : 16))) : ENT[n] ?? m));
/** The words of word/document.xml, or of a page header or footer, a paragraph a line. */
export function docxText(xml: string) {
  // A text box is there twice: as it is, and once more for old versions of Word.
  return tidy(unxml(String(xml).replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, '').split(/<\/w:p>/).map((p) => {
    const bullet = /<w:numPr[ >]/.test(p) ? '- ' : '';
    const words = [...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\b[^>]*\/>|<w:(?:br|cr)\b[^>]*\/>/g)]
      .map((m) => (m[1] !== undefined ? m[1] : m[0].startsWith('<w:tab') ? '\t' : '\n')).join('');
    return words.trim() ? bullet + words : '';
  }).join('\n')));
}
/**
 * The web addresses behind words in a Word file (#566), which its text does not show: links kept in the file's list (`rels`), and the older
 * kind written as a field. Each with the line it is in, or the one above when there is nothing else in it, like “Live demo”. Pure.
 */
export function docxLinks(xml: string, rels: string): DocLink[] {
  const to = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), unxml(attr(m[0], 'Target'))])), out: DocLink[] = [];
  let above = '';
  for (const p of xml.replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, '').split(/<\/w:p>/)) {
    const line = docxText(p).replace(/^- /, '').replace(/\s+/g, ' ');
    const add = (url: string | undefined, inside: string) => { const text = docxText(inside).replace(/\s+/g, ' '); if (url && /^https?:\/\//i.test(url)) out.push({ text, url, line: text === line ? above : line }); };
    for (const m of p.matchAll(/<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>/g)) add(to.get(attr(m[1] ?? '', 'r:id')), m[2] ?? '');
    const field = (s: string) => /HYPERLINK\s+"([^"]+)"/.exec(unxml(s))?.[1];
    for (const m of p.matchAll(/<w:fldSimple\b([^>]*)>([\s\S]*?)<\/w:fldSimple>/g)) add(field(attr(m[1] ?? '', 'w:instr')), m[2] ?? '');
    for (const m of p.matchAll(/<w:fldChar\b[^>]*w:fldCharType="begin"[^>]*>([\s\S]*?)<w:fldChar\b[^>]*w:fldCharType="separate"[^>]*>([\s\S]*?)<w:fldChar\b[^>]*w:fldCharType="end"/g)) add(field([...(m[1] ?? '').matchAll(/<w:instrText\b[^>]*>([^<]*)</g)].map((x) => x[1]).join('')), m[2] ?? '');
    if (line) above = line;
  }
  return out;
}
/** The ones their own line does not already say, each once, and no more than a résumé has. */
export const hidden = (links: DocLink[]) => links.filter((l, i) => { const bare = l.url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, ''); return !`${l.text} ${l.line}`.toLowerCase().includes(bare.toLowerCase()) && links.findIndex((x) => x.url === l.url && x.line === l.line && x.text === l.text) === i; }).slice(0, 60).map((l) => ({ text: l.text.slice(0, 200), url: l.url.slice(0, 600), line: l.line.slice(0, 300) }));
/** The addresses behind words in a file, where it can be read here. */
export async function linksOf(name: string, buf: ArrayBuffer): Promise<DocLink[]> {
  if (ext(name) === 'pdf') return (await (await import('./pdf-text.ts')).pdfText(name, buf)).links;
  if (ext(name) !== 'docx') return [];
  const part = async (n: string) => { const x = await unzipOne(buf, n); return x ? new TextDecoder().decode(x) : ''; };
  return docxLinks(await part('word/document.xml'), await part('word/_rels/document.xml.rels'));
}
const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
/**
 * A Word file as its reader sees it (#469): the page header first, where many résumés have the name and how to reach the person, then
 * the page, then the footer. A line the header has is not said again at the top of the page, nor any line in the footer, and a page number is not said at all.
 */
async function wordText(buf: ArrayBuffer): Promise<string> {
  const part = async (name: string) => { const x = await unzipOne(buf, name); return x ? new TextDecoder().decode(x) : ''; }, xml = await part('word/document.xml');
  if (!xml) return '';
  const seen = new Set<string>();
  // One that cannot be read must not take the page with it.
  const around = async (kind: 'header' | 'footer'): Promise<string> => {
    const refs = [...xml.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*>`, 'g'))].map((m) => ({ type: attr(m[0], 'w:type') || 'default', id: attr(m[0], 'r:id') }));
    if (!refs.length) return '';
    // Word keeps a first page's or an even page's own header also where it is switched off and shows on no page.
    const on = (xml: string, tag: string) => { const t = new RegExp(`<w:${tag}\\b[^>]*>`).exec(xml); return !!t && !/w:val="(?:0|false|off)"/.test(t[0]); };
    const shown = { first: on(xml, 'titlePg'), default: true, even: refs.some((r) => r.type === 'even') && on(await part('word/settings.xml'), 'evenAndOddHeaders') }, rels = [...(await part('word/_rels/document.xml.rels')).matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]);
    const out: string[] = [];
    for (const type of ['first', 'default', 'even'] as const) for (const r of shown[type] ? refs.filter((x) => x.type === type) : []) {
      const to = attr(rels.find((x) => attr(x, 'Id') === r.id) ?? '', 'Target');
      for (const l of to ? docxText(await part(to.startsWith('/') ? to.slice(1) : `word/${to}`)).split('\n') : []) {
        const t = l.trim();
        if (!t || seen.has(t) || /^(?:page\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$/i.test(t)) continue;
        seen.add(t); out.push(l);
      }
    }
    return out.join('\n');
  };
  const head = await around('header').catch(() => ''), lines = docxText(xml).split('\n');
  let n = 0;
  const body = lines.filter((l) => { const t = l.trim(); return !t || n++ >= 6 || !seen.has(t); });
  for (const l of body) seen.add(l.trim());
  const foot = await around('footer').catch(() => '');
  return tidy([head, body.join('\n'), foot].filter(Boolean).join('\n'));
}
/** The text of a file, or '' where it cannot be read here (.doc, pictures). PDFs: pdf-text.ts. */
export async function textOf(name: string, buf: ArrayBuffer): Promise<string> {
  const e = ext(name);
  if (e === 'txt' || e === 'md') return tidy(new TextDecoder().decode(buf));
  if (e === 'docx') return wordText(buf);
  return '';
}
