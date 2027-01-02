#!/usr/bin/env node
// How long the job search takes, step by step, on the real list of open roles (#592): needs a database that was scanned.
//   DATABASE_URL=… node evals/search-speed.ts [--record]
// Reads only. --record writes evals/search-speed.json (numbers, no postings), which the AI Infrastructure page goes by.

import fs from 'node:fs';
import os from 'node:os';
import zlib from 'node:zlib';
import { connect } from '../src/db.ts';
import { openCache, meaningCache } from '../src/api.ts';
import { storedMeaning } from '../src/meaning.ts';
import { load } from './semantic.ts';
import { evalFile } from './search.ts';
import { unpackAsks } from '../../web/asks.ts';
import { follow } from '../../web/search/understand.ts';
import { checker, sift } from '../../web/search/conditions.ts';
import { createIndex, STRATEGIES } from '../../web/search/retrieve.ts';
import { unpackMeanings } from '../../web/search/meaning.ts';
import type { Checkable } from '../../web/search/conditions.ts';
import type { OpenList } from '../../web/types.ts';
import type { Wants } from '../../web/search/understand.ts';

export interface Spread { p50: number; p95: number }
export interface Speed {
  at: string; machine: string; roles: number; withMeaning: number;
  /** Milliseconds, once: making the two lists on the server, then loading in the browser's place. */
  once: { openList: number; meanings: number; model: number; index: number };
  bytes: { open: number; openGz: number; meanings: number; meaningsGz: number; model: number };
  /** Milliseconds to turn one posting into numbers, when it is scanned. */
  perPosting: Spread;
  /** Milliseconds for each step of one search, over all searches and repeats. */
  steps: Record<'understand' | 'conditions' | 'embed' | 'retrieve' | 'rerank' | 'total', Spread>;
  types: Record<string, Spread>; ways: Record<string, Spread>; memoryMb: number;
}
const round = (x: number) => Math.round(x * 100) / 100;
export const spread = (xs: number[]): Spread => { const s = [...xs].sort((a, b) => a - b), at = (q: number) => round(s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? 0); return { p50: at(0.5), p95: at(0.95) }; };
const now = () => performance.now();

if (process.argv[1]?.endsWith('evals/search-speed.ts')) {
  const db = connect(), times: Speed['once'] = { openList: 0, meanings: 0, model: 0, index: 0 };
  let t = now();
  const lap = (k: keyof Speed['once']) => { times[k] = Math.round(now() - t); t = now(); };
  const openText = (await openCache()(db)).body; lap('openList');
  const packed = (await meaningCache()(db)).body; lap('meanings');
  const model = load(); lap('model');
  const open = JSON.parse(openText) as OpenList, skills = open.skills ?? [], roles: Checkable[] = [];
  const rows = open.rows.map((r): [number, string, string, string[]] => {
    const asks = unpackAsks(r[8], skills);
    roles.push({ title: r[2], location: r[3], workplace: r[4], firstSeen: r[5], limit: r[7] ? { where: r[7] } : null, asks, posted: r[9]?.replace('~', '') ?? null });
    return [r[0], r[2], (open.boards[r[1]] ?? []).join(' '), asks?.skills ?? []];
  });
  t = now();
  const before = process.memoryUsage(), index = createIndex(rows, model, unpackMeanings(new Uint8Array(packed).buffer)); lap('index');
  const mem = process.memoryUsage(), memoryMb = Math.round((mem.heapUsed + mem.arrayBuffers - before.heapUsed - before.arrayBuffers) / 1e6);
  const { rows: texts } = await db.query<{ description: string }>('SELECT description FROM postings WHERE closed_on IS NULL AND length(description) > 300 ORDER BY id DESC LIMIT 500');
  const per = texts.map((p) => { const a = now(); storedMeaning(p.description, 'x'); return now() - a; });
  await db.end();

  const steps: Record<keyof Speed['steps'], number[]> = { understand: [], conditions: [], embed: [], retrieve: [], rerank: [], total: [] }, types: Record<string, number[]> = {}, ways: Record<string, number[]> = {};
  const queries = evalFile().queries, show = process.argv.includes('--show');
  for (let round = -1; round < 5; round++) for (const q of queries) {
    const a = now();
    let w: Wants | null = null;
    for (const x of [...q.after ?? [], q.query]) w = follow(w, x);
    if (!w) continue;
    const b = now(), s = sift(roles, checker(w, q.profile ?? null)), c = now();
    const r = index.search({ text: w.text, not: w.not, only: s.only }), d = now();
    if (round < 0) { if (show) console.log(`${q.id} “${q.query}” kept ${s.kept}, unsure ${s.unsure.unstated}+${s.unsure.passport}, close ${r.close}\n   ${r.hits.slice(0, 10).map((h) => { const x = open.rows.find((y) => y[0] === h.id); return `${h.near.toFixed(2)} ${x?.[2]} @${open.boards[x?.[1] ?? 0]?.[0]} [${x?.[3] ?? ''}|${x?.[7] ?? ''}]`; }).join('\n   ')}`); continue; } // the first round warms up
    steps.understand.push(b - a); steps.conditions.push(c - b); steps.embed.push(r.ms.embed); steps.retrieve.push(r.ms.retrieve); steps.rerank.push(r.ms.rerank); steps.total.push(d - a);
    (types[q.type] ??= []).push(d - a);
    if (round === 0) for (const way of STRATEGIES) { const e = now(); index.search({ text: w.text, not: w.not, only: s.only }, way); (ways[way] ??= []).push(now() - e); }
  }
  const all = <K extends string>(o: Record<K, number[]>) => Object.fromEntries(Object.entries<number[]>(o).map(([k, v]) => [k, spread(v)])) as Record<K, Spread>;
  const size = (f: string) => fs.statSync(new URL(`../../web/semantic/model/${f}`, import.meta.url)).size;
  const out: Speed = {
    at: new Date().toISOString().slice(0, 10), machine: `${os.cpus()[0]?.model.trim()}, ${os.cpus().length} threads, Node ${process.version}`, roles: rows.length, withMeaning: index.withBody, once: times,
    bytes: { open: Buffer.byteLength(openText), openGz: zlib.gzipSync(openText).length, meanings: packed.length, meaningsGz: zlib.gzipSync(packed).length, model: size('words.json') + size('vectors.bin') },
    perPosting: spread(per), steps: all(steps), types: all(types), ways: all(ways), memoryMb,
  };
  console.log(JSON.stringify(out, null, 1));
  if (process.argv.includes('--record')) fs.writeFileSync(new URL('./search-speed.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
}
