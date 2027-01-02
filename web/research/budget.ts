// Cost preview and budget rules for research (issue #165). Three different limits:
//   - the daily USD limit here is your own spending stop: automatic runs stop at it, and a
//     manual run that could pass it needs a deliberate "run anyway";
//   - a provider's runs a day is a run quota, kept by the server (tickets);
//   - your Anthropic account's own limits and credit are a hard billing limit, enforced by
//     Anthropic: when it refuses, the run stops.
// Estimates are ranges, from your past runs when there are enough, else from typical token
// counts. The real cost is known only once Anthropic answers.

import { cost } from '../llm/price.ts';
import type { IsoTime } from '../types.ts';
import type { Provider } from './local.ts';

/** A likely cost in dollars, from past runs (`runs` of them) or from typical token counts. */
export interface CostEstimate { low: number; high: number; basis: 'history' | 'typical'; runs?: number }
/** Why the next provider may not be contacted; `override`: a manual run may go on anyway. */
export interface BudgetStop { stop: true; override: boolean; reason: string }
export interface DispatchQuery { manual: boolean; override?: boolean; cap: number; spent: number; est: Pick<CostEstimate, 'low' | 'high'> }
export interface RunPlan {
  run: { p: Provider; est: CostEstimate; left: number }[];
  skip: { p: Provider; reason: string }[];
  low: number;
  high: number;
}

// Tokens one provider run typically takes (tool definitions, tool results read as input, the
// answer), low and high. Workable's searches return whole descriptions, about 60k tokens each.
const TYPICAL: Record<'in' | 'out', [low: number, high: number]> = { in: [15_000, 120_000], out: [1_000, 8_000] };
const HEAVY: Record<string, typeof TYPICAL> = { workable: { in: [60_000, 400_000], out: [2_000, 10_000] } };
export const WARN_AT = 0.8;
const MIN_HISTORY = 3;

const family = (m: string | null | undefined) => String(m ?? '').replace(/^claude-/, '').split('-')[0];

/** A provider run's likely cost with `model`: { low, high, basis: 'history' | 'typical' }. */
export function estimate(p: Pick<Provider, 'preset' | 'stats'>, model: string): CostEstimate {
  const st = p.stats;
  if (st && st.priced >= MIN_HISTORY && st.usd_min != null && st.usd_max != null && family(st.model) === family(model)) {
    return { low: st.usd_min, high: Math.max(st.usd_max, (st.usd_med ?? 0) * 2), basis: 'history', runs: st.priced };
  }
  const t = HEAVY[p.preset ?? ''] ?? TYPICAL;
  return {
    low: cost(model, { input_tokens: t.in[0], output_tokens: t.out[0] }),
    high: cost(model, { input_tokens: t.in[1], output_tokens: t.out[1] }),
    basis: 'typical',
  };
}

/** Spent today: what this browser counted, or what the server recorded from every device, whichever is more. */
export function spentToday(local: number | null | undefined, providers: Pick<Provider, 'stats'>[] | null | undefined): number {
  const server = (providers ?? []).reduce((a, p) => a + (p.stats?.usd_today ?? 0), 0);
  return Math.max(local ?? 0, server);
}

/** Where today's spending stands against the daily limit. */
export function budget(cap: number, spent: number) {
  const remaining = Math.max(0, cap - spent);
  return { cap, spent, remaining, level: spent >= cap ? 'over' : spent >= cap * WARN_AT ? 'warn' : 'ok' };
}

/**
 * Whether the next provider may be contacted. → null, or { stop, reason, override }.
 * Automatic runs stop at the limit and when even the low estimate would pass it. A manual run
 * stops where the high estimate could pass the limit, unless you chose to run anyway.
 */
export function mayDispatch({ manual, override = false, cap, spent, est }: DispatchQuery): BudgetStop | null {
  if (manual && override) return null;
  if (spent >= cap) return { stop: true, override: manual, reason: `Daily limit of $${cap.toFixed(2)} reached` };
  if (!manual && spent + est.low > cap) return { stop: true, override: false, reason: `The next search would pass the daily limit of $${cap.toFixed(2)}` };
  if (manual && spent + est.high > cap) return { stop: true, override: true, reason: `The next search could pass the daily limit of $${cap.toFixed(2)}` };
  return null;
}

/**
 * What a run would do, without sending anything: which providers run and which are skipped
 * (and why), the estimate for each and in total. `only` limits it to some providers.
 */
export function plan(providers: Provider[], { model, only = null, hasToken = () => true }: { model: string; only?: string[] | null; hasToken?: (id: string) => boolean }): RunPlan {
  const run: RunPlan['run'] = [], skip: RunPlan['skip'] = [];
  for (const p of providers) {
    if (only && !only.includes(p.id)) continue;
    const today = p.stats?.today ?? 0;
    if (!p.enabled) { if (only) skip.push({ p, reason: 'off' }); continue; }
    if (!p.allowedTools.length) { skip.push({ p, reason: 'no tools allowed' }); continue; }
    if (today >= p.maxRunsDay) { skip.push({ p, reason: `run quota used (${today}/${p.maxRunsDay} today)` }); continue; }
    if (p.authKind === 'bearer' && !hasToken(p.id)) { skip.push({ p, reason: 'needs a token' }); continue; }
    run.push({ p, est: estimate(p, model), left: p.maxRunsDay - today });
  }
  const low = run.reduce((a, x) => a + x.est.low, 0), high = run.reduce((a, x) => a + x.est.high, 0);
  return { run, skip, low, high };
}

/** When the next automatic run is due, or null if they are off. */
export function nextRun(R: { on: boolean; last: IsoTime | null }, every: number, now = Date.now()): number | null {
  if (!R.on) return null;
  return R.last ? Math.max(now, Date.parse(R.last) + every) : now;
}

export { redact } from '../redact.ts';
