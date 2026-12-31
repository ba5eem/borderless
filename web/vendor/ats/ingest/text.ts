import { makeDoc, newLine } from './common.ts';
import { decodeText } from './detect.ts';
import type { DocMeta } from '../types.ts';

export function ingestText(textOrBytes: string | Uint8Array, meta: DocMeta, { format = 'txt' }: { format?: string } = {}) {
  const doc = makeDoc(format, meta);
  let text: string, encoding: string;
  if (typeof textOrBytes === 'string') { text = textOrBytes; encoding = 'unicode string'; }
  else ({ text, encoding } = decodeText(textOrBytes));
  if (format === 'html') { text = htmlToText(text); doc.extraction.method = 'HTML to text (tags stripped, scripts/styles removed, nothing executed)'; }
  else doc.extraction.method = format === 'paste' ? 'pasted text' : 'plain-text decode';
  doc.extraction.encoding = encoding;
  doc.lines = text.split(/\r\n|\r|\n/).map((t) => newLine('', t.replace(/\t/g, '    ')));
  return doc;
}

// Safe HTML->text: no DOM, no script execution, no resource loading.
export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|noscript|template|iframe|object|svg)[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/header|\/ul|\/ol)\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => { const n = +d; return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '; })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => { const n = parseInt(h, 16); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '; })
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}
