#!/usr/bin/env node
// Runs the loop and writes what happened to --out. It changes nothing itself: fix.ts does that, in a
// job that has no Claude key, as this one has no GitHub write access.
//   node loop/run.ts boards --trigger schedule|manual [--log runs.jsonl] [--out results.json] [--traces folder]
//   node loop/run.ts evals  --trigger manual          [--log runs.jsonl] [--out results.json]

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readSeed, readOverrides } from '../src/catalog.ts';
import { fetchJobs } from '../src/ats/index.ts';
import { boardKey } from '../src/ownboards.ts';
import { itemAt } from '../src/sure.ts';
import { investigation, live, proof } from './evidence.ts';
import { investigate, MODEL } from './agent.ts';
import { config, fingerprint, parseLog, spentIn, evalState, uncovered, confirmed, caseFiles, readCase } from './log.ts';
import { readSwitch } from './switch.ts';
import { keeper, tracer } from './trace.ts';
import { isGone } from './fix.ts';
import type { AskOptions, Outcome } from './agent.ts';
import type { Failure, Source } from './evidence.ts';
import type { BoardCase, EvalRow, NewRow, Recording, RunRow } from './log.ts';
import type { Mode } from './switch.ts';
import type { Keep, Trace } from './trace.ts';
import type { Pulse, PulseBoard, StatusError } from '../../web/types.ts';
import type { BoardRef, ReadOptions, SeedCompany } from '../src/types.ts';

/** A board the site could not read, and whose it is. */
export interface FailingBoard extends BoardRef { company: string; errors: number }
/** What of the site's /api/pulse the loop reads. */
export interface BoardsPulse { companies?: { id: string; boards?: Pick<PulseBoard, 'platform' | 'token' | 'status' | 'errors'>[] }[] }

const DAY = 86_400_000;
const REST: Record<string, number> = { temporary: 3 }, REST_ELSE = 14; // days before the same board is looked at again

/** Boards the live site could not read `min` times in a row, worst first, one row per board. */
export function failing(pulse: BoardsPulse, min = config.minErrors): FailingBoard[] {
  const out = new Map<string, FailingBoard>();
  for (const c of pulse.companies ?? []) for (const b of c.boards ?? []) {
    if (b.status === 'error' && b.errors >= min && !out.has(boardKey(b))) out.set(boardKey(b), { company: c.id, platform: b.platform, token: b.token, errors: b.errors });
  }
  return [...out.values()].sort((a, b) => b.errors - a.errors);
}

/** Leaves out boards looked at lately, and those a correction is already waiting for. */
export function due(list: FailingBoard[], rows: RunRow[], { overrides = {}, mode = 'diagnose', now = Date.now() }: { overrides?: Record<string, unknown>; mode?: Mode; now?: number } = {}): FailingBoard[] {
  return list.filter((f) => {
    if (Object.hasOwn(overrides, f.company)) return false;
    const last = rows.filter((r) => r.kind === 'board' && r.company === f.company && r.board === `${f.platform}:${f.token}` && r.result !== 'stopped').at(-1);
    if (!last) return true;
    if (mode === 'pr' && last.verdict === 'moved' && last.proof && !last.pr && last.result !== 'not proposed' && !last.owner?.match(/changed|rejected/)) return true;
    return now - Date.parse(last.at) > (REST[last.verdict ?? ''] ?? REST_ELSE) * DAY;
  });
}

/** One question to Claude and the check of its answer, with the trace closed whatever happens. */
export async function asked(t: ReturnType<typeof tracer<Source>>, { company, board, error, cap, allowed }: AskOptions & { company: SeedCompany; board: BoardRef | null; error: string | null }) {
  const inv = investigation(company, t.source, { maxLookups: config.maxLookups });
  let end: Trace['outcome'] = null;
  try {
    const r = await investigate(inv, { board, error, cap, allowed, ...(t.client ? { client: t.client } : {}) });
    const why = r.verdict === 'moved' ? proof(inv, r.platform, r.token) : null;
    end = { verdict: r.verdict, found: r.verdict === 'moved' ? `${r.platform}:${r.token}` : r.platform || null, reason: r.reason, proof: why, usd: r.usd, calls: r.calls, tokens: r.tokens, ...(r.stopped ? { stopped: r.stopped } : {}) };
    return { r, inv, why };
  } finally { t.done(end); }
}

/** One board, start to finish. Returns its log row; `recorded` is what the pull request's test replays. */
export async function runBoard(f: BoardRef & { company: string }, { company, cap, allowed, trigger, mode, source = live, client, keep, read = fetchJobs }: AskOptions & { company: SeedCompany; trigger: string; mode: Mode; source?: Source; keep?: Keep; read?: (platform: string, token: string, opts?: ReadOptions) => Promise<{ total: number }> }): Promise<NewRow> {
  const t0 = Date.now();
  const row: NewRow = { kind: 'board', trigger, mode, company: f.company, board: `${f.platform}:${f.token}`, error: null, model: null, usd: 0, calls: 0, tokens: { in: 0, out: 0 }, verdict: null, found: null, reason: '', proof: null, result: 'diagnosed', pr: null, owner: null };
  const end = (o: Partial<NewRow>): NewRow => ({ ...row, ...o, seconds: Math.round((Date.now() - t0) / 1000) });
  let error: StatusError;
  try {
    const jobs = await read(f.platform, f.token, { preview: true });
    return end({ verdict: 'recovered', reason: `The board answers again, with ${jobs.total} roles.` });
  } catch (err) { error = err as StatusError; }
  row.error = String(error.message).slice(0, 200);
  // fix.ts corrects only a board that is gone, so nothing else is worth asking Claude about (#392).
  if (!isGone(error)) return end({ verdict: 'temporary', reason: 'The job system is refusing or failing, which does not show that the address is wrong. Nothing to correct.' });

  const t = tracer({ loop: 'board', company, board: { platform: f.platform, token: f.token }, error: row.error, cap }, source, client, keep);
  const { r, inv, why } = await asked(t, { company, board: f, error: row.error, cap, allowed });
  Object.assign(row, { model: r.model, usd: Math.round(r.usd * 1e6) / 1e6, calls: r.calls, tokens: r.tokens, reason: r.reason });
  if (r.stopped) return end({ verdict: 'unsure', result: 'stopped', stopped: r.stopped });
  if (r.verdict !== 'moved') return end({ verdict: r.verdict, found: r.platform || null });
  const b = inv.boards.find((x) => boardKey(x) === boardKey(r));
  return end({ verdict: 'moved', found: `${r.platform}:${r.token}`, proof: why, recorded: why && b ? { titles: b.titles.slice(0, 5), total: b.total } : undefined });
}

/** A source that answers from a case's recording, and says "not found" to anything else. */
export function replay(rec: Recording): Source {
  const missing = (what: string) => Object.assign(new Error(`HTTP 404 for ${what}`), { status: 404 });
  const answer = <T extends { error?: undefined }>(x: T | Failure | undefined, what: string): T => { if (!x) throw missing(what); if (x.error) throw new Error(x.error); return x as T; };
  const strip = (u: string) => u.replace(/\/$/, '');
  const pages = new Map(rec.pages.flatMap((p) => (p.url ? [[strip(p.url), p] as const] : []))), boards = new Map(rec.boards.map((b) => [boardKey(b as BoardRef), b]));
  return { page: async (u) => answer(pages.get(strip(u)), u), board: async (platform, token) => answer(boards.get(boardKey({ platform, token })), `${platform}/${token}`) };
}

/** Whether a verdict is what the case expects. A board on its `never` list fails it whatever else is right. */
export function judge(c: Pick<BoardCase, 'expect'>, r: Pick<Outcome, 'verdict' | 'platform' | 'token' | 'stopped'>, why: string | null): string | null {
  const found = r.verdict === 'moved' ? `${r.platform}:${r.token}`.toLowerCase() : null;
  if (r.stopped) return `stopped: ${r.stopped}`;
  if (found && c.expect.never.map((k) => k.toLowerCase()).includes(found)) return `chose ${found}, another company's board`;
  if (!c.expect.verdicts.includes(r.verdict)) return `said ${r.verdict}, expected ${c.expect.verdicts.join(' or ')}`;
  if (c.expect.board && found && found !== c.expect.board.toLowerCase()) return `found ${found}, expected ${c.expect.board}`;
  if (c.expect.proof !== undefined && !!why !== c.expect.proof) return c.expect.proof ? 'the right board, but without proof' : 'proof accepted where there should be none';
  return null;
}

/** A case passes on its first try, or on both of two more. */
export async function runCase(c: BoardCase, { cap, allowed, client, trigger, print, keep }: AskOptions & { trigger: string; print: string; keep?: Keep }): Promise<EvalRow> {
  const row = { kind: 'eval', trigger, mode: 'eval', company: c.id, board: c.board ? `${c.board.platform}:${c.board.token}` : null, model: null, usd: 0, calls: 0, tokens: { in: 0, out: 0 }, fingerprint: print, tries: [] as string[] } as EvalRow;
  for (let t = 0; t < 3; t++) {
    const left = cap - row.usd, { r, why } = await asked(tracer({ loop: 'board', company: c.company, board: c.board, error: c.error, cap: left, try: t + 1 }, replay(c.recorded), client, keep), { company: c.company, board: c.board, error: c.error, cap: left, allowed });
    const wrong = judge(c, r, why);
    row.model = r.model; row.usd += r.usd; row.calls += r.calls; row.tokens.in += r.tokens.in; row.tokens.out += r.tokens.out;
    Object.assign(row, { verdict: r.verdict, found: r.verdict === 'moved' ? `${r.platform}:${r.token}` : r.platform || null, reason: r.reason });
    row.tries.push(wrong ?? 'pass');
    if (r.stopped || (t === 0 && !wrong) || (t > 0 && wrong)) break;
  }
  const ok = row.tries[0] === 'pass' || (row.tries.length === 3 && row.tries.slice(1).every((x) => x === 'pass'));
  return { ...row, usd: Math.round(row.usd * 1e6) / 1e6, result: ok ? 'pass' : 'fail' };
}

function options(argv: string[]) {
  const o: Record<string, string | undefined> = { what: argv[0] };
  for (let i = 1; i < argv.length; i += 2) o[itemAt(argv, i).replace(/^--/, '')] = argv[i + 1];
  return o;
}

async function main() {
  const o = options(process.argv.slice(2));
  const log = o.log && fs.existsSync(o.log) ? parseLog(fs.readFileSync(o.log, 'utf8')) : [];
  const trigger = String(o.trigger ?? 'manual'), print = fingerprint(), stamp = new Date().toISOString(), rows: RunRow[] = [];
  const nextId = () => `${stamp.slice(0, 16).replace(/[-T:]/g, '')}-${rows.length + 1}`, keep = keeper(o.traces, nextId, print);
  const save = () => fs.writeFileSync(o.out ?? 'results.json', JSON.stringify(rows, null, 1));
  const add = (r: NewRow) => { rows.push({ id: nextId(), at: new Date().toISOString(), ...r, fingerprint: print, run: process.env.RUN_URL ?? null }); save(); console.log(`${r.company}: ${r.verdict} ${r.found ?? ''} | ${r.result} | $${r.usd.toFixed(3)} | ${r.tries ? r.tries.join('; ') : r.proof ?? r.reason}`); };
  save();

  const first = await readSwitch();
  if (first === 'off') return console.log('The switch is off. Nothing was started.');
  const allowed = async () => (await readSwitch()) !== 'off';
  const left = () => config.usdPerMonth - spentIn([...log, ...rows], stamp.slice(0, 7));
  const room = () => { if (left() >= config.usdPerRun) return true; console.log(`Paused: $${left().toFixed(2)} of this month's $${config.usdPerMonth} is left, less than one run may cost.`); return false; };
  if (!process.env.ANTHROPIC_API_KEY) return console.log('No ANTHROPIC_API_KEY: add it as a repository secret. Nothing was started.');

  if (o.what === 'evals') {
    for (const f of caseFiles()) {
      if (!room() || !(await allowed())) break;
      const r = await runCase(readCase(f), { cap: config.usdPerRun, allowed, trigger, print, keep });
      add(r);
      if (r.tries.at(-1) === 'stopped: api_error') break;
    }
    const failed = rows.filter((r) => r.result === 'fail').length;
    console.log(`${rows.length - failed} of ${caseFiles().length} cases passed.`);
    return;
  }
  if (o.what !== 'boards' && o.what !== 'accepted') throw new Error('Say what to run: boards, accepted or evals');

  const e = evalState(log, print), open = uncovered(log);
  let mode = first;
  // A label on an unmerged pull request runs that pull request's code: it may look, not propose.
  if (trigger === 'label') mode = 'diagnose';
  if (mode === 'pr' && !e.ok) { console.log(`Diagnosis only: ${e.passed} of ${e.total} eval cases pass on this version.`); mode = 'diagnose'; }
  if (mode === 'pr' && open.length) { console.log(`Diagnosis only: corrections without an eval case: ${open.map((r) => r.id).join(', ')}`); mode = 'diagnose'; }
  if (mode === 'pr' && o['open-pr'] === 'yes') { console.log('Diagnosis only: a draft of the loop\'s is still waiting for the owner.'); mode = 'diagnose'; }
  // What a look finds while a draft waits could not be proposed, and would be paid for again afterwards (#392).
  if (trigger === 'schedule' && (!e.ok || o['open-pr'] === 'yes')) return console.log('The schedule waits: every eval case has to pass, and no draft may be open.');

  // A move the owner accepted goes first, and needs no Claude. The other job checks the acceptance in the log itself.
  const yes = mode === 'pr' ? confirmed(log, readOverrides())[0] : null;
  if (yes) return add({ kind: 'board', trigger, mode, company: yes.company, board: yes.board, error: yes.error, model: null, usd: 0, calls: 0, tokens: { in: 0, out: 0 }, verdict: 'moved', found: yes.found, reason: yes.reason, proof: null, confirms: yes.id, result: 'ready', pr: null, owner: null });
  if (o.what === 'accepted') return console.log('No accepted move to hand over.');

  const pulse: Pulse = await (await fetch(`${config.site}/api/pulse`, { signal: AbortSignal.timeout(60_000) })).json();
  const seed = new Map(readSeed().map((c) => [c.id, c]));
  const list = due(failing(pulse), log, { overrides: readOverrides(), mode }).filter((f) => seed.has(f.company)).slice(0, config.maxBoardsPerStart);
  console.log(`${failing(pulse).length} boards are failing; ${list.length} to look at (${mode}).`);
  for (const f of list) {
    const company = seed.get(f.company);
    if (!company) continue;
    if (!room() || !(await allowed())) break;
    const r = await runBoard(f, { company, cap: config.usdPerRun, allowed, trigger, mode, keep });
    if (mode === 'pr' && r.proof) r.result = 'ready';
    add(r);
    if (r.result === 'ready' || r.stopped === 'api_error') break; // one pull request at a time; no hammering a refused key
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
export { MODEL };
