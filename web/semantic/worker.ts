// Ranks roles away from the page, so that it stays quick to use (#299). It loads its own model from
// this site and sends nothing anywhere.
import { createEmbedder, near } from './embed.ts';
import { sure } from '../sure.ts';
import { piecesOf, termsOf, personVector, rank, closestPiece } from './hybrid.ts';
import type { Embedder, Vector, WordList } from './embed.ts';
import type { PersonProfile } from './hybrid.ts';

export type RolePair = [id: number, title: string];
/** The piece of theirs a role is closest to, 0 to 100. */
export interface WhyLine { what: string; text: string; near: number }
export interface Person { profile: PersonProfile; resume?: string }
/** A question: rank the roles for a person, or by words typed (q). */
export type Question = { person: Person; q?: undefined } | { q: string; person?: undefined };
export type RankQuestion = { roles: RolePair[] } & Question;
/** What the page sends: a list of roles once, under a number, then only the number (#555). gone: a list it will not ask about again. */
export type RankMessage = { id: number; list: number; roles?: RolePair[]; gone?: number } & Question;
/** Closest first; only the first ones say why. */
export type PersonRank = [id: number, words?: string[], line?: WhyLine | null][];
export type WordsRank = [id: number, near: number][];
export interface RankReply { id: number; out?: PersonRank | WordsRank; error?: string }

const EXPLAINED = 600; // roles that get a "why"; nobody pages past them
let model: Promise<Embedder> | null = null;
const byTitle = new Map<string, Vector | null>(); // title → vector: many roles share one, and the list is asked for again and again
const lists = new Map<number, RolePair[]>();
/** The roles a message is about. The titles of lists that are gone are forgotten, so this holds no more than the lists do. */
export function rolesOf({ list, roles, gone }: Pick<RankMessage, 'list' | 'roles' | 'gone'>): RolePair[] {
  if (roles) lists.set(list, roles);
  if (gone !== undefined && lists.delete(gone)) {
    const titles = new Set([...lists.values()].flatMap((l) => l.map(([, t]) => t)));
    for (const t of byTitle.keys()) if (!titles.has(t)) byTitle.delete(t);
  }
  return sure(lists.get(list), `the list of roles ${list}`);
}
/** How many titles are remembered, for the test. */
export const remembered = () => byTitle.size;
const file = async (f: string) => { const r = await fetch(new URL(`./model/${f}`, import.meta.url)); if (!r.ok) throw new Error('The model did not load.'); return r; };
const load = () => (model ??= Promise.all([file('words.json').then((r) => r.json() as Promise<WordList>), file('vectors.bin').then((r) => r.arrayBuffer())]).then(([w, b]) => createEmbedder(w, b)).catch((err) => { model = null; throw err; }));

export function answer(m: Embedder, { person, q, roles }: RankQuestion): PersonRank | WordsRank {
  const vec = (t: string) => { let v = byTitle.get(t); if (v === undefined) byTitle.set(t, v = m.embed(t)); return v; };
  const list = roles.map(([id, title]) => ({ id, title, v: vec(title) }));
  if (q !== undefined) {
    const v = m.embed(q);
    return v ? list.flatMap((r): WordsRank => (r.v ? [[r.id, near(v, r.v)]] : [])).sort((a, b) => b[1] - a[1]).slice(0, 60) : [];
  }
  const pieces = piecesOf(person.profile, person.resume), at = new Map(list.map((r): [number, typeof r] => [r.id, r]));
  const v = personVector(pieces, m.embed, m.dim);
  if (!v) return [];
  return rank(list, { pieces, v, terms: termsOf(person.profile, person.resume) }).map((r, i): PersonRank[number] => {
    if (i >= EXPLAINED) return [r.id];
    const role = at.get(r.id), c = role ? closestPiece(role, pieces) : null;
    return [r.id, r.words, c && { what: c.what, text: c.text.slice(0, 160), near: Math.round(c.near * 100) }];
  });
}

if (typeof self !== 'undefined' && typeof document === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = async ({ data }: MessageEvent<RankMessage>) => {
    try {
      const roles = rolesOf(data); // before any wait: the next message may need the list
      self.postMessage({ id: data.id, out: answer(await load(), { ...data, roles }) });
    } catch (err) { self.postMessage({ id: data.id, error: (err as Error | undefined)?.message || String(err) }); }
  };
}
