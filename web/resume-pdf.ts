// The same résumé or letter as a PDF (#288, #335), for employers that ask for one. Also written here,
// so nothing leaves the browser. It has the words and the order of the Word file, as real text in one column.
// It uses Helvetica, which every PDF reader has and which shows Western European letters. A word with
// any other letter (Łukasz, Ελένη, Юлия) uses a font of the same widths that goes into the file (#331):
// web/fonts/pdf-sans-*.ttf, loaded only then. Signs without a letter in them, like an emoji, are left out.

import { letterLines, lines, linksIn, TIGHT } from './resume-file.ts';
import { sure } from './sure.ts';
import type { Line, LineKind, Tight } from './resume-file.ts';
import type { LetterParts, ResumeLink, ResumeParts } from './types.ts';

/** F1, F2: Helvetica and its bold. F3, F4: the font in the file, and its bold. */
type Font = 'F1' | 'F2' | 'F3' | 'F4';
/** Where the address in a word goes, and which of its letters are the address. */
interface Link { href: string; from: number; to: number }
/** A word and its font. */
type Word = [text: string, font: Font, link?: Link];

// Bytes 128 to 159 of the encoding PDF calls WinAnsi. 160 to 255 are the same as Unicode.
const HIGH = '€ ‚ƒ„…†‡ˆ‰Š‹Œ Ž  ‘’“”•–—˜™š›œ žŸ';
const CODE = new Map([...HIGH].flatMap((c, i): [string, number][] => (c === ' ' ? [] : [[c, 128 + i]])));
for (let i = 32; i < 256; i++) if (i < 127 || i > 159) CODE.set(String.fromCharCode(i), i);
// Signs with an equal in that encoding, among them the many marks that are an apostrophe to everyone who
// types one: the ʻ of Hawaiʻi, a phone's ʼ, a backwards ‛. Letters are never swapped: a name stays as you write it.
const SAME = new Map(Object.entries({
  '‘': 'ʻʽ❛', '’': 'ʼ‛❜', "'": 'ʹ′‵＇', '“': '‟❝〝', '”': '❞〞', '"': '″‶＂', '-': '\u2010\u2011\u2043\ufe63\uff0d', '–': '\u2012\u2212', '—': '\u2015',
  '•': '●▪◦‣■◆►➢➤∙', '·': '‧⋅', '->': '→➔➜', '<-': '←', '>=': '≥', '<=': '≤', '~': '≈',
}).flatMap(([to, from]) => [...from].map((c): [string, string] => [c, to])));
const tidy = (s: unknown) => String(s ?? '').normalize('NFC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/g, '').replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ');

/** One of the fonts that can go into the file. */
export interface PdfFont { glyph: Map<string, number>; wide: number[]; box: number[]; up: number; down: number; packed: Uint8Array; size: number }
export interface PdfFonts { regular: PdfFont; bold: PdfFont }

/** Text the PDF can show. A letter in neither font stays, for notInPdf to name. */
function clean(s: unknown, fonts?: PdfFonts | null) {
  const can = (c: string) => CODE.has(c) || !!fonts?.regular.glyph.has(c);
  let out = '';
  for (const c of tidy(s)) {
    const same = SAME.get(c);
    if (same) { out += same; continue; }
    if (can(c)) { out += c; continue; }
    const plain = c.normalize('NFKC'); // the ligature ﬁ, full-width letters, ①
    out += [...plain].every(can) ? plain : /[\p{L}\p{Nd}]/u.test(c) ? c : '';
  }
  return out.replace(/ +/g, ' ').trim();
}
const oddIn = (all: Line[], fonts?: PdfFonts | null) => [...new Set(all.flatMap(([, t, g]) => [...clean(t, fonts), ...clean(g, fonts)]).filter((c) => !CODE.has(c) && !fonts?.regular.glyph.has(c)))];
/** The letters of a résumé that the PDF cannot show: with no fonts, the ones that need them. */
export const notInPdf = (r: ResumeParts, fonts?: PdfFonts | null) => oddIn(lines(r), fonts);

// ---------- the font that goes into the file ----------
/** What a PDF needs to know of a TrueType file: which shape each letter has, and how wide it is. */
export async function readFont(file: ArrayBuffer): Promise<PdfFont> {
  const v = new DataView(file), at = new Map<string, number>();
  for (let i = 0, n = v.getUint16(4); i < n; i++) { const o = 12 + i * 16; at.set(String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3)), v.getUint32(o + 8)); }
  const table = (name: string) => sure(at.get(name), `${name} in the font`);
  const head = table('head'), hhea = table('hhea'), hmtx = table('hmtx'), cmap = table('cmap'), per = v.getUint16(head + 18), k = (n: number) => Math.round(n * 1000 / per);
  const glyph = new Map<string, number>();
  for (let i = 0, n = v.getUint16(cmap + 2); i < n; i++) {
    const t = cmap + v.getUint32(cmap + 8 + i * 8);
    if (v.getUint16(t) !== 4) continue;
    const segs = v.getUint16(t + 6) / 2, end = t + 14, start = end + segs * 2 + 2, delta = start + segs * 2, off = delta + segs * 2;
    for (let s = 0; s < segs; s++) for (let c = v.getUint16(start + s * 2), e = v.getUint16(end + s * 2), o = v.getUint16(off + s * 2); c <= e && c < 0xffff; c++) {
      const g = o ? v.getUint16(off + s * 2 + o + (c - v.getUint16(start + s * 2)) * 2) : c;
      const id = o && !g ? 0 : (g + v.getUint16(delta + s * 2)) & 0xffff;
      if (id) glyph.set(String.fromCharCode(c), id);
    }
    break;
  }
  const wides = v.getUint16(hhea + 34), wide = Array.from({ length: v.getUint16(table('maxp') + 4) }, (_, g) => k(v.getUint16(hmtx + Math.min(g, wides - 1) * 4)));
  const packed = new Uint8Array(await new Response(new Blob([file]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  return { glyph, wide, box: [36, 38, 40, 42].map((o) => k(v.getInt16(head + o))), up: k(v.getInt16(hhea + 4)), down: k(v.getInt16(hhea + 6)), packed, size: file.byteLength };
}
let loading: Promise<PdfFonts> | null = null;
const load = async (from: URL) => { const r = await fetch(from); if (!r.ok) throw new Error(); return readFont(await r.arrayBuffer()); };
const loadFonts = () => (loading ??= Promise.all([load(new URL('./fonts/pdf-sans-regular.ttf', import.meta.url)), load(new URL('./fonts/pdf-sans-bold.ttf', import.meta.url))]).then(([regular, bold]) => ({ regular, bold })).catch(() => { loading = null; throw new Error('The letters for this PDF could not be loaded. Check your connection and try again.'); }));

/** A résumé or a letter as a PDF file, in bytes, with the fonts it needs. */
export async function pdfOf(d: { resume?: ResumeParts; letter?: LetterParts; tight?: Tight }, fonts = loadFonts) {
  const made = d.letter ?? sure(d.resume, 'the résumé or letter to write'), all = d.letter ? letterLines(d.letter) : lines(made as ResumeParts);
  return write(all, made.name, d.letter ? 'Cover letter' : 'Resume', oddIn(all).length ? await fonts() : null, d.tight).file;
}
/**
 * How close together a résumé has to be set to take at most `max` pages, and how many it then takes: more than
 * `max` when even the closest is too long. Counted in the PDF; the Word file's letters are narrower, so it takes no more.
 */
export async function fitPages(r: ResumeParts, max: number, fonts = loadFonts): Promise<{ tight: Tight; took: number }> {
  const all = lines(r), own = oddIn(all).length ? await fonts() : null;
  let took = 0;
  for (const tight of [0, 1, 2] as const) { took = write(all, r.name, 'Resume', own, tight).pages; if (took <= max) return { tight, took }; }
  return { tight: 2, took };
}

// How wide each character from 32 to 255 is, in thousandths of the size (Adobe's own figures).
const widths = (s: string) => s.split(' ').map(Number);
const WIDE: Record<'F1' | 'F2', number[]> = {
  F1: widths('278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 761 556 0 222 556 333 1000 556 556 333 1000 667 333 1000 0 611 0 0 222 222 333 333 350 556 1000 333 1000 500 333 944 0 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500'),
  F2: widths('278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 761 556 0 278 556 500 1000 556 556 333 1000 667 333 1000 0 611 0 0 278 278 500 500 350 556 1000 333 1000 556 333 944 0 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556'),
};
const PAGE = { w: 612, h: 792, x: 50, y: 45 }; // US Letter, the margins of the Word file
//            font, size, space before, space after, grey, room it needs below it to stay on this page
const LOOK: Record<LineKind, [font: string, size: number, before: number, after: number, grey: number, below?: number]> = {
  name: ['bold', 20, 0, 3, 0], headline: ['F1', 12, 0, 3, 0.27], contact: ['F1', 10, 0, 4, 0.27], h: ['bold', 12, 12, 8, 0, 60],
  role: ['bold', 10.5, 7, 1, 0, 42], meta: ['F1', 10, 0, 2, 0.27, 28], p: ['F1', 10.5, 0, 2, 0], para: ['F1', 11, 9, 2, 0], skill: ['F1', 10.5, 0, 2, 0], li: ['F1', 10.5, 0, 2, 0],
};
const n2 = (n: number) => String(Math.round(n * 100) / 100);
const codeOf = (c: string) => sure(CODE.get(c), 'a code for this letter');
const str = (s: string) => `(${[...s].map((c) => { const b = codeOf(c); return c === '(' || c === ')' || c === '\\' ? `\\${c}` : b > 126 ? `\\${b.toString(8)}` : c; }).join('')})`;

/** Words in lines that fit. A word is [text, font]; one wider than the line is cut. */
function wrap(words: Word[], size: number, room: number, width: (s: string, font: Font, size: number) => number) {
  let line: Word[] = [], used = 0;
  const out = [line], cut = () => { line = []; out.push(line); };
  for (let [t, font, link] of words) {
    let gap = line.length ? width(' ', font, size) : 0;
    if (gap && used + gap + width(t, font, size) > room) { cut(); used = gap = 0; }
    while (width(t, font, size) > room) {
      let i = 1; while (width(t.slice(0, i + 1), font, size) <= room) i++;
      line.push([t.slice(0, i), font, link && link.from < i ? { ...link, to: Math.min(i, link.to) } : undefined]); cut(); t = t.slice(i);
      if (link) link = link.to > i ? { ...link, from: Math.max(0, link.from - i), to: link.to - i } : undefined;
    }
    line.push([t, font, link]); used += gap + width(t, font, size);
  }
  return out;
}

/** The résumé as a PDF file, in bytes. Throws, naming the letters, when the fonts cannot show them all. */
export const resumePdf = (r: ResumeParts, fonts: PdfFonts | null = null, tight: Tight = 0) => write(lines(r), r.name, 'Resume', fonts, tight).file;

function write(all: Line[], who: string, what: string, fonts: PdfFonts | null, tight: Tight = 0): { file: Uint8Array; pages: number } {
  const T = TIGHT[tight], page = { ...PAGE, x: PAGE.x * T.edge, y: PAGE.y * T.edge };
  const odd = oddIn(all, fonts);
  if (odd.length) throw new Error(`The PDF has no shapes for these letters: ${odd.slice(0, 8).join(' ')}. It can show Latin, Greek and Cyrillic ones. The Word file has all of them.`);
  const own = { F3: fonts?.regular, F4: fonts?.bold } as Record<Font, PdfFont | undefined>, used = { F3: new Map<number, string>(), F4: new Map<number, string>() };
  const shape = (o: PdfFont, c: string) => sure(o.glyph.get(c), 'a shape for this letter'); // there for every letter that got past the check above
  const width = (s: string, font: Font, size: number) => { let n = 0; const o = own[font]; for (const c of s) n += sure(o ? o.wide[shape(o, c)] : WIDE[font as 'F1' | 'F2'][codeOf(c) - 32], 'the width of this letter'); return n * size / 1000; };
  const show = (s: string, font: Font) => { const o = own[font]; return o ? `<${[...s].map((c) => { const g = shape(o, c); used[font as 'F3' | 'F4'].set(g, c); return g.toString(16).padStart(4, '0'); }).join('')}>` : str(s); };
  /** Helvetica where it can, the font in the file where it must. */
  const words = (text: unknown, font: 'F1' | 'F2', named: ResumeLink[] = []) => {
    const t = clean(text, fonts), links = linksIn(t, named.map((l) => ({ ...l, text: clean(l.text, fonts) })));
    let at = 0;
    return t.split(' ').filter(Boolean).map((w): Word => {
      const from = at, to = at + w.length, l = links.find((x) => x.at < to && x.at + x.text.length > from);
      at = to + 1;
      return [w, [...w].every((c) => CODE.has(c)) ? font : font === 'F2' ? 'F4' : 'F3', l && { href: l.href, from: Math.max(0, l.at - from), to: Math.min(w.length, l.at + l.text.length - from) }];
    });
  };
  const sheet = () => ({ marks: [] as string[], annots: [] as string[] });
  let here = sheet(); // the page being written
  const pages = [here], next = () => { here = sheet(); pages.push(here); y = page.h - page.y; };
  let y = page.h - page.y;
  for (const [kind, text, group, named] of all) {
    const [look, full, full0, full1, grey, below = 0] = LOOK[kind], size = Math.max(9, Math.round(full * T.size * 10) / 10), before = full0 * T.gap, after = full1 * T.gap, font = look === 'bold' ? 'F2' : 'F1';
    const step = size * 1.25, indent = kind === 'li' ? 14 : 0;
    const said = [...(kind === 'skill' && clean(group, fonts) ? words(`${group}:`, 'F2') : []), ...words(text, font, named)];
    if (!said.length) continue;
    if (here.marks.length) y -= before;
    if (y - step - below < page.y) next();
    for (const [i, line] of wrap(said, size, page.w - 2 * page.x - indent, width).entries()) {
      if (y - step < page.y) next();
      y -= step;
      // Runs of one font, each with its spaces, so that a reader finds whole phrases.
      const runs: Word[] = [];
      for (const [t, f] of line) { const last = runs.at(-1); if (last?.[1] === f) last[0] += ` ${t}`; else { if (last) last[0] += ' '; runs.push([t, f]); } }
      if (indent && !i) { const head = runs[0]; if (head?.[1] === font) head[0] = `• ${head[0]}`; else runs.unshift(['• ', font]); }
      // An address is underlined and can be pressed (#505); its words stay words.
      let at = page.x + indent, goesOn = false;
      const drawn: Link[] = [];
      for (const [t, f, l] of line) {
        if (l) {
          const from = at + width(t.slice(0, l.from), f, size), to = from + width(t.slice(l.from, l.to), f, size);
          // A name of several words is one link, its spaces too.
          const last = goesOn && !l.from ? drawn.at(-1) : undefined;
          if (last?.href === l.href) last.to = to; else drawn.push({ href: l.href, from, to });
        }
        goesOn = l?.to === t.length;
        at += width(t, f, size) + width(' ', f, size);
      }
      for (const { href, from, to } of drawn) {
        here.annots.push(`<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${n2(from)} ${n2(y)} ${n2(to)} ${n2(y + step)}] /A << /S /URI /URI (${href.replace(/[()\\]/g, '\\$&')}) >> >>`);
        here.marks.push(`${grey} G 0.5 w ${n2(from)} ${n2(y + size * 0.25 - 1.3)} m ${n2(to)} ${n2(y + size * 0.25 - 1.3)} l S`);
      }
      const x = page.x + indent - (indent && !i ? width('• ', font, size) : 0);
      here.marks.push(`BT ${grey} g 1 0 0 1 ${n2(x)} ${n2(y + size * 0.25)} Tm ${runs.map(([t, f]) => `/${f} ${size} Tf ${show(t, f)} Tj`).join(' ')} ET`);
    }
    if (kind === 'h') here.marks.push(`0.6 G 0.75 w ${n2(page.x)} ${n2(y - 2)} m ${n2(page.w - page.x)} ${n2(y - 2)} l S`);
    y -= after;
  }
  const hex = (s: string) => [...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join(''), title = (s: string) => `<feff${hex(s)}>`;
  const name = clean(who, fonts), kid = (i: number) => 6 + i * 2, first = 6 + pages.length * 2;
  const stream = (dict: string, s: string | Uint8Array): (string | Uint8Array)[] => [`<< ${dict}/Length ${s.length} >>\nstream\n`, s, '\nendstream'];
  // The fonts in the file: which letter each shape is (so that the text can be read and copied), how wide, and the font itself.
  const names: string[] = [], extra: (string | Uint8Array)[][] = [];
  for (const [f, base] of [['F3', 'BorderlessPDFSans-Regular'], ['F4', 'BorderlessPDFSans-Bold']] as const) {
    const o = own[f], said = [...used[f]].sort(([a], [b]) => a - b), n = first + extra.length;
    if (!o || !said.length) continue;
    names.push(`/${f} ${n} 0 R`);
    const maps: string[] = [];
    for (let i = 0; i < said.length; i += 100) { const part = said.slice(i, i + 100); maps.push(`${part.length} beginbfchar\n${part.map(([g, c]) => `<${g.toString(16).padStart(4, '0')}> <${hex(c)}>`).join('\n')}\nendbfchar`); }
    extra.push([`<< /Type /Font /Subtype /Type0 /BaseFont /${base} /Encoding /Identity-H /DescendantFonts [${n + 1} 0 R] /ToUnicode ${n + 2} 0 R >>`],
      [`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${base} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${n + 3} 0 R /CIDToGIDMap /Identity /W [${said.map(([g]) => `${g} [${o.wide[g]}]`).join(' ')}] >>`],
      stream('', `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${maps.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`),
      [`<< /Type /FontDescriptor /FontName /${base} /Flags 32 /FontBBox [${o.box.join(' ')}] /ItalicAngle 0 /Ascent ${o.up} /Descent ${o.down} /CapHeight 716 /StemV ${f === 'F4' ? 140 : 88} /FontFile2 ${n + 4} 0 R >>`],
      stream(`/Length1 ${o.size} /Filter /FlateDecode `, o.packed));
  }
  const fontObj = (font: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>`;
  // No date and no program name: the file tells nobody when or how it was made.
  const objs: (string | Uint8Array)[][] = [['<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>'], [`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${kid(i)} 0 R`).join(' ')}] >>`],
    [fontObj('Helvetica')], [fontObj('Helvetica-Bold')], [`<< /Title ${title(name ? `${name} - ${what}` : what)} /Author ${title(name)} >>`],
    ...pages.flatMap((p, i) => [[`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R ${names.join(' ')} >> >> ${p.annots.length ? `/Annots [${p.annots.join(' ')}] ` : ''}/Contents ${kid(i) + 1} 0 R >>`], stream('', p.marks.join('\n'))]), ...extra];
  const enc = new TextEncoder(), out: Uint8Array[] = []; // all ASCII but the fonts, so a character is a byte
  let size = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; out.push(b); size += b.length; };
  put('%PDF-1.4\n');
  const at = objs.map((o, i) => { const n = size; put(`${i + 1} 0 obj\n`); o.forEach(put); put('\nendobj\n'); return n; }), xref = size;
  put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const file = new Uint8Array(size);
  let i = 0; for (const b of out) { file.set(b, i); i += b.length; }
  return { file, pages: pages.length };
}
