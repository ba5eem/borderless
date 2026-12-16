import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIX = (n) => path.join(ROOT, 'test/fixtures/files', n);
export const readFix = (n) => new Uint8Array(fs.readFileSync(FIX(n)));
let data;
export function loadData() {
  if (!data) data = { onet: JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/onet.json'))), linguist: JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/linguist.json'))) };
  return data;
}
export { pdfjs };
let spellCache = null;
export async function loadSpell() {
  if (spellCache) return spellCache;
  const { default: nspell } = await import('../app/vendor/nspell.mjs');
  spellCache = nspell({ aff: fs.readFileSync(path.join(ROOT, 'app/vendor/en.aff'), 'utf8'), dic: fs.readFileSync(path.join(ROOT, 'app/vendor/en.dic'), 'utf8') });
  return spellCache;
}
