import { detectFileType, DEFAULT_LIMITS } from './detect.ts';
import { ingestDocx } from './docx.ts';
import { ingestRtf } from './rtf.ts';
import { ingestText } from './text.ts';
import { ingestPdf } from './pdf.ts';
import { finalizeDocument, makeDoc } from './common.ts';
import { sha256Hex } from '../util/hash.ts';
import type { Doc, DocMeta, Limits, PdfJs } from '../types.ts';

const UNSUPPORTED: Record<string, string> = {
  doc: 'Legacy Word .doc (binary) files are not supported. Save as .docx or PDF and rescan.',
  odt: 'OpenDocument (.odt) is not supported yet. Export to .docx or PDF.',
  image: 'This is an image file. On-device OCR is intentionally not included (the scanner uses no machine-learning models). Many ATS parsers also cannot read image-only resumes; upload a text-based PDF or DOCX.',
  xlsx: 'This is a spreadsheet, not a resume document.', pptx: 'This is a presentation, not a resume document.',
  zip: 'This is a ZIP archive without a Word document inside.', binary: 'Unrecognized binary file.',
};

// Ingest a file (bytes) or pasted text into the normalized Document model.
export async function ingest(input: Uint8Array | ArrayBuffer | string | undefined, { fileName = null, pasted = false, limits: asked = DEFAULT_LIMITS, pdfjs = null }: { fileName?: string | null; pasted?: boolean; limits?: Partial<Limits>; pdfjs?: PdfJs | null } = {}): Promise<Doc> {
  const limits: Limits = { ...DEFAULT_LIMITS, ...asked };
  if (pasted || typeof input === 'string') {
    const text = typeof input === 'string' ? input : new TextDecoder().decode(input);
    const doc = ingestText(text, { fileName: null, byteLength: text.length, hash: await sha256Hex(text), detected: { type: 'paste', evidence: 'pasted text' } }, { format: 'paste' });
    return finish(doc, limits);
  }
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input!);
  const detected = detectFileType(bytes, fileName || '');
  const meta: DocMeta = { fileName, byteLength: bytes.length, hash: await sha256Hex(bytes), detected };
  const blocked = (code: string, message: string) => { const d = makeDoc(detected.type, meta); d.status = 'blocked'; d.blockedReason = { code, message }; return finishBlocked(d); };
  if (detected.type === 'empty') return blocked('empty_file', 'The file is empty (0 bytes).');
  if (bytes.length > limits.maxBytes) return blocked('oversized', `The file is ${(bytes.length / 1048576).toFixed(2)} MB, above this scanner's ${(limits.maxBytes / 1048576).toFixed(0)} MB processing limit. (This is a local safety limit, not an employer limit.)`);
  if (detected.type === 'encrypted-office') return blocked('encrypted', 'The Office document is password-protected (encrypted). Remove the password and rescan; most ATS cannot read encrypted files.');
  if (detected.type === 'corrupt-zip') return blocked('corrupt', 'The file looks like a DOCX/ZIP but its structure is damaged: ' + detected.evidence);
  if (UNSUPPORTED[detected.type]) return blocked('unsupported_type', UNSUPPORTED[detected.type]);
  let doc: Doc;
  try {
    if (detected.type === 'docx') doc = await ingestDocx(bytes, meta, limits);
    else if (detected.type === 'rtf') doc = ingestRtf(bytes, meta, limits);
    else if (detected.type === 'pdf') doc = await ingestPdf(bytes, meta, limits, pdfjs);
    else if (detected.type === 'html') doc = ingestText(bytes, meta, { format: 'html' });
    else doc = ingestText(bytes, meta, { format: 'txt' });
  } catch (err) {
    const e = err as Error & { code?: string };
    const code = e.code === 'encrypted' ? 'encrypted' : e.code === 'limits' ? 'limits' : e.code === 'unsupported' ? 'unsupported_type' : 'corrupt';
    return blocked(code, e.message || String(e));
  }
  doc.detected = detected;
  return finish(doc, limits);
}

function finishBlocked(d: Doc) { d.extraction = { method: null, charCount: 0, wordCount: 0, lineCount: 0 }; return d; }

function finish(doc: Doc, limits: Limits) {
  finalizeDocument(doc, limits);
  const ex = doc.extraction;
  if (ex.charCount === 0) {
    doc.status = 'blocked';
    const imageOnly = doc.format === 'pdf' && (ex.imageOnlyPages?.length || 0) > 0;
    doc.blockedReason = imageOnly
      ? { code: 'image_only', message: 'No text layer was found: the PDF appears to be scanned or image-only. On-device OCR is intentionally not included (the scanner uses no machine-learning models). Most ATS parsers cannot read such files either; export a text-based PDF or DOCX from the original document.' }
      : { code: 'no_text', message: 'No readable text could be extracted from the document.' };
  } else if (ex.letterCount! < 40 && doc.format !== 'paste') {
    doc.status = 'partial'; doc.warnings.push({ code: 'very_little_text', message: 'Very little text was extracted; the document may be mostly images.' });
  } else if ((ex.imageOnlyPages?.length || 0) > 0 || ex.garbledRatio! > 0.35 || ex.replacementChars! + ex.privateUseChars! + ex.cidGlyphs! > 20) {
    doc.status = 'partial';
  }
  return doc;
}
