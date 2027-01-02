#!/usr/bin/env node
// Checks what companies say about where they hire (#302, docs/VERIFY-LOOP.md) and writes what it found
// to --out. It changes nothing: hand.ts does, in a job that has no Claude key.
//   node verify/run.ts companies|sample|evals --trigger schedule|manual [--log runs.jsonl] [--open-pr yes] [--out results.json] [--traces folder]

import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readSeed, readJobBoards, readVerifications } from '../src/catalog.ts';
import { itemAt } from '../src/sure.ts';
import { parseLog, spentIn, config as shared } from '../loop/log.ts';
import { readSwitch } from '../loop/switch.ts';
import { keeper, tracer } from '../loop/trace.ts';
import { investigation, live, proof } from './evidence.ts';
import { investigate, config, SYSTEM, TOOLS, MODEL } from './agent.ts';
import type { AskOptions } from '../loop/agent.ts';
import type { EvalRow, NewRow, RunRow } from '../loop/log.ts';
import type { Keep, Trace } from '../loop/trace.ts';
import type { Verdict } from './agent.ts';
import type { Page, Postings, Source } from './evidence.ts';
import type { Pulse } from '../../web/types.ts';
import type { BoardRef, SeedCompany } from '../src/types.ts';

/** A recorded page: what is left out gets its usual value in replay(). */
export interface Recording { pages: (Pick<Page, 'url' | 'text'> & Partial<Page>)[]; postings?: Postings }
export interface VerifyCase {
  id: string;
  about: string;
  company: SeedCompany;
  expect: { verdicts: Verdict[]; never?: Verdict[] };
  /** The company's own job boards, when a quote may come from one. */
  boards?: BoardRef[];
  /** The run it was made from (loop/record.ts). */
  from?: string;
  recorded: Recording;
}

const here = (f: string) => new URL(f, import.meta.url), DAY = 86_400_000;
export const caseFiles = () => fs.readdirSync(here('./cases/')).filter((f) => f.endsWith('.json')).sort();
export const readCase = (f: string): VerifyCase => JSON.parse(fs.readFileSync(here(`./cases/${f}`), 'utf8'));
/** Changes with the prompt, tools, model, rules or cases: older eval results then no longer count. */
export function fingerprint() {
  const h = crypto.createHash('sha256').update(JSON.stringify([SYSTEM, TOOLS, MODEL]));
  for (const f of ['./agent.ts', './evidence.ts', ...caseFiles().map((c) => `./cases/${c}`)]) h.update(fs.readFileSync(here(f)));
  return h.digest('hex').slice(0, 12);
}
export function evalState(rows: RunRow[], print = fingerprint(), cases = caseFiles().map((f) => f.replace(/\.json$/, ''))) {
  const latest = new Map(rows.filter((r) => r.kind === 'verify-eval' && r.fingerprint === print).map((r) => [r.company, r.result === 'pass']));
  const passed = cases.filter((c) => latest.get(c)).length;
  return { passed, total: cases.length, ok: cases.length > 0 && passed === cases.length };
}

const FLAGS = [/_policy_is_(hybrid|remote_friendly)_review_needed$/, /^worldwide_evidence_older_than_2024$/, /^large_enterprise_remote_roles_often_country_specific$/];
/** Why a company should be checked, most pressing first: 0 its sources disagree, 1 old evidence, 2 a large enterprise, 3 nothing settled, null no need. */
export function need(c: SeedCompany): number | null {
  const flags = c.data_quality_flags ?? [], i = FLAGS.findIndex((re) => flags.some((f) => re.test(f)));
  return i >= 0 ? i : c.worldwide_hiring?.status === 'requires_verification' ? 3 : null;
}
/** Who to check now. open: Map(id → open roles), so that companies people can apply to come first. */
export function queue(companies: SeedCompany[], { log = [], done = {}, open = new Map(), now = Date.now() }: { log?: RunRow[]; done?: Record<string, { on: string }>; open?: Map<string, number>; now?: number } = {}): SeedCompany[] {
  const last = new Map(log.filter((r) => r.kind === 'verify' && r.result !== 'stopped').map((r) => [r.company, Date.parse(r.at)]));
  const age = (d: number) => (now - d) / DAY;
  const rested = (at: number | undefined) => at === undefined || !(age(at) < config.restDays);
  return companies.flatMap((c) => {
    const why = need(c), check = Object.hasOwn(done, c.id) ? done[c.id] : undefined;
    return c.website && why !== null && rested(last.get(c.id)) && rested(check && Date.parse(check.on)) ? [{ c, why }] : [];
  }).sort((a, b) => a.why - b.why || (open.get(b.c.id) ?? 0) - (open.get(a.c.id) ?? 0) || a.c.id.localeCompare(b.c.id)).map(({ c }) => c);
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
export async function runCompany(company: SeedCompany, { boards = [], cap, allowed, trigger, mode, source = live, client, keep, attempt }: AskOptions & { boards?: BoardRef[]; trigger: string; mode: RunRow['mode']; source?: Source; keep?: Keep; attempt?: number }): Promise<NewRow> {
  const t0 = Date.now(), t = tracer({ loop: 'verify', company, boards, cap, ...(attempt ? { try: attempt } : {}) }, source, client, keep), inv = investigation(company, { source: t.source, boards, maxLookups: config.maxLookups });
  let end: Trace['outcome'] = null;
  try {
    const { usd, ...r } = await investigate(inv, { cap, allowed, ...(t.client ? { client: t.client } : {}) });
    // The page as it was when Claude read it; hand.ts reads it afresh.
    const at = (url: string) => inv.pages.find((p) => p.url === url || p.finalUrl === url);
    const p = r.verdict === 'unclear' ? null : proof({ company, boards, verdict: r.verdict, quote: r.quote, page: at(r.url) });
    end = { verdict: r.verdict, quote: r.quote, url: r.url, reason: r.reason, proof: p?.ok ? 'the quote is on the page' : null, usd, calls: r.calls, tokens: r.tokens, ...(r.stopped ? { stopped: r.stopped } : {}) };
    return { kind: 'verify', trigger, mode, company: company.id, was: company.worldwide_hiring?.status ?? null, ...r, usd: round(usd), proof: p?.ok ? 'the quote is on the page' : null, why: p && !p.ok ? p.why : null,
      result: r.stopped ? 'stopped' : 'checked', pr: null, owner: null, seconds: Math.round((Date.now() - t0) / 1000) };
  } finally { t.done(end); }
}

/** A source that answers from a case's recording. */
export const replay = (rec: Recording): Source => ({
  page: async (u) => { const p = rec.pages.find((x) => x.url.replace(/\/$/, '') === u.replace(/\/$/, '')); if (!p) throw new Error('HTTP 404'); return { finalUrl: p.url, day: null, links: [], ...p }; },
  postings: async () => rec.postings ?? { total: 0, roles: [], texts: [] },
});
/** null when the answer is what the case expects. A verdict on its `never` list fails whatever else is right. */
export function judge(c: Pick<VerifyCase, 'expect'>, r: Pick<RunRow, 'verdict' | 'proof' | 'why' | 'stopped'>): string | null {
  if (r.stopped) return `stopped: ${r.stopped}`;
  if ((c.expect.never ?? []).includes(r.verdict as Verdict)) return `said ${r.verdict}, which would mislead`;
  if (!c.expect.verdicts.includes(r.verdict as Verdict)) return `said ${r.verdict}, expected ${c.expect.verdicts.join(' or ')}`;
  return r.verdict !== 'unclear' && !r.proof ? `right, but not proven: ${r.why}` : null;
}
/** Passes on the first try, or on both of two more. */
export async function runCase(c: VerifyCase, { cap, allowed, client, trigger, print, keep }: AskOptions & { trigger: string; print: string; keep?: Keep }): Promise<EvalRow> {
  const row = { kind: 'verify-eval', trigger, mode: 'eval', company: c.id, model: null, usd: 0, calls: 0, tokens: { in: 0, out: 0 }, fingerprint: print, tries: [] as string[] } as EvalRow;
  for (let t = 0; t < 3; t++) {
    const r = await runCompany(c.company, { cap: cap - row.usd, allowed, trigger, mode: 'eval', boards: c.boards ?? [], source: replay(c.recorded), client, keep, attempt: t + 1 }), wrong = judge(c, r);
    Object.assign(row, { model: r.model, usd: round(row.usd + r.usd), calls: row.calls + r.calls, tokens: { in: row.tokens.in + r.tokens.in, out: row.tokens.out + r.tokens.out }, verdict: r.verdict, reason: r.reason });
    row.tries.push(wrong ?? 'pass');
    if (r.stopped || (t === 0 && !wrong) || (t > 0 && wrong)) break;
  }
  return { ...row, result: row.tries[0] === 'pass' || (row.tries.length === 3 && row.tries.slice(1).every((x) => x === 'pass')) ? 'pass' : 'fail' };
}

export const mine = (rows: RunRow[]) => rows.filter((r) => r.kind === 'verify' || r.kind === 'verify-eval');
/** What is left this month: this loop's own allowance, and the one it shares with the job board loop. */
export const left = (rows: RunRow[], month: string) => Math.min(config.usdPerMonth - spentIn(mine(rows), month), shared.usdPerMonth - spentIn(rows, month));

async function main() {
  const o: Record<string, string | undefined> = { what: process.argv[2] };
  for (let i = 3; i < process.argv.length; i += 2) o[itemAt(process.argv, i).replace(/^--/, '')] = process.argv[i + 1];
  const log = o.log && fs.existsSync(o.log) ? parseLog(fs.readFileSync(o.log, 'utf8')) : [];
  const trigger = String(o.trigger ?? 'manual'), print = fingerprint(), stamp = new Date().toISOString(), rows: RunRow[] = [];
  const nextId = () => `v${stamp.slice(0, 16).replace(/[-T:]/g, '')}-${rows.length + 1}`, keep = keeper(o.traces, nextId, print);
  const save = () => fs.writeFileSync(o.out ?? 'results.json', JSON.stringify(rows, null, 1));
  const add = (r: NewRow) => { rows.push({ id: nextId(), at: new Date().toISOString(), ...r, fingerprint: print, run: process.env.RUN_URL ?? null }); save(); console.log(`${r.company}: ${r.verdict} | ${r.result} | $${r.usd.toFixed(3)} | ${r.tries ? r.tries.join('; ') : r.proof ?? r.why ?? r.reason}`); };
  save();
  const read = () => readSwitch({ prefix: config.label });
  const first = await read();
  if (first === 'off') return console.log('The switch is off. Nothing was started.');
  if (!process.env.ANTHROPIC_API_KEY) return console.log('No ANTHROPIC_API_KEY: add it as a repository secret. Nothing was started.');
  const allowed = async () => (await read()) !== 'off';
  const room = () => { const n = left([...log, ...rows], stamp.slice(0, 7)); if (n >= config.usdPerRun) return true; console.log(`Paused: $${n.toFixed(2)} of this month's allowance is left.`); return false; };

  if (o.what === 'evals') {
    for (const f of caseFiles()) {
      if (!room() || !(await allowed())) break;
      add(await runCase(readCase(f), { cap: config.usdPerRun, allowed, trigger, print, keep }));
      if (rows.at(-1)?.tries?.at(-1) === 'stopped: api_error') break;
    }
    return console.log(`${rows.filter((r) => r.result === 'pass').length} of ${caseFiles().length} cases passed.`);
  }
  if (o.what !== 'companies' && o.what !== 'sample') throw new Error('Say what to run: companies, sample or evals');
  const e = evalState(log, print);
  let mode = first;
  if (mode === 'pr' && !e.ok) { console.log(`Looking only: ${e.passed} of ${e.total} eval cases pass on this version.`); mode = 'diagnose'; }
  if (mode === 'pr' && o['open-pr'] === 'yes') { console.log('Looking only: a draft of this loop is still waiting for the owner.'); mode = 'diagnose'; }
  if (trigger === 'schedule' && (!e.ok || o['open-pr'] === 'yes')) return console.log('The schedule waits: every eval case has to pass, and no draft may be open.');
  const pulse: Pulse = await (await fetch(`${shared.site}/api/pulse`, { signal: AbortSignal.timeout(60_000) })).json();
  const boards = readJobBoards(), open = new Map(pulse.companies.map((c) => [c.id, c.open ?? 0])); // only companies the site shows
  let list = queue(readSeed().filter((c) => open.has(c.id)), { log, done: readVerifications(), open });
  if (o.what === 'sample') { // measured before it may propose anything (#596): the companies drawn beforehand, and never a draft
    mode = 'diagnose';
    const { readSample, waiting } = await import('./sample.ts'), sample = readSample(), seed = new Map(readSeed().map((c) => [c.id, c]));
    if (!sample) return console.log('There is no sample: node verify/sample.ts draw');
    list = waiting(sample, log).flatMap((id) => seed.get(id) ?? []);
  }
  console.log(`${list.length} companies to check; ${Math.min(list.length, config.maxCompaniesPerStart)} now (${mode}).`);
  for (const c of list.slice(0, config.maxCompaniesPerStart)) {
    if (!room() || !(await allowed())) break;
    const r = await runCompany(c, { boards: boards[c.id]?.boards ?? [], cap: config.usdPerRun, allowed, trigger, mode, keep });
    if (mode === 'pr' && r.proof) r.result = 'ready';
    add(r);
    if (r.stopped === 'api_error') break;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
