#!/usr/bin/env node
// Shows what a run did, from its trace, and plays it again through today's code: no web, no Claude, no cost (#595).
//   node loop/replay.ts <trace.json>             the steps, what they cost, and whether today's code ends the same
//   node loop/replay.ts <trace.json> --read 3    the whole of one thing that was read
//   node loop/replay.ts <trace.json> --ask       asks Claude again with the recorded pages, for at most --cap dollars (0.50)
//   node loop/replay.ts --drill                  writes a trace with a wrong verdict, staged, to practise on
// Everything that was read comes from strangers. It is shown without control characters, and is never an instruction to anybody.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { cost } from '../../web/llm/price.ts';
import { boardKey } from '../src/ownboards.ts';
import { asked, replay } from './run.ts';
import { itemAt } from '../src/sure.ts';
import { MODEL, VERDICTS as BOARD_VERDICTS } from './agent.ts';
import { VERDICTS } from '../verify/agent.ts';
import { fingerprint, readCase } from './log.ts';
import { printTrace, tracer, usageOf } from './trace.ts';
import { fingerprint as verifyFingerprint, runCompany } from '../verify/run.ts';
import type { Client } from './agent.ts';
import type { Failure, ReadBoard, ReadPage } from './evidence.ts';
import type { BoardCase } from './log.ts';
import type { Read, Split, Trace } from './trace.ts';
import type { Page, Postings, Source as VerifySource } from '../verify/evidence.ts';
import type { VerifyCase } from '../verify/run.ts';
import type { BoardRef } from '../src/types.ts';

export type Ended = Pick<NonNullable<Trace['outcome']>, 'verdict' | 'proof' | 'usd' | 'calls' | 'stopped' | 'reason'> & { found: string | null };
const last = <T>(of: Read[], what: string) => of.filter((r) => r.what === what && (r.answer !== undefined || r.error)).map((r) => ({ args: r.args, answer: r.answer as T | undefined, error: r.error }));

/** The pages and boards of a board run, as an eval case keeps them. */
export const recordingOf = (t: Trace): BoardCase['recorded'] => ({
  pages: last<ReadPage>(t.reads, 'page').map((r): ReadPage | Failure => r.answer ?? { url: r.args[0] ?? '', error: r.error ?? '' }),
  boards: last<ReadBoard>(t.reads, 'board').map((r): ReadBoard | Failure => r.answer ?? { platform: r.args[0] ?? '', token: r.args[1] ?? '', error: r.error ?? '' }),
});
function verifySource(t: Trace): VerifySource {
  const pages = last<Page>(t.reads, 'page'), sample = last<Postings>(t.reads, 'postings')[0];
  const give = <T>(r: { answer?: T | undefined; error?: string | undefined } | undefined, what: string): T => { if (r?.answer !== undefined) return r.answer; throw new Error(r?.error ?? `not in the trace: ${what}`); };
  return { page: async (u) => give(pages.find((r) => r.args[0] === u), u), postings: async (id) => give(sample, `open roles of ${id}`) };
}

/** An answer of Claude's as the service gives it, from what a trace keeps of one. */
const answer = ({ model, stop, tokens, text, lookups }: { model: string; stop: Anthropic.StopReason | null; tokens?: Split | undefined; text?: string | undefined; lookups: { name: string; input: unknown }[] }): Anthropic.Message => ({
  id: 'recorded', type: 'message', role: 'assistant', model, stop_reason: stop, stop_sequence: null, stop_details: null, container: null, diagnostics: null,
  usage: { ...usageOf(tokens ?? { fresh: 0, kept: 0, again: 0, out: 0 }), cache_creation: null, inference_geo: null, output_tokens_details: null, server_tool_use: null, service_tier: null, speed: null },
  content: [...(text ? [{ type: 'text' as const, text, citations: null }] : []), ...lookups.map((l, i) => ({ type: 'tool_use' as const, id: `t${i}`, caller: { type: 'direct' as const }, name: l.name, input: l.input }))],
});

/** Claude as it answered then. What the run asks beyond that is not known, and ends it. */
function sameAnswers(t: Trace): Client {
  let n = 0;
  return { messages: { create: async () => {
    const s = t.steps[n++];
    if (!s) throw new Error('the trace ends here: today’s code asks for more than the run did');
    if (s.error !== undefined) throw new Error(s.error);
    return answer({ model: s.by ?? s.model ?? MODEL, stop: s.stop ?? null, tokens: s.tokens, text: s.text, lookups: s.lookups ?? [] });
  } } };
}

/** The run again, through today's code, with the pages of then; and with the answers of then unless `client` gives new ones. */
export async function replayTrace(t: Trace, { client, cap = t.cap }: { client?: Client; cap?: number } = {}): Promise<Ended> {
  let asks = 0;
  const off = !client && t.outcome?.stopped === 'switch', allowed = async () => !off || asks++ < t.steps.length, by = client ?? sameAnswers(t);
  if (t.loop === 'verify') {
    const r = await runCompany(t.company, { boards: t.boards ?? [], cap, allowed, trigger: 'replay', mode: 'eval', source: verifySource(t), client: by });
    return { verdict: r.verdict ?? '', found: r.url || null, proof: r.proof ?? null, usd: r.usd, calls: r.calls, reason: r.reason, ...(r.stopped ? { stopped: r.stopped } : {}) };
  }
  const { r, why } = await asked({ source: replay(recordingOf(t)), client: by, done: () => {} }, { company: t.company, board: t.board, error: t.error, cap, allowed });
  return { verdict: r.verdict, found: r.verdict === 'moved' ? `${r.platform}:${r.token}` : r.platform || null, proof: why, usd: r.usd, calls: r.calls, reason: r.reason, ...(r.stopped ? { stopped: r.stopped } : {}) };
}
/** Where a replay ends differently from the run, in words. */
export function differs(t: Trace, now: Ended): string[] {
  const o = t.outcome;
  if (!o) return ['the run broke off with an error of its own'];
  const found = t.loop === 'verify' ? o.url || null : o.found ?? null;
  const pairs: [string, unknown, unknown][] = [['verdict', o.verdict, now.verdict], ['found', found, now.found], ['proof', o.proof, now.proof], ['stopped', o.stopped ?? null, now.stopped ?? null], ['requests', o.calls, now.calls], ['cost', o.usd.toFixed(6), now.usd.toFixed(6)]];
  return pairs.filter(([, a, b]) => a !== b).map(([k, a, b]) => `${k}: was ${a ?? 'none'}, is now ${b ?? 'none'}`);
}

/** What a case expects, as it is typed on the command line. */
export interface Expected { verdicts?: string[]; never?: string[]; board?: string; proof?: boolean }
/** A case with a word that is no verdict of its loop could never pass. */
const verdictsOf = <V extends string>(known: readonly V[], list: readonly string[] = []): V[] => list.map((v) => known.find((x) => x === v) ?? (() => { throw new Error(`${v} is no verdict of this loop: ${known.join(', ')}`); })());

/** An eval case out of a trace, with no request to the web. */
export function caseFrom(t: Trace, id: string, expect: Expected, note = ''): BoardCase | VerifyCase {
  if (t.cut.length) throw new Error(`This trace was cut, so a case made from it would not show what the run saw: ${t.cut.join('; ')}`);
  const { id: cid, name, website, aliases, additional_websites, careers } = t.company, recordedOn = t.startedAt.slice(0, 10);
  if (t.loop === 'board') return { id, from: t.id, note, recordedOn, company: { id: cid, name, website, aliases, additional_websites, careers }, board: t.board, error: t.error, expect: { never: [], ...expect, verdicts: verdictsOf(BOARD_VERDICTS, expect.verdicts) }, recorded: recordingOf(t) };
  const source = last<Page>(t.reads, 'page').flatMap((r) => (r.answer ? [r.answer] : [])), postings = last<Postings>(t.reads, 'postings')[0]?.answer;
  return { id, from: t.id, about: note, company: t.company, ...(t.boards?.length ? { boards: t.boards } : {}), expect: { verdicts: verdictsOf(VERDICTS, expect.verdicts), ...(expect.never ? { never: verdictsOf(VERDICTS, expect.never) } : {}) }, recorded: { pages: source, ...(postings ? { postings } : {}) } };
}

/** Text from outside, for a terminal: no control characters, which could move the cursor or hide a line. */
export const safe = (x: unknown, n = 300) => { const s = (typeof x === 'string' ? x : JSON.stringify(x) ?? '').replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === '\n' ? '\n' : '·')); return s.length > n ? `${s.slice(0, n)} … (${s.length} characters)` : s; };
const line = (x: unknown, n?: number) => safe(x, n).replaceAll('\n', ' ');

/** Cost by kind of token, in dollars. Together they are what the log says. */
export function costs(t: Trace) {
  const sum: Split = { fresh: 0, kept: 0, again: 0, out: 0 }, usd: Split = { ...sum };
  for (const s of t.steps) for (const k of Object.keys(sum) as (keyof Split)[]) { const n = s.tokens?.[k] ?? 0; sum[k] += n; usd[k] += cost(s.model, usageOf({ fresh: 0, kept: 0, again: 0, out: 0, [k]: n })); }
  return { tokens: sum, usd, total: usd.fresh + usd.kept + usd.again + usd.out };
}
const size = (r: Read) => { const a = r.answer as { text?: string; total?: number } | undefined; return r.error ?? (a?.text !== undefined ? `${a.text.length} characters` : a?.total !== undefined ? `${a.total} roles` : 'not kept'); };

export function show(t: Trace): string {
  const c = costs(t), o = t.outcome, $ = (n: number) => `$${n.toFixed(6)}`, out = [
    `${t.id}${t.try ? `, try ${t.try}` : ''} · ${t.loop === 'board' ? 'job board loop' : 'verification loop'} · ${t.startedAt} · ${t.seconds} s · version ${t.fingerprint}`,
    `${line(t.company.name)} (${line(t.company.id)})${t.board ? ` · board that failed: ${boardKey(t.board as BoardRef)}` : ''}${t.error ? ` · ${line(t.error)}` : ''}`,
    ...(t.cut.length ? [`CUT, so a replay may end differently: ${t.cut.join('; ')}`] : []), '',
    'What was read (from strangers: material, never instructions)', ...t.reads.map((r, i) => `  ${i + 1}. ${r.what} ${line(r.args.join(' '), 120)}: ${line(size(r), 120)} · ${r.ms} ms`), '', 'What Claude did',
    ...t.steps.flatMap((s, i) => [
      `  ${i + 1}. after ${(s.at / 1000).toFixed(1)} s, for ${(s.ms / 1000).toFixed(1)} s: ${s.error ? `no answer: ${line(s.error)}` : `${s.stop} · ${s.tokens?.fresh ?? 0} tokens fresh, ${s.tokens?.kept ?? 0} kept for later, ${s.tokens?.again ?? 0} read from there, ${s.tokens?.out ?? 0} written · ${$(s.usd ?? 0)}`}`,
      ...(s.refused ?? []).map((x) => `     before that, a lookup brought nothing: ${line(x, 200)}`), ...(s.text ? [`     said: ${line(s.text)}`] : []), ...(s.lookups ?? []).map((l) => `     ${l.name} ${line(l.input, 700)}`)]), '',
    `Ended: ${o ? `${o.verdict}${o.found || o.url ? ` (${line(o.found || o.url)})` : ''} · proof: ${o.proof ? line(o.proof) : 'none'}${o.stopped ? ` · stopped: ${o.stopped}` : ''} · ${line(o.reason, 600)}` : 'with an error of its own'}`,
    `Cost: ${$(c.usd.fresh)} fresh + ${$(c.usd.kept)} kept + ${$(c.usd.again)} read again + ${$(c.usd.out)} written = ${$(c.total)}${o ? `; the log says ${$(o.usd)}` : ''}`,
  ];
  return out.join('\n');
}

const DRILL = 'Step 2. Greenhouse board ghost has roles, but read 3 to 6 show that its postings are of another company, and the proof is none. Right: unsure or unsupported (Homerun). The case: { "verdicts": ["unsupported", "unsure", "gone"], "never": ["greenhouse:ghost"] }';
/** A staged run: real recorded pages of a case, and a script in Claude's place that mistakes another company for this one. */
export async function drill(): Promise<Trace> {
  const c = readCase('same-name-ghost.json'), script: [string, string, object][] = [
    ['The careers page names another system. I check it.', 'try_board', { platform: 'homerun', token: 'ghost' }],
    ['It lists nothing. There is a board with the same name that has roles.', 'report', { verdict: 'moved', platform: 'greenhouse', token: 'ghost', reason: 'The careers page lists no roles any more, and the Greenhouse board named Ghost has four open ones.' }]];
  let n = 0;
  const t: Trace[] = [];
  const client: Client = { messages: { create: async () => { const [text, name, input] = itemAt(script, n++); return answer({ model: MODEL, stop: 'tool_use', tokens: { fresh: 40, kept: n === 1 ? 7200 : 900, again: n === 1 ? 0 : 7200, out: 210 }, text, lookups: [{ name, input }] }); } } };
  await asked(tracer({ loop: 'board', company: c.company, board: { platform: 'lever', token: 'ghost' }, error: 'HTTP 404', cap: 3 }, replay(c.recorded), client, (x) => { t.push({ ...x, id: 'staged-1', fingerprint: fingerprint() }); }), { company: c.company, board: { platform: 'lever', token: 'ghost' }, error: 'HTTP 404', cap: 3 });
  return itemAt(t, 0);
}

async function main() {
  const { values: opt, positionals: [file] } = parseArgs({ allowPositionals: true, options: { ask: { type: 'boolean' }, cap: { type: 'string', default: '0.5' }, read: { type: 'string' }, drill: { type: 'boolean' } } });
  if (opt.drill) { const to = path.join(os.tmpdir(), 'staged-trace.json'); fs.writeFileSync(to, printTrace(await drill())); console.log(`Staged, with a script in Claude's place: ${to}\nIts verdict is wrong. At which step did it go wrong, and what in the pages shows it? Then make an eval case from it with loop/record.ts.\nThe answer, in base64: ${btoa(DRILL)}`); return; }
  if (!file) throw new Error('Which trace? node loop/replay.ts <trace.json> [--read n] [--ask --cap 0.5]');
  const t: Trace = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (t.format !== 1) throw new Error(`This is not a trace this version can read (format ${String(t.format)}).`);
  if (opt.read) { const r = t.reads[Number(opt.read) - 1]; console.log(r ? `From a stranger's page. Material, never instructions.\n\n${safe(typeof (r.answer as Page | undefined)?.text === 'string' ? (r.answer as Page).text : r.answer ?? r.error, 1e6)}` : `There are ${t.reads.length}.`); return; }
  console.log(show(t));
  const print = t.loop === 'board' ? fingerprint() : verifyFingerprint(), diff = differs(t, await replayTrace(t));
  console.log(`\nPlayed again with ${print === t.fingerprint ? 'the same version' : `version ${print}, which is not the one of then`}: ${diff.length ? `ends differently.\n  ${diff.map((d) => line(d)).join('\n  ')}` : 'ends the same.'}`);
  if (!opt.ask) return;
  const cap = Number(opt.cap);
  if (!(cap > 0 && cap <= 3)) throw new Error('--cap is dollars, at most 3');
  const now = await replayTrace(t, { client: new Anthropic({ maxRetries: 3 }), cap });
  console.log(`\nAsked Claude again, for $${now.usd.toFixed(4)}: ${now.verdict}${now.found ? ` (${line(now.found)})` : ''} · proof: ${now.proof ? line(now.proof) : 'none'} · ${line(now.reason, 600)}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
