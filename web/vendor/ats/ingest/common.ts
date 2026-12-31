import { cleanExtractedText } from '../nlp/normalize.ts';
import { MOJIBAKE_RE } from './detect.ts';
import { words } from '../nlp/tokenize.ts';
import type { Capability, Doc, DocMeta, Limits, Line } from '../types.ts';

export function emptyCapabilities(): Record<Capability, boolean> {
  return { layout: false, pageGeometry: false, fonts: false, headersFooters: false, tables: false, textboxes: false, images: false, hyperlinks: false, hiddenText: false, colors: false, readingOrder: false, styles: false };
}

export function newLine(id: string, text: string, extra: Partial<Line> = {}): Line {
  return { id, text, page: null, bbox: null, fontSize: null, fonts: [], bold: false, italic: false, region: 'body', table: null, hidden: false, hiddenReason: null, color: null, letterSpacing: null, listMarker: null, styleHeading: false, ...extra };
}

// Finalize a document: clean text, compute stats, quality signals.
export function finalizeDocument(doc: Doc, limits: Limits) {
  const raw: string[] = [];
  const lines: Line[] = [];
  let n = 0;
  for (const l of doc.lines) {
    for (const part of l.text.split(/\r\n|\r|\n|\u2028|\u2029/)) {
      const t = cleanExtractedText(part).replace(/[ \t]+$/g, '');
      if (!t.trim()) continue;
      lines.push({ ...l, id: 'L' + (++n), text: t, rawText: part });
      raw.push(part);
      if (lines.length >= limits.maxLines) break;
    }
  }
  doc.lines = lines;
  doc.text = lines.map((l) => l.text).join('\n');
  if (doc.text.length > limits.maxChars) { doc.warnings.push({ code: 'text_truncated', message: `Extracted text exceeded ${limits.maxChars} characters and was truncated.` }); doc.text = doc.text.slice(0, limits.maxChars); }
  const visible = lines.filter((l) => !l.hidden).map((l) => l.text).join('\n');
  const allText = raw.join('\n');
  const replacement = (allText.match(/�/g) || []).length;
  const pua = (allText.match(/[-]/g) || []).length;
  const mojibake = (allText.match(MOJIBAKE_RE) || []).length;
  const cid = (allText.match(/\(cid:\d+\)/g) || []).length;
  const ligatures = (allText.match(/[ﬀ-ﬆ]/g) || []).length;
  const controlChars = (allText.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g) || []).length;
  const letters = (visible.match(/\p{L}/gu) || []).length;
  const wordList = words(visible);
  // Garbled tokens: whitespace-separated tokens with symbol soup, no vowels in long letter runs, or broken glyph markers.
  const rawTokens = visible.split(/\s+/).filter((t) => t.length >= 3);
  const garbled = rawTokens.filter((t) => /[\uFFFD\uE000-\uF8FF]|\(cid:\d+\)/.test(t) || (/^[A-Za-z]{5,}$/.test(t) && !/[aeiouyAEIOUY]/.test(t)) || (/[^\p{L}\p{N}\p{P}\p{S}]/u.test(t)) || /[^\x00-\x7F]{3,}/.test(t) && /[\x00-\x7F]/.test(t) && /Ã|â€/.test(t)).length;
  const garbledRatio = rawTokens.length ? garbled / rawTokens.length : 0;
  doc.extraction = {
    ...(doc.extraction || {}),
    charCount: visible.length, letterCount: letters, wordCount: wordList.length, lineCount: lines.length,
    replacementChars: replacement, privateUseChars: pua, mojibakeSequences: mojibake, cidGlyphs: cid, ligaturesExpanded: ligatures, controlChars,
    garbledRatio: Math.round(garbledRatio * 1000) / 1000,
  };
  return doc;
}

export function makeDoc(format: string, meta: DocMeta): Doc {
  return { format, fileName: meta.fileName || null, byteLength: meta.byteLength ?? null, hash: meta.hash || null, detected: meta.detected || null, capabilities: emptyCapabilities(), pages: [], lines: [], text: '', links: [], layout: { columns: [], images: [], tables: [], textboxes: 0, floating: 0, shapes: 0, charts: 0, smartArt: 0, fontsUsed: {}, fontSizes: {}, margins: null, pageCount: null, pageCountSource: null, outsidePage: [], duplicateRuns: [], overlappingRuns: [], readingOrder: null, symbolGlyphs: [], externalResources: [], spacing: null }, extraction: { method: null }, warnings: [], status: 'ok', blockedReason: null };
}
