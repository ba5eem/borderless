// The same résumé as a PDF (#288), for employers that ask for one. Also written here, so nothing
// leaves the browser. It has the words and the order of the Word file, as real text in one column.
// It uses Helvetica, which every PDF reader has, so it can only show Western European letters:
// notInPdf says which others are there, and then the Word file is the one to send.

import { lines } from './resume-file.ts';
import type { LineKind } from './resume-file.ts';
import type { ResumeParts } from './types.ts';

type Font = 'F1' | 'F2';
/** A word and its font. */
type Word = [text: string, font: Font];

// Bytes 128 to 159 of the encoding PDF calls WinAnsi. 160 to 255 are the same as Unicode.
const HIGH = '€ ‚ƒ„…†‡ˆ‰Š‹Œ Ž  ‘’“”•–—˜™š›œ žŸ';
const CODE = new Map([...HIGH].flatMap((c, i): [string, number][] => (c === ' ' ? [] : [[c, 128 + i]])));
for (let i = 32; i < 256; i++) if (i < 127 || i > 159) CODE.set(String.fromCharCode(i), i);
// Signs with an equal in that encoding. Letters are never swapped: a name stays as you write it.
const SAME: Record<string, string> = { '\u2010': '-', '\u2011': '-', '\u2012': '–', '\u2212': '–', '\u2015': '—', '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≈': '~', '●': '•', '▪': '•', '◦': '•', '′': "'", '″': '"' };
const clean = (s: unknown) => String(s ?? '').normalize('NFC').replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().replace(/[\u2010-\u2012\u2015\u2212→←≥≤≈●▪◦′″]/g, (c) => SAME[c]);

/** The letters of a résumé that the PDF cannot show. */
export const notInPdf = (r: ResumeParts) => [...new Set(lines(r).flatMap(([, t, g]) => [...clean(t), ...clean(g)]).filter((c) => !CODE.has(c)))];

// How wide each character from 32 to 255 is, in thousandths of the size (Adobe's own figures).
const WIDE = {
  F1: '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 761 556 0 222 556 333 1000 556 556 333 1000 667 333 1000 0 611 0 0 222 222 333 333 350 556 1000 333 1000 500 333 944 0 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500',
  F2: '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 761 556 0 278 556 500 1000 556 556 333 1000 667 333 1000 0 611 0 0 278 278 500 500 350 556 1000 333 1000 556 333 944 0 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556',
} as unknown as Record<Font, number[]>; // numbers from the next line on
for (const f of Object.keys(WIDE) as Font[]) WIDE[f] = (WIDE[f] as unknown as string).split(' ').map(Number);
const width = (s: string, font: Font, size: number) => { let n = 0; for (const c of s) n += WIDE[font][CODE.get(c)! - 32]; return n * size / 1000; };

const PAGE = { w: 612, h: 792, x: 50, y: 45 }; // US Letter, the margins of the Word file
//            font, size, space before, space after, grey, room it needs below it to stay on this page
const LOOK: Record<LineKind, [font: string, size: number, before: number, after: number, grey: number, below?: number]> = {
  name: ['bold', 20, 0, 3, 0], headline: ['F1', 12, 0, 3, 0.27], contact: ['F1', 10, 0, 4, 0.27], h: ['bold', 12, 12, 8, 0, 60],
  role: ['bold', 10.5, 7, 1, 0, 42], meta: ['F1', 10, 0, 2, 0.27, 28], p: ['F1', 10.5, 0, 2, 0], skill: ['F1', 10.5, 0, 2, 0], li: ['F1', 10.5, 0, 2, 0],
};
const n2 = (n: number) => String(Math.round(n * 100) / 100);
const str = (s: string) => `(${[...s].map((c) => { const b = CODE.get(c)!; return c === '(' || c === ')' || c === '\\' ? `\\${c}` : b > 126 ? `\\${b.toString(8)}` : c; }).join('')})`;

/** Words in lines that fit. A word is [text, font]; one wider than the line is cut. */
function wrap(words: Word[], size: number, room: number) {
  const out: Word[][] = [[]];
  let used = 0;
  for (let [t, font] of words) {
    let gap = out.at(-1)!.length ? width(' ', font, size) : 0;
    if (gap && used + gap + width(t, font, size) > room) { out.push([]); used = gap = 0; }
    while (width(t, font, size) > room) {
      let i = 1; while (width(t.slice(0, i + 1), font, size) <= room) i++;
      out.at(-1)!.push([t.slice(0, i), font]); out.push([]); t = t.slice(i);
    }
    out.at(-1)!.push([t, font]); used += gap + width(t, font, size);
  }
  return out;
}

/** The résumé as a PDF file, in bytes. Throws, naming the letters, when it cannot show them all. */
export function resumePdf(r: ResumeParts) {
  const odd = notInPdf(r);
  if (odd.length) throw new Error(`The PDF can’t show these letters: ${odd.slice(0, 8).join(' ')}. Use the Word file, and save it as a PDF from Word or Google Docs if you need one.`);
  const pages: string[][] = [[]];
  let y = PAGE.h - PAGE.y;
  for (const [kind, text, group] of lines(r)) {
    const [look, size, before, after, grey, below = 0] = LOOK[kind], font = look === 'bold' ? 'F2' : 'F1';
    const step = size * 1.25, indent = kind === 'li' ? 14 : 0;
    const words = [...(kind === 'skill' && clean(group) ? `${clean(group)}:`.split(' ').map((w): Word => [w, 'F2']) : []), ...clean(text).split(' ').map((w): Word => [w, font])];
    if (pages.at(-1)!.length) y -= before;
    if (y - step - below < PAGE.y) { pages.push([]); y = PAGE.h - PAGE.y; }
    for (const [i, line] of wrap(words, size, PAGE.w - 2 * PAGE.x - indent).entries()) {
      if (y - step < PAGE.y) { pages.push([]); y = PAGE.h - PAGE.y; }
      y -= step;
      // Runs of one font, each with its spaces, so that a reader finds whole phrases.
      const runs: Word[] = [];
      for (const [t, f] of line) { const last = runs.at(-1); if (last?.[1] === f) last[0] += ` ${t}`; else { if (last) last[0] += ' '; runs.push([t, f]); } }
      if (indent && !i) runs[0][0] = `• ${runs[0][0]}`;
      const x = PAGE.x + indent - (indent && !i ? width('• ', font, size) : 0);
      pages.at(-1)!.push(`BT ${grey} g 1 0 0 1 ${n2(x)} ${n2(y + size * 0.25)} Tm ${runs.map(([t, f]) => `/${f} ${size} Tf ${str(t)} Tj`).join(' ')} ET`);
    }
    if (kind === 'h') pages.at(-1)!.push(`0.6 G 0.75 w ${PAGE.x} ${n2(y - 2)} m ${PAGE.w - PAGE.x} ${n2(y - 2)} l S`);
    y -= after;
  }
  const kids = pages.map((_, i) => 6 + i * 2), hex = (s: string) => `<feff${[...Array(s.length).keys()].map((i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;
  const fontObj = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
  const name = clean(r.name);
  // No date and no program name: the file tells nobody when or how it was made.
  const objs = ['<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>', `<< /Type /Pages /Count ${pages.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`,
    fontObj('Helvetica'), fontObj('Helvetica-Bold'), `<< /Title ${hex(name ? `${name} - Resume` : 'Resume')} /Author ${hex(name)} >>`,
    ...pages.flatMap((p, i) => { const s = p.join('\n'); return [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${kids[i] + 1} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`]; })];
  let out = '%PDF-1.4\n';
  const at = objs.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; }), xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out); // all ASCII, so a character is a byte
}
