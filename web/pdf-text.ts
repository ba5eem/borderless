// The text of a PDF, read here in the browser with no AI (#294): pdf.js (Mozilla, Apache-2.0) opens
// the file and the ATS scanner's reader (vendor/ats) puts the words back in reading order, columns
// included. Loaded only when there is a PDF to read; the file goes nowhere.
import * as pdfjs from './vendor/pdfjs/pdf.js';
import { ingest } from './vendor/ats/ingest/index.ts';
import type { PdfJs } from './vendor/ats/types.ts';

if (typeof document !== 'undefined') pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.js', import.meta.url).href;

/** → { text, why }: why says in words what is wrong when there is no text (a scan, a password). */
export async function pdfText(name: string, buf: ArrayBuffer, engine: unknown = pdfjs): Promise<{ text: string; why: string | null }> {
  const doc = await ingest(new Uint8Array(buf), { fileName: name, pdfjs: engine as PdfJs });
  if (doc.status !== 'blocked') return { text: doc.text, why: null };
  const why = { image_only: 'It is a picture of a page (a scan), so there are no words in it to read.', encrypted: 'It is locked with a password.', no_text: 'There are no words in it to read.' }[doc.blockedReason?.code as 'no_text'] as string | undefined;
  return { text: '', why: why ?? 'The file could not be opened as a PDF.' };
}
