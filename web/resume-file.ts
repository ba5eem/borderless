// A résumé as a Word file (#288), written here so that nothing leaves the browser. Plain on
// purpose: one column, real headings and bullets, no tables, pictures or text boxes, which is what
// applicant tracking systems read without trouble.
//
//   résumé: { name, headline, contact: [text], summary, experience: [{ role, company, location, dates, bullets: [text] }],
//             skills: [{ group, items: [text] }], education: [text], other: [{ title, items: [text] }] }

import type { LetterParts, ResumeParts } from './types.ts';

const join = (xs: unknown[], sep: string) => xs.map((x) => String(x ?? '').trim()).filter(Boolean).join(sep);

/** What a line is, which decides its style. */
export type LineKind = keyof typeof STYLE;
export type Line = [kind: LineKind, text: string, group?: string];
/** The résumé as [kind, text] lines, the one order the text, the Word file and the PDF use. */
export function lines(r: ResumeParts): Line[] {
  const out: Line[] = [['name', r.name], ['headline', r.headline], ['contact', join(r.contact, ' | ')]];
  if (r.summary) out.push(['h', 'Summary'], ['p', r.summary]);
  if (r.experience.length) {
    out.push(['h', 'Work Experience']);
    for (const e of r.experience) out.push(['role', join([join([e.role, e.company], ', '), e.dates], ' | ')], ['meta', e.location], ...e.bullets.map((b): Line => ['li', b]));
  }
  if (r.skills.length) out.push(['h', 'Skills'], ...r.skills.map((g): Line => ['skill', join(g.items, ', '), g.group]));
  if (r.education.length) out.push(['h', 'Education'], ...r.education.map((e): Line => ['p', e]));
  for (const s of r.other) if (s.items.length) out.push(['h', s.title || 'More'], ...s.items.map((x): Line => ['li', x]));
  return out.filter(([, t]) => String(t ?? '').trim());
}

/** A cover letter (#335) as the same kind of lines. The name signs it, so it is there twice. */
export function letterLines(l: LetterParts): Line[] {
  const out: Line[] = [['name', l.name], ['contact', join(l.contact, ' | ')], ['para', l.date], ...l.to.map((t): Line => ['p', t]), ['para', l.greeting], ...l.body.map((t): Line => ['para', t]), ['para', l.closing], ['p', l.name]];
  return out.filter(([, t]) => String(t ?? '').trim());
}
export const letterText = (l: LetterParts): string => letterLines(l).map(([k, t], i, all) => (i && (k === 'para' || all[i - 1][0] === 'para') ? `\n${t}` : t)).join('\n').trim();

export function resumeText(r: ResumeParts): string {
  return lines(r).map(([k, t, g]) => (k === 'h' ? `\n${t}` : k === 'role' ? `\n${t}` : k === 'li' ? `- ${t}` : k === 'skill' && g ? `${g}: ${t}` : t)).join('\n').trim();
}

// ---------- the .docx ----------
// eslint-disable-next-line no-control-regex
const x = (s: unknown) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/\s+/g, ' ').trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const run = (t: string, bold?: boolean) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const STYLE = { name: 'Title', headline: 'Subtitle', contact: 'Contact', h: 'Heading1', role: 'Role', meta: 'Meta', p: 'Normal', para: 'Letter', skill: 'Normal', li: 'ListBullet' };
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const style = (id: string, name: string, ppr: string, rpr: string, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/>${id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/>'}${extra}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
const STYLES = `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault></w:docDefaults>${[
  style('Normal', 'Normal', '<w:spacing w:after="40"/>', ''),
  style('Title', 'Title', '<w:spacing w:after="20"/>', '<w:b/><w:sz w:val="40"/>'),
  style('Subtitle', 'Subtitle', '<w:spacing w:after="40"/>', '<w:color w:val="444444"/><w:sz w:val="24"/>'),
  style('Contact', 'Contact', '<w:spacing w:after="80"/>', '<w:color w:val="444444"/><w:sz w:val="20"/>'),
  style('Heading1', 'heading 1', '<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="999999"/></w:pBdr><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="24"/>'),
  // Not a heading: a scanner takes headings for the names of sections, and a job title is not one.
  style('Letter', 'Letter', '<w:spacing w:before="160" w:after="40" w:line="276" w:lineRule="auto"/>', ''),
  style('Role', 'Role', '<w:keepNext/><w:spacing w:before="140" w:after="20"/>', '<w:b/>'),
  style('Meta', 'Meta', '<w:keepNext/><w:spacing w:after="40"/>', '<w:color w:val="444444"/><w:sz w:val="20"/>'),
  style('ListBullet', 'List Bullet', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="40"/>', ''),
].join('')}</w:styles>`;
const NUMBERING = `${HEAD}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="260"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

export const DOCX = `${CT}.document`;

export const resumeDocx = (r: ResumeParts) => docxOf(lines(r), r.name, 'Resume');
/** Any résumé's text as the same kind of Word file, so that it can be scored the way one made here is (#366). Its words only, no styles guessed. */
export const textDocx = (text: string) => docxOf(text.split('\n').filter((t) => t.trim()).map((t): Line => { const li = /^\s*[-•*–]\s+(.*)$/.exec(t); return li ? ['li', li[1]] : ['p', t]; }), '', 'Resume');
export const letterDocx = (l: LetterParts) => docxOf(letterLines(l), l.name, 'Cover letter');

function docxOf(all: Line[], name: string, what: string) {
  const body = all.map(([k, t, g]) => `<w:p><w:pPr><w:pStyle w:val="${STYLE[k]}"/>${k === 'li' ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}</w:pPr>${k === 'skill' && g ? run(`${x(g)}: `, true) : ''}${run(x(t))}</w:p>`).join('');
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${CT}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${CT}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${CT}.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${x(`${name} - ${what}`)}</dc:title><dc:creator>${x(name)}</dc:creator></cp:coreProperties>`],
    ['word/document.xml', `${HEAD}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="900" w:right="1000" w:bottom="900" w:left="1000" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`],
    ['word/_rels/document.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/></Relationships>`],
    ['word/styles.xml', STYLES],
    ['word/numbering.xml', NUMBERING],
  ]);
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** A zip of [name, text] files, stored as they are: a résumé is a few kilobytes. */
function zip(files: [name: string, text: string][]) {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], dir: Uint8Array[] = [];
  let at = 0;
  const u = (list: number[][]) => { const b = new Uint8Array(list.reduce((a, [n]) => a + n, 0)), v = new DataView(b.buffer); let i = 0; for (const [n, val] of list) { if (n === 2) v.setUint16(i, val, true); else v.setUint32(i, val, true); i += n; } return b; };
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), crc = crc32(d);
    // Dated 1980-01-01, the earliest a zip can say: the file tells nobody when it was made.
    const meta = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x21], [4, crc], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
    parts.push(u([[4, 0x04034b50], ...meta]), n, d);
    dir.push(u([[4, 0x02014b50], [2, 20], ...meta, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), n);
    at += 30 + n.length + d.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0);
  const all = [...parts, ...dir, u([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let i = 0; for (const b of all) { out.set(b, i); i += b.length; }
  return out;
}
