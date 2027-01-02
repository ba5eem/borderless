// Your résumés and cover letters (#267, #264), kept in this browser only: the file, and its text so
// the job workspace can compare it with a posting. Nothing here is sent to the Borderless
// server. Text comes out of text, Word and PDF files right here (pdf-text.ts, #294); only a PDF
// with no words in it, like a scan, needs its text pasted, or read by Claude with your own key.
//
//   kv 'documents'     { [id]: { id, name, kind, type, size, text, textFrom, addedAt, updatedAt,
//                                forJob?, score?, resume?, general? } }   a résumé made for one role (#288; resume: its parts, for the PDF), or your main one;
//                                off?,      not to be used for making others
//                                noText?,   why a PDF gave no text here, so it is tried once
//                                headers?,  the page header of a Word file was read too (#469)
//                                links? } }   the web addresses behind words in the file (#566)
//   kv 'docfile:<id>'  { type, data }   the file itself, base64, so a backup file can hold it
//
// An application remembers which ones it used: tracker.setDocs(key, { resume, cover }).

import { h, fmtDay } from './dom.ts';
import { confirmAction } from './ask.ts';
import * as store from './store.ts';
import { toast } from './toast.ts';
import { redact } from './redact.ts';
import { newId } from './browser-safe.ts';
import { sure } from './sure.ts';
import type { Tracker } from './tracker.ts';
import type { Doc, DocKind, DocLink, JobRecord } from './types.ts';

declare module './store.ts' {
  interface KvSchema {
    documents: Record<string, Doc>;
    [file: `docfile:${string}`]: { type: string; data: string };
  }
}

export const MAX_FILE = 4 * 1024 * 1024;
export const MAX_DOCS = 1000;
const MAX_TEXT = 200_000;
const ACCEPT = '.pdf,.docx,.doc,.txt,.md,.rtf,.odt';
export const KINDS: [DocKind, string][] = [['resume', 'Résumé'], ['cover', 'Cover letter']];
export const fileKey = (id: string): `docfile:${string}` => `docfile:${id}`;

const ext = (name: string | null | undefined) => (/\.([a-z0-9]+)$/i.exec(name ?? '')?.[1] ?? '').toLowerCase();
export const guessKind = (name: string | null | undefined): DocKind => (/cover|letter|motivation/i.test(name ?? '') ? 'cover' : 'resume');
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
const hidden = (links: DocLink[]) => links.filter((l, i) => { const bare = l.url.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, ''); return !`${l.text} ${l.line}`.toLowerCase().includes(bare.toLowerCase()) && links.findIndex((x) => x.url === l.url && x.line === l.line && x.text === l.text) === i; }).slice(0, 60).map((l) => ({ text: l.text.slice(0, 200), url: l.url.slice(0, 600), line: l.line.slice(0, 300) }));
/** The addresses behind words in a file, where it can be read here. */
async function linksOf(name: string, buf: ArrayBuffer): Promise<DocLink[]> {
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
/** Whether a text has no email address and no phone number in it. Years are not a phone number. Pure. */
export const noContact = (text: string) => !/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(text) && ![...text.replace(/\b(?:19|20)\d\d\s*[-–]\s*(?:19|20)\d\d\b/g, ' ').matchAll(/(?:\+|\(?\d)[\d ().-]{6,18}\d/g)].some((m) => m[0].replace(/\D/g, '').length >= 8);
export const NO_CONTACT = 'No email address or phone number was found in its text.';
/** The text of a file, or '' where it cannot be read here (.doc, pictures). PDFs: pdf-text.ts. */
export async function textOf(name: string, buf: ArrayBuffer): Promise<string> {
  const e = ext(name);
  if (e === 'txt' || e === 'md') return tidy(new TextDecoder().decode(buf));
  if (e === 'docx') return wordText(buf);
  return '';
}

export function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export function download(name: string, data: BlobPart, type = 'text/plain;charset=utf-8') {
  const a = h('a', { href: URL.createObjectURL(new Blob([data], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

type Docs = Record<string, Doc>;
export interface DocumentsOptions {
  tracker: Pick<Tracker, 'data' | 'forgetDoc' | 'setDocs'>;
  /** A Claude key: only Claude reads a scan here. */
  getKey?: () => string;
  addSpend?: (usd: number) => void;
  /** A document has new text: added, read, written or changed by hand. */
  onText?: (d: Doc) => void;
}
export type Documents = ReturnType<typeof createDocuments>;

export function createDocuments({ tracker, getKey = () => '', addSpend = () => {}, onText = () => {} }: DocumentsOptions) {
  let D: Docs = {}, loaded: Promise<void> | null = null, note = '', openId: string | null = null;
  const listeners = new Set<() => void>();
  const dialog = h('dialog', { class: 'settings docs-dlg', 'aria-label': 'Résumés and cover letters' });
  const button = h('button', { class: 'sg sm', type: 'button', title: 'Your résumés and cover letters, kept in this browser only', onclick: () => open() }, '📄 Résumés & letters');
  const load = () => (loaded ??= store.get('kv', 'documents').then((x) => { if (x && typeof x === 'object') D = x; }).catch(() => {}).then(() => { setTimeout(() => { store.pruneFiles().catch(() => {}); readStored().catch(() => {}); }, 1500); }));
  const changed = () => { if (dialog.open) render(); for (const fn of listeners) fn(); };
  const told = (id: string) => { if (D[id]?.text) onText(D[id]); };
  // The list is read and written in one go, so two tabs do not drop each other's documents, and a
  // file goes with its entry or not at all (#381). A write that fails changes nothing here either.
  async function write(fn: (all: Docs) => void, files?: Parameters<typeof store.update<'kv', 'documents'>>[3]) {
    let next = D;
    await store.update('kv', 'documents', (now) => { next = now && typeof now === 'object' ? now : { ...D }; fn(next); return next; }, files);
    D = next;
  }
  const list = (kind?: DocKind) => Object.values(D).filter((d) => !kind || d.kind === kind).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));

  /** What a file says. noText: why a PDF gave nothing; left out when the reader itself did not load, so it is tried again. */
  async function words(name: string, buf: ArrayBuffer): Promise<{ text: string; noText?: string | null; links?: DocLink[] }> {
    if (ext(name) !== 'pdf') { const text = await textOf(name, buf).catch(() => ''); return { text, ...(ext(name) === 'docx' ? { links: hidden(await linksOf(name, buf).catch(() => [])) } : {}) }; } // kept without its text if unreadable
    try { const r = await (await import('./pdf-text.ts')).pdfText(name, buf), text = tidy(r.text); return { text, noText: r.why, links: hidden(r.links) }; } catch (err) { console.warn('PDF reader:', err); return { text: '' }; }
  }
  /** Reads the PDFs added before Borderless could (#294), one at a time, once each. */
  let reading: Promise<void> | null = null;
  const readStored = () => (reading ??= (async () => {
    await load();
    for (const d of Object.values(D).filter((x) => ext(x.name) === 'pdf' && x.size > 0 && !x.text && !x.noText)) {
      const f = await store.get('kv', fileKey(d.id)).catch(() => null);
      if (!f?.data) continue;
      const { text, noText, links } = await words(d.name, fromBase64(f.data).buffer);
      // Not one you gave text to, or removed, in the meantime. When it was added stays as it was.
      if (text || noText) { await write((all) => { const x = all[d.id]; if (x && !x.text) Object.assign(x, text ? { text, textFrom: 'file' } : { noText }, links ? { links } : {}); }); changed(); told(d.id); }
    }
    // Word files added before their page header was read (#469): the ones without a way to reach you are read again, once.
    for (const d of Object.values(D).filter((x) => ext(x.name) === 'docx' && x.size > 0 && x.textFrom === 'file' && !x.headers && !x.forJob && !x.resume && !x.letter && noContact(x.text))) {
      const f = await store.get('kv', fileKey(d.id)).catch(() => null), text = f?.data ? await textOf(d.name, fromBase64(f.data).buffer).catch(() => '') : '', was = d.text;
      await write((all) => { const x = all[d.id]; if (x && x.text === was) Object.assign(x, { headers: true }, text ? { text } : {}); });
      if (text && text !== was) { changed(); told(d.id); }
    }
    // The addresses behind words, in the files added before they were looked for (#566), once each. The text stays as it is.
    for (const d of Object.values(D).filter((x) => x.kind === 'resume' && /^(?:docx|pdf)$/.test(ext(x.name)) && x.size > 0 && !x.links && !x.forJob && !x.resume)) {
      const f = await store.get('kv', fileKey(d.id)).catch(() => null);
      if (!f?.data) continue;
      const links = await linksOf(d.name, fromBase64(f.data).buffer).catch(() => null);
      if (links) await write((all) => { const x = all[d.id]; if (x) x.links = hidden(links); });
    }
  })().finally(() => { reading = null; }));
  /** Saves a file from the picker. Returns its record. */
  async function addFile(file: File, kind: DocKind = guessKind(file.name), extra: Partial<Doc> = {}): Promise<Doc> {
    await load();
    if (file.size > MAX_FILE) throw new Error(`${file.name} is ${kb(file.size)}; the most is ${kb(MAX_FILE)}.`);
    if (Object.keys(D).length >= MAX_DOCS) throw new Error(`You have ${MAX_DOCS} documents, the most kept here. Remove one first.`);
    const buf = await file.arrayBuffer();
    const data = toBase64(buf);
    // The same file again is the same document (#295).
    for (const d of Object.values(D)) if (d.kind === kind && !d.forJob && !extra.forJob && d.size === file.size && d.name === file.name.slice(0, 160) && (await store.get('kv', fileKey(d.id)).catch(() => null))?.data === data) return d;
    const { text, noText, links } = await words(file.name, buf);
    const id = newId(), at = new Date().toISOString(), type = file.type || 'application/octet-stream';
    await write((all) => { all[id] = { id, name: file.name.slice(0, 160), kind, type, size: file.size, text, textFrom: text ? 'file' : null, ...(noText ? { noText } : {}), ...(ext(file.name) === 'docx' ? { headers: true } : {}), ...(links && !extra.resume ? { links } : {}), addedAt: at, updatedAt: at, ...extra }; }, { put: [[fileKey(id), { type, data }]] });
    changed(); told(id);
    return sure(D[id], 'the document that was saved');
  }
  /** Saves text written here (a version made in the job workspace). With an id, over that one. */
  async function saveText({ id = null, name, kind = 'resume', text }: { id?: string | null; name: string; kind?: DocKind; text: string }): Promise<Doc> {
    await load();
    if (!id && Object.keys(D).length >= MAX_DOCS) throw new Error(`You have ${MAX_DOCS} documents, the most kept here. Remove one first.`);
    const at = new Date().toISOString(), key = id ?? newId();
    await write((all) => { all[key] = { id: key, type: 'text/plain', size: 0, addedAt: at, ...(all[key] as Partial<Doc>), name: String(name).slice(0, 160), kind, text: tidy(text), textFrom: 'you', updatedAt: at }; });
    changed(); told(key);
    return sure(D[key], 'the document that was saved');
  }
  /** A résumé or letter made here, changed by hand (#335): its parts, its text and the Word file, all three. */
  async function saveParts(id: string, { resume, letter }: Pick<Doc, 'resume' | 'letter'>): Promise<Doc> {
    await load();
    const was = D[id];
    if (!was) throw new Error('It is not here any more.');
    const f = await import('./resume-file.ts');
    // Set again to fit the pages you chose for it (#505). Letters no font here has leave it as it was set.
    const { pages } = was, size = resume && pages ? await import('./resume-pdf.ts').then((p) => p.fitPages(resume, pages)).catch(() => null) : null;
    const file = letter ? f.letterDocx(letter) : f.resumeDocx(sure(resume, 'the résumé'), size?.tight ?? D[id]?.tight), text = tidy(letter ? f.letterText(letter) : f.resumeText(sure(resume, 'the résumé')));
    await write((all) => { if (all[id]) Object.assign(all[id], letter ? { letter } : { resume }, size ?? { took: undefined }, { text, size: file.length, score: null, edited: true, updatedAt: new Date().toISOString() }); }, { put: [[fileKey(id), { type: f.DOCX, data: toBase64(file.buffer) }]] });
    changed(); told(id);
    return sure(D[id], 'the document that was saved');
  }
  async function patch(id: string, p: Partial<Doc>) { await write((all) => { if (all[id]) Object.assign(all[id], p, { updatedAt: new Date().toISOString() }); }); changed(); if ('text' in p || 'kind' in p) told(id); }
  /** Your own résumés that have their text, not ones made for a role: the main one first, then the newest. */
  const generals = () => list('resume').filter((d) => d.text && !d.forJob).sort((a, b) => Number(!!b.general) - Number(!!a.general) || String(b.addedAt).localeCompare(String(a.addedAt)));
  const setGeneral = (id: string) => write((all) => { for (const d of Object.values(all)) if (d.id === id) d.general = true; else delete d.general; });
  /** What Customize résumé works from: { use: [with text], unread: [PDFs without], left: [others without] }, less the ones you turned off. */
  function sources() {
    const own = list('resume').filter((d) => !d.forJob && !d.off && !d.text), pdf = (d: Doc) => ext(d.name) === 'pdf' && d.size > 0;
    return { use: generals().filter((d) => !d.off), unread: own.filter(pdf), left: own.filter((d) => !pdf(d)) };
  }
  const setUse = (id: string, on: boolean) => patch(id, { off: on ? undefined : true });
  async function remove(id: string) {
    await write((all) => { delete all[id]; }, { del: [fileKey(id)] });
    tracker.forgetDoc(id);
    changed();
  }
  /** The Word file of one made here, written from its parts, so that one made earlier has its links too (#505). */
  const wordOf = (d: Doc) => import('./resume-file.ts').then((f) => (d.letter ? f.letterDocx(d.letter) : f.resumeDocx(sure(d.resume, 'the résumé'), d.tight)));
  /** Downloads a document. A résumé made here can also be had as a PDF, written when you ask for it. */
  async function save(old: Doc, as = '') {
    const d = D[old.id] ?? old; // as it is now: it may have been changed by hand since the button was drawn
    if (as === 'pdf') {
      try { const { pdfOf } = await import('./resume-pdf.ts'); download(`${d.name.replace(/\.docx$/i, '')}.pdf`, await pdfOf(d) as BlobPart, 'application/pdf'); }
      catch (err) { toast((err as Error).message, { ms: 10_000 }); }
      return;
    }
    const word = d.resume || d.letter ? await wordOf(d).catch(() => null) : null;
    if (word) { download(d.name, word as BlobPart, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'); return; }
    const f = await store.get('kv', fileKey(d.id)).catch(() => null);
    if (f?.data) download(d.name, fromBase64(f.data), f.type);
    else download(/\.\w+$/.test(d.name) ? d.name : `${d.name}.txt`, d.text ?? '');
  }
  /** A document as the file that Download gives, for the extension that attaches it to a form (apply/packet.ts). */
  async function fileOf(id: string): Promise<{ name: string; type: string; data: string } | null> {
    const d = D[id];
    if (!d) return null;
    const word = d.resume || d.letter ? await wordOf(d).catch(() => null) : null;
    if (word) return { name: d.name, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: toBase64(word.buffer as ArrayBuffer) };
    const f = await store.get('kv', fileKey(d.id)).catch(() => null);
    if (f?.data) return { name: d.name, type: f.type, data: f.data };
    return d.text ? { name: /\.\w+$/.test(d.name) ? d.name : `${d.name}.txt`, type: 'text/plain', data: toBase64(new TextEncoder().encode(d.text).buffer as ArrayBuffer) } : null;
  }
  /** Has Claude read a PDF's text and keeps it. → what it cost */
  async function readText(d: Doc, claude: typeof import('./claude.ts'), opts?: { signal?: AbortSignal }, key = getKey()): Promise<number> {
    if (!key) throw new Error('Add your Claude key first: ☰ More → ✦ AI.');
    const f = await store.get('kv', fileKey(d.id));
    if (!f?.data) throw new Error(`The file of ${d.name} is not here any more.`);
    const r = await claude.readPdf(await claude.makeClient(key, 'anthropic'), f.data, opts);
    addSpend(r.usd);
    await patch(d.id, { text: tidy(r.text), textFrom: 'claude' });
    return r.usd;
  }
  async function readPdf(d: Doc) {
    const key = getKey(); // read once: it can go while Claude is reading (#315)
    const claude = await import('./claude.ts');
    note = `Claude is reading ${d.name}…`; render();
    try {
      const usd = await readText(d, claude, undefined, key);
      note = `Read by Claude ($${usd.toFixed(4)}). Check it against the file.`; render();
    } catch (err) { note = redact((await claude.describeError(err)).text, [key]); render(); }
  }

  /** Word and PDF for a résumé made here, else the one file there is. */
  const saveButtons = (d: Doc, cls = 'sg') => (d.resume || d.letter ? [['', 'Download Word'], ['pdf', 'Download PDF']] : [['', 'Download']])
    .map(([as, text]) => h('button', { class: cls, type: 'button', onclick: () => save(d, as) }, text));

  /** The page of one made here, to read and to change by hand. */
  function pageOf(d: Doc) {
    const el = h('div', null, h('p', { class: 'mut' }, 'Loading…'));
    import('./paper.ts').then(({ paperBox }) => el.replaceChildren(paperBox(d, { docs: { saveParts, get: (id) => D[id] ?? null } })), () => el.replaceChildren(h('p', { class: 'err' }, 'This part could not be loaded. Check your connection and try again.')));
    return el;
  }
  /** How the text may come across (#398), worked out when it is opened. */
  function discOf(d: Doc) {
    const el = h('div', null);
    import('./disc-ui.ts').then(({ discCard }) => el.replaceChildren(discCard(d.text)), () => {});
    return el;
  }
  function row(d: Doc) {
    const used = Object.values(tracker.data.jobs ?? {}).filter((r) => r.docs?.resume === d.id || r.docs?.cover === d.id).length;
    const isPdf = ext(d.name) === 'pdf';
    const text = h('textarea', { class: 'inp', rows: '10', 'aria-label': `Text of ${d.name}`, placeholder: isPdf ? 'Paste its text here' : 'Paste the text here' });
    text.value = d.text ?? '';
    return h('li', { class: 'doc' },
      h('div', { class: 'doch' }, h('strong', null, d.name),
        h('span', { class: 'mut' }, [d.size ? kb(d.size) : 'text', `added ${fmtDay(d.addedAt)}`, used ? `used in ${used} application${used === 1 ? '' : 's'}` : null, d.text ? null : d.noText ?? 'no text yet'].filter(Boolean).join(' · ')),
        d.kind === 'resume' && d.text && noContact(d.text) ? h('span', { class: 'mut hint' }, `${NO_CONTACT} Quick apply, Customize résumé and Cover letter take them from there: if the file has them, add them under “${d.resume ? 'Read or edit' : 'Text'}”.`) : null),
      h('div', { class: 'row' },
        h('select', { class: 'se sm', 'aria-label': `Kind of ${d.name}`, onchange: (e: Event & { target: HTMLSelectElement }) => patch(d.id, { kind: e.target.value as DocKind }) }, KINDS.map(([k, t]) => h('option', { value: k, selected: k === d.kind }, t))),
        saveButtons(d, 'sg sm'),
        h('button', { class: 'sg sm', type: 'button', 'aria-expanded': String(openId === d.id), onclick: () => { openId = openId === d.id ? null : d.id; render(); } }, d.resume || d.letter ? 'Read or edit' : d.text ? 'Text' : 'Add its text'),
        !d.text && isPdf && getKey() ? h('button', { class: 'sg sm', type: 'button', title: 'Sends the PDF to Anthropic with your own key and saves the text it reads (well under a cent for a résumé)', onclick: () => readPdf(d) }, '✦ Read with Claude') : null,
        h('button', { class: 'lk', type: 'button', 'aria-label': `Remove ${d.name}`, onclick: async () => { if (await confirmAction(`Remove ${d.name} from this browser?`, { detail: [used ? 'The applications that used it stay, without it, and its lines leave What works.' : '', d.kind === 'resume' ? 'Readings of it under Career stay until you delete them there.' : ''].filter(Boolean).join(' '), yes: 'Remove', danger: true })) remove(d.id); } }, 'Remove')),
      openId === d.id && (d.resume || d.letter) ? pageOf(d) : openId === d.id ? h('div', null, text, h('div', { class: 'row' }, h('button', { class: 'sg sm on', type: 'button', onclick: () => { note = 'Text saved.'; openId = null; patch(d.id, { text: tidy(text.value), textFrom: 'you' }); } }, 'Save text'),
        h('span', { class: 'mut hint' }, 'Used to compare with postings. The file itself does not change.'))) : null,
      openId === d.id && d.kind === 'resume' && d.text ? discOf(d) : null);
  }

  function render() {
    const pick = h('input', { type: 'file', multiple: true, accept: ACCEPT, class: 'vh', id: 'doc-file', onchange: async (e: Event & { target: HTMLInputElement }) => {
      const files = [...e.target.files ?? []], bad: string[] = [];
      let n = 0;
      for (const f of files) { try { await addFile(f); n++; } catch (err) { bad.push((err as Error).message); } }
      note = [n ? `Added ${n} file${n === 1 ? '' : 's'}.` : '', ...bad].filter(Boolean).join(' ');
      render();
    } });
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '📄 Résumés and cover letters'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('div', { class: 'sform' }, note ? h('p', { class: 'snote', role: 'status' }, note) : null,
        h('section', null, h('p', { class: 'mut hint' }, 'Kept in this browser only, never on the Borderless server. They are part of a backup file (⇅ Your data), so keep that file private.'),
          h('div', { class: 'row' }, pick, h('label', { class: 'sg on', for: 'doc-file' }, 'Add files'), h('span', { class: 'mut hint' }, 'PDF, Word or text, up to 4 MB each. Their text is read here, in your browser, without AI.'))),
        KINDS.map(([k, t]) => h('section', null, h('h3', { class: 'h' }, `${t}s · ${list(k).length}`), list(k).length ? h('ul', { class: 'docs' }, list(k).map(row)) : h('p', { class: 'mut' }, `No ${t.toLowerCase()} yet.`)))));
  }
  async function open() { note = ''; await load(); render(); if (!dialog.open) dialog.showModal(); }

  /** An application's résumé and letter (#295): upload the file you sent and it is this application's. No list to look through. */
  function pickers(r: Pick<JobRecord, 'key' | 'title' | 'docs'>) {
    const what = r.title ?? 'this role';
    return h('div', { class: 'docpick' }, KINDS.map(([k, t]) => {
      const linked = r.docs?.[k], d = linked ? D[linked] : undefined, name = t.toLowerCase();
      const file = h('input', { type: 'file', class: 'vh', accept: ACCEPT, 'aria-label': `${d ? 'Replace the' : 'Upload the'} ${name} for ${what}`, onchange: async () => {
        const f = file.files?.[0];
        if (!f) return;
        try { tracker.setDocs(r.key, { [k]: (await addFile(f, k)).id }); } catch (err) { toast((err as Error).message, { ms: 8000 }); }
      } });
      const up = (text: string, cls: string) => h('label', { class: cls }, file, text);
      return h('span', { class: 'docp', 'data-kind': k }, d ? [h('button', { class: 'lk docn', type: 'button', title: `Download ${d.name}`, onclick: () => save(d) }, `📄 ${d.name}`), up('Replace', 'lk'),
        h('button', { class: 'lk', type: 'button', 'aria-label': `Take the ${name} off ${what}`, title: 'Not this file. It stays in Résumés & letters.', onclick: () => tracker.setDocs(r.key, { [k]: '' }) }, '×')] : up(`↑ Upload ${name}`, 'sg sm'));
    }));
  }
  return { dialog, button, open, load, list, get: (id: string): Doc | null => D[id] ?? null, addFile, fileOf, saveText, saveParts, setScore: (id: string, score: number | null) => patch(id, { score }), save, saveButtons, generals, setGeneral, sources, setUse, readText, canRead: () => !!getKey(), readStored, remove, pickers, onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); } };
}
