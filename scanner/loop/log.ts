// The run log: one JSON line per run on the branch `loop-log`, and the summary made from it.
// { id, at, kind: 'board'|'eval', trigger, mode, company, board, error, model, usd, calls, tokens, verdict,
//   found, reason, proof, result, pr, owner: null|'accepted'|'changed'|'rejected', note, fingerprint, run }

import crypto from 'node:crypto';
import fs from 'node:fs';
import { SYSTEM, TOOLS, MODEL } from './agent.ts';
import type { Stopped, Tokens, Verdict } from './agent.ts';
import type { Failure, ReadBoard, ReadPage } from './evidence.ts';
import type { Mode } from './switch.ts';
import type { Day, IsoTime } from '../../web/types.ts';
import type { BoardRef, SeedCompany } from '../src/types.ts';

export type OwnerAnswer = 'accepted' | 'changed' | 'rejected';
/** A dated fact about a company's health, as the verification loop reports it. */
export interface Signal { kind: string; value: string; quote: string; url: string }
/** One run of either loop: a line of the log. What only some kinds have is optional. */
export interface RunRow {
  id: string;
  at: IsoTime;
  kind: 'board' | 'eval' | 'verify' | 'verify-eval';
  trigger: string;
  mode: Mode | 'eval';
  /** The company's id; for an eval, the case's. */
  company: string;
  /** "platform:token" of the board that failed. */
  board?: string | null;
  error?: string | null;
  model: string | null;
  usd: number;
  calls: number;
  tokens: Tokens;
  verdict: string | null;
  /** "platform:token" of the new board, or the name of a system the scanner does not know. */
  found?: string | null;
  reason: string;
  proof?: string | null;
  result: 'diagnosed' | 'checked' | 'stopped' | 'ready' | 'draft' | 'not proposed' | 'pass' | 'fail';
  stopped?: Stopped;
  /** Why it is not proven, or was not proposed. */
  why?: string | null;
  /** The run whose move the owner accepted by hand. */
  confirms?: string;
  /** What the pull request's test replays; not kept in the log. */
  recorded?: { titles: string[]; total: number };
  pr?: number | null;
  owner?: OwnerAnswer | null;
  ownerAt?: IsoTime;
  note?: string;
  /** Evals: the outcome of each try. */
  tries?: string[];
  seconds?: number;
  fingerprint?: string;
  /** The address of the workflow run. */
  run?: string | null;
  // The verification loop's own.
  was?: string | null;
  quote?: string;
  url?: string;
  regions?: string[];
  signals?: Signal[];
}
/** A run before the log gives it its id and time. */
export type NewRow = Omit<RunRow, 'id' | 'at'>;
export type EvalRow = NewRow & { tries: string[] };

/** loop/config.json. */
export interface LoopConfig {
  repo: string;
  owner: string;
  site: string;
  model: string;
  switchIssue: number;
  usdPerRun: number;
  usdPerMonth: number;
  maxLookups: number;
  minErrors: number;
  maxBoardsPerStart: number;
}
export interface Recording { pages: (ReadPage | Failure)[]; boards: (ReadBoard | Failure)[] }
/** An eval case, as record.ts writes it. */
export interface BoardCase {
  id: string;
  /** The run it corrects. */
  from: string | null;
  note: string;
  recordedOn: Day;
  company: SeedCompany;
  board: BoardRef | null;
  error: string | null;
  expect: { verdicts: Verdict[]; board?: string; never: string[]; proof?: boolean };
  recorded: Recording;
}

const here = (f: string) => new URL(f, import.meta.url);
export const config: LoopConfig = JSON.parse(fs.readFileSync(here('./config.json'), 'utf8'));
export const caseFiles = () => fs.readdirSync(here('./cases/')).filter((f) => f.endsWith('.json')).sort();
export const readCase = (f: string): BoardCase => JSON.parse(fs.readFileSync(here(`./cases/${f}`), 'utf8'));

/** Changes whenever the prompt, the tools, the model, the evidence rules or the cases do: old eval results then no longer count. */
export function fingerprint() {
  const h = crypto.createHash('sha256').update(JSON.stringify([SYSTEM, TOOLS, MODEL]));
  for (const f of ['./agent.ts', './evidence.ts', ...caseFiles().map((c) => `./cases/${c}`)]) h.update(fs.readFileSync(here(f)));
  return h.digest('hex').slice(0, 12);
}

export const parseLog = (text: string | null | undefined): RunRow[] => String(text ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l));
export const printLog = (rows: RunRow[]) => rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
export const spentIn = (rows: Pick<RunRow, 'at' | 'usd'>[], month: string) => rows.filter((r) => r.at.startsWith(month)).reduce((s, r) => s + (r.usd ?? 0), 0);

/** The latest result of every case under this fingerprint, and whether all of them passed. */
export function evalState(rows: RunRow[], print = fingerprint(), cases = caseFiles().map((f) => f.replace(/\.json$/, ''))) {
  const latest = new Map(rows.filter((r) => r.kind === 'eval' && r.fingerprint === print).map((r) => [r.company, r.result === 'pass']));
  const passed = cases.filter((c) => latest.get(c) === true);
  return { passed: passed.length, total: cases.length, ok: cases.length > 0 && passed.length === cases.length };
}

/** Corrections that are not an eval case yet. They keep the loop from opening pull requests. */
export const uncovered = (rows: RunRow[], cases: Pick<BoardCase, 'from'>[] = caseFiles().map(readCase)) => {
  const from = new Set(cases.map((c) => c.from));
  return rows.filter((r) => r.kind === 'board' && (r.owner === 'changed' || r.owner === 'rejected') && !from.has(r.id));
};

/** How often an accepted move was handed over since the owner's answer. */
const handed = (rows: RunRow[], { id, ownerAt }: RunRow) => (ownerAt ? rows.filter((x) => x.confirms === id && x.at > ownerAt).length : 0);
/** Moves that code could not prove and the owner accepted by hand, without a draft yet. Three failed hand-overs are enough. */
export const confirmed = (rows: RunRow[], overrides: Record<string, unknown> = {}) => rows.filter((r) => r.kind === 'board' && r.verdict === 'moved' && !r.proof && r.owner === 'accepted' && !Object.hasOwn(overrides, r.company)
  && !rows.some((x) => x.confirms === r.id && x.pr) && handed(rows, r) < 3);

const usd = (n: number) => `$${n.toFixed(2)}`;
const cell = (s: unknown) => String(s ?? '').replace(/[|\r\n<>`@\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);

/** The summary, with every number counted from the log. */
export function summary(rows: RunRow[], { today = new Date().toISOString().slice(0, 10), print }: { today?: Day; print?: string } = {}) {
  const all = rows.filter((r) => r.kind === 'board'), runs = all.filter((r) => !r.confirms), evals = rows.filter((r) => r.kind === 'eval');
  const n = (f: (r: RunRow) => unknown) => runs.filter(f).length;
  const drafts = all.filter((r) => r.pr), d = (o: OwnerAnswer) => drafts.filter((r) => r.owner === o).length;
  const answered = runs.filter((r) => r.owner);
  const e = evalState(rows, print);
  const total = rows.reduce((s, r) => s + (r.usd ?? 0), 0), claude = runs.filter((r) => r.calls > 0);
  const out = [
    '# Job board loop: what it has done', '',
    `Counted from \`runs.jsonl\` on ${today}. Nothing here is written by hand.`, '',
    `- **${runs.length} runs** on ${new Set(runs.map((r) => r.company)).size} failing job boards, ${n((r) => r.trigger === 'schedule')} of them started by the schedule.`,
    `- **${n((r) => r.verdict === 'moved')} found to have moved**, ${n((r) => r.verdict === 'moved' && r.proof)} of those with proof that plain code confirmed.`,
    `- **${drafts.length} draft pull requests**, ${drafts.filter((r) => r.confirms).length} of them after the owner confirmed the board by hand: ${d('accepted')} merged as proposed, ${d('changed')} merged with changes, ${d('rejected')} closed.`,
    `- **${answered.length} judged by the owner:** ${n((r) => r.owner === 'accepted')} accepted, ${n((r) => r.owner === 'changed')} changed, ${n((r) => r.owner === 'rejected')} rejected. ${runs.length - answered.length} not judged yet.`,
    `- **Evals:** ${e.passed} of ${e.total} cases pass on the current version (${evals.length} case runs so far).`,
    `- **Cost:** ${usd(total)} in all, evals included${claude.length ? `; ${usd(claude.reduce((s, r) => s + r.usd, 0) / claude.length)} on average for a run that used Claude` : ''}.`, '',
    '| Run | Started by | Company | Verdict | Result | Model | Cost | Owner |', '|---|---|---|---|---|---|---|---|',
    ...all.slice(-60).reverse().map((r) => `| ${cell(r.id)} | ${cell(r.trigger)} | ${cell(r.company)} | ${cell(r.verdict)}${r.found ? ` (${cell(r.found)})` : ''} | ${cell(r.result)}${r.pr ? ` #${Number(r.pr)}` : ''} | ${cell(r.calls ? r.model : 'none')} | ${usd(r.usd ?? 0)} | ${cell(r.owner ?? '')}${r.note ? `: ${cell(r.note)}` : ''} |`),
  ];
  const checks = rows.filter((r) => r.kind === 'verify'), v = (f: (r: RunRow) => unknown) => checks.filter(f).length;
  if (checks.length) {
    out.push('', '# Verification loop: where companies hire', '',
      `- **${checks.length} checks** on ${new Set(checks.map((r) => r.company)).size} companies: ${v((r) => r.verdict === 'worldwide_confirmed')} worldwide, ${v((r) => r.verdict === 'regional_only')} regional, ${v((r) => r.verdict === 'hybrid_or_onsite')} hybrid or in an office, ${v((r) => r.verdict === 'unclear')} unclear.`,
      `- **${v((r) => r.proof)} proven** by finding the quote again; ${v((r) => r.pr)} proposed, of those ${v((r) => r.pr && r.owner === 'accepted')} merged, ${v((r) => r.pr && r.owner === 'changed')} merged with changes, ${v((r) => r.pr && r.owner === 'rejected')} closed.`, '',
      '| Run | Company | Verdict | Result | Cost | Owner |', '|---|---|---|---|---|---|',
      ...checks.slice(-60).reverse().map((r) => `| ${cell(r.id)} | ${cell(r.company)} | ${cell(r.verdict)} | ${cell(r.why ?? r.result)}${r.pr ? ` #${Number(r.pr)}` : ''} | ${usd(r.usd ?? 0)} | ${cell(r.owner ?? '')} |`));
  }
  return out.join('\n') + '\n';
}
