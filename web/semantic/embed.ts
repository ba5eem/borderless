// Turns text into a short list of numbers so that texts about the same thing come out close
// (#299). The model is potion-base-4M (MIT, model/README.md): one fixed vector for each of 29,528
// word pieces, added up. That is less clever than a transformer, and it needs no WebAssembly, no
// other site, and well under a second for every open role. No DOM and no network: the worker, the
// tests and the benchmark all use this file.

export type Vector = Float32Array<ArrayBuffer>;
/** model/words.json: the length of each vector, and the word pieces in the order of the rows. */
export interface WordList { dim: number; words: string[] }
export type Embedder = ReturnType<typeof createEmbedder>;
/** words: model/words.json, bytes: model/vectors.bin (a scale for each row, then the rows as int8). */
export function createEmbedder({ dim, words }: WordList, bytes: ArrayBuffer) {
  const n = words.length, scale = new Float32Array(bytes, 0, n), rows = new Int8Array(bytes, n * 4, n * dim);
  const id = new Map(words.map((w, i): [string, number] => [w, i])), UNK = id.get('[UNK]');
  const seen = new Map<string, number[]>(); // word → its pieces; job titles use the same few thousand words
  /** One word cut into the longest pieces the model knows (WordPiece); [] when it cannot be. */
  function pieces(word: string): number[] {
    let out = seen.get(word);
    if (out) return out;
    out = [];
    if (word.length <= 100) {
      for (let at = 0; at < word.length;) {
        let end = word.length, hit: number | undefined;
        while (end > at && (hit = id.get((at ? '##' : '') + word.slice(at, end))) === undefined) end--;
        if (hit === undefined) { out = []; break; }
        out.push(hit);
        at = end;
      }
    }
    if (seen.size < 50_000) seen.set(word, out);
    return out;
  }
  const tokens = (text: string) => split(text).flatMap(pieces).filter((t) => t !== UNK);
  /**
   * → Float32Array of length 1, or null when the text has no word it knows. `damp`: a piece said n times counts 1 + ln n
   * times, for long texts (#588): nobody gets a posting found by saying a word two hundred times (#591).
   */
  function embed(text: string, damp = false): Vector | null {
    const v = new Float32Array(dim), ts = tokens(text);
    if (!ts.length) return null;
    const add = (t: number, times: number) => { const s = scale[t]! * times, o = t * dim; for (let i = 0; i < dim; i++) v[i]! += rows[o + i]! * s; };
    if (damp) { const n = new Map<number, number>(); for (const t of ts) n.set(t, (n.get(t) ?? 0) + 1); for (const [t, k] of n) add(t, 1 + Math.log(k)); } else for (const t of ts) add(t, 1);
    return unit(v);
  }
  return { dim, tokens, embed };
}

/** Lower case, no accents, punctuation on its own: what the model was trained on. */
export function split(text: unknown): string[] {
  return String(text ?? '').replace(/[\u0000\ufffd]|(?![\t\n\r])\p{Cc}|\p{Cf}/gu, '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
    .replace(/[\p{P}$+<=>^`|~]|\p{Script=Han}/gu, ' $& ').split(/\s+/).filter(Boolean);
}
function unit(v: Vector): Vector {
  let s = 0;
  for (const x of v) s += x * x;
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) v[i]! /= s;
  return v;
}
/** How close two of them are: 1 the same, about 0 unrelated. Both are as long as the model says. */
export function near(a: Vector, b: Vector): number { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s; }
