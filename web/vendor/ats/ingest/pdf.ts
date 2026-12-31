// PDF extraction using PDF.js (Apache-2.0), injected by the caller so the core
// stays environment-agnostic. Scripting, eval and font-face loading are disabled.
// We reconstruct lines and reading order geometrically and keep the raw content-
// stream order separately so ordering problems can be detected, not guessed.
import { makeDoc, newLine } from './common.ts';
import type { Box, DocMeta, Limits, PageStat, PdfJs, PdfOps, Rect, Region } from '../types.ts';

/** One run of text on the page, placed in points from its top left. */
interface Item { str: string; x0: number; x1: number; top: number; bottom: number; base: number; size: number; font: string; bold: boolean; italic: boolean; stream: number; page: number; rotated: boolean; duplicate?: boolean; hidden?: boolean; tiny?: boolean; light?: string }
interface Columns { count: number; gutter: [number, number] | null; confidence: number; mergedLines: number; crossingTop?: number | null }
type PdfLine = ReturnType<typeof buildLines>[number];
type Matrix = number[];
type Glyph = { width?: number; unicode?: string } | number | null;

export async function ingestPdf(bytes: Uint8Array, meta: DocMeta, limits: Limits, pdfjs: PdfJs | null) {
  const doc = makeDoc('pdf', meta);
  doc.extraction.method = 'PDF.js text layer + operator list (geometric line and column reconstruction)';
  Object.assign(doc.capabilities, { layout: true, pageGeometry: true, fonts: true, headersFooters: true, tables: false, textboxes: false, images: true, hyperlinks: true, hiddenText: true, colors: true, readingOrder: true, styles: false });
  if (!pdfjs) throw Object.assign(new Error('PDF engine not available in this environment'), { code: 'unsupported' });
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false, disableFontFace: true, useSystemFonts: false, disableAutoFetch: true, disableStream: true, stopAtErrors: false, verbosity: 0 }).promise;
  } catch (err) {
    const e = err as Error | undefined;
    const name = e?.name || '';
    if (name === 'PasswordException' || /password/i.test(e?.message || '')) throw Object.assign(new Error('The PDF is password-protected.'), { code: 'encrypted' });
    if (name === 'InvalidPDFException' || /Invalid PDF/i.test(e?.message || '')) throw Object.assign(new Error('The PDF structure is invalid or corrupt.'), { code: 'corrupt' });
    throw Object.assign(new Error('The PDF could not be opened: ' + (e?.message || e)), { code: 'corrupt' });
  }
  const OPS = pdfjs.OPS;
  const pageCount = pdf.numPages;
  doc.layout.pageCount = pageCount;
  doc.layout.pageCountSource = 'PDF page tree';
  if (pageCount > limits.maxPages) doc.warnings.push({ code: 'page_limit', message: `Only the first ${limits.maxPages} of ${pageCount} pages were analyzed.` });
  try { const md = await pdf.getMetadata(); doc.meta = { producer: md?.info?.Producer || null, creator: md?.info?.Creator || null, title: md?.info?.Title || null, encrypted: !!md?.info?.IsEncrypted || null, pdfVersion: md?.info?.PDFFormatVersion || null }; } catch { doc.meta = {}; }
  const allLines: (PdfLine & { pageWidth: number; pageHeight: number; region?: Region })[] = [];
  const naive: string[] = [];
  const pageStats: PageStat[] = [];
  for (let p = 1; p <= Math.min(pageCount, limits.maxPages); p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const W = vp.width, H = vp.height;
    doc.pages.push({ n: p, width: W, height: H, unit: 'pt' });
    const tc = await page.getTextContent({ includeMarkedContent: false });
    let ops: PdfOps | null = null;
    try { ops = await page.getOperatorList(); } catch { ops = null; }
    const g: OpsReading = ops ? analyzeOps(ops, OPS, W, H) : { images: [], hiddenStrings: new Set(), lightStrings: new Map(), rects: [], offPage: [], textOps: 0 };
    const fontReal: Record<string, string> = {};
    for (const it of tc.items) {
      if (it.fontName && !(it.fontName in fontReal)) { let real: string | null | undefined = null; try { real = page.commonObjs.has(it.fontName) ? page.commonObjs.get(it.fontName)?.name : null; } catch { real = null; } fontReal[it.fontName] = real || tc.styles?.[it.fontName]?.fontFamily || it.fontName; }
    }
    // Text items -> positioned items (top-left origin)
    const items: Item[] = [];
    let streamIdx = 0;
    for (const it of tc.items) {
      if (typeof it.str !== 'string') continue;
      naive.push(it.str + (it.hasEOL ? '\n' : ''));
      if (!it.str.trim()) { streamIdx++; continue; }
      const [a, b, c, d, e, f] = it.transform;
      const size = Math.hypot(c, d) || Math.hypot(a, b) || 0;
      const x0 = e, x1 = e + (it.width || 0), top = H - f - size * 0.8, bottom = H - f + size * 0.2;
      const font = fontReal[it.fontName!] || '';
      items.push({ str: it.str, x0, x1, top, bottom, base: H - f, size: Math.round(size * 10) / 10, font, bold: /bold|black|heavy|semibold|demi|extrabold/i.test(font), italic: /italic|oblique/i.test(font), stream: streamIdx++, page: p, rotated: Math.abs(b) > 0.01 || Math.abs(c) > 0.01 && Math.abs(a) < 0.01 });
    }
    // Duplicate runs (same text drawn twice at ~same spot): fake-bold or duplicate text layers
    const dupKey = new Map<string, Item>();
    for (const it of items) {
      const k = it.str.trim() + '@' + Math.round(it.x0) + ',' + Math.round(it.base);
      if (dupKey.has(k) && it.str.trim().length >= 2) { doc.layout.duplicateRuns.push({ page: p, text: it.str.trim(), x: Math.round(it.x0), y: Math.round(it.base) }); it.duplicate = true; }
      else dupKey.set(k, it);
    }
    for (const it of items) {
      // pdf.js keeps only the on-page glyphs of a run that crosses the edge; flag those runs as partly outside.
      if (it.x1 < 0 || it.x0 > W || it.base < 0 || it.top > H) doc.layout.outsidePage.push({ page: p, text: it.str.slice(0, 80), where: it.x1 < 0 ? 'left' : it.x0 > W ? 'right' : it.base < 0 ? 'top' : 'bottom' });
      else if (it.x0 < -2 || it.x1 > W + 2) doc.layout.outsidePage.push({ page: p, text: it.str.slice(0, 80), where: (it.x0 < -2 ? 'left' : 'right') + ' (partly)' });
      if (g.hiddenStrings.size && [...g.hiddenStrings].some((h) => h.length >= 2 && (h === it.str.trim() || (it.str.trim().length >= 4 && h.includes(it.str.trim()))))) it.hidden = true;
      if (it.size > 0 && it.size < 2) it.hidden = true, it.tiny = true;
      if (!it.hidden && g.lightStrings.size) { const t = it.str.trim(); for (const [h, col] of g.lightStrings) if (h.length >= 2 && (h === t || (t.length >= 4 && h.includes(t)))) { it.light = col; break; } }
    }
    for (const o of g.offPage) if (!doc.layout.outsidePage.some((x) => x.page === p && x.text === o.text.slice(0, 80))) doc.layout.outsidePage.push({ page: p, text: o.text.slice(0, 80), where: o.where, note: 'not returned by text extraction' });
    // Different text drawn over other text (layered text boxes, a stray line placed on top of another).
    // Runs on one baseline that merely touch are kerning or word splits, so a real overlap needs most
    // of the smaller run's width and height covered.
    const solid = items.filter((it) => !it.duplicate && !it.hidden && !it.rotated && it.str.trim().length >= 2 && it.x1 > it.x0);
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i], b = solid[j];
      if (a.str.trim() === b.str.trim()) continue;
      const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox <= 0 || oy <= 0) continue;
      if (ox / Math.min(a.x1 - a.x0, b.x1 - b.x0) > 0.3 && oy / Math.min(a.bottom - a.top, b.bottom - b.top) > 0.5) {
        if (doc.layout.overlappingRuns.length < 50) doc.layout.overlappingRuns.push({ page: p, text: a.str.trim().slice(0, 60), other: b.str.trim().slice(0, 60) });
      }
    }
    const usable = items.filter((it) => !it.duplicate);
    const cols = detectColumns(usable.filter((it) => !it.rotated), W, H);
    doc.layout.columns.push({ page: p, count: cols.count, gutter: cols.gutter, confidence: cols.confidence, mergedLinesIfIgnored: cols.mergedLines, source: 'geometry' });
    const lines = buildLines(usable, cols, p);
    // Reading-order comparison: how often does geometric order go backwards in stream order?
    let inversions = 0;
    for (let k = 1; k < lines.length; k++) if (lines[k].minStream < lines[k - 1].maxStream && lines[k].minStream < lines[k - 1].minStream) inversions++;
    pageStats.push({ page: p, items: items.length, chars: usable.reduce((a, x) => a + x.str.length, 0), images: g.images.length, imageArea: g.images.reduce((a, im) => a + im.area, 0) / (W * H), inversions, lines: lines.length });
    for (const im of g.images) doc.layout.images.push({ kind: 'image', page: p, bbox: im.bbox, widthPt: im.w, heightPt: im.h, areaRatio: im.area / (W * H), region: im.bbox[1] < H * 0.25 ? 'top' : 'body' });
    doc.layout.shapes += g.rects.length;
    if (g.rects.length) (doc.layout.rects ||= []).push(...g.rects.map((r) => ({ ...r, page: p })));
    allLines.push(...lines.map((l) => ({ ...l, pageWidth: W, pageHeight: H })));
    page.cleanup();
  }
  // Repeated header/footer lines across pages
  if (doc.pages.length > 1) {
    const norm = (t: string) => t.replace(/\d+/g, '#').trim().toLowerCase();
    const counts = new Map<string, number>();
    for (const l of allLines) if (l.bbox[1] < l.pageHeight * 0.08 || l.bbox[3] > l.pageHeight * 0.92) counts.set(norm(l.text), (counts.get(norm(l.text)) || 0) + 1);
    for (const l of allLines) {
      const k = norm(l.text);
      if ((counts.get(k) || 0) >= 2) l.region = l.bbox[1] < l.pageHeight * 0.5 ? 'header' : 'footer';
    }
  }
  for (const l of allLines) if (/^\s*(page\s*)?\d+\s*(of|\/)\s*\d+\s*$/i.test(l.text) && l.bbox[3] > l.pageHeight * 0.85) l.region = 'footer';
  // Links
  for (let p = 1; p <= Math.min(pageCount, limits.maxPages); p++) {
    try {
      const page = await pdf.getPage(p);
      const H = page.getViewport({ scale: 1 }).height;
      for (const a of await page.getAnnotations()) {
        if (a.subtype !== 'Link' || !a.url) continue;
        const [x0, y0, x1, y1] = a.rect; const top = H - y1, bottom = H - y0;
        const ln = allLines.find((l) => l.page === p && l.bbox[1] <= bottom && l.bbox[3] >= top && l.bbox[0] <= x1 && l.bbox[2] >= x0);
        doc.links.push({ url: a.url, text: ln ? ln.text : null, page: p });
      }
    } catch { /* annotations optional */ }
  }
  doc.lines = allLines.map((l) => newLine('', l.text, { page: l.page, bbox: l.bbox, fontSize: l.fontSize, maxFontSize: l.maxFontSize, minFontSize: l.minFontSize, fonts: l.fonts, bold: l.bold, italic: l.italic, region: l.region || 'body', hidden: l.hidden, hiddenReason: l.hidden ? l.hiddenReason : null, hiddenFragments: l.hiddenFragments, column: l.column, minStream: l.minStream, letterGaps: l.letterGaps, lowContrast: l.lowContrast, colors: l.colors }));
  for (const l of doc.lines) { for (const f of l.fonts) doc.layout.fontsUsed[f] = (doc.layout.fontsUsed[f] || 0) + l.text.length; if (l.fontSize) doc.layout.fontSizes[l.fontSize] = (doc.layout.fontSizes[l.fontSize] || 0) + l.text.length; }
  doc.raw = { streamOrderText: naive.join('') };
  doc.layout.pageStats = pageStats;
  doc.layout.readingOrder = { inversions: pageStats.reduce((a, s) => a + s.inversions, 0), pagesWithInversions: pageStats.filter((s) => s.inversions > 0).map((s) => s.page) };
  // Margins from text extents
  const bodyLines = allLines.filter((l) => l.region !== 'header' && l.region !== 'footer' && !l.hidden && l.bbox[2] <= doc.pages[0].width + 1 && l.bbox[0] >= -1);
  if (bodyLines.length) {
    const W = doc.pages[0].width, H = doc.pages[0].height;
    doc.layout.margins = { left: Math.min(...bodyLines.map((l) => l.bbox[0])), right: W - Math.max(...bodyLines.map((l) => l.bbox[2])), top: Math.min(...bodyLines.map((l) => l.bbox[1])), bottom: H - Math.max(...bodyLines.map((l) => l.bbox[3])), unit: 'pt', source: 'text extents (not declared page margins)' };
  }
  doc.extraction.textLayerPages = pageStats.filter((s) => s.chars > 20).length;
  doc.extraction.imageOnlyPages = pageStats.filter((s) => s.chars <= 20 && s.images > 0).map((s) => s.page);
  doc.extraction.emptyPages = pageStats.filter((s) => s.chars <= 20 && s.images === 0).map((s) => s.page);
  await pdf.destroy();
  return doc;
}

/** What the drawing instructions say that the text layer does not: pictures, boxes, invisible and off-page text. */
interface OpsReading { images: { bbox: Box; w: number; h: number; area: number }[]; hiddenStrings: Set<string>; lightStrings: Map<string, string>; rects: Rect[]; offPage: { text: string; where: string }[]; textOps?: number }

function analyzeOps(opList: PdfOps, OPS: PdfJs['OPS'], W: number, H: number): OpsReading {
  const images: OpsReading['images'] = []; const hiddenStrings = new Set<string>(); const lightStrings = new Map<string, string>(); const rects: Rect[] = []; const offPage: OpsReading['offPage'] = [];
  // Text state, tracked so that runs pdf.js culls from getTextContent (wholly off the page) are still seen.
  let tm: Matrix = [1, 0, 0, 1, 0, 0], tlm = tm, fontSize = 0, leading = 0;
  let fill = [0, 0, 0]; let mode = 0; let ctm = [1, 0, 0, 1, 0, 0];
  const stack: { fill: number[]; mode: number; ctm: Matrix }[] = [];
  const mul = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
  const pt = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const parseColor = (args: any): number[] | null => {
    if (args && ArrayBuffer.isView(args)) args = Array.from(args as Uint8Array);
    else if (args && typeof args === 'object' && !Array.isArray(args) && '0' in args) args = Object.keys(args).sort((a, b) => +a - +b).map((k) => args[k]);
    if (typeof args?.[0] === 'string' && /^#?[0-9a-f]{6}$/i.test(args[0])) { const h = args[0].replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); }
    if (Array.isArray(args) && args.length >= 3) return args.slice(0, 3).map((v: number) => (v > 1 ? v / 255 : v));
    if (Array.isArray(args) && args.length === 1) { const v = args[0] > 1 ? args[0] / 255 : args[0]; return [v, v, v]; }
    return null;
  };
  const fn = opList.fnArray, ar = opList.argsArray;
  for (let k = 0; k < fn.length; k++) {
    const op = fn[k], args = ar[k];
    if (op === OPS.save) stack.push({ fill, mode, ctm });
    else if (op === OPS.restore) { const s = stack.pop(); if (s) ({ fill, mode, ctm } = s); }
    else if (op === OPS.transform) ctm = mul(args, ctm);
    else if (op === OPS.setFillRGBColor || op === OPS.setFillGray || op === OPS.setFillColor) { const c = parseColor(args); if (c) fill = c; }
    else if (op === OPS.setFillCMYKColor) { if (Array.isArray(args) && args.length === 4) fill = [0, 1, 2].map((i) => (1 - args[i]) * (1 - args[3])); else { const c = parseColor(args); if (c) fill = c; } }
    else if (op === OPS.setTextRenderingMode) mode = args[0];
    else if (op === OPS.beginText) { tm = tlm = [1, 0, 0, 1, 0, 0]; }
    else if (op === OPS.setFont) fontSize = Math.abs(+args?.[1] || 0);
    else if (op === OPS.setLeading) leading = +args?.[0] || 0;
    else if (op === OPS.setTextMatrix) { const a = ArrayBuffer.isView(args) ? Array.from(args as Float32Array) : Array.isArray(args?.[0]) ? args[0] : args; tm = tlm = a.slice(0, 6).map(Number); }
    else if (op === OPS.moveText || op === OPS.setLeadingMoveText) { if (op === OPS.setLeadingMoveText) leading = -args[1]; tm = tlm = mul([1, 0, 0, 1, +args[0], +args[1]], tlm); }
    else if (op === OPS.nextLine) { tm = tlm = mul([1, 0, 0, 1, 0, -leading], tlm); }
    else if (op === OPS.showText || op === OPS.showSpacedText || op === OPS.nextLineShowText || op === OPS.nextLineSetSpacingShowText) {
      if (op === OPS.nextLineShowText || op === OPS.nextLineSetSpacingShowText) tm = tlm = mul([1, 0, 0, 1, 0, -leading], tlm);
      {
        const glyphs: Glyph[] = (op === OPS.nextLineSetSpacingShowText ? args[2] : args[0]) || [];
        let adv = 0; let str = '';
        for (const gl of glyphs) { if (gl && typeof gl === 'object') { adv += ((gl.width || 0) / 1000) * fontSize; str += gl.unicode || ''; } else if (typeof gl === 'number') { adv -= (gl / 1000) * fontSize; if (gl < -200) str += ' '; } }
        const m = mul(tm, ctm); const a0 = pt(m, 0, 0), a1 = pt(m, adv, fontSize * 0.7);
        const x0 = Math.min(a0[0], a1[0]), x1 = Math.max(a0[0], a1[0]), y0 = Math.min(a0[1], a1[1]), y1 = Math.max(a0[1], a1[1]);
        str = str.trim();
        if (str && (x1 < 0 || x0 > W || y1 < 0 || y0 > H)) offPage.push({ text: str, where: x1 < 0 ? 'left' : x0 > W ? 'right' : y1 < 0 ? 'bottom' : 'top' });
        tm = mul([1, 0, 0, 1, adv, 0], tm);
      }
      const white = fill.every((v) => v > 0.96);
      if (white || mode === 3 || mode === 7) {
        const glyphs: Glyph[] = (op === OPS.nextLineSetSpacingShowText ? args[2] : args[0]) || [];
        const s = glyphs.map((gl) => (gl && typeof gl === 'object' ? gl.unicode || '' : typeof gl === 'number' && gl < -200 ? ' ' : '')).join('').trim();
        if (s) hiddenStrings.add(s);
      } else if (relLum(fill) > 0.6) { // contrast ratio against white below about 1.6:1
        // Visible but very light text (e.g. pale grey on white): a readability and print risk.
        const glyphs: Glyph[] = (op === OPS.nextLineSetSpacingShowText ? args[2] : args[0]) || [];
        const s = glyphs.map((gl) => (gl && typeof gl === 'object' ? gl.unicode || '' : typeof gl === 'number' && gl < -200 ? ' ' : '')).join('').trim();
        if (s) lightStrings.set(s, '#' + fill.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase());
      }
    } else if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject || op === OPS.paintImageMaskXObject || op === OPS.paintJpegXObject) {
      const corners = [pt(ctm, 0, 0), pt(ctm, 1, 0), pt(ctm, 0, 1), pt(ctm, 1, 1)];
      const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
      const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(W, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(H, Math.max(...ys));
      const w = Math.max(0, x1 - x0), h = Math.max(0, y1 - y0);
      images.push({ bbox: [x0, H - y1, x1, H - y0], w, h, area: w * h });
    } else if (op === OPS.constructPath) {
      // args: [ops, coords, minMax]; count simple filled rectangles (bars, boxes)
      const pops = args?.[0] || []; const coords = args?.[1] || [];
      let ci = 0;
      for (const po of pops) {
        if (po === OPS.rectangle) { const [x, y, w, h] = coords.slice(ci, ci + 4); const p0 = pt(ctm, x, y), p1 = pt(ctm, x + w, y + h); rects.push({ x: Math.min(p0[0], p1[0]), y: H - Math.max(p0[1], p1[1]), w: Math.abs(p1[0] - p0[0]), h: Math.abs(p1[1] - p0[1]), fill: fill.slice() }); ci += 4; }
        else if (po === OPS.moveTo || po === OPS.lineTo) ci += 2; else if (po === OPS.curveTo) ci += 6; else if (po === OPS.curveTo2 || po === OPS.curveTo3) ci += 4;
      }
    }
  }
  return { images, hiddenStrings, lightStrings, rects, offPage };
}

function relLum(rgb: number[]) {
  const [r, g, b] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Column detection: find a vertical whitespace band that splits many lines.
export function detectColumns(items: Item[], W: number, H: number): Columns {
  if (items.length < 8) return { count: 1, gutter: null, confidence: 0, mergedLines: 0 };
  const bins = 120; const occ = new Array<number>(bins).fill(0);
  for (const it of items) { const a = Math.max(0, Math.floor((it.x0 / W) * bins)), b = Math.min(bins - 1, Math.floor((it.x1 / W) * bins)); for (let k = a; k <= b; k++) occ[k]++; }
  let best: { s: number; e: number; width: number } | null = null;
  const thr = Math.max(1, Math.floor(items.length * 0.06));
  for (let s = Math.floor(bins * 0.18); s < Math.floor(bins * 0.82); s++) {
    if (occ[s] > thr) continue;
    let e = s; while (e + 1 < bins * 0.85 && occ[e + 1] <= thr) e++;
    const width = e - s + 1;
    if (width >= 2 && (!best || width > best.width)) best = { s, e, width };
    s = e;
  }
  if (!best) return { count: 1, gutter: null, confidence: 0, mergedLines: 0 };
  const gx0 = (best.s / bins) * W, gx1 = ((best.e + 1) / bins) * W;
  const left = items.filter((it) => it.x1 <= gx0 + 1), right = items.filter((it) => it.x0 >= gx1 - 1);
  const crossing = items.filter((it) => it.x0 < gx0 && it.x1 > gx1);
  if (left.length < 4 || right.length < 4) return { count: 1, gutter: null, confidence: 0, mergedLines: 0 };
  // Lines where text exists on both sides at the same baseline (what a naive line reader would merge)
  const leftBases = new Set(left.map((it) => Math.round(it.base / 2)));
  const mergedLines = new Set(right.map((it) => Math.round(it.base / 2)).filter((b) => leftBases.has(b))).size;
  const vertOverlap = Math.min(Math.max(...left.map((i) => i.bottom)), Math.max(...right.map((i) => i.bottom))) - Math.max(Math.min(...left.map((i) => i.top)), Math.min(...right.map((i) => i.top)));
  const confidence = Math.min(1, (vertOverlap / H) * 1.5) * (crossing.length / items.length < 0.15 ? 1 : 0.5);
  if (vertOverlap < H * 0.15) return { count: 1, gutter: null, confidence: 0, mergedLines: 0 };
  return { count: 2, gutter: [Math.round(gx0), Math.round(gx1)], confidence: Math.round(confidence * 100) / 100, mergedLines, crossingTop: crossing.length ? Math.max(...crossing.map((c) => c.bottom)) : null };
}

function buildLines(items: Item[], cols: Columns, page: number) {
  const assign = (it: Item) => {
    if (cols.count < 2) return 0;
    const [g0, g1] = cols.gutter!;
    if (it.x1 <= g0 + 1) return 1; if (it.x0 >= g1 - 1) return 2; return 0; // 0 = full width / spanning
  };
  const groups = new Map<number, Item[]>();
  for (const it of items) { const c = assign(it); if (!groups.has(c)) groups.set(c, []); groups.get(c)!.push(it); }
  interface Row { base: number; size: number; items: Item[]; column: number }
  const lines: Row[] = [];
  for (const [col, arr] of groups) {
    arr.sort((a, b) => a.base - b.base || a.x0 - b.x0);
    let cur: Row | null = null;
    for (const it of arr) {
      const tol = Math.max(1.5, Math.min(it.size, cur?.size || it.size) * 0.45);
      if (cur && Math.abs(it.base - cur.base) <= tol) cur.items.push(it);
      else { cur = { base: it.base, size: it.size, items: [it], column: col }; lines.push(cur); }
    }
  }
  const out = lines.map((l) => {
    l.items.sort((a, b) => a.x0 - b.x0);
    let text = ''; let prev: Item | null = null; const gaps: number[] = [];
    for (const it of l.items) {
      if (prev) {
        const gap = it.x0 - prev.x1;
        gaps.push(gap / (it.size || 10));
        if (gap > (it.size || 10) * 2.5) text += '\t';
        else if (gap > (it.size || 10) * 0.18 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
      }
      text += it.str; prev = it;
    }
    const sizes = l.items.map((i) => i.size);
    const hiddenItems = l.items.filter((i) => i.hidden);
    const hiddenChars = hiddenItems.reduce((a, i) => a + i.str.length, 0), chars = l.items.reduce((a, i) => a + i.str.length, 0) || 1;
    return {
      text, page, column: l.column, bbox: [Math.min(...l.items.map((i) => i.x0)), Math.min(...l.items.map((i) => i.top)), Math.max(...l.items.map((i) => i.x1)), Math.max(...l.items.map((i) => i.bottom))] as Box,
      fontSize: mode(sizes), maxFontSize: Math.max(...sizes), minFontSize: Math.min(...sizes), fonts: [...new Set(l.items.map((i) => i.font).filter(Boolean))],
      bold: l.items.filter((i) => i.bold).reduce((a, i) => a + i.str.length, 0) / chars > 0.6, italic: l.items.filter((i) => i.italic).reduce((a, i) => a + i.str.length, 0) / chars > 0.6,
      hidden: hiddenChars / chars > 0.5, hiddenReason: hiddenItems[0]?.tiny ? 'text smaller than 2pt' : 'white or invisible text (render mode 3/7 or white fill)',
      hiddenFragments: hiddenChars && hiddenChars / chars <= 0.5 ? hiddenItems.map((i) => ({ text: i.str, reason: i.tiny ? 'tiny text' : 'white/invisible text' })) : [],
      lowContrast: l.items.filter((i) => i.light).reduce((a, i) => a + i.str.length, 0) / chars > 0.5, colors: [...new Set(l.items.map((i) => i.light).filter((x): x is string => !!x))],
      minStream: Math.min(...l.items.map((i) => i.stream)), maxStream: Math.max(...l.items.map((i) => i.stream)), letterGaps: gaps,
    };
  });
  // Reading order: spanning lines above columns, then left column, then right column, then remaining spanning lines
  const minTop = (c: number) => Math.min(...out.filter((l) => l.column === c).map((l) => l.bbox[1]));
  const colTop = cols.count > 1 ? Math.max(minTop(1), minTop(2)) - 2 : Infinity;
  const rank = (l: (typeof out)[number]) => (l.bbox[1] < colTop ? 0 : l.column === 0 ? 3 : l.column);
  out.sort((a, b) => rank(a) - rank(b) || a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  return out;
}

function mode<T>(arr: T[]): T | null { const m = new Map<T, number>(); let best: T | null = null, bc = 0; for (const x of arr) { const c = (m.get(x) || 0) + 1; m.set(x, c); if (c > bc) { bc = c; best = x; } } return best; }
