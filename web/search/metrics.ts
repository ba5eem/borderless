// How long searches take and what questions to an AI cost, measured where it happens (#592). The numbers stay in this
// browser: kind of search, milliseconds, tokens and dollars. Never the words that were typed.
//   kv 'searchPerf' { s: [...], a: [...] }

import * as store from '../store.ts';
import { namesPlace } from './conditions.ts';
import type { Wants } from './understand.ts';

/** What a search asked for, for comparing times: the first that fits. */
export type Kind = 'profile' | 'place' | 'conditions' | 'work';
export interface SearchSample { kind: Kind; /** Milliseconds: conditions on the page, then in the worker, then all of it as you waited. */ sift: number; embed: number; retrieve: number; rerank: number; total: number; roles: number }
export interface AskSample { ms: number; in: number; out: number; usd: number; tools: number }
export interface Perf { s: SearchSample[]; a: AskSample[] }
declare module '../store.ts' {
  interface KvSchema { searchPerf: Perf }
}
const KEEP = 200;
/** What it should stay under for 95 of 100 (docs/AI-SEARCH.md says why these). */
export const TARGETS = { search: 500, sift: 250, ready: 10_000, ask: 20_000, askUsd: 0.05 };

export const kindOf = (w: Wants): Kind => (w.me ? 'profile' : namesPlace(w) ? 'place' : w.levels.length || w.years !== null || w.days !== null || w.must.length || w.not.length || w.noAsk.length ? 'conditions' : 'work');
export interface Spread { n: number; p50: number; p95: number }
export function spread(xs: number[]): Spread {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b), at = (q: number) => s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] ?? 0;
  return { n: s.length, p50: at(0.5), p95: at(0.95) };
}

let perf: Promise<Perf> | null = null;
/** What was measured here. */
export const measured = (): Promise<Perf> => (perf ??= store.get('kv', 'searchPerf').then((p) => ({ s: Array.isArray(p?.s) ? p.s : [], a: Array.isArray(p?.a) ? p.a : [] }), () => ({ s: [], a: [] })));
async function note(add: (p: Perf) => void): Promise<void> {
  const p = await measured();
  add(p);
  p.s.splice(0, p.s.length - KEEP); p.a.splice(0, p.a.length - KEEP);
  await store.put('kv', 'searchPerf', p).catch(() => {}); // measuring must never stand in the way
}
const round = <T extends object>(x: T): T => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'number' && k !== 'usd' ? Math.round(v * 10) / 10 : v])) as T;
export const noteSearch = (s: SearchSample) => note((p) => { p.s.push(round(s)); });
export const noteAsk = (a: AskSample) => note((p) => { p.a.push(round(a)); });
export async function forget(): Promise<void> { perf = null; await store.put('kv', 'searchPerf', { s: [], a: [] }).catch(() => {}); }
