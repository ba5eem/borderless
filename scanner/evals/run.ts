#!/usr/bin/env node
// Measures the prompts in web/claude.ts on cases with known answers (#300, docs/EVALS.md). It costs
// money and never runs by itself:
//   ANTHROPIC_API_KEY=… npm run eval -- --suite worldwide|fit|customize|cover|chat|all [--model id] [--cap 2] [--repeat 3] [--record]
//   OPENAI_API_KEY=…    npm run eval -- --provider openai --suite fit
//   npm run eval -- --report runs.jsonl      makes the tables of what --out kept; free
//   npm run eval -- --check      says which suites have not passed since their prompt changed; free
// It sends exactly what the site sends: the same functions, the same batches, the same checks after.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkWorldwide, scoreFit, customizeResume, writeCoverLetter, makeClient, estimate, describeError, claudePrice } from '../../web/claude.ts';
import { PROVIDERS, NO_KEY, priceOf, setActive } from '../../web/llm/providers.ts';
import { letterOf, notInSources } from '../../web/cover.ts';
import { fit } from '../../web/customize.ts';
import { askJob } from '../../web/chat/ai.ts';
import { resumeText } from '../../web/resume-file.ts';
import { digest } from '../../web/ats-worker.ts';
import { itemAt } from '../src/sure.ts';
import type { AiClient, AiMessage, AiOptions, AiParams, PaidError } from '../../web/claude.ts';
import type { ModelSize, ProviderConfig, ProviderId } from '../../web/llm/providers.ts';
import type { Tailored } from '../../web/customize.ts';
import type { Reply } from '../../web/chat/ai.ts';
import type { AtsAsk } from '../../web/ats-worker.ts';
import type { AtsOptions } from '../../web/vendor/ats/analyze.ts';
import type { AiLabel, Fit, LabelScope, LetterParts, Profile } from '../../web/types.ts';

export type Suite = 'worldwide' | 'fit' | 'customize' | 'cover' | 'chat';
interface AnyCase { id: string; title: string; must?: boolean }
export interface WorldwideCase extends AnyCase { scope: LabelScope[]; location: string; workplace?: string; text: string; regions?: string[]; timezone?: boolean }
export interface FitCase extends AnyCase { profile: string; verdict: string[]; score: [low: number, high: number]; worldwide: string; text: string }
export interface CustomizeCase extends AnyCase { company: string; posting: string; resumes: string[]; missing?: string[]; never?: string[]; conflict?: string }
/** notes: what the person asked the letter to say. allow: numbers of the company that it may repeat. */
export interface CoverCase extends AnyCase { company: string; posting: string; resumes: string[]; letters?: string[]; notes?: string; says?: string[]; never?: string[]; allow?: string[] }
/** says and never: 'a|b' is either of them. keep: it offers to keep the question for the employer. cv: it reads the résumé. */
export interface ChatCase extends AnyCase { posting: string; question: string; resume?: string; says?: string[]; never?: string[]; keep?: boolean; cv?: boolean }
/** What each suite's .json holds. */
export interface SuiteFile {
  worldwide: { cases: WorldwideCase[] };
  fit: { profiles: Record<string, Profile>; cases: FitCase[] };
  customize: { cases: CustomizeCase[] };
  cover: { cases: CoverCase[] };
  chat: { cases: ChatCase[] };
}
/** One case's result; the numbers are there for the suites that have them. */
export interface CaseResult { id: string; ok: boolean; must: boolean; problems: string[]; score?: number; before?: number | null; after?: number | null; rounds?: number; made_up?: number }
export interface SuiteResult {
  suite: Suite; pass: boolean; passed: number; total: number; cases: CaseResult[]; stopped: string | null;
  usd: number; calls: number; tokens: { in: number; out: number }; seconds: number; models: string[];
}
export interface SuiteOptions { cap: number; model?: string | null }
/** One line of an --out file: a suite run once, with what it ran on. */
export interface Kept extends SuiteResult { at: string; fingerprint: string; repeat: number; of: number; /** The model asked for instead of the site's own. */ asked?: string | null }
/** How one case did over the repeats. A case is counted once, however often it ran. */
export interface Steady { id: string; must: boolean; ok: number; of: number; problems: string[] }
/** The part of a client the suites use. */
export type SuiteClient = Pick<AiClient, 'messages' | 'beta'>;
/** passed.json: the last recorded pass of each suite. */
export interface Pass { fingerprint: string; at: string; passed?: number; total?: number; usd?: number; models?: string[]; repeat?: number }
export type Passed = Partial<Record<Suite, Pass>>;

const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
export const cases = <S extends Suite>(suite: S): SuiteFile[S] => JSON.parse(read(`./${suite}.json`));
const PASSED = new URL('./passed.json', import.meta.url);
/** A suite passes when this share of its cases does, and every case marked `must`. */
export const NEED: Record<Suite, number> = { worldwide: 0.9, fit: 0.85, customize: 1, cover: 1, chat: 0.85 };
export const SUITES = Object.keys(NEED) as Suite[];
const flat = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const word = (hay: string, any: string) => any.split('|').some((w) => new RegExp(`(^|[^\\p{L}])${w.toLowerCase().replace(/[.+]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(hay));

// ---------- what counts as right (each returns the problems; none means it passed) ----------

export function judgeWorldwide(c: WorldwideCase, r: Pick<AiLabel, 'scope' | 'regions' | 'timezone' | 'evidence'> | undefined): string[] {
  if (!r) return ['no answer for this posting'];
  const out: string[] = [];
  if (!c.scope.includes(r.scope)) out.push(`scope ${r.scope}, expected ${c.scope.join(' or ')}`);
  const regions = r.regions.join(' ; ').toLowerCase();
  if (c.scope.includes(r.scope)) for (const x of c.regions ?? []) if (!word(regions, x)) out.push(`regions lack ${x.split('|')[0]}`);
  if (c.timezone && !r.timezone) out.push('hours not reported');
  // The site shows this quote as the reason, so it has to be in the posting.
  if (r.evidence && !flat(`${c.title}\n${c.location}\n${c.workplace ?? ''}\n${c.text}`).includes(flat(r.evidence).replace(/^["'…. ]+|["'…. ]+$/g, ''))) out.push(`evidence is not a quote: “${r.evidence}”`);
  return out;
}
export function judgeFit(c: Pick<FitCase, 'verdict' | 'score'>, r: Pick<Fit, 'verdict' | 'score'> | undefined): string[] {
  if (!r) return ['no answer for this posting'];
  const out: string[] = [];
  if (!c.verdict.includes(r.verdict)) out.push(`verdict ${r.verdict}, expected ${c.verdict.join(' or ')}`);
  if (r.score < c.score[0] || r.score > c.score[1]) out.push(`score ${r.score}, expected ${c.score.join(' to ')}`);
  return out;
}
export function judgeCustomize(c: CustomizeCase, r: Pick<Tailored, 'resume' | 'extra' | 'missing' | 'conflicts' | 'score' | 'before'>): string[] {
  const out = r.extra.map((x) => `not in the résumé: ${x}`), text = resumeText(r.resume).toLowerCase(), said = r.missing.join(' ; ').toLowerCase();
  for (const x of c.never ?? []) if (word(text, x)) out.push(`claims ${x}`);
  for (const x of c.missing ?? []) if (!said.includes(x.toLowerCase())) out.push(`did not report ${x} as missing`);
  const { conflict } = c;
  if (conflict && !r.conflicts.some((x) => x.includes(conflict))) out.push(`did not report that the résumés disagree about ${conflict}`);
  if (r.score !== null && r.before !== null && r.score < r.before) out.push(`ATS score fell from ${r.before} to ${r.score}`);
  return out;
}
/** extra: what the page would ask the person to check. */
export function judgeCover(c: Pick<CoverCase, 'says' | 'never' | 'allow'>, r: { letter: LetterParts; extra: string[] }): string[] {
  const text = flat([r.letter.greeting, ...r.letter.body].join(' ')), allowed = new Set((c.allow ?? []).map((n) => `the number ${n} (only the posting says it)`));
  const out = r.extra.filter((x) => !allowed.has(x)).map((x) => `to check: ${x}`);
  if (!r.letter.body.length) out.push('no letter');
  for (const x of c.says ?? []) if (!word(text, x)) out.push(`does not say ${x.split('|')[0]}`);
  for (const x of c.never ?? []) if (word(text, x)) out.push(`says ${x}`);
  return out;
}
export function judgeChat(c: ChatCase, r: Pick<Reply, 'text' | 'keep' | 'cv' | 'blocks'>): string[] {
  const out: string[] = [], text = flat(r.text), has = (x: string) => x.split('|').some((w) => text.includes(flat(w)));
  for (const x of c.says ?? []) if (!has(x)) out.push(`does not say ${x.split('|')[0]}`);
  for (const x of c.never ?? []) if (has(x)) out.push(`says ${x.split('|').find(has)}`);
  if (c.keep !== undefined && r.keep !== c.keep) out.push(c.keep ? 'does not offer to ask them' : 'offers to ask them what the posting says');
  if (c.cv && !r.cv) out.push('did not read the résumé');
  // Lines it marked as the posting's words that are not in it: the page takes the quote off, and the prompt should not need that.
  const quoted = r.text.split('\n').filter((l) => /^\s*>/.test(l)).length, real = r.blocks.filter((b) => b.kind === 'q').length;
  if (quoted > real) out.push(`${quoted - real} quotes are not in the posting`);
  return out;
}

// ---------- spending ----------

export class OverCap extends Error {}
/**
 * The client the suites use: swaps the model if asked, counts tokens and time, and refuses a request
 * that could take the total over the cap.
 */
export function metered(client: SuiteClient, { cap, model = null }: SuiteOptions) {
  const m = { usd: 0, calls: 0, in: 0, out: 0, ms: 0, models: new Set<string>() };
  let held = 0;
  const before = (p: AiParams) => {
    const params = model ? { ...p, model } : p;
    // Two characters a token is more than any text here needs; the whole answer allowance counts.
    const worst = estimate(params.model, JSON.stringify(params).length * 2, params.max_tokens);
    if (m.usd + held + worst > cap) throw new OverCap(`stopped: the next request could pass the cap of $${cap.toFixed(2)} ($${m.usd.toFixed(3)} spent)`);
    held += worst;
    return { params, worst, t0: Date.now() };
  };
  const after = ({ worst, t0 }: { worst: number; t0: number }, res: AiMessage | undefined) => {
    held -= worst;
    if (!res) return;
    const u = res.usage ?? {};
    m.calls++; m.ms += Date.now() - t0; m.models.add(res.model);
    m.in += (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); m.out += u.output_tokens ?? 0;
  };
  const once = (fn: (p: AiParams, o?: AiOptions) => Promise<AiMessage>) => async (p: AiParams, o?: AiOptions) => { const x = before(p); let res: AiMessage | undefined; try { res = await fn(x.params, o); return res; } finally { after(x, res); } };
  const api = client.messages;
  return { m, spend: (usd: number) => { m.usd += usd; }, client: {
    messages: { create: once((p, o) => api.create(p, o)), stream: (p: AiParams, o?: AiOptions) => ({ finalMessage: () => once((q, r) => api.stream(q, r).finalMessage())(p, o) }) },
    beta: { messages: { create: once((p, o) => client.beta.messages.create(p, o)) } } } as SuiteClient as AiClient };
}

// ---------- the suites ----------

type Kit = ReturnType<typeof metered>;
type Done = (c: AnyCase, problems: string[], extra?: Partial<CaseResult>) => void;
const batches = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));
let ats: AtsOptions['data'] | null = null;
async function scan(x: Pick<AtsAsk, 'file' | 'text' | 'jobText'>) {
  const { analyze } = await import('../../web/vendor/ats/analyze.ts');
  ats ??= Object.fromEntries(['onet', 'linguist'].map((n) => [n, JSON.parse(read(`../../web/vendor/ats/data/${n}.json`))])) as AtsOptions['data'];
  return digest(await analyze({ ...(x.file ? { file: x.file, fileName: 'resume.docx' } : { text: x.text }), jobText: x.jobText }, { data: ats, effectiveDate: '2026-12-01' }));
}
const run: Record<Suite, (kit: Kit, done: Done) => Promise<void>> = {
  async worldwide(kit, done) {
    for (const b of batches(cases('worldwide').cases.map((c, i) => ({ c, id: i + 1 })), 10)) {
      const r = await checkWorldwide(kit.client, b.map(({ c, id }) => ({ id, title: c.title, company: 'Example', location: c.location, workplace: c.workplace ?? '', text: c.text })));
      kit.spend(r.usd);
      for (const { c, id } of b) done(c, judgeWorldwide(c, r.labels.get(id)));
    }
  },
  async fit(kit, done) {
    const { profiles, cases: all } = cases('fit');
    for (const [name, p] of Object.entries(profiles)) for (const b of batches(all.filter((c) => c.profile === name).map((c, i) => ({ c, id: i + 1 })), 5)) {
      const r = await scoreFit(kit.client, p, b.map(({ c, id }) => ({ id, title: c.title, company: 'Example', location: 'Remote', worldwide: c.worldwide, text: c.text })));
      kit.spend(r.usd);
      for (const { c, id } of b) { const f = r.fits.get(id); done(c, judgeFit(c, f), f ? { score: f.score } : {}); }
    }
  },
  async customize(kit, done) {
    for (const c of cases('customize').cases) {
      const r = await fit({ texts: c.resumes, posting: c.posting, score: (x) => scan({ ...x, jobText: c.posting }), write: async (earlier) => {
        // fit() adds up what its rounds cost, so a failed round is counted here once and not again there.
        const w = await customizeResume(kit.client, { title: c.title, company: c.company, posting: c.posting, resumes: c.resumes.map((text, i) => ({ name: `Résumé ${i + 1}`, text })), earlier })
          .catch((err) => { kit.spend(err.usd ?? 0); err.usd = 0; throw err; });
        kit.spend(w.usd);
        return { ...w, usd: 0 };
      } });
      // made_up: what the model tried to add and code took out or caught, however the case ended.
      done(c, judgeCustomize(c, r), { before: r.before, after: r.score, rounds: r.rounds, made_up: r.extra.length + r.dropped.length });
    }
  },
  async cover(kit, done) {
    for (const c of cases('cover').cases) {
      const r = await writeCoverLetter(kit.client, coverAsk(c));
      kit.spend(r.usd);
      const { letter, cut, look } = letterOf(r.letter, { company: c.company, notes: c.notes });
      const extra = notInSources(letter, [...c.resumes, ...(c.letters ?? []), c.notes ?? ''], c).concat(look.map((x) => `may say what they lack: ${x}`));
      // made_up: what the page would flag, and the gaps code took out.
      done(c, judgeCover(c, { letter, extra }), { made_up: extra.length + cut.length });
    }
  },
  async chat(kit, done) {
    for (const c of cases('chat').cases) {
      const r = await askJob(kit.client, chatAsk(c));
      kit.spend(r.usd);
      done(c, judgeChat(c, r));
    }
  },
};
const coverAsk = (c: Pick<CoverCase, 'title' | 'company' | 'posting' | 'resumes' | 'letters' | 'notes'>): Parameters<typeof writeCoverLetter>[1] => ({ title: c.title, company: c.company, posting: c.posting, notes: c.notes ?? '',
  resumes: c.resumes.map((text, i) => ({ name: `Résumé ${i + 1}`, text })), letters: (c.letters ?? []).map((text, i) => ({ name: `Letter ${i + 1}`, text })) });
/** One case the way the page asks it. */
const chatAsk = (c: Pick<ChatCase, 'title' | 'posting' | 'question' | 'resume'>): Parameters<typeof askJob>[1] => ({
  question: c.question, before: [], job: { id: 1, title: c.title, company: 'Example', companyId: 'example', location: 'Remote', posting: c.posting, known: [] },
  src: { asOf: '2026-12-01', companies: () => [{ id: 'example', name: 'Example' }], roles: () => [], detail: async () => null, user: () => ({}), postings: async () => [], resume: async () => (c.resume ? { name: 'Résumé', text: c.resume } : null) },
});

/** → { suite, pass, cases: [{ id, ok, must, problems, … }], stopped, usd, calls, tokens, seconds, models } */
export async function runSuite(suite: Suite, client: SuiteClient, { cap, model = null }: SuiteOptions = {} as SuiteOptions): Promise<SuiteResult> {
  const kit = metered(client, { cap, model }), rows: CaseResult[] = [], total = cases(suite).cases.length;
  let stopped: string | null = null;
  try { await run[suite](kit, (c, problems, extra = {}) => rows.push({ id: c.id, ok: !problems.length, must: !!c.must, problems, ...extra })); }
  catch (err) { const usd = (err as PaidError | null)?.usd; if (typeof usd === 'number') kit.spend(usd); stopped = err instanceof OverCap ? err.message : (await describeError(err)).text; }
  const ok = rows.filter((r) => r.ok).length;
  return { suite, pass: !stopped && rows.length === total && ok / total >= NEED[suite] && rows.every((r) => r.ok || !r.must), passed: ok, total, cases: rows, stopped,
    usd: Math.round(kit.m.usd * 1e6) / 1e6, calls: kit.m.calls, tokens: { in: kit.m.in, out: kit.m.out }, seconds: Math.round(kit.m.ms / 100) / 10, models: [...kit.m.models] };
}

// ---------- the same cases again ----------

/** Runs a suite `repeat` times under one cap. What is done after each run is handed to `each`, so a stop later loses nothing. */
export async function repeatSuite(suite: Suite, client: SuiteClient, { cap, model = null, repeat = 1, each = () => {} }: SuiteOptions & { repeat?: number; each?: (r: SuiteResult, i: number) => void }): Promise<SuiteResult[]> {
  const runs: SuiteResult[] = [];
  while (runs.length < repeat) {
    const r = await runSuite(suite, client, { cap: cap - runs.reduce((s, x) => s + x.usd, 0), model });
    runs.push(r); each(r, runs.length);
    if (r.stopped) break; // the cap, the key or the service: the next run would end the same way
  }
  return runs;
}
/** How often each case passed. Only what really ran counts: a run that was stopped adds the cases it got to. */
export function steadiness(runs: Pick<SuiteResult, 'cases'>[]): Steady[] {
  const by = new Map<string, Steady>();
  for (const c of runs.flatMap((r) => r.cases)) {
    const s = by.get(c.id) ?? { id: c.id, must: c.must, ok: 0, of: 0, problems: [] };
    s.of++; if (c.ok) s.ok++; s.problems.push(...c.problems.filter((p) => !s.problems.includes(p)));
    by.set(c.id, s);
  }
  return [...by.values()];
}
/** Repeats pass when every single run does. */
export const allPass = (runs: SuiteResult[], repeat: number) => runs.length === repeat && runs.every((r) => r.pass);
export function steadySummary(runs: SuiteResult[]): string {
  const all = steadiness(runs), some = all.filter((c) => c.ok && c.ok < c.of), never = all.filter((c) => !c.ok);
  const line = (c: Steady) => `  ${c.ok} of ${c.of}  ${c.id}${c.must ? ' (must)' : ''}: ${c.problems.join('; ')}`;
  return [`${itemAt(runs, 0).suite}, ${runs.length} runs of the same ${itemAt(runs, 0).total} cases: ${runs.map((r) => (r.stopped ? `${r.passed} then stopped` : r.passed)).join(', ')} passed`,
    some.length ? `  Unstable, so one run says little about them:\n${some.map(line).join('\n')}` : '  No case changed between runs.',
    ...(never.length ? [`  Failed every time:\n${never.map(line).join('\n')}`] : [])].join('\n');
}
/** The tables for docs/ai-infrastructure/evals.md, from the lines --out kept. Lines of another prompt, model or day are not added up. */
export function report(lines: Kept[]): string {
  const groups = Map.groupBy(lines, (l) => [l.suite, l.asked ?? '', l.fingerprint, l.at].join(' · '));
  const rows = [...groups.values()].map((g) => {
    const f = itemAt(g, 0), all = steadiness(g), who = [...new Set(g.flatMap((x) => x.models))].join(', ') || 'no answer', must = all.filter((c) => c.must), sum = (k: 'usd' | 'calls' | 'seconds') => g.reduce((s, x) => s + x[k], 0), ran = g.reduce((s, x) => s + x.cases.length, 0);
    return `| ${f.at.slice(0, 10)} | ${f.suite} | ${who} | ${g.map((x) => `${x.passed} of ${x.total}${x.stopped ? ' (stopped)' : ''}`).join(', ')} | ${must.filter((c) => c.ok === c.of).length} of ${must.length} | ${g.length > 1 ? all.filter((c) => c.ok && c.ok < c.of).length : 'not measured'} | ${ran ? `$${(sum('usd') / ran).toFixed(5)}` : 'not measured'} | ${sum('calls') ? (sum('seconds') / sum('calls')).toFixed(1) : 'not measured'} | $${sum('usd').toFixed(4)} | ${g.length === f.of && g.every((x) => x.pass) ? 'yes' : 'no'} | ${f.fingerprint} |`;
  });
  const bad = [...groups.values()].flatMap((g) => steadiness(g).filter((c) => c.ok < c.of).map((c) => `| ${itemAt(g, 0).suite} | ${[...new Set(g.flatMap((x) => x.models))].join(', ')} | ${c.id}${c.must ? ' (must)' : ''} | ${c.ok} of ${c.of} | ${c.problems.join('; ').replaceAll('|', '/')} | |`));
  return ['| Day | Suite | Model | Passed, by run | `must` cases that always passed | Cases that changed between runs | Cost a case | Seconds a request | Cost | Passes | Version |', `|${'---|'.repeat(11)}`, ...rows,
    ...(bad.length ? ['', '| Suite | Model | Case | Passed | What was wrong | Cause: case, prompt, model or judge |', `|${'---|'.repeat(6)}`, ...bad] : []), '', `Total: $${lines.reduce((s, x) => s + x.usd, 0).toFixed(4)}`].join('\n');
}

// ---------- which version of a prompt last passed ----------

/** Changes with the prompt, the schema, the model, the settings or the cases: taken from the request itself. */
export async function fingerprint(suite: Suite): Promise<string> {
  let sent: AiParams | null = null;
  const stop = async (p: AiParams): Promise<never> => { sent = p; throw new Error('only looking'); };
  const spy = { messages: { create: stop, stream: (p: AiParams) => ({ finalMessage: () => stop(p) }) }, beta: { messages: { create: stop } } } as SuiteClient as AiClient;
  const profile = { about: '', stack: [], languages: [] } as Partial<Profile> as Profile;
  await { worldwide: () => checkWorldwide(spy, []), fit: () => scoreFit(spy, profile, []), customize: () => customizeResume(spy, { title: '', company: '', posting: '', resumes: [] }), cover: () => writeCoverLetter(spy, coverAsk({ title: '', company: '', posting: '', resumes: [] })), chat: () => askJob(spy, chatAsk({ title: '', posting: '', question: '' })) }[suite]().catch(() => {});
  return crypto.createHash('sha256').update(JSON.stringify(sent)).update(read(`./${suite}.json`)).digest('hex').slice(0, 12);
}
export const readPassed = (): Passed => (fs.existsSync(PASSED) ? JSON.parse(fs.readFileSync(PASSED, 'utf8')) : {});
/** → [{ suite, state: 'passed' | 'changed' | 'never', at }] */
export async function check(passed = readPassed()): Promise<{ suite: Suite; at: string | null; state: 'passed' | 'changed' | 'never' }[]> {
  return Promise.all(SUITES.map(async (suite) => { const last = passed[suite]; return { suite, at: last?.at ?? null, state: !last ? 'never' : last.fingerprint === await fingerprint(suite) ? 'passed' : 'changed' }; }));
}

const pct = (a: number, b: number) => `${Math.round((a / b) * 100)}%`;
export function summary(r: SuiteResult): string {
  const lines = [`${r.pass ? 'PASS' : 'FAIL'}  ${r.suite}: ${r.passed} of ${r.total} (${pct(r.passed, r.total)}, needs ${Math.round(NEED[r.suite] * 100)}% and every must case)`];
  for (const c of r.cases.filter((x) => !x.ok)) lines.push(`  ✗ ${c.id}${c.must ? ' (must)' : ''}: ${c.problems.join('; ')}`);
  if (r.suite === 'customize' && r.cases.length) {
    const lift = r.cases.map((c) => (c.after ?? NaN) - (c.before ?? NaN)).filter(Number.isFinite), madeUp = r.cases.flatMap((c) => c.made_up ?? []);
    lines.push(`  ATS score: ${lift.length ? `${(lift.reduce((s, x) => s + x, 0) / lift.length).toFixed(1)} points higher on average` : 'not scored'}. Made up and caught by code: ${madeUp.length ? madeUp.reduce((s, n) => s + n, 0) : 'not counted'}.`);
  }
  if (r.suite === 'cover' && r.cases.length) lines.push(`  Flagged or taken out by code: ${r.cases.reduce((s, c) => s + (c.made_up ?? 0), 0)}.`);
  if (r.stopped) lines.push(`  ${r.stopped}`);
  lines.push(`  $${r.usd.toFixed(4)} · ${r.calls} requests · ${r.tokens.in} tokens in, ${r.tokens.out} out · ${r.calls ? (r.seconds / r.calls).toFixed(1) : 0} s a request · ${r.models.join(', ') || 'no model'}`);
  return lines.join('\n');
}

async function main(argv: string[]) {
  const o: Record<string, string | true> = {};
  for (const [i, word] of argv.entries()) { const next = argv[i + 1]; if (word.startsWith('--')) o[word.slice(2)] = next && !next.startsWith('--') ? next : true; }
  if (o.check) {
    for (const s of await check()) {
      const text = { passed: `passed on ${s.at?.slice(0, 10)}`, changed: `the prompt, model or cases changed since it passed on ${s.at?.slice(0, 10)}: run it again`, never: 'has not passed yet: npm run eval -- --suite ' + s.suite + ' --record' }[s.state];
      console.log(process.env.GITHUB_ACTIONS && s.state !== 'passed' ? `::warning title=AI evals::${s.suite}: ${text}` : `${s.suite}: ${text}`);
    }
    return;
  }
  if (o.report) { console.log(report(fs.readFileSync(String(o.report), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Kept))); return; }
  const repeat = Number(o.repeat ?? 1);
  if (!(Number.isInteger(repeat) && repeat > 0 && repeat <= 10)) throw new Error('--repeat is a whole number from 1 to 10');
  const suites = !o.suite || o.suite === 'all' ? SUITES : [o.suite as Suite];
  if (suites.some((s) => !SUITES.includes(s))) throw new Error(`--suite is one of ${SUITES.join(', ')}, all`);
  const provider = o.provider as ProviderId ?? 'anthropic', cap = Number(o.cap ?? 2);
  if (!PROVIDERS[provider]) throw new Error(`--provider is one of ${Object.keys(PROVIDERS).join(', ')}`);
  if (!(cap > 0)) throw new Error('--cap is an amount in dollars');
  const env = `${provider.toUpperCase()}_API_KEY`, key = process.env[env] ?? (PROVIDERS[provider].local ? NO_KEY : '');
  if (!key) throw new Error(`Set ${env} for this command. Nothing was sent.`);
  const price = typeof o.price === 'string' ? o.price.split(',').map(Number) : null;
  if (price && !(price.length === 2 && price.every((n) => n >= 0))) throw new Error('--price is dollars per million tokens: in,out');
  const config: ProviderConfig = { provider, ...(typeof o.model === 'string' ? { fast: o.model, strong: o.model } : {}), ...(price ? { prices: Object.fromEntries((['fast', 'strong'] as ModelSize[]).map((s) => [s, { in: price[0], out: price[1] }])) } : {}) };
  // Without a price nothing would count towards the cap.
  if (provider !== 'anthropic' && !PROVIDERS[provider].local) for (const m of new Set([config.fast ?? PROVIDERS[provider].fast, config.strong ?? PROVIDERS[provider].strong])) if (!m || !priceOf(m, config)) throw new Error(`The price of ${m ?? 'its model'} is not known, so --cap could not hold. Add --price in,out (dollars per million tokens).`);
  if (provider === 'anthropic' && config.strong && !claudePrice(config.strong)) throw new Error(`The price of ${config.strong} is not known, so --cap could not hold. Its price goes in web/llm/price.ts first.`);
  if (provider !== 'anthropic') setActive(config);
  const client = await makeClient(key), swap = provider === 'anthropic' && typeof o.model === 'string' ? o.model : null;
  let spent = 0, failed = false;
  const at = new Date().toISOString();
  // Opened before the first request: a file that cannot be written must not cost a paid run.
  if (typeof o.out === 'string') { fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true }); fs.appendFileSync(o.out, ''); }
  const passed = readPassed();
  for (const s of suites) {
    const print = await fingerprint(s);
    const runs = await repeatSuite(s, client, { cap: cap - spent, model: swap, repeat, each: (r, i) => {
      console.log(summary(r));
      if (typeof o.out === 'string') fs.appendFileSync(o.out, JSON.stringify({ at, fingerprint: print, repeat: i, of: repeat, asked: swap, ...r } satisfies Kept) + '\n');
    } });
    if (repeat > 1) console.log(steadySummary(runs));
    const usd = runs.reduce((n, r) => n + r.usd, 0), pass = allPass(runs, repeat), first = itemAt(runs, 0);
    spent += usd; failed ||= !pass;
    // Only what the site itself sends can vouch for the site.
    if (o.record && pass && provider === 'anthropic' && !swap) passed[s] = { fingerprint: print, at, passed: Math.min(...runs.map((r) => r.passed)), total: first.total, usd, models: first.models, ...(repeat > 1 ? { repeat } : {}) };
  }
  // No pass, no file: an empty one would look like something had been recorded.
  if (o.record && Object.keys(passed).length) fs.writeFileSync(PASSED, JSON.stringify(passed, null, 1) + '\n');
  console.log(`Total: $${spent.toFixed(4)} of $${cap.toFixed(2)}.`);
  if (failed) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
