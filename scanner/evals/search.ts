#!/usr/bin/env node
// Measures the job search (#589, #590) on made-up postings and searches with known answers: node evals/search.ts
//   --record   write the results to evals/search-results.json, which the tests and the AI Infrastructure page go by
//   --misses   show what each search got wrong
// Free, offline, a few seconds, and the same answer every time. It runs what the site runs: the text is read by
// web/facts.ts, packed and unpacked as /api/open does, and searched by web/search/.

import { itemAt } from '../../web/sure.ts';
import fs from 'node:fs';
import { load } from './semantic.ts';
import { jobFacts } from '../../web/facts.ts';
import { packAsks, unpackAsks } from '../../web/asks.ts';
import { SKILLS, skillsIn } from '../../web/skillwords.ts';
import { piecesOf, personVector } from '../../web/semantic/hybrid.ts';
import { understand, follow } from '../../web/search/understand.ts';
import { checker, sift } from '../../web/search/conditions.ts';
import { createIndex, skillsOfText, STRATEGIES } from '../../web/search/retrieve.ts';
import { MEANING_VERSION, meaningOf, packMeanings, unpackMeanings } from '../../web/search/meaning.ts';
import type { Embedder } from '../../web/semantic/embed.ts';
import type { Checkable } from '../../web/search/conditions.ts';
import type { Hit, Strategy } from '../../web/search/retrieve.ts';
import type { Wants } from '../../web/search/understand.ts';
import type { SomeProfile } from '../../web/types.ts';

export interface EvalPosting { id: number; title: string; employer: string; location: string; workplace: string; days: number; text: string }
export interface EvalQuery {
  id: string; type: string; split: 'dev' | 'test'; query: string;
  /** What was typed before it, in a conversation. */
  after?: string[];
  profile?: { about: string; stack: string[] };
  /** 2: what was asked for. 1: close to it. */
  relevant: Record<string, number>;
  /** Must not be shown: closed to this person, or what they said they do not want. */
  never?: number[];
  /** Nothing in the list is an answer. */
  none?: boolean;
}
export interface EvalFile { about: string; today: string; postings: EvalPosting[]; queries: EvalQuery[] }
export const evalFile = (): EvalFile => JSON.parse(fs.readFileSync(new URL('./search.json', import.meta.url), 'utf8'));
export const RESULTS = new URL('./search-results.json', import.meta.url);

/** Real postings bury the work under this. Without it the meaning of a text would be too easy to read. */
const AROUND = (employer: string, i: number) => [
  [`${employer} was founded to make a small part of life easier, and our mission has not changed since.`, `About ${employer}: we are a remote company of curious people who care about craft, customers and each other.`, `Join ${employer} and grow with a team that is changing how the world works.`][i % 3] ?? '',
  ['Benefits: health, dental and vision insurance, paid vacation, parental leave and a home office stipend.', 'We offer competitive salary, equity, generous PTO, learning budget and wellness perks.', 'Perks include flexible hours, a yearly retreat, a laptop and a co-working allowance.'][i % 3] ?? '',
  `${employer} is an equal opportunity employer. We consider all applicants regardless of race, religion, gender, age or disability, and make accommodations on request.`,
];

export interface Bed { ids: number[]; roles: Checkable[]; model: Embedder; index: ReturnType<typeof createIndex>; titlesOnly: ReturnType<typeof createIndex>; today: string }
/** The made-up list, built the way the scanner, the server and the browser build the real one. */
export function bed(file: EvalFile = evalFile(), model: Embedder = load()): Bed {
  const keys = SKILLS.map(([k]) => k), at = new Map(keys.map((k, i) => [k, i]));
  const read = file.postings.map((p, i) => {
    const [about = '', benefits = '', law = ''] = AROUND(p.employer, i), description = `${about}\n\n${p.text}\n\n${benefits}\n\n${law}`;
    const facts = jobFacts({ title: p.title, location: p.location, workplace: 'remote', description });
    const skills = skillsIn(p.title, description).flatMap(([k]) => at.get(k) ?? []);
    const asks = unpackAsks(packAsks(facts, { skills }), keys), day = new Date(Date.parse(file.today) - p.days * 86_400_000).toISOString().slice(0, 10);
    const role: Checkable = { title: p.title, location: p.location, workplace: 'remote', limit: facts.limit ? { where: facts.limit.where } : null, firstSeen: day, posted: day, asks };
    return { p, role, v: meaningOf(model, description) };
  });
  const rows = read.map(({ p, role }): [number, string, string, string[]] => [p.id, p.title, p.employer, role.asks?.skills ?? []]);
  const file2 = packMeanings(read.flatMap(({ p, v }) => (v ? [{ id: p.id, v }] : [])), model.dim);
  return { ids: read.map(({ p }) => p.id), roles: read.map((r) => r.role), model, index: createIndex(rows, model, unpackMeanings(file2.buffer)), titlesOnly: createIndex(rows, model, null), today: file.today };
}

/** One search, start to finish. `raw`: the sentence as typed, with nothing understood of it. */
export function run(b: Bed, q: EvalQuery, strategy: Strategy, { raw = false, titles = false } = {}): { hits: Hit[]; close: boolean; wants: Wants } {
  let wants: Wants | null = null;
  for (const t of [...q.after ?? [], q.query]) wants = raw ? { ...understand(''), text: t } : follow(wants, t);
  const w = wants ?? understand(''), profile: SomeProfile | null = q.profile ?? null;
  const pieces = piecesOf(q.profile ?? {}), me = w.me && q.profile ? { v: personVector(pieces, b.model.embed, b.model.dim), skills: skillsOfText(`${q.profile.about}\n${q.profile.stack.join(', ')}`) } : null;
  const s = sift(b.roles, checker(w, profile, { today: b.today }));
  const { hits, close } = (titles ? b.titlesOnly : b.index).search({ text: w.text, not: w.not, me, only: s.only }, strategy, 10);
  return { hits, close, wants: w };
}

export interface Score { ndcg: number; p5: number; mrr: number; found: number; /** Roles shown that must not be. */ wrong: number; n: number }
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** One search against its known answers. */
export function judge(q: EvalQuery, ids: number[]): Omit<Score, 'n'> {
  const g = (id: number) => q.relevant[String(id)] ?? 0, gain = (x: number, i: number) => (2 ** x - 1) / Math.log2(i + 2);
  const ideal = Object.values(q.relevant).sort((a, b) => b - a).slice(0, 10), best = ideal.reduce((s, x, i) => s + gain(x, i), 0), first = ids.findIndex((id) => g(id) > 0);
  return {
    ndcg: best ? ids.slice(0, 10).reduce((s, id, i) => s + gain(g(id), i), 0) / best : 0,
    // Of the first five, or of as many as there are right ones.
    p5: ids.slice(0, 5).filter((id) => g(id) > 0).length / Math.min(5, ideal.length || 5),
    mrr: first < 0 ? 0 : 1 / (first + 1),
    found: ideal.length ? ids.slice(0, 10).filter((id) => g(id) > 0).length / ideal.length : 0,
    wrong: ids.slice(0, 10).filter((id) => q.never?.includes(id)).length,
  };
}
const sum = (rows: Omit<Score, 'n'>[]): Score => ({ ndcg: round(mean(rows.map((r) => r.ndcg))), p5: round(mean(rows.map((r) => r.p5))), mrr: round(mean(rows.map((r) => r.mrr))), found: round(mean(rows.map((r) => r.found))), wrong: rows.reduce((s, r) => s + r.wrong, 0), n: rows.length });

export interface Results {
  meaning: number; postings: number; searches: number;
  /** Each way to search, over all searches that have an answer, and the half never used for choosing. */
  ways: Record<string, { all: Score; test: Score; chance: number }>;
  /** The way the site uses, by kind of search. */
  types: Record<string, Score>;
  /** Searches without an answer that were told so, and searches with one that were not turned away. */
  none: { said: number; of: number; kept: number; ofKept: number };
}
export function measure(b: Bed = bed(), file: EvalFile = evalFile()): Results {
  const answerable = file.queries.filter((q) => !q.none), scores = (s: Strategy, o = {}) => answerable.map((q) => ({ q, r: judge(q, run(b, q, s, o).hits.map((h) => h.id)) }));
  const best = scores('rerank'), ways: Results['ways'] = {};
  const put = (name: string, list: typeof best) => {
    // How often this many differences at least as large come by chance, when each search's result could have gone either way.
    const d = list.map((x, i) => itemAt(best, i).r.ndcg - x.r.ndcg), seen = Math.abs(mean(d));
    let more = 0, seed = 1;
    const flip = () => ((seed = (seed * 48271) % 2147483647) & 1 ? 1 : -1);
    for (let i = 0; i < 2000; i++) if (Math.abs(mean(d.map((x) => x * flip()))) >= seen - 1e-12) more++;
    ways[name] = { all: sum(list.map((x) => x.r)), test: sum(list.filter((x) => x.q.split === 'test').map((x) => x.r)), chance: round(more / 2000) };
  };
  put('raw keyword', scores('keyword', { raw: true }));
  put('raw rerank', scores('rerank', { raw: true }));
  for (const s of STRATEGIES) put(s, s === 'rerank' ? best : scores(s));
  put('rerank, titles only', scores('rerank', { titles: true }));
  const types: Results['types'] = {};
  for (const t of new Set(answerable.map((q) => q.type))) types[t] = sum(best.filter((x) => x.q.type === t).map((x) => x.r));
  const shown = (q: EvalQuery) => { const r = run(b, q, 'rerank'); return r.close && r.hits.length > 0; }, no = file.queries.filter((q) => q.none);
  return { meaning: MEANING_VERSION, postings: file.postings.length, searches: file.queries.length, ways, types, none: { said: no.filter((q) => !shown(q)).length, of: no.length, kept: answerable.filter(shown).length, ofKept: answerable.length } };
}

if (process.argv[1]?.endsWith('search.ts')) {
  const b = bed(), file = evalFile(), r = measure(b, file), line = (s: Score) => `${s.ndcg.toFixed(3)} | ${s.p5.toFixed(3)} | ${s.mrr.toFixed(3)} | ${s.found.toFixed(3)} | ${s.wrong}`;
  console.log(`${r.postings} postings, ${r.searches} searches\n\n| Way | nDCG@10 | P@5 | MRR | found | wrong | test nDCG@10 | test wrong | by chance |\n|---|---|---|---|---|---|---|---|---|`);
  for (const [n, w] of Object.entries(r.ways)) console.log(`| ${n} | ${line(w.all)} | ${w.test.ndcg.toFixed(3)} | ${w.test.wrong} | ${n === 'rerank' ? '' : w.chance} |`);
  console.log('\n| Kind | nDCG@10 | P@5 | MRR | found | wrong |\n|---|---|---|---|---|---|');
  for (const [n, s] of Object.entries(r.types)) console.log(`| ${n} (${s.n}) | ${line(s)} |`);
  console.log(`\nNo answer: said so for ${r.none.said} of ${r.none.of}; did not turn away ${r.none.kept} of ${r.none.ofKept}.`);
  if (process.argv.includes('--misses')) {
    const name = new Map(file.postings.map((p) => [p.id, p.title]));
    for (const q of file.queries) { const x = run(b, q, 'rerank'), ids = x.hits.map((h) => h.id), s = judge(q, ids); if (q.split === 'dev' && (s.ndcg < 0.9 || s.wrong || q.none)) console.log(`\n${q.id} ${s.ndcg.toFixed(2)} close=${x.close} “${q.query}” → ${JSON.stringify(x.wants.text)}\n   ${x.hits.slice(0, 7).map((h) => `${q.relevant[h.id] ?? (q.never?.includes(h.id) ? 'NEVER' : 0)}:${name.get(h.id)}(${h.near.toFixed(2)})`).join(' · ')}\n   not found: ${Object.keys(q.relevant).filter((id) => !ids.includes(Number(id))).map((id) => `${q.relevant[id]}:${name.get(Number(id))}`).join(' · ')}`); }
  }
  if (process.argv.includes('--record')) fs.writeFileSync(RESULTS, `${JSON.stringify(r, null, 1)}\n`);
}
