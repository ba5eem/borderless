// RTF extraction with a small, non-executing tokenizer. Supports paragraphs,
// tables (\cell/\row), \uN unicode, \'hh code-page bytes, hidden text (\v),
// headers/footers, hyperlinks (HYPERLINK fields) and embedded picture counting.
import { makeDoc, newLine } from './common.ts';
import type { DocMeta, Limits, Line, Region } from '../types.ts';

const SKIP_DEST = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'generator', 'xmlnstbl', 'mmathPr', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'pgdsctbl', 'filetbl', 'objdata', 'datafield', 'bkmkstart', 'bkmkend', 'nonshppict', 'blipuid', 'fldinst']);
const REGION_DEST: Record<string, Region> = { header: 'header', headerl: 'header', headerr: 'header', headerf: 'header', footer: 'footer', footerl: 'footer', footerr: 'footer', footerf: 'footer', footnote: 'footnote' };

interface RtfState { b: boolean; i: boolean; fs: number; v: boolean; cf: number; f: number | null; uc: number; skip: boolean; region: Region; intbl: boolean; dest: string | null; fldinst: boolean }
interface RtfRun extends Pick<RtfState, 'b' | 'i' | 'fs' | 'v' | 'cf' | 'f' | 'region'> { t: string }

export function ingestRtf(bytes: Uint8Array, meta: DocMeta, limits: Limits) {
  const doc = makeDoc('rtf', meta);
  doc.extraction.method = 'RTF control-word parser';
  Object.assign(doc.capabilities, { headersFooters: true, tables: true, hiddenText: true, fonts: true, hyperlinks: true, images: true, styles: false });
  const src = new TextDecoder('latin1').decode(bytes);
  let codepage = 'windows-1252';
  const cpm = /\\ansicpg(\d+)/.exec(src.slice(0, 2000));
  if (cpm) codepage = 'windows-' + cpm[1];
  let byteDecoder: TextDecoder; try { byteDecoder = new TextDecoder(codepage); } catch { byteDecoder = new TextDecoder('windows-1252'); }
  const fonts: Record<string, string> = {};
  const colors: (string | null)[] = [];
  let state: RtfState = { b: false, i: false, fs: 24, v: false, cf: 0, f: null, uc: 1, skip: false, region: 'body', intbl: false, dest: null, fldinst: false };
  const stack: RtfState[] = [];
  let lineRuns: RtfRun[] = [];
  const lines: Line[] = [];
  let pendingBytes: number[] = [];
  let ucSkip = 0;
  let tableNo = 0, inTable = false, row = 0, col = 0;
  let fieldInstr: string | null = null;
  let fontTblCapture: { id: number | null; name: string } | null = null;
  const flushBytes = () => { if (pendingBytes.length) { emit(byteDecoder.decode(new Uint8Array(pendingBytes))); pendingBytes = []; } };
  const emit = (t: string) => { if (state.skip || ucSkip > 0) return; lineRuns.push({ t, b: state.b, i: state.i, fs: state.fs / 2, v: state.v, cf: state.cf, f: state.f, region: state.region }); };
  const endLine = (opts = {}) => {
    flushBytes();
    const text = lineRuns.map((r) => r.t).join('');
    const vis = lineRuns.filter((r) => r.t.trim());
    const chars = vis.reduce((a, r) => a + r.t.length, 0) || 1;
    const share = (f: (r: RtfRun) => unknown) => vis.filter(f).reduce((a, r) => a + r.t.length, 0) / chars;
    const hiddenShare = share((r) => r.v || isWhiteIdx(r.cf));
    const region = lineRuns[0]?.region || state.region;
    lines.push(newLine('', text, {
      region: inTable && region === 'body' ? 'table' : region, table: inTable ? { id: tableNo, row, col, nested: false } : null,
      fontSize: vis.length ? Math.max(...vis.map((r) => r.fs)) : null, fonts: [...new Set(vis.map((r) => fonts[r.f!]).filter(Boolean))],
      bold: share((r) => r.b) > 0.6, italic: share((r) => r.i) > 0.6, hidden: hiddenShare > 0.5, hiddenReason: hiddenShare > 0.5 ? 'RTF hidden (\\v) or white text' : null, ...opts,
    }));
    lineRuns = [];
  };
  const isWhiteIdx = (i: number) => i > 0 && colors[i] && colors[i] === 'FFFFFF';
  let curColor = [0, 0, 0], colorSeen = false;

  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === '{') { flushBytes(); stack.push({ ...state }); state = { ...state, dest: null }; i++; continue; }
    if (ch === '}') {
      flushBytes();
      if (fontTblCapture && state.dest === 'fontentry') { const name = fontTblCapture.name.replace(/;\s*$/, '').trim(); if (fontTblCapture.id != null) fonts[fontTblCapture.id] = name; fontTblCapture = null; }
      if (state.fldinst && fieldInstr != null) { /* end of instruction group */ }
      if (REGION_DEST[state.dest!] && lineRuns.length) endLine();
      state = stack.pop() || state; i++; continue;
    }
    if (ch === '\\') {
      const nx = src[i + 1];
      if (nx === '\'') { const hex = src.substr(i + 2, 2); if (ucSkip > 0) ucSkip--; else if (!state.skip) pendingBytes.push(parseInt(hex, 16)); i += 4; continue; }
      if (nx === '*') { state.skip = true; i += 2; continue; }
      if (nx === '\\' || nx === '{' || nx === '}') { flushBytes(); emit(nx); i += 2; continue; }
      if (nx === '~') { flushBytes(); emit('\u00A0'); i += 2; continue; }
      if (nx === '-') { i += 2; continue; }
      if (nx === '_') { flushBytes(); emit('-'); i += 2; continue; }
      if (nx === '\n' || nx === '\r') { flushBytes(); if (!state.skip) endLine(); i += 2; continue; }
      const m = /^\\([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(src.slice(i, i + 48));
      if (!m) { i++; continue; }
      i += m[0].length;
      const word = m[1]; const param = m[2] != null ? +m[2] : null;
      flushBytes();
      if (ucSkip > 0 && word !== 'u') ucSkip = 0;
      if (SKIP_DEST.has(word)) {
        if (word === 'fonttbl') { state.dest = 'fonttbl'; state.skip = true; }
        else if (word === 'colortbl') { state.dest = 'colortbl'; state.skip = true; }
        else if (word === 'fldinst') { state.dest = 'fldinst'; state.fldinst = true; state.skip = true; fieldInstr = ''; }
        else { state.skip = true; }
        continue;
      }
      if (state.dest === 'fonttbl' || (stack.length && stack[stack.length - 1].dest === 'fonttbl')) {
        if (word === 'f') { state.dest = 'fontentry'; fontTblCapture = { id: param, name: '' }; }
        continue;
      }
      if (state.dest === 'colortbl') {
        if (word === 'red') { curColor[0] = param!; colorSeen = true; } else if (word === 'green') { curColor[1] = param!; colorSeen = true; } else if (word === 'blue') { curColor[2] = param!; colorSeen = true; }
        continue;
      }
      if (REGION_DEST[word]) { if (lineRuns.length) endLine(); state.dest = word; state.region = REGION_DEST[word]; continue; }
      switch (word) {
        case 'pict': doc.layout.images.push({ kind: 'image', region: state.region, widthPt: null, heightPt: null }); state.skip = true; break;
        case 'object': doc.layout.embeddedObjects = (doc.layout.embeddedObjects || 0) + 1; state.skip = true; break;
        case 'shp': case 'shpinst': doc.layout.shapes++; break;
        case 'shptxt': doc.layout.textboxes++; break;
        case 'par': case 'line': case 'sect': case 'page': if (!state.skip) endLine(); if (word === 'page') doc.layout.explicitPageBreaks = (doc.layout.explicitPageBreaks || 0) + 1; break;
        case 'tab': emit('\t'); break;
        case 'cell': if (!state.skip) { endLine(); col++; } break;
        case 'row': row++; col = 0; break;
        case 'trowd': if (!inTable) { tableNo++; inTable = true; row = 0; col = 0; doc.layout.tables.push({ id: tableNo, rows: 0, cols: 0, nested: false, region: state.region }); } break;
        case 'intbl': state.intbl = true; break;
        case 'pard': if (inTable && !state.intbl) { const t = doc.layout.tables[doc.layout.tables.length - 1]; if (t) { t.rows = row; } inTable = false; } state.intbl = false; break;
        case 'nesttableprops': if (doc.layout.tables.length) doc.layout.tables[doc.layout.tables.length - 1].nested = true; break;
        case 'b': state.b = param !== 0; break;
        case 'i': state.i = param !== 0; break;
        case 'fs': state.fs = param || 24; break;
        case 'v': state.v = param !== 0; break;
        case 'cf': state.cf = param || 0; break;
        case 'f': state.f = param; break;
        case 'plain': state.b = false; state.i = false; state.fs = 24; state.v = false; state.cf = 0; break;
        case 'uc': state.uc = param ?? 1; break;
        case 'u': { let cp = param!; if (cp < 0) cp += 65536; emit(String.fromCharCode(cp)); ucSkip = state.uc; break; }
        case 'emdash': emit('—'); break; case 'endash': emit('–'); break; case 'bullet': emit('•'); break;
        case 'lquote': emit('‘'); break; case 'rquote': emit('’'); break; case 'ldblquote': emit('“'); break; case 'rdblquote': emit('”'); break;
        case 'cols': if (param! > 1) doc.layout.columns.push({ section: doc.layout.columns.length + 1, count: param!, source: '\\cols' }); break;
        default: break;
      }
      continue;
    }
    if (ch === '\r' || ch === '\n') { i++; continue; }
    // plain text run
    let j = i;
    while (j < n && !'\\{}\r\n'.includes(src[j])) j++;
    const chunk = src.slice(i, j);
    if (state.dest === 'fontentry' && fontTblCapture) fontTblCapture.name += chunk;
    else if (state.dest === 'colortbl') { for (const c of chunk) if (c === ';') { colors.push(colorSeen ? curColor.map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase() : null); curColor = [0, 0, 0]; colorSeen = false; } }
    else if (state.fldinst) { fieldInstr = (fieldInstr || '') + chunk; const mm = /HYPERLINK\s+"([^"]+)"/.exec(fieldInstr); if (mm) { doc.links.push({ url: mm[1], text: null }); fieldInstr = ''; } }
    else if (!state.skip) {
      if (ucSkip > 0) { const k = Math.min(ucSkip, chunk.length); ucSkip -= k; emit(chunk.slice(k)); }
      else emit(chunk);
    }
    i = j;
  }
  flushBytes();
  if (lineRuns.length) endLine();
  // Put header lines first and footer lines last, like the DOCX path
  doc.lines = [...lines.filter((l) => l.region === 'header'), ...lines.filter((l) => l.region !== 'header' && l.region !== 'footer'), ...lines.filter((l) => l.region === 'footer')];
  for (const l of doc.lines) { for (const f of l.fonts) doc.layout.fontsUsed[f] = (doc.layout.fontsUsed[f] || 0) + l.text.length; if (l.fontSize) doc.layout.fontSizes[l.fontSize] = (doc.layout.fontSizes[l.fontSize] || 0) + l.text.length; }
  return doc;
}
