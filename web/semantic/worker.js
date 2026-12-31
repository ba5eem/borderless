// Ranks roles away from the page, so that it stays quick to use (#299). It loads its own model from
// this site and sends nothing anywhere.
import { createEmbedder, near } from './embed.js';
import { piecesOf, termsOf, personVector, rank, closestPiece } from './hybrid.js';

const EXPLAINED = 600; // roles that get a "why"; nobody pages past them
let model = null;
const byTitle = new Map(); // title → vector: many roles share one, and the list is asked for again and again
const file = async (f) => { const r = await fetch(new URL(`./model/${f}`, import.meta.url)); if (!r.ok) throw new Error('The model did not load.'); return r; };
const load = () => (model ??= Promise.all([file('words.json').then((r) => r.json()), file('vectors.bin').then((r) => r.arrayBuffer())]).then(([w, b]) => createEmbedder(w, b)).catch((err) => { model = null; throw err; }));

export function answer(m, { person, q, roles }) {
  const vec = (t) => { let v = byTitle.get(t); if (v === undefined) byTitle.set(t, v = m.embed(t)); return v; };
  const list = roles.map(([id, title]) => ({ id, title, v: vec(title) }));
  if (q !== undefined) {
    const v = m.embed(q);
    return v ? list.filter((r) => r.v).map((r) => [r.id, near(v, r.v)]).sort((a, b) => b[1] - a[1]).slice(0, 60) : [];
  }
  const pieces = piecesOf(person.profile, person.resume), at = new Map(list.map((r) => [r.id, r]));
  const v = personVector(pieces, m.embed, m.dim);
  if (!v) return [];
  return rank(list, { pieces, v, terms: termsOf(person.profile, person.resume) }).map((r, i) => {
    if (i >= EXPLAINED) return [r.id];
    const c = closestPiece(at.get(r.id), pieces);
    return [r.id, r.words, c && { what: c.what, text: c.text.slice(0, 160), near: Math.round(c.near * 100) }];
  });
}

if (typeof self !== 'undefined' && typeof document === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = async ({ data }) => {
    try { self.postMessage({ id: data.id, out: answer(await load(), data) }); } catch (err) { self.postMessage({ id: data.id, error: err?.message || String(err) }); }
  };
}
