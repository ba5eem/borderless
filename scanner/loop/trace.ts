// What a run that asked Claude did, step by step (#595): every page and board it was given, every lookup it made, what each
// request cost. One JSON file a run, kept with the workflow's files for a while. replay.ts plays it again without the web.
//
// It is made from outside: the source of the evidence and the client are wrapped, and the code that is judged by the evals
// (agent.ts, evidence.ts) does not know of it. Only the two loops use this. Nothing a visitor of the site asks comes here.

import fs from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { cost } from '../../web/llm/price.ts';
import type { Client, Stopped, Tokens } from './agent.ts';
import type { BoardRef, SeedCompany } from '../src/types.ts';

/** Tokens by what they cost: read for the first time, kept for the next request (dearer), read from what was kept (a tenth), written. */
export interface Split { fresh: number; kept: number; again: number; out: number }
/** Something that was read for the run, whole as the run got it. `args` are those of the source's function. */
export interface Read { what: string; args: string[]; ms: number; answer?: unknown; error?: string }
export interface Lookup { name: string; input: unknown }
export interface Step {
  /** Milliseconds since the run began, and how long the answer took. */
  at: number;
  ms: number;
  /** What the lookups of the step before were refused with, if they were. */
  refused?: string[];
  /** The model that was asked, whose price counts; and who answered, when it says another name. */
  model?: string;
  by?: string;
  stop?: Anthropic.StopReason | null;
  text?: string;
  lookups?: Lookup[];
  tokens?: Split;
  usd?: number;
  error?: string;
}
export interface Trace {
  format: 1;
  loop: 'board' | 'verify';
  /** The id of the line in the run log. */
  id: string;
  /** For an eval: the case, and which try it was. */
  try?: number;
  startedAt: string;
  fingerprint: string;
  cap: number;
  company: SeedCompany;
  board: BoardRef | null;
  error: string | null;
  /** The company's own boards, which the verification loop takes as its word. */
  boards?: BoardRef[];
  reads: Read[];
  steps: Step[];
  /** As it went into the log. Null when the run broke off with an error of its own. */
  outcome: { verdict: string; found?: string | null; quote?: string; url?: string; reason: string; proof: string | null; usd: number; calls: number; tokens: Tokens; stopped?: Stopped } | null;
  seconds: number;
  /** What was left out to keep the file small, in words. A replay may then end differently. */
  cut: string[];
}
type Head = Pick<Trace, 'loop' | 'company' | 'cap'> & Partial<Pick<Trace, 'board' | 'error' | 'boards' | 'try'>>;
/** Where a finished trace goes. */
export type Keep = (t: Omit<Trace, 'id' | 'fingerprint'>) => void;

export const MAX_TRACE = 2_000_000;
const MAX_TEXT = 4000;

export const splitOf = (u: Partial<Anthropic.Usage> | null | undefined): Split => ({ fresh: u?.input_tokens ?? 0, kept: u?.cache_creation_input_tokens ?? 0, again: u?.cache_read_input_tokens ?? 0, out: u?.output_tokens ?? 0 });
export const usageOf = (t: Split) => ({ input_tokens: t.fresh, cache_creation_input_tokens: t.kept, cache_read_input_tokens: t.again, output_tokens: t.out });

/** Wraps what a run reads from and asks. Every function of `source` is recorded under its own name. */
export function tracer<S extends object>(head: Head, source: S, client: Client | undefined, keep: Keep | undefined) {
  if (!keep) return { source, client, done: () => {} };
  const t0 = Date.now(), reads: Read[] = [], steps: Step[] = [], asked = client ?? new Anthropic({ maxRetries: 3 });
  const reading = Object.fromEntries(Object.entries(source).map(([what, fn]) => [what, async (...args: string[]) => {
    const r: Read = { what, args, ms: 0 }, from = Date.now();
    reads.push(r);
    try { const a: unknown = await fn(...args); r.answer = structuredClone(a); return a; } catch (err) { r.error = String((err as Error).message).slice(0, 200); throw err; } finally { r.ms = Date.now() - from; }
  }])) as S;
  const create: Client['messages']['create'] = async (request) => {
    const from = Date.now(), s: Step = { at: from - t0, ms: 0 }, last = request.messages.at(-1)?.content;
    const refused = Array.isArray(last) ? last.flatMap((b) => (b.type === 'tool_result' && b.is_error ? [String(b.content).slice(0, 300)] : [])) : [];
    if (refused.length) s.refused = refused;
    steps.push(s);
    try {
      const res = await asked.messages.create(request), said = res.content ?? [], text = said.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
      Object.assign(s, { model: request.model, ...(res.model && res.model !== request.model ? { by: res.model } : {}), stop: res.stop_reason, ...(text ? { text: text.slice(0, MAX_TEXT) } : {}), lookups: said.flatMap((b) => (b.type === 'tool_use' ? [{ name: b.name, input: b.input }] : [])), tokens: splitOf(res.usage), usd: cost(request.model, res.usage) });
      return res;
    } catch (err) { s.error = String((err as Error).message).slice(0, 200); throw err; } finally { s.ms = Date.now() - from; }
  };
  return {
    source: reading, client: { messages: { create } } satisfies Client as Client,
    done(outcome: Trace['outcome']) { keep({ format: 1, startedAt: new Date(t0).toISOString(), board: null, error: null, ...head, reads, steps, outcome, seconds: Math.round((Date.now() - t0) / 1000), cut: [] }); },
  };
}

/** What looks like a key, whoever wrote it (in JSON a line break is the two characters \n, so a key may seem to follow a letter), and the keys this process was started with. */
const KEYS = /(?:\b|(?<=\\[nrtbf]))(?:sk-[A-Za-z0-9_-]{16,}|gh[a-z]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[a-z]-[A-Za-z0-9-]{10,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})|(?<=(?:\b|\\[nrtbf])Bearer )[A-Za-z0-9._~+/-]{12,}/g;
export function withoutKeys(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  for (const [name, v] of Object.entries(env)) if (v && v.length >= 8 && /KEY|TOKEN|SECRET|PASSWORD|DATABASE_URL/i.test(name)) out = out.replaceAll(JSON.stringify(v).slice(1, -1), '[key]');
  return out.replace(KEYS, '[key]');
}

/** The file's text: without keys, and never over `max` characters. The longest texts are cut first, and `cut` says so. */
export function printTrace(t: Trace, max = MAX_TRACE, env = process.env): string {
  const c = structuredClone(t), print = () => withoutKeys(JSON.stringify(c, null, 1), env) + '\n';
  let out = print();
  const texts = c.reads.flatMap((r) => { const a = r.answer as { text?: unknown } | undefined; return typeof a?.text === 'string' ? [{ r, a: a as { text: string } }] : []; }).sort((x, y) => y.a.text.length - x.a.text.length);
  for (const { r, a } of texts) {
    if (out.length <= max) return out;
    const was = a.text.length;
    if (was <= 20_000) break;
    a.text = `${a.text.slice(0, 20_000)}\n[cut here: ${was} characters]`;
    c.cut.push(`the text of ${r.args.join('/')}: ${was} characters, 20,000 kept`);
    out = print();
  }
  if (out.length <= max) return out;
  c.cut.push(`everything that was read: ${c.reads.length} pages and boards`);
  c.reads = c.reads.map(({ answer: _, ...r }) => ({ ...r, args: r.args.map((x) => x.slice(0, 500)) }));
  return print();
}

/** Writes traces to a folder, one file each: <id of the log line>.json, and -2, -3 for more tries of an eval case. */
export function keeper(dir: string | undefined, idOf: () => string, fingerprint: string): Keep | undefined {
  if (!dir) return undefined;
  fs.mkdirSync(dir, { recursive: true });
  return (t) => {
    const id = idOf(), file = path.join(dir, `${id}${(t.try ?? 1) > 1 ? `-${t.try}` : ''}.json`);
    // A trace that cannot be written must not cost the run its result.
    try { fs.writeFileSync(file, printTrace({ ...t, id, fingerprint })); } catch (err) { console.error(`No trace of ${id}: ${(err as Error).message}`); }
  };
}
