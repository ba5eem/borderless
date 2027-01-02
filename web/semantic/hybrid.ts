// Puts open roles in order of how close they are to one person (#299), from two lists: the words a
// title shares with them, and how close in meaning it is. Pure: the worker, the tests and the
// benchmark (scanner/evals/semantic.ts) run this same code.

import { SKILLS, skillsIn } from '../skillwords.ts';
import { CATEGORIES } from '../categories.ts';
import { near, split } from './embed.ts';
import type { Vector } from './embed.ts';
import type { SomeProfile } from '../types.ts';

/** What is read of a profile. */
export type PersonProfile = Pick<SomeProfile, 'about' | 'stack' | 'categories'>;
/** What they say about themselves, and how much each counts. */
const WEIGHT = { 'About you': 3, 'Your skills': 2, 'Roles you want': 2, 'Your résumé': 1 };
/** Something the person says about themselves, and its direction once personVector has run. */
export interface Piece { what: keyof typeof WEIGHT; text: string; v?: Vector | null }
export interface Terms { skills: Set<string>; words: Set<string> }
export interface RankRole { id: number; title: string; v: Vector | null }
export interface Ranked { id: number; near: number; words: string[] }

const STOP = new Set('a an and the of for to in on at with from by or as is are i my we our you your it this that be was were have has had not remote senior junior lead staff principal mid level years year work worked working role job team company new'.split(' '));
const K = 60; // the usual constant for joining ranked lists: how fast a lower place stops counting

/** What is compared: the person in a few pieces, each with the words the page can show for it. */
export function piecesOf(profile: PersonProfile, resume = ''): Piece[] {
  const out: Piece[] = [], add = (what: Piece['what'], text: unknown) => { const t = String(text ?? '').replace(/\s+/g, ' ').trim(); if (t.length > 3) out.push({ what, text: t.slice(0, 600) }); };
  add('About you', profile.about);
  if (profile.stack?.length) add('Your skills', profile.stack.join(', '));
  for (const k of profile.categories ?? []) add('Roles you want', CATEGORIES.find((c) => c.key === k)?.label);
  // Lines of the résumé long enough to say something, not the address, dates or a list of schools.
  for (const line of String(resume).split(/\n+/).map((l) => l.replace(/^[\s•*·-]+/, '').trim())) {
    if (out.length >= 60) break;
    if (line.split(' ').length >= 4 && !/@|https?:|\+?\d[\d ()-]{8,}/.test(line)) add('Your résumé', line);
  }
  return out;
}

const labelOf = new Map(SKILLS.map(([key, label]) => [key, label]));
/** The words of theirs a title could share: skills count more than other words. */
export function termsOf(profile: PersonProfile, resume = ''): Terms {
  const text = `${profile.about ?? ''}\n${(profile.stack ?? []).join(', ')}\n${resume}`;
  const words = new Map<string, number>();
  for (const w of split(`${text}`)) if (w.length > 2 && !STOP.has(w) && /\p{L}/u.test(w)) words.set(w, (words.get(w) ?? 0) + 1);
  return { skills: new Set(skillsIn('', text).map(([k]) => k)), words: new Set([...words].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([w]) => w)) };
}
export function wordScore(title: string, terms: Terms) {
  let s = 0;
  const hit: string[] = [];
  for (const [k] of skillsIn(title, '')) if (terms.skills.has(k)) { s += 3; hit.push(labelOf.get(k) ?? k); }
  for (const w of new Set(split(title))) if (terms.words.has(w)) { s += 1; if (hit.length < 4 && !hit.some((x) => x.toLowerCase() === w)) hit.push(w); }
  return { score: s, hit };
}

/** The person as one direction: what they say about themselves and want counts most. */
export function personVector(pieces: Piece[], embed: (text: string) => Vector | null, dim: number): Vector | null {
  const v = new Float32Array(dim);
  const lines = pieces.filter((p) => p.what === 'Your résumé').length;
  for (const p of pieces) { p.v = embed(p.text); const w = p.what === 'Your résumé' ? 3 / lines : WEIGHT[p.what]; p.v?.forEach((x, i) => { v[i] = (v[i] ?? 0) + x * w; }); }
  const len = Math.hypot(...v);
  if (!len) return null;
  return v.map((x) => x / len);
}

/** Reciprocal rank fusion: each list gives 1 / (K + place), and roles are ordered by the sum. lists: [[id, score]] high first. */
export function fuse(...lists: [id: number, score: number][][]): [id: number, score: number][] {
  const total = new Map<number, number>();
  for (const list of lists) {
    let place = 0, last: number | null = null;
    list.forEach(([id, score], i) => { if (score !== last) { place = i + 1; last = score; } total.set(id, (total.get(id) ?? 0) + 1 / (K + place)); }); // the same score is the same place
  }
  return [...total].sort((a, b) => b[1] - a[1]);
}

/**
 * roles: [{ id, title, v }] (v from embed, or null). person: { pieces, v, terms }.
 * → [{ id, near, words: [shared words], line: { what, text } closest piece }] closest first.
 */
export function rank(roles: RankRole[], person: { pieces: Piece[]; v: Vector | null; terms: Terms }): Ranked[] {
  const byMeaning: [number, number][] = [], byWords: [number, number][] = [], info = new Map<number, Omit<Ranked, 'id'>>();
  for (const r of roles) {
    const w = wordScore(r.title, person.terms), n = person.v && r.v ? near(person.v, r.v) : 0;
    info.set(r.id, { near: n, words: w.hit });
    byMeaning.push([r.id, n]);
    if (w.score) byWords.push([r.id, w.score]);
  }
  const down = (a: [number, number], b: [number, number]) => b[1] - a[1];
  return fuse(byMeaning.sort(down), byWords.sort(down)).flatMap(([id]) => { const x = info.get(id); return x ? [{ id, ...x }] : []; });
}
/** The piece of theirs a role is closest to, for "why". */
export function closestPiece(role: Pick<RankRole, 'v'>, pieces: Piece[]) {
  let best: { what: string; text: string; near: number } | null = null;
  for (const p of pieces) if (p.v && role.v) { const n = near(p.v, role.v); if (!best || n > best.near) best = { what: p.what, text: p.text, near: n }; }
  return best;
}
