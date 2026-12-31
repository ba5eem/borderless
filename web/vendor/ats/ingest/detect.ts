import { readZipDirectory } from '../util/zip.ts';
import type { Detected, Limits } from '../types.ts';

export const DEFAULT_LIMITS: Limits = { maxBytes: 10 * 1024 * 1024, maxPages: 30, maxChars: 400_000, maxLines: 20_000 };

const startsWith = (b: Uint8Array, sig: number[], off = 0) => sig.every((v, i) => b[off + i] === v);

// Detect the real type from content; the extension is only a hint.
export function detectFileType(bytes: Uint8Array, fileName = ''): Detected {
  const ext = (fileName.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || null;
  const r = (type: string, evidence: string, extra: Partial<Detected> = {}): Detected => ({ type, ext, evidence, extensionMismatch: !!ext && !extMatches(type, ext), ...extra });
  if (!bytes || bytes.length === 0) return r('empty', 'zero bytes');
  const head = bytes.subarray(0, Math.min(bytes.length, 1024));
  const headStr = String.fromCharCode(...head);
  const pdfAt = headStr.indexOf('%PDF-');
  if (pdfAt >= 0) return r('pdf', `%PDF- signature at byte ${pdfAt}`, { pdfVersion: headStr.slice(pdfAt + 5, pdfAt + 8) });
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) || startsWith(bytes, [0x50, 0x4b, 0x05, 0x06])) {
    try {
      const dir = readZipDirectory(bytes);
      if (dir.has('word/document.xml')) return r('docx', 'ZIP container with word/document.xml', { macroEnabled: dir.has('word/vbaProject.bin') });
      if (dir.has('content.xml') && dir.has('mimetype')) return r('odt', 'OpenDocument container');
      if (dir.has('xl/workbook.xml')) return r('xlsx', 'Excel workbook container');
      if (dir.has('ppt/presentation.xml')) return r('pptx', 'PowerPoint container');
      return r('zip', 'ZIP container without a Word document part');
    } catch (e) { return r('corrupt-zip', 'ZIP signature but unreadable directory: ' + (e as Error).message); }
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    const s = new TextDecoder('utf-16le').decode(bytes.subarray(0, Math.min(bytes.length, 200_000)));
    if (s.includes('EncryptedPackage') || s.includes('EncryptionInfo')) return r('encrypted-office', 'OLE container with EncryptedPackage stream (password-protected Office file)');
    return r('doc', 'OLE compound file (legacy .doc or other Office binary)');
  }
  if (/^\s*\{\\rtf/.test(headStr)) return r('rtf', '{\\rtf signature');
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return r('image', 'PNG signature', { imageType: 'png' });
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return r('image', 'JPEG signature', { imageType: 'jpeg' });
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return r('image', 'GIF signature', { imageType: 'gif' });
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return r('image', 'TIFF signature', { imageType: 'tiff' });
  if (headStr.slice(8, 12) === 'WEBP') return r('image', 'WebP signature', { imageType: 'webp' });
  if (/ftyp(heic|heix|mif1)/.test(headStr.slice(4, 16))) return r('image', 'HEIC signature', { imageType: 'heic' });
  // Text-like
  let nul = 0, ctrl = 0;
  for (const b of head) { if (b === 0) nul++; else if (b < 9 || (b > 13 && b < 32)) ctrl++; }
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (!utf16 && (nul > 0 || ctrl / head.length > 0.05)) return r('binary', 'binary content (NUL/control bytes)');
  if (/^\s*(<!doctype html|<html|<head|<body)/i.test(headStr)) return r('html', 'HTML markup');
  return r('txt', utf16 ? 'UTF-16 BOM' : 'plain text');
}

function extMatches(type: string, ext: string) {
  const map: Record<string, string[]> = { pdf: ['pdf'], docx: ['docx', 'docm', 'dotx'], rtf: ['rtf'], txt: ['txt', 'text', 'md', 'markdown', 'csv'], html: ['html', 'htm'], doc: ['doc'], odt: ['odt'], image: ['png', 'jpg', 'jpeg', 'gif', 'tif', 'tiff', 'webp', 'heic'], 'encrypted-office': ['docx', 'doc', 'docm'] };
  return (map[type] || [type]).includes(ext);
}

// Decode text with BOM detection, strict UTF-8, then Windows-1252 fallback.
export function decodeText(bytes: Uint8Array) {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8 (BOM)' };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }; }
  catch { return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'windows-1252 (fallback: not valid UTF-8)' }; }
}

// Mojibake: UTF-8 bytes decoded as Windows-1252/Latin-1.
export const MOJIBAKE_RE = /(?:Ã[\u0080-¿¡-¿]|â€[™œ\u009d\u0098\u0099“”˜¢¦]|â€|Â[ -¿ ]|ï»¿|Ã©|Ã¨|Ã¼|Ã¶|Ã¤|Ã±)/g;
