// What a posting's text is about, as numbers (#588). The scanner works them out once for each version of a posting
// (scanner/src/meaning.ts), the server sends those of all open roles in one file, the same for everyone, and the
// browser compares them with what a person types. So the words typed never have to leave the browser.
// Shared by the scanner, the worker, the tests and the evals. No DOM and no network.

import { plain, withoutOrders } from '../untrusted.ts';
import type { Embedder, Vector } from '../semantic/embed.ts';

/** Goes up when workText, the model or how a text becomes numbers changes: the scanner then reads every open posting again. */
export const MEANING_VERSION = 1;
/** What is read of a very long text. */
const MAX_TEXT = 20_000;

// Most of a posting is the same at every employer: benefits, law, the company's story. Lines about the work tell roles apart.
const WORK = /\b(?:you(?:['’]ll| will)?|responsib\w+|experience|requirements?|qualifications?|skills?|build|design|develop|manage|lead|own|write|support|sell|analy[sz]e|knowledge|proficien\w+|familiar\w*)\b/i;
const NOISE = /\b(?:equal opportunity|regardless of|race|religion|gender|disabilit\w*|accommodat\w*|benefits?|401|insurance|pto|vacation|parental|stipend|salary|compensation|equity|privacy|applicants?|perks|dental|vision|holidays|background check|e-?verify|our mission|we are a|founded)\b/i;

/** The lines of a posting that say what the work is and what it takes, without what is written for an AI (#591). */
export function workText(description: string | null | undefined): string {
  const lines = withoutOrders(plain(description).slice(0, MAX_TEXT)).split(/(?<=[.!?])\s+|\n+/).filter(Boolean), work = lines.filter((l) => WORK.test(l) && !NOISE.test(l));
  return (work.length >= 3 ? work : lines.filter((l) => !NOISE.test(l))).join('\n');
}
/** One whole number from -127 to 127 for each dimension, or null when there is nothing to read. */
export function meaningOf(m: Pick<Embedder, 'embed'>, description: string | null | undefined): Int8Array<ArrayBuffer> | null {
  const v = m.embed(workText(description), true);
  if (!v) return null;
  let top = 0;
  for (const x of v) top = Math.max(top, Math.abs(x));
  return Int8Array.from(v, (x) => Math.round((x / (top || 1)) * 127));
}

// ---------- the file (/api/meaning) ----------
// Little-endian: "BLM" and the version, how many roles, numbers for each role; then the ids (4 bytes each), then two numbers to a byte.
// What all postings share is taken off first, which finds the right kind of role more often, and then 16 steps say
// almost as much as 255 do at half the size (docs/AI-SEARCH.md has the measurements).
const MAGIC = 0x4d4c42 + MEANING_VERSION * 0x1000000, HEAD = 12, STEP = 7;
export interface MeaningRow { id: number; v: Int8Array }
/** What the browser holds: a row of whole numbers for each id, and the length of each row. */
export interface Meanings { dim: number; ids: Uint32Array; rows: Int8Array; size: Float32Array }

/** A number of a list of numbers that has it. */
export const at = (list: ArrayLike<number>, i: number): number => list[i] ?? 0;

export function packMeanings(list: MeaningRow[], dim: number): Uint8Array<ArrayBuffer> {
  const good = list.filter((r) => r.v.length === dim), n = good.length, half = Math.ceil(dim / 2);
  const out = new Uint8Array(HEAD + n * 4 + n * half), view = new DataView(out.buffer), mean = new Float64Array(dim);
  view.setUint32(0, MAGIC, true); view.setUint32(4, n, true); view.setUint32(8, dim, true);
  const unit = good.map(({ v }) => { const len = Math.hypot(...v) || 1, u = Float64Array.from(v, (x) => x / len); u.forEach((x, i) => { mean[i] = at(mean, i) + x / n; }); return u; });
  good.forEach(({ id }, r) => {
    view.setUint32(HEAD + r * 4, id, true);
    // One role alone has nothing in common with others.
    const u = (unit[r] as Float64Array).map((x, i) => (n > 1 ? x - at(mean, i) : x));
    let top = 0;
    for (const x of u) top = Math.max(top, Math.abs(x));
    for (let i = 0; i < dim; i++) { const o = HEAD + n * 4 + r * half + (i >> 1); out[o] = at(out, o) | (Math.round((at(u, i) / (top || 1)) * STEP) + STEP + 1) << (i % 2 ? 4 : 0); }
  });
  return out;
}
/** Reads the file. Throws on anything that is not one, or was cut short. */
export function unpackMeanings(buf: ArrayBuffer): Meanings {
  const view = new DataView(buf);
  if (buf.byteLength < HEAD || view.getUint32(0, true) !== MAGIC) throw new Error('The list of meanings is of another version. Load the page again.');
  const n = view.getUint32(4, true), dim = view.getUint32(8, true), half = Math.ceil(dim / 2);
  if (!dim || dim > 1024 || buf.byteLength !== HEAD + n * 4 + n * half) throw new Error('The list of meanings is not complete.');
  const bytes = new Uint8Array(buf, HEAD + n * 4), ids = new Uint32Array(n), rows = new Int8Array(n * dim), size = new Float32Array(n);
  for (let r = 0; r < n; r++) {
    ids[r] = view.getUint32(HEAD + r * 4, true);
    let s = 0;
    for (let i = 0; i < dim; i++) { const b = at(bytes, r * half + (i >> 1)), x = ((i % 2 ? b >> 4 : b) & 15) - STEP - 1; rows[r * dim + i] = x; s += x * x; }
    size[r] = Math.sqrt(s);
  }
  return { dim, ids, rows, size };
}
/** How close row r is to a vector of length 1: 1 the same, about 0 unrelated. */
export function nearRow(m: Meanings, r: number, v: Vector): number {
  // Not through at(): a function that gets five kinds of lists made this loop, and so each search, three times slower.
  const { rows, dim } = m;
  let s = 0;
  for (let i = 0, o = r * dim; i < dim; i++) s += (rows[o + i] ?? 0) * (v[i] ?? 0);
  const size = at(m.size, r);
  return size ? s / size : 0;
}
