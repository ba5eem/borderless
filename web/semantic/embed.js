// Turns text into a short list of numbers so that texts about the same thing come out close
// (#299). The model is potion-base-4M (MIT, model/README.md): one fixed vector for each of 29,528
// word pieces, added up. That is less clever than a transformer, and it needs no WebAssembly, no
// other site, and well under a second for every open role. No DOM and no network: the worker, the
// tests and the benchmark all use this file.

/** words: model/words.json, bytes: model/vectors.bin (a scale for each row, then the rows as int8). */
export function createEmbedder({ dim, words }, bytes) {
  const n = words.length, scale = new Float32Array(bytes, 0, n), rows = new Int8Array(bytes, n * 4, n * dim);
  const id = new Map(words.map((w, i) => [w, i])), UNK = id.get('[UNK]');
  const seen = new Map(); // word → its pieces; job titles use the same few thousand words
  /** One word cut into the longest pieces the model knows (WordPiece); [] when it cannot be. */
  function pieces(word) {
    let out = seen.get(word);
    if (out) return out;
    out = [];
    if (word.length <= 100) {
      for (let at = 0; at < word.length;) {
        let end = word.length, hit;
        while (end > at && (hit = id.get((at ? '##' : '') + word.slice(at, end))) === undefined) end--;
        if (hit === undefined) { out = []; break; }
        out.push(hit);
        at = end;
      }
    }
    if (seen.size < 50_000) seen.set(word, out);
    return out;
  }
  const tokens = (text) => split(text).flatMap(pieces).filter((t) => t !== UNK);
  /** → Float32Array of length 1, or null when the text has no word it knows. */
  function embed(text) {
    const v = new Float32Array(dim), ts = tokens(text);
    if (!ts.length) return null;
    for (const t of ts) { const s = scale[t], o = t * dim; for (let i = 0; i < dim; i++) v[i] += rows[o + i] * s; }
    return unit(v);
  }
  return { dim, tokens, embed };
}

/** Lower case, no accents, punctuation on its own: what the model was trained on. */
export function split(text) {
  return String(text ?? '').replace(/[\u0000\ufffd]|(?![\t\n\r])\p{Cc}|\p{Cf}/gu, '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
    .replace(/[\p{P}$+<=>^`|~]|\p{Script=Han}/gu, ' $& ').split(/\s+/).filter(Boolean);
}
function unit(v) {
  let s = 0;
  for (const x of v) s += x * x;
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= s;
  return v;
}
/** How close two of them are: 1 the same, about 0 unrelated. */
export function near(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
