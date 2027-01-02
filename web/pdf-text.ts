// The text of a PDF, read here in the browser with no AI (#294): pdf.js (Mozilla, Apache-2.0) opens
// the file and the ATS scanner's reader (vendor/ats) puts the words back in reading order, columns
// included. Loaded only when there is a PDF to read; the file goes nowhere.
import * as pdfjs from './vendor/pdfjs/pdf.js';
import { ingest } from './vendor/ats/ingest/index.ts';
import type { PdfJs } from './vendor/ats/types.ts';
import type { DocLink } from './types.ts';

if (typeof document !== 'undefined') pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.js', import.meta.url).href;

const WEB = /^https?:\/\//i;
/**
 * The words under each link of a PDF, in the order the scanner's reader lists the links (#566). A PDF says only where on the page a link
 * is. A word is under it when most of the word is; where in its run of text a word stands is estimated from the letters before it.
 */
async function linkWords(buf: ArrayBuffer, engine: PdfJs): Promise<{ url: string; text: string }[]> {
  const pdf = await engine.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise, out: { url: string; text: string }[] = [];
  try { for (let p = 1; p <= Math.min(pdf.numPages, 100); p++) {
    const page = await pdf.getPage(p), marks = (await page.getAnnotations()).filter((a) => a.subtype === 'Link' && a.url);
    if (!marks.length) continue;
    const spots = (await page.getTextContent({ includeMarkedContent: false })).items.flatMap((it) => {
      const [a = 0, b = 0, , d = 0, x = 0, y = 0] = it.transform, size = Math.abs(d) || Math.abs(a), each = (it.width || 0) / (it.str?.length || 1);
      return Math.abs(b) > 0.01 ? [] : [...(it.str ?? '').matchAll(/\S+/g)].map((m) => ({ text: m[0], from: x + m.index * each, to: x + (m.index + m[0].length) * each, y: y + size * 0.3 }));
    });
    for (const { url, rect: [x0, y0, x1, y1] } of marks) {
      const under = spots.filter((s) => s.y > Math.min(y0, y1) && s.y < Math.max(y0, y1) && Math.min(s.to, Math.max(x0, x1)) - Math.max(s.from, Math.min(x0, x1)) > (s.to - s.from) / 2);
      out.push({ url: url ?? '', text: under.map((s) => s.text).join(' ') });
    }
  } } finally { await pdf.destroy(); }
  return out;
}

/** → { text, why, links }: why says in words what is wrong when there is no text (a scan, a password); links: the web addresses that can be pressed in it, each with its words, '' where they are not found, and its line (#566). */
export async function pdfText(name: string, buf: ArrayBuffer, engine: unknown = pdfjs): Promise<{ text: string; why: string | null; links: DocLink[] }> {
  const doc = await ingest(new Uint8Array(buf), { fileName: name, pdfjs: engine as PdfJs });
  const on = doc.links.some((l) => WEB.test(l.url)) ? await linkWords(buf, engine as PdfJs).catch(() => []) : [];
  const links = doc.links.flatMap((l, i): DocLink[] => { const w = on[i]; return WEB.test(l.url) ? [{ text: w?.url === l.url ? w.text : '', url: l.url, line: (l.text ?? '').trim() }] : []; });
  if (doc.status !== 'blocked') return { text: doc.text, why: null, links };
  const why = { image_only: 'It is a picture of a page (a scan), so there are no words in it to read.', encrypted: 'It is locked with a password.', no_text: 'There are no words in it to read.' }[doc.blockedReason?.code as 'no_text'] as string | undefined;
  return { text: '', links, why: why ?? 'The file could not be opened as a PDF.' };
}
