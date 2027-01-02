// Finds roles for a sentence (#588), in two steps. First two lists: by words (BM25 over titles, skills and employers) and
// by meaning (the model of #299 on the title, and on the whole posting). Then the best of both are put in order again by
// everything known about them. Four ways are kept side by side, so that the evals can compare them (#590). The same
// question always gives the same answer. No DOM and no network: the worker, the tests and the evals run this same code.

import { fuse } from '../semantic/hybrid.ts';
import { near, split } from '../semantic/embed.ts';
import { at, nearRow } from './meaning.ts';
import { stem } from './conditions.ts';
import { itemAt } from '../sure.ts';
import { SKILL_BY_KEY, skillsIn } from '../skillwords.ts';
import { categoriesOf } from '../categories.ts';
import type { Embedder, Vector } from '../semantic/embed.ts';
import type { Meanings } from './meaning.ts';

export type Strategy = 'keyword' | 'vector' | 'hybrid' | 'rerank';
export const STRATEGIES: Strategy[] = ['keyword', 'vector', 'hybrid', 'rerank'];
/** A role as the index takes it. */
export type DocRow = [id: number, title: string, employer: string, skills: string[]];
export interface Query {
  text: string;
  /** Topics to keep away from. */
  not?: string[];
  /** The person, when they asked to be compared with. */
  me?: { v: Vector | null; skills: Set<string> } | null;
  /** Only these, by place in the index (conditions.ts sift): 1 counts a little less than 2. Null: all. */
  only?: Uint8Array | null;
}
export interface Hit { id: number; score: number; /** How close in meaning, 0 to 1. */ near: number; /** Words of the query it has. */ words: string[]; /** Skills of the query it names, by key. */ skills: string[] }
export interface Found { hits: Hit[]; /** Whether anything was close enough to be called an answer. */ close: boolean; ms: { embed: number; retrieve: number; rerank: number } }

const STOP = new Set('a an and the of for to in on at with from by or as is are i my we our you your it this that be was were have has had not who which what where do does can could would will want like need role job position work working remote team company new lot lots people things stuff about into more most very good great best use using used build building make making help helping get'.split(' '));
const K1 = 1.2, B = 0.5;
/** How many of each list are looked at again. */
export const POOL = 200;
const TITLE_TIMES = 2;

/** Words of a text as the index has them. */
export const terms = (text: string): string[] => split(text).filter((w) => /[\p{L}\p{N}]/u.test(w) && (w.length > 1 || /^[cr]$/.test(w)) && !STOP.has(w)).map(stem);

export type Index = ReturnType<typeof createIndex>;
export function createIndex(rows: DocRow[], model: Pick<Embedder, 'embed' | 'dim'> | null, meanings: Meanings | null) {
  const n = rows.length, post = new Map<string, number[]>(), len = new Float32Array(n), place = new Map<number, number>();
  const titles: string[][] = [], kinds: number[][] = [];
  let total = 0;
  rows.forEach(([id, title, employer, skills], d) => {
    place.set(id, d);
    const t = terms(title), count = new Map<string, number>(), add = (w: string, by: number) => count.set(w, (count.get(w) ?? 0) + by);
    titles.push(t);
    kinds.push(categoriesOf(title));
    for (const w of t) add(w, TITLE_TIMES);
    for (const w of terms(employer)) add(w, 1);
    for (const k of skills) add(`#${k}`, 1);
    for (const [k] of skillsIn(title, '')) add(`#${k}`, TITLE_TIMES);
    // A title that says a word five times says it once (#591).
    for (const [w, c] of count) { const list = post.get(w), v = Math.min(c, 3); if (list) list.push(d, v); else post.set(w, [d, v]); len[d] = at(len, d) + v; }
    total += at(len, d);
  });
  const avg = total / (n || 1);
  // Many roles share a title, so each different title is worked out once.
  const dim = model?.dim ?? 0, byTitle = new Map<string, number>(), titleOf = new Int32Array(n).fill(-1);
  const vectors: Vector[] = [];
  if (model) rows.forEach(([, title], d) => { let i = byTitle.get(title); if (i === undefined) { const v = model.embed(title); i = v ? vectors.push(v) - 1 : -1; byTitle.set(title, i); } titleOf[d] = i; });
  const body = new Int32Array(n).fill(-1);
  meanings?.ids.forEach((id, r) => { const d = place.get(id); if (d !== undefined) body[d] = r; });

  const idfOf = (w: string) => { const df = (post.get(w)?.length ?? 0) / 2; return Math.log(1 + (n - df + 0.5) / (df + 0.5)); };
  /** BM25: a word counts more the rarer it is, and less each time it is said again. */
  function byWords(words: string[], only: Uint8Array | null): Float32Array {
    const s = new Float32Array(n);
    for (const w of new Set(words)) {
      const list = post.get(w);
      if (!list) continue;
      const idf = idfOf(w);
      for (let i = 0; i < list.length; i += 2) { const d = at(list, i), tf = at(list, i + 1); if (!only || only[d]) s[d] = at(s, d) + (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * at(len, d)) / avg)); }
    }
    return s;
  }
  const titleNear = (d: number, v: Vector) => { const t = vectors[at(titleOf, d)]; return t ? near(t, v) : 0; };
  const bodyNear = (d: number, v: Vector) => { const r = body[d] ?? -1; return meanings && r >= 0 ? nearRow(meanings, r, v) : 0; };
  const byId = (a: number, b: number) => itemAt(rows, a)[0] - itemAt(rows, b)[0];
  const best = (s: Float32Array, k: number): number[] => { const out: number[] = []; for (let d = 0; d < n; d++) if ((s[d] ?? 0) > 0) out.push(d); return out.sort((a, b) => at(s, b) - at(s, a) || byId(a, b)).slice(0, k); };

  function search(q: Query, strategy: Strategy = 'rerank', limit = 100, now: () => number = () => performance.now()): Found {
    const t0 = now(), only = q.only ?? null;
    const asked = skillsIn('', q.text).map(([k]) => k), words = [...terms(q.text), ...asked.map((k) => `#${k}`)];
    const qv = model && q.text ? model.embed(terms(q.text).length ? q.text : '') : null, v = blend(qv, q.me?.v ?? null, dim);
    const nots = (q.not ?? []).flatMap((x) => model?.embed(x) ?? []);
    const t1 = now();
    const w = byWords(words, only), m = new Float32Array(n);
    if (v && strategy !== 'keyword') {
      // Each different title once: the sums are the slow part.
      const tn = Float32Array.from(vectors, (x) => near(x, v));
      for (let d = 0; d < n; d++) if (!only || only[d]) m[d] = Math.max(0.0001, W.vTitle * (tn[titleOf[d] ?? -1] ?? 0) + W.vBody * bodyNear(d, v));
    }
    const a = best(w, POOL), b = strategy === 'keyword' ? [] : best(m, POOL);
    const pair = (list: number[], s: Float32Array) => list.map((d): [number, number] => [d, at(s, d)]);
    const t2 = now();
    let order: [number, number][];
    if (strategy === 'keyword') order = pair(a, w);
    else if (strategy === 'vector') order = pair(b, m);
    else order = fuse(pair(b, m), pair(a, w));
    if (strategy === 'rerank') {
      // Against what a role with every word would get, so that one small word in common does not look like a full answer.
      const plainWords = [...new Set(terms(q.text))], full = Math.max(0.001, [...new Set(words)].reduce((s, x) => s + idfOf(x), 0) * (K1 + 1) * 0.6), mine = q.me?.skills, kind = categoriesOf(q.text);
      order = [...new Set([...a, ...b])].map((d): [number, number] => {
        const row = itemAt(rows, d), t = itemAt(titles, d), has = new Set(row[3]);
        const cover = plainWords.length ? plainWords.filter((x) => t.includes(x)).length / plainWords.length : 0;
        const sk = asked.length ? asked.filter((k) => has.has(k)).length / asked.length : 0;
        const me = mine?.size && has.size ? [...has].filter((k) => mine.has(k)).length / Math.max(4, has.size) : 0;
        const bad = nots.reduce((s, x) => Math.max(s, 0.5 * titleNear(d, x) + 0.5 * bodyNear(d, x)), 0);
        const s = W.words * Math.min(1, at(w, d) / full) + (v ? W.title * titleNear(d, v) + W.body * bodyNear(d, v) : 0) + W.cover * cover + W.skills * sk + W.me * me + (kind.some((k) => itemAt(kinds, d).includes(k)) ? W.kind : 0) - (stuffed(t) ? W.stuffed : 0) - W.not * Math.max(0, bad - 0.2) - (only?.[d] === 1 ? W.unsaid : 0);
        return [d, s];
      }).sort((x, y) => y[1] - x[1] || byId(x[0], y[0]));
    }
    if (strategy === 'rerank') { const s = new Map(order); order = once(order.map(([d]) => d)).map((d) => [d, s.get(d) ?? 0]); }
    const hits = order.slice(0, limit).map(([d, s]): Hit => {
      const row = itemAt(rows, d), t = new Set(titles[d]);
      return { id: row[0], score: s, near: v ? Math.max(0, W.vTitle * titleNear(d, v) + W.vBody * bodyNear(d, v)) : 0, words: [...new Set(terms(q.text))].filter((x) => t.has(x)), skills: asked.filter((k) => row[3].includes(k)) };
    });
    const asks = new Set(terms(q.text)).size, bar = closeIn(n), close = hits.slice(0, 5).some((h) => h.near >= bar || (asks > 0 && h.words.length > asks / 2) || h.skills.length > 0);
    return { hits, close, ms: { embed: t1 - t0, retrieve: t2 - t1, rerank: now() - t2 } };
  }
  /** The same job at the same employer in ten cities is one answer, and no employer fills the first page. */
  function once(order: number[]): number[] {
    const first: number[] = [], rest: number[] = [], said = new Set<string>(), by = new Map<string, number>();
    for (const d of order) {
      const [, title, employer] = itemAt(rows, d), key = `${employer}|${itemAt(titles, d).join(' ') || title}`, k = (by.get(employer) ?? 0) + 1;
      if (said.has(key)) continue;
      said.add(key);
      if (employer && k > PER_EMPLOYER) rest.push(d); else { by.set(employer, k); first.push(d); }
    }
    return [...first, ...rest];
  }
  return { size: n, search, placeOf: (id: number) => place.get(id), withBody: body.reduce((s, x) => s + (x >= 0 ? 1 : 0), 0) };
}
const PER_EMPLOYER = 3;
/**
 * How near the nearest must be, to be called an answer. The longer the list, the nearer something lies by chance: among 98
 * roles nonsense came to 0.33, among 41,530 real ones to 0.42.
 */
export const closeIn = (n: number) => 0.35 + 0.03 * Math.max(0, Math.log10(Math.max(1, n) / 100));
/** What each sign counts. Chosen on the dev half of scanner/evals/search.json, never on the test half. */
export const W = { vTitle: 0.6, vBody: 0.4, words: 0.35, title: 0.6, body: 0.5, cover: 0.25, skills: 0.3, me: 0.5, kind: 0.2, not: 1, unsaid: 0.1, stuffed: 0.5 };
/** A title that says one word three times was written for a search, not for a person (#591). */
const stuffed = (t: string[]) => t.length >= 3 && t.some((x, i) => t.indexOf(x) === i && t.filter((y) => y === x).length >= 3);

/** What was typed and the person, as one direction. Words typed count most. */
function blend(q: Vector | null, me: Vector | null, dim: number): Vector | null {
  if (!q || !me) return q ?? me;
  const v = new Float32Array(dim);
  for (let i = 0; i < dim; i++) v[i] = at(q, i) * 0.7 + at(me, i) * 0.3;
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
}
/** What a person brings, for "like my profile": their skills by key. */
export const skillsOfText = (text: string): Set<string> => new Set(skillsIn('', text).map(([k]) => k).filter((k) => SKILL_BY_KEY.has(k)));
