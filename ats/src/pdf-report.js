// A minimal PDF writer for the plain-text report: Helvetica (a standard font every reader has, so
// nothing is embedded), WinAnsi encoding, A4/Letter pages with wrapped lines. No scripts, forms,
// links or compression. The output is deterministic: no creation date, no random IDs.
import { toText } from './export.js';

// Characters outside Latin-1 that WinAnsiEncoding places in 0x80–0x9F.
const WIN = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const FALLBACK = { '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '×': 'x', '−': '-', '✓': 'v', '✗': 'x', ' ': ' ' };

export function winAnsiBytes(str) {
  const out = [];
  for (const ch of str.normalize('NFC')) {
    const c = ch.codePointAt(0);
    if (WIN[ch] != null) out.push(WIN[ch]);
    else if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) out.push(c);
    else if (FALLBACK[ch]) for (const f of FALLBACK[ch]) out.push(f.charCodeAt(0));
    else if (c === 0x09) out.push(0x20);
    else out.push(0x3f); // '?'
  }
  return out;
}

const escapeBytes = (bytes) => bytes.flatMap((b) => (b === 0x28 || b === 0x29 || b === 0x5c ? [0x5c, b] : b >= 0x80 ? [...`\\${b.toString(8).padStart(3, '0')}`].map((c) => c.charCodeAt(0)) : [b]));

function wrap(line, width) {
  if (line.length <= width) return [line];
  const out = []; let cur = '';
  for (const word of line.split(/(\s+)/)) {
    if ((cur + word).length > width && cur.trim()) { out.push(cur.trimEnd()); cur = word.trimStart(); }
    else cur += word;
    while (cur.length > width) { out.push(cur.slice(0, width)); cur = cur.slice(width); }
  }
  if (cur.trim()) out.push(cur.trimEnd());
  return out;
}

export function textToPdf(text, { title = 'ATS scan report', pageSize = 'letter' } = {}) {
  const [W, H] = pageSize === 'a4' ? [595, 842] : [612, 792];
  const margin = 54, size = 9.5, lead = 13;
  const perPage = Math.floor((H - 2 * margin) / lead);
  const width = Math.floor((W - 2 * margin) / (size * 0.5)); // Helvetica averages ~0.5 em per character
  const lines = text.replace(/\r\n?/g, '\n').split('\n').flatMap((l) => wrap(l, width));
  const pages = []; for (let i = 0; i < Math.max(1, lines.length); i += perPage) pages.push(lines.slice(i, i + perPage));

  const objs = []; // index = object number - 1
  const add = (bytes) => { objs.push(bytes); return objs.length; };
  const enc = (s) => [...s].map((c) => c.charCodeAt(0));
  const catalog = add(null), pagesObj = add(null), font = add(enc('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
  const info = add([...enc('<< /Title ('), ...escapeBytes(winAnsiBytes(title)), ...enc(') /Producer (Eleve ATS Scanner) >>')]);
  const kids = [];
  pages.forEach((pl, n) => {
    const body = [...enc(`BT /F1 ${size} Tf ${lead} TL ${margin} ${H - margin} Td\n`)];
    for (const l of pl) body.push(...enc('('), ...escapeBytes(winAnsiBytes(l)), ...enc(") '\n"));
    body.push(...enc(`ET\nBT /F1 8 Tf ${W - margin - 60} ${margin / 2} Td (Page ${n + 1} of ${pages.length}) Tj ET\n`));
    const stream = add([...enc(`<< /Length ${body.length} >>\nstream\n`), ...body, ...enc('\nendstream')]);
    kids.push(add(enc(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${stream} 0 R >>`)));
  });
  objs[catalog - 1] = enc(`<< /Type /Catalog /Pages ${pagesObj} 0 R >>`);
  objs[pagesObj - 1] = enc(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`);

  const out = [...enc('%PDF-1.4\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a];
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out.push(...enc(`${i + 1} 0 obj\n`), ...o, ...enc('\nendobj\n')); });
  const xref = out.length;
  out.push(...enc(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`), ...offsets.flatMap((o) => enc(`${String(o).padStart(10, '0')} 00000 n \n`)));
  out.push(...enc(`trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return new Uint8Array(out);
}

export function toPdf(report, opts) {
  return textToPdf(toText(report), { title: `ATS scan report${report.input?.fileName ? ': ' + report.input.fileName : ''}`, ...opts });
}
