// The run log: one JSON line per run on the branch `loop-log`, and the summary made from it.
// { id, at, kind: 'board'|'eval', trigger, mode, company, board, error, model, usd, calls, tokens, verdict,
//   found, reason, proof, result, pr, owner: null|'accepted'|'changed'|'rejected', note, fingerprint, run }

import crypto from 'node:crypto';
import fs from 'node:fs';
import { SYSTEM, TOOLS, MODEL } from './agent.js';

const here = (f) => new URL(f, import.meta.url);
export const config = JSON.parse(fs.readFileSync(here('./config.json'), 'utf8'));
export const caseFiles = () => fs.readdirSync(here('./cases/')).filter((f) => f.endsWith('.json')).sort();
export const readCase = (f) => JSON.parse(fs.readFileSync(here(`./cases/${f}`), 'utf8'));

/** Changes whenever the prompt, the tools, the model, the evidence rules or the cases do: old eval results then no longer count. */
export function fingerprint() {
  const h = crypto.createHash('sha256').update(JSON.stringify([SYSTEM, TOOLS, MODEL]));
  for (const f of ['./agent.js', './evidence.js', ...caseFiles().map((c) => `./cases/${c}`)]) h.update(fs.readFileSync(here(f)));
  return h.digest('hex').slice(0, 12);
}

export const parseLog = (text) => String(text ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l));
export const printLog = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
export const spentIn = (rows, month) => rows.filter((r) => r.at.startsWith(month)).reduce((s, r) => s + (r.usd ?? 0), 0);

/** The latest result of every case under this fingerprint, and whether all of them passed. */
export function evalState(rows, print = fingerprint(), cases = caseFiles().map((f) => f.replace(/\.json$/, ''))) {
  const latest = new Map(rows.filter((r) => r.kind === 'eval' && r.fingerprint === print).map((r) => [r.company, r.result === 'pass']));
  const passed = cases.filter((c) => latest.get(c) === true);
  return { passed: passed.length, total: cases.length, ok: cases.length > 0 && passed.length === cases.length };
}

/** Corrections that are not an eval case yet. They keep the loop from opening pull requests. */
export const uncovered = (rows, cases = caseFiles().map(readCase)) => {
  const from = new Set(cases.map((c) => c.from));
  return rows.filter((r) => r.kind === 'board' && (r.owner === 'changed' || r.owner === 'rejected') && !from.has(r.id));
};

/** Moves that code could not prove and the owner accepted by hand, without a draft yet. Three failed hand-overs are enough. */
export const confirmed = (rows, overrides = {}) => rows.filter((r) => r.kind === 'board' && r.verdict === 'moved' && !r.proof && r.owner === 'accepted' && !Object.hasOwn(overrides, r.company)
  && !rows.some((x) => x.confirms === r.id && x.pr) && rows.filter((x) => x.confirms === r.id && x.at > r.ownerAt).length < 3);

const usd = (n) => `$${n.toFixed(2)}`;
const cell = (s) => String(s ?? '').replace(/[|\r\n<>`@\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);

/** The summary, with every number counted from the log. */
export function summary(rows, { today = new Date().toISOString().slice(0, 10), print } = {}) {
  const all = rows.filter((r) => r.kind === 'board'), runs = all.filter((r) => !r.confirms), evals = rows.filter((r) => r.kind === 'eval');
  const n = (f) => runs.filter(f).length;
  const drafts = all.filter((r) => r.pr), d = (o) => drafts.filter((r) => r.owner === o).length;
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
  const checks = rows.filter((r) => r.kind === 'verify'), v = (f) => checks.filter(f).length;
  if (checks.length) {
    out.push('', '# Verification loop: where companies hire', '',
      `- **${checks.length} checks** on ${new Set(checks.map((r) => r.company)).size} companies: ${v((r) => r.verdict === 'worldwide_confirmed')} worldwide, ${v((r) => r.verdict === 'regional_only')} regional, ${v((r) => r.verdict === 'hybrid_or_onsite')} hybrid or in an office, ${v((r) => r.verdict === 'unclear')} unclear.`,
      `- **${v((r) => r.proof)} proven** by finding the quote again; ${v((r) => r.pr)} proposed, of those ${v((r) => r.pr && r.owner === 'accepted')} merged, ${v((r) => r.pr && r.owner === 'changed')} merged with changes, ${v((r) => r.pr && r.owner === 'rejected')} closed.`, '',
      '| Run | Company | Verdict | Result | Cost | Owner |', '|---|---|---|---|---|---|',
      ...checks.slice(-60).reverse().map((r) => `| ${cell(r.id)} | ${cell(r.company)} | ${cell(r.verdict)} | ${cell(r.why ?? r.result)}${r.pr ? ` #${Number(r.pr)}` : ''} | ${usd(r.usd ?? 0)} | ${cell(r.owner ?? '')} |`));
  }
  return out.join('\n') + '\n';
}
