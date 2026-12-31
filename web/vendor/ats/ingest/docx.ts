// DOCX (OOXML) extraction by direct inspection of the package XML.
// Never executes macros, never loads external/linked resources.
import { readZipDirectory, readZipEntry, ZIP_LIMITS } from '../util/zip.ts';
import { parseXml, child, children, findAll, find } from '../util/xml.ts';
import type { XmlNode } from '../util/xml.ts';
import { makeDoc, newLine } from './common.ts';
import type { CellRef, Doc, DocMeta, Limits, Line, Region, TableInfo } from '../types.ts';

const W = (n: string) => 'w:' + n;
const dec = new TextDecoder('utf-8');

/** Formatting of a run of text, as far as it is stated. */
interface RunProps { bold?: boolean; italic?: boolean; size?: number; color?: string; vanish?: boolean; spacing?: number; font?: string | null; rStyle?: string; caps?: boolean; shade?: string; highlight?: string; symbol?: string }
interface TextRun { t: string; size?: number; bold: boolean; italic: boolean; color: string | null; vanish: boolean; spacing: number; font: string | null; caps: boolean; shade: string | null; symbol: string | null; link: string | null }
interface NumPr { numId?: string; ilvl?: string }
interface Style { id: string | undefined; name: string | undefined; type?: string; basedOn: string | null; rPr: RunProps; outline?: string; numPr: NumPr | null }
interface Styles { byId: Record<string, Style>; defaults: RunProps }
interface ListLevel { fmt?: string; text?: string; font: string | null; indentLeft: number | null }
interface Numbering { abstract: Record<string, Record<string, ListLevel>>; num: Record<string, string | undefined> }
type Rels = Record<string, { type: string; target: string; external: boolean }>;
/** Where the walk through the document is, and what it has read so far. */
interface Walk {
  doc: Doc; styles: Styles; numbering: Numbering; themeFonts: { major?: string | null; minor?: string | null }; rels: Rels; lineNo: number; tableNo: number; paraNo: number; region: Region; table: CellRef | null;
  pageBreaks: number; renderedBreaks: number; imageSeq: number; out: Line[];
}

export async function ingestDocx(bytes: Uint8Array, meta: DocMeta, limits: Limits) {
  const doc = makeDoc('docx', meta);
  doc.extraction.method = 'OOXML package inspection (word/document.xml, styles, numbering, headers/footers, relationships)';
  Object.assign(doc.capabilities, { layout: true, pageGeometry: true, fonts: true, headersFooters: true, tables: true, textboxes: true, images: true, hyperlinks: true, hiddenText: true, colors: true, readingOrder: false, styles: true });
  const dir = readZipDirectory(bytes, ZIP_LIMITS);
  const budget = { used: 0 };
  const get = async (name: string) => { const e = dir.get(name); if (!e) return null; return dec.decode(await readZipEntry(bytes, e, ZIP_LIMITS, budget)); };
  const xml = async (name: string) => { const s = await get(name); return s ? parseXml(s) : null; };

  if (dir.has('word/vbaProject.bin')) doc.warnings.push({ code: 'macros_present', message: 'Document contains a VBA macro project. Macros are never executed by this scanner, but many employers block macro-enabled files.' });
  const embeddings = [...dir.keys()].filter((k) => k.startsWith('word/embeddings/'));
  if (embeddings.length) doc.layout.embeddedObjects = embeddings.length;
  const media = [...dir.keys()].filter((k) => k.startsWith('word/media/'));
  doc.layout.mediaFiles = media.length;

  const documentXml = await xml('word/document.xml');
  if (!documentXml) throw Object.assign(new Error('word/document.xml missing'), { code: 'corrupt' });
  const rels = parseRels(await xml('word/_rels/document.xml.rels'));
  const styles = parseStyles(await xml('word/styles.xml'));
  const numbering = parseNumbering(await xml('word/numbering.xml'));
  const themeFonts = parseThemeFonts(await xml('word/theme/theme1.xml'));
  const app = await get('docProps/app.xml');
  const pagesMatch = app && /<Pages>(\d+)<\/Pages>/.exec(app);
  for (const r of Object.values(rels)) if (r.external && /image|oleObject|attachedTemplate|frame/.test(r.type)) doc.layout.externalResources.push({ type: r.type.split('/').pop(), target: r.target });

  const body = find(documentXml, 'w:body')!;
  const ctx: Walk = { doc, styles, numbering, themeFonts, rels, lineNo: 0, tableNo: 0, paraNo: 0, region: 'body', table: null, pageBreaks: 0, renderedBreaks: 0, imageSeq: 0, out: [] };
  // Section properties (page size, margins, columns); there may be several sections.
  const sectPrs = findAll(body, 'w:sectPr');
  const sections = sectPrs.map(parseSectPr);
  if (sections.length) {
    const s = sections[sections.length - 1];
    doc.layout.margins = s.margins;
    doc.pages = [{ n: 1, width: s.width, height: s.height, unit: 'pt' }];
    doc.layout.columns = sections.map((x, i) => ({ section: i + 1, count: x.cols, source: 'w:cols' }));
  }
  // Headers / footers referenced by section properties
  const hfLines: Record<'header' | 'footer', Line[]> = { header: [], footer: [] };
  const seenParts = new Set<string>();
  for (const sp of sectPrs) {
    for (const ref of [...children(sp, 'w:headerReference'), ...children(sp, 'w:footerReference')]) {
      const rel = rels[ref.attrs['r:id']!];
      if (!rel || seenParts.has(rel.target)) continue;
      seenParts.add(rel.target);
      const partXml = await xml('word/' + rel.target.replace(/^\/?word\//, ''));
      if (!partXml) continue;
      const region = ref.name === 'w:headerReference' ? 'header' : 'footer';
      const partRels = parseRels(await xml('word/_rels/' + rel.target.replace(/^.*\//, '') + '.rels'));
      const sub: Walk = { ...ctx, region, rels: partRels, out: [] };
      walkBlock(partXml.children.find((x): x is XmlNode => typeof x !== 'string') || partXml, sub);
      hfLines[region].push(...sub.out);
    }
  }
  walkBlock(body, ctx);
  // Footnotes/endnotes text (rarely used in resumes; included as separate region)
  const foot = await xml('word/footnotes.xml');
  const footLines: Line[] = [];
  if (foot) { const sub: Walk = { ...ctx, region: 'footnote', out: [] }; for (const fn of findAll(foot, 'w:footnote')) if (!/separator|continuationSeparator/.test(fn.attrs['w:type'] || '')) walkBlock(fn, sub); footLines.push(...sub.out); }

  doc.lines = [...hfLines.header, ...ctx.out, ...hfLines.footer, ...footLines];
  doc.layout.pageCount = pagesMatch ? +pagesMatch[1] : (ctx.renderedBreaks || ctx.pageBreaks ? Math.max(ctx.renderedBreaks, ctx.pageBreaks) + 1 : null);
  doc.layout.pageCountSource = pagesMatch ? 'docProps/app.xml <Pages> (as last saved by the authoring app)' : ctx.renderedBreaks ? 'rendered page breaks recorded by Word' : 'unknown';
  doc.layout.explicitPageBreaks = ctx.pageBreaks;
  doc.layout.headerLineCount = hfLines.header.length;
  doc.layout.footerLineCount = hfLines.footer.length;
  return doc;
}

function parseRels(x: XmlNode | null): Rels {
  const out: Rels = {};
  if (!x) return out;
  for (const r of findAll(x, 'Relationship')) out[r.attrs.Id!] = { type: r.attrs.Type || '', target: r.attrs.Target || '', external: r.attrs.TargetMode === 'External' };
  return out;
}

function parseSectPr(sp: XmlNode) {
  const pg = child(sp, 'w:pgSz'), mar = child(sp, 'w:pgMar'), cols = child(sp, 'w:cols');
  const tw = (v: string | undefined) => (v == null ? null : +v / 20); // twips -> points
  return {
    width: tw(pg?.attrs['w:w']) ?? 612, height: tw(pg?.attrs['w:h']) ?? 792,
    margins: mar ? { top: tw(mar.attrs['w:top']), right: tw(mar.attrs['w:right']), bottom: tw(mar.attrs['w:bottom']), left: tw(mar.attrs['w:left']), header: tw(mar.attrs['w:header']), footer: tw(mar.attrs['w:footer']), unit: 'pt' } : null,
    cols: cols ? (+cols.attrs['w:num']! || children(cols, 'w:col').length || 1) : 1,
  };
}

function rPrOf(el: XmlNode | null): RunProps {
  if (!el) return {};
  const o: RunProps = {};
  const b = child(el, 'w:b'); if (b) o.bold = b.attrs['w:val'] !== '0' && b.attrs['w:val'] !== 'false';
  const i = child(el, 'w:i'); if (i) o.italic = i.attrs['w:val'] !== '0' && i.attrs['w:val'] !== 'false';
  const sz = child(el, 'w:sz'); if (sz) o.size = +sz.attrs['w:val']! / 2;
  const c = child(el, 'w:color'); if (c && c.attrs['w:val'] && c.attrs['w:val'] !== 'auto') o.color = c.attrs['w:val'].toUpperCase();
  const v = child(el, 'w:vanish'); if (v) o.vanish = v.attrs['w:val'] !== '0' && v.attrs['w:val'] !== 'false';
  const sp = child(el, 'w:spacing'); if (sp) o.spacing = +sp.attrs['w:val']! / 20;
  const f = child(el, 'w:rFonts'); if (f) o.font = f.attrs['w:ascii'] || f.attrs['w:hAnsi'] || (f.attrs['w:asciiTheme'] ? 'theme:' + f.attrs['w:asciiTheme'] : null);
  const rs = child(el, 'w:rStyle'); if (rs) o.rStyle = rs.attrs['w:val'];
  const caps = child(el, 'w:caps'); if (caps) o.caps = caps.attrs['w:val'] !== '0';
  const shd = child(el, 'w:shd'); if (shd && shd.attrs['w:fill'] && shd.attrs['w:fill'] !== 'auto') o.shade = shd.attrs['w:fill'].toUpperCase();
  const hl = child(el, 'w:highlight'); if (hl) o.highlight = hl.attrs['w:val'];
  return o;
}

function parseStyles(x: XmlNode | null): Styles {
  const st: Styles = { byId: {}, defaults: { size: 11, font: null } };
  if (!x) return st;
  const dd = find(x, 'w:rPrDefault');
  if (dd) Object.assign(st.defaults, rPrOf(find(dd, 'w:rPr')));
  for (const s of findAll(x, 'w:style')) {
    const id = s.attrs['w:styleId'];
    const name = child(s, 'w:name')?.attrs['w:val'] || id;
    const basedOn = child(s, 'w:basedOn')?.attrs['w:val'] || null;
    const pPr = child(s, 'w:pPr');
    const sNum = pPr && child(pPr, 'w:numPr');
    st.byId[id!] = { id, name, type: s.attrs['w:type'], basedOn, rPr: rPrOf(child(s, 'w:rPr')), outline: pPr ? child(pPr, 'w:outlineLvl')?.attrs['w:val'] : undefined, numPr: sNum ? { numId: child(sNum, 'w:numId')?.attrs['w:val'], ilvl: child(sNum, 'w:ilvl')?.attrs['w:val'] } : null };
  }
  return st;
}

function resolveStyle(styles: Styles, id: string, depth = 0): RunProps {
  const s = styles.byId[id];
  if (!s || depth > 10) return {};
  return { ...(s.basedOn ? resolveStyle(styles, s.basedOn, depth + 1) : {}), ...s.rPr };
}

// List numbering can come from the paragraph style (e.g. Word's "List Bullet"), following basedOn.
function styleNumPr(styles: Styles, id: string, depth = 0): NumPr | null {
  const s = styles.byId[id];
  if (!s || depth > 10) return null;
  return s.numPr?.numId ? s.numPr : s.basedOn ? styleNumPr(styles, s.basedOn, depth + 1) : null;
}

const resolveFont = (ctx: Walk, f: string | null | undefined): string | null => { if (!f) return null; const m = /^theme:(major|minor)/i.exec(f); return m ? ctx.themeFonts?.[m[1].toLowerCase() as 'major' | 'minor'] || f : f; };

// Theme font references ("theme:minorHAnsi") resolve to the theme's major/minor Latin typefaces.
function parseThemeFonts(x: XmlNode | null): Walk['themeFonts'] {
  if (!x) return {};
  const face = (tag: string) => { const f = find(x, tag); const l = f && child(f, 'a:latin'); return l?.attrs.typeface || null; };
  return { major: face('a:majorFont'), minor: face('a:minorFont') };
}

function parseNumbering(x: XmlNode | null): Numbering {
  const n: Numbering = { abstract: {}, num: {} };
  if (!x) return n;
  for (const a of findAll(x, 'w:abstractNum')) {
    const lv: Record<string, ListLevel> = {};
    for (const l of children(a, 'w:lvl')) { const lind = child(child(l, 'w:pPr') || { children: [] }, 'w:ind'); lv[l.attrs['w:ilvl']!] = { fmt: child(l, 'w:numFmt')?.attrs['w:val'], text: child(l, 'w:lvlText')?.attrs['w:val'], font: child(child(l, 'w:rPr') || { children: [] }, 'w:rFonts')?.attrs['w:ascii'] || null, indentLeft: lind ? +(lind.attrs['w:left'] || lind.attrs['w:start'] || 0) / 20 : null }; }
    n.abstract[a.attrs['w:abstractNumId']!] = lv;
  }
  for (const m of findAll(x, 'w:num')) n.num[m.attrs['w:numId']!] = child(m, 'w:abstractNumId')?.attrs['w:val'];
  return n;
}

function walkBlock(el: XmlNode, ctx: Walk) {
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (c.name === 'w:p') paragraph(c, ctx);
    else if (c.name === 'w:tbl') table(c, ctx);
    else if (c.name === 'w:sdt') { const content = child(c, 'w:sdtContent'); if (content) walkBlock(content, ctx); }
    else if (c.name === 'w:customXml' || c.name === 'w:ins' || c.name === 'w:hdr' || c.name === 'w:ftr' || c.name === 'w:footnote' || c.name === 'w:txbxContent') walkBlock(c, ctx);
  }
}

function table(tbl: XmlNode, ctx: Walk) {
  const id = ++ctx.tableNo;
  const nested = !!ctx.table;
  const rows = children(tbl, 'w:tr');
  const cols = Math.max(0, ...rows.map((r) => children(r, 'w:tc').length));
  const info: TableInfo & { textChars: number; headingsInside: number } = { id, rows: rows.length, cols, nested, parent: ctx.table?.id ?? null, region: ctx.region, lineStart: ctx.out.length, textChars: 0, headingsInside: 0, bordered: hasBorders(tbl) };
  ctx.doc.layout.tables.push(info);
  const prev = ctx.table;
  rows.forEach((tr, ri) => {
    children(tr, 'w:tc').forEach((tc, ci) => {
      ctx.table = { id, row: ri, col: ci, nested };
      const before = ctx.out.length;
      walkBlock(tc, ctx);
      for (let k = before; k < ctx.out.length; k++) { info.textChars += ctx.out[k].text.length; if (ctx.out[k].styleHeading) info.headingsInside++; }
    });
  });
  ctx.table = prev;
  info.lineEnd = ctx.out.length;
}

function hasBorders(tbl: XmlNode) {
  const b = find(tbl, 'w:tblBorders');
  if (!b) return false;
  return children(b).some((e) => e.attrs['w:val'] && !/^(nil|none)$/.test(e.attrs['w:val']));
}

function paragraph(p: XmlNode, ctx: Walk) {
  const pPr = child(p, 'w:pPr');
  const styleId = pPr ? child(pPr, 'w:pStyle')?.attrs['w:val'] : null;
  const styleName = styleId ? (ctx.styles.byId[styleId]?.name || styleId) : null;
  const pStyleRpr = styleId ? resolveStyle(ctx.styles, styleId) : {};
  const outline = styleId ? ctx.styles.byId[styleId]?.outline : undefined;
  const paraRpr = pPr ? rPrOf(child(pPr, 'w:rPr')) : {};
  let listMarker: string | null = null, listLevel: number | null = null, listIndent: number | null = null;
  const numPr = pPr && child(pPr, 'w:numPr');
  const sNum = !numPr && styleId ? styleNumPr(ctx.styles, styleId) : null;
  if (numPr || sNum) {
    const numId = numPr ? child(numPr, 'w:numId')?.attrs['w:val'] ?? sNum?.numId : sNum!.numId;
    const ilvl = (numPr ? child(numPr, 'w:ilvl')?.attrs['w:val'] : null) || sNum?.ilvl || '0';
    const abs = ctx.numbering.abstract[ctx.numbering.num[numId!]!];
    const lv = abs && abs[ilvl];
    if (numId !== '0') { listLevel = +ilvl; listIndent = lv?.indentLeft ?? null; }
    if (numId !== '0') listMarker = lv ? (lv.fmt === 'bullet' ? (lv.text || '•') + (lv.font && /symbol|wingdings|webdings/i.test(lv.font) ? ` [${lv.font}]` : '') : lv.fmt || 'list') : 'list';
  }
  const spacing = pPr && child(pPr, 'w:spacing');
  const ind = pPr && child(pPr, 'w:ind');
  const segments: { runs: TextRun[]; pageBreakBefore?: boolean }[] = [{ runs: [] }];
  const anchoredBoxes: XmlNode[] = [];
  const fieldStack: { instr: string; start: number | null }[] = [];
  const ctxRun = { inHyperlink: null };

  const visit = (el: XmlNode, linkTarget: string | null) => {
    for (const c of el.children) {
      if (typeof c === 'string') continue;
      switch (c.name) {
        case 'w:r': run(c, linkTarget); break;
        case 'w:hyperlink': {
          const rel = c.attrs['r:id'] ? ctx.rels[c.attrs['r:id']!] : null;
          const target = rel ? rel.target : c.attrs['w:anchor'] ? '#' + c.attrs['w:anchor'] : null;
          const start = curText().length;
          visit(c, target);
          if (target && !target.startsWith('#')) ctx.doc.links.push({ url: target, text: curText().slice(start), lineRef: ctx.lineNo + segments.length });
          break;
        }
        case 'w:fldSimple': {
          const m = /HYPERLINK\s+"([^"]+)"/.exec(c.attrs['w:instr'] || '');
          const start = curText().length;
          visit(c, m ? m[1] : linkTarget);
          if (m) ctx.doc.links.push({ url: m[1], text: curText().slice(start), lineRef: ctx.lineNo + segments.length });
          break;
        }
        case 'w:ins': case 'w:smartTag': case 'w:customXml': case 'w:sdt': case 'w:sdtContent': case 'w:bdo': case 'w:dir': visit(c, linkTarget); break;
        case 'w:del': case 'w:moveFrom': break; // tracked deletions are not document text
        case 'mc:AlternateContent': { const ch = child(c, 'mc:Choice'); if (ch) visit(ch, linkTarget); else { const fb = child(c, 'mc:Fallback'); if (fb) visit(fb, linkTarget); } break; }
        default: break;
      }
    }
  };
  const curSeg = () => segments[segments.length - 1];
  const curText = () => segments.map((s) => s.runs.map((r) => r.t).join('')).join('\n');

  const run = (r: XmlNode, linkTarget: string | null) => {
    const rPr = child(r, 'w:rPr');
    const own = rPrOf(rPr);
    const eff: RunProps = { size: ctx.styles.defaults.size, font: ctx.styles.defaults.font, ...pStyleRpr, ...(own.rStyle ? resolveStyle(ctx.styles, own.rStyle) : {}), ...paraRpr, ...own };
    for (const c of r.children) {
      if (typeof c === 'string') continue;
      switch (c.name) {
        case 'w:t': pushText(c.children.filter((x) => typeof x === 'string').join(''), eff); break;
        case 'w:tab': pushText('\t', eff); break;
        case 'w:noBreakHyphen': pushText('-', eff); break;
        case 'w:softHyphen': break;
        case 'w:br': case 'w:cr':
          if (c.attrs['w:type'] === 'page') { ctx.pageBreaks++; segments.push({ runs: [], pageBreakBefore: true }); }
          else segments.push({ runs: [] });
          break;
        case 'w:lastRenderedPageBreak': ctx.renderedBreaks++; break;
        case 'w:sym': {
          const font = c.attrs['w:font'] || ''; const code = c.attrs['w:char'] || '';
          ctx.doc.layout.symbolGlyphs.push({ font, char: code, line: ctx.lineNo + 1 });
          pushText('￼', { ...eff, symbol: font });
          break;
        }
        case 'w:fldChar': {
          const t = c.attrs['w:fldCharType'];
          if (t === 'begin') fieldStack.push({ instr: '', start: null });
          else if (t === 'separate' && fieldStack.length) fieldStack[fieldStack.length - 1].start = curText().length;
          else if (t === 'end' && fieldStack.length) {
            const f = fieldStack.pop()!;
            const m = /HYPERLINK\s+"([^"]+)"/.exec(f.instr);
            if (m) ctx.doc.links.push({ url: m[1], text: curText().slice(f.start ?? 0), lineRef: ctx.lineNo + segments.length });
          }
          break;
        }
        case 'w:instrText': if (fieldStack.length) fieldStack[fieldStack.length - 1].instr += c.children.join(''); break;
        case 'w:drawing': drawing(c); break;
        case 'w:pict': case 'w:object': vml(c); break;
        case 'mc:AlternateContent': { const ch = child(c, 'mc:Choice') || child(c, 'mc:Fallback'); if (ch) for (const x of ch.children) if (typeof x !== 'string') { if (x.name === 'w:drawing') drawing(x); else if (x.name === 'w:pict') vml(x); } break; }
        default: break;
      }
    }
    function pushText(t: string, e: RunProps) {
      if (fieldStack.length && fieldStack[fieldStack.length - 1].start == null) return; // field instruction region
      curSeg().runs.push({ t, size: e.size, bold: !!e.bold, italic: !!e.italic, color: e.color || null, vanish: !!e.vanish, spacing: e.spacing || 0, font: resolveFont(ctx, e.font), caps: !!e.caps, shade: e.shade || null, symbol: e.symbol || null, link: linkTarget || null });
    }
  };

  const drawing = (d: XmlNode) => {
    const anchor = child(d, 'wp:anchor'); const inline = child(d, 'wp:inline');
    const holder = anchor || inline;
    if (!holder) return;
    const extent = child(holder, 'wp:extent');
    const cx = extent ? +extent.attrs.cx! / 12700 : null, cy = extent ? +extent.attrs.cy! / 12700 : null; // EMU -> pt
    const docPr = child(holder, 'wp:docPr');
    const graphic = find(holder, 'a:graphicData');
    const uri = graphic?.attrs.uri || '';
    if (anchor) ctx.doc.layout.floating++;
    if (/picture/.test(uri)) {
      ctx.doc.layout.images.push({ kind: 'image', floating: !!anchor, widthPt: cx, heightPt: cy, alt: docPr?.attrs.descr || docPr?.attrs.title || null, name: docPr?.attrs.name || null, region: ctx.region, paragraph: ctx.paraNo, inTable: !!ctx.table, seq: ++ctx.imageSeq });
    } else if (/chart/.test(uri)) { ctx.doc.layout.charts++; ctx.doc.layout.images.push({ kind: 'chart', floating: !!anchor, widthPt: cx, heightPt: cy, region: ctx.region, paragraph: ctx.paraNo }); }
    else if (/diagram/.test(uri)) { ctx.doc.layout.smartArt++; ctx.doc.layout.images.push({ kind: 'smartart', floating: !!anchor, widthPt: cx, heightPt: cy, region: ctx.region, paragraph: ctx.paraNo }); }
    else if (/wordprocessingShape|wordprocessingGroup/.test(uri)) {
      const boxes = findAll(graphic!, 'w:txbxContent');
      if (boxes.length) { ctx.doc.layout.textboxes += boxes.length; anchoredBoxes.push(...boxes); }
      else { ctx.doc.layout.shapes++; ctx.doc.layout.images.push({ kind: 'shape', floating: !!anchor, widthPt: cx, heightPt: cy, region: ctx.region, paragraph: ctx.paraNo, inTable: !!ctx.table }); }
    }
  };
  const vml = (el: XmlNode) => {
    const boxes = findAll(el, 'w:txbxContent');
    if (boxes.length) { ctx.doc.layout.textboxes += boxes.length; anchoredBoxes.push(...boxes); return; }
    if (find(el, 'v:imagedata')) ctx.doc.layout.images.push({ kind: 'image', floating: true, widthPt: null, heightPt: null, alt: find(el, 'v:shape')?.attrs.alt || null, region: ctx.region, paragraph: ctx.paraNo, vml: true });
    else if (find(el, 'v:shape') || find(el, 'v:rect') || find(el, 'v:oval')) ctx.doc.layout.shapes++;
  };

  visit(p, null);
  ctx.paraNo++;
  const isHeadingStyle = !!(styleName && /^(heading|title|subtitle)/i.test(styleName)) || outline !== undefined;
  segments.forEach((seg) => {
    const text = seg.runs.map((r) => r.t).join('');
    const visibleRuns = seg.runs.filter((r) => r.t.trim());
    const chars = visibleRuns.reduce((a, r) => a + r.t.length, 0) || 1;
    const share = (f: (r: TextRun) => unknown) => visibleRuns.filter(f).reduce((a, r) => a + r.t.length, 0) / chars;
    const sizes = visibleRuns.map((r) => r.size).filter((x): x is number => !!x);
    const fonts = [...new Set(visibleRuns.map((r) => r.font).filter((x): x is string => !!x))];
    for (const r of visibleRuns) {
      if (r.font) ctx.doc.layout.fontsUsed[r.font] = (ctx.doc.layout.fontsUsed[r.font] || 0) + r.t.length;
      if (r.size) ctx.doc.layout.fontSizes[r.size] = (ctx.doc.layout.fontSizes[r.size] || 0) + r.t.length;
    }
    const hiddenRuns = visibleRuns.filter((r) => r.vanish || isWhite(r.color, r.shade) || (r.size && r.size <= 2));
    const hiddenShare = hiddenRuns.reduce((a, r) => a + r.t.length, 0) / chars;
    const line = newLine('', text, {
      region: ctx.table ? (ctx.region === 'body' ? 'table' : ctx.region) : ctx.region,
      table: ctx.table ? { ...ctx.table } : null,
      fontSize: sizes.length ? mode(sizes) : null,
      maxFontSize: sizes.length ? Math.max(...sizes) : null,
      minFontSize: sizes.length ? Math.min(...sizes) : null,
      fonts, bold: share((r) => r.bold) > 0.6, italic: share((r) => r.italic) > 0.6,
      boldShare: share((r) => r.bold), italicShare: share((r) => r.italic),
      color: mode(visibleRuns.map((r) => r.color || '000000')),
      hidden: hiddenShare > 0.5, hiddenReason: hiddenShare > 0.5 ? describeHidden(hiddenRuns[0]) : null,
      hiddenFragments: hiddenRuns.length && hiddenShare <= 0.5 ? hiddenRuns.map((r) => ({ text: r.t, reason: describeHidden(r) })) : [],
      letterSpacing: Math.max(0, ...visibleRuns.map((r) => r.spacing || 0)),
      listMarker, listLevel, styleHeading: isHeadingStyle, styleName,
      spacing: spacing ? { before: +(spacing.attrs['w:before'] || 0) / 20, after: +(spacing.attrs['w:after'] || 0) / 20, line: spacing.attrs['w:line'] ? +spacing.attrs['w:line'] / 240 : null } : null,
      indent: ind ? { left: +(ind.attrs['w:left'] || ind.attrs['w:start'] || 0) / 20, hanging: +(ind.attrs['w:hanging'] || 0) / 20, firstLine: +(ind.attrs['w:firstLine'] || 0) / 20 } : listIndent != null ? { left: listIndent, hanging: 0, firstLine: 0, fromList: true } : null,
      pageBreakBefore: !!seg.pageBreakBefore, paragraph: ctx.paraNo, colors: [...new Set(visibleRuns.map((r) => r.color).filter((x): x is string => !!x))],
      lowContrast: visibleRuns.some((r) => r.color && !isWhite(r.color, r.shade) && luminance(r.color) > 0.6),
      symbols: seg.runs.filter((r) => r.symbol).length,
    });
    ctx.lineNo++;
    ctx.out.push(line);
  });
  // Text boxes anchored in this paragraph: emitted after it, labelled as textbox region
  for (const box of anchoredBoxes) {
    const sub: Walk = { ...ctx, region: 'textbox', out: [] };
    walkBlock(box, sub);
    ctx.lineNo = sub.lineNo; ctx.paraNo = sub.paraNo; ctx.tableNo = sub.tableNo; ctx.imageSeq = sub.imageSeq;
    ctx.out.push(...sub.out);
  }
}

function isWhite(color: string | null, shade: string | null) {
  if (!color) return false;
  if (shade && shade !== 'FFFFFF' && shade !== 'AUTO') return false; // white text on dark shading is visible
  return color === 'FFFFFF' || luminance(color) > 0.96;
}
function luminance(hex: string) {
  if (!/^[0-9A-F]{6}$/i.test(hex)) return 0;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function describeHidden(r: TextRun | undefined) {
  if (!r) return null;
  if (r.vanish) return 'Word "hidden" text attribute';
  if (r.size && r.size <= 2) return `font size ${r.size}pt`;
  return `white or near-white text (#${r.color})`;
}
function mode<T>(arr: T[]): T | null {
  const m = new Map<T, number>(); let best: T | null = null, bc = 0;
  for (const x of arr) { const c = (m.get(x) || 0) + 1; m.set(x, c); if (c > bc) { bc = c; best = x; } }
  return best;
}
export { luminance };
