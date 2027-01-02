// How the MCP server does, in totals (#597): which tool, how it ended, how long it took, how long the answer was. Nothing
// about who asked or what: the two functions that write take no such thing, and every key comes from the lists below.
//
// Counted in memory and written once a minute, so an answer never waits for it and a database that is down
// costs nothing but the counts. What a crash loses is at most that minute.

import type { Queryable } from './types.ts';

/** `door`: turned away before any tool was looked at. `unknown`: a tool that does not exist. */
export const COUNTED = ['search_companies', 'get_company_intelligence', 'search_open_roles', 'compare_companies', 'unknown', 'door'] as const;
export const OUTCOMES = ['ok', 'arguments', 'refused', 'busy', 'failed', 'limited'] as const;
export type Counted = typeof COUNTED[number];
export type Outcome = typeof OUTCOMES[number];
/** The steps of time, in ms: each count is of answers up to that long, the last of all longer ones. */
export const STEPS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000];
const LAST = Math.max(...STEPS);
/** Days the hours are kept (retention.ts). */
export const KEEP_COUNT_DAYS = 90;

interface Total { hour: number; tool: Counted; outcome: Outcome; n: number; bytes: number; ms: number[] }
const HOUR = 3_600_000;
/** More hours than this are not kept in memory when the database stays away. */
const MAX_HOURS = 24;

export function mcpCounts(db: Queryable, { everyMs = 60_000, now = () => Date.now(), log = console.error }: { everyMs?: number; now?: () => number; log?: (line: string) => void } = {}) {
  let held = new Map<string, Total>(), timer: ReturnType<typeof setTimeout> | undefined, writing: Promise<void> | null = null;
  const add = (t: Total) => {
    const key = `${t.hour} ${t.tool} ${t.outcome}`, was = held.get(key);
    if (!was) { held.set(key, t); return; }
    was.n += t.n; was.bytes += t.bytes; t.ms.forEach((n, i) => { was.ms[i] = (was.ms[i] ?? 0) + n; });
  };
  // Nothing is asked of the database while nobody calls.
  const later = () => { timer ??= setTimeout(() => { timer = undefined; void flush(); }, everyMs).unref(); };
  async function write() {
    const batch = [...held.values()];
    held = new Map();
    try {
      await db.query(
        `INSERT INTO mcp_counts AS c (hour, tool, outcome, n, bytes, ms)
         SELECT to_timestamp(x.hour / 1000.0), x.tool, x.outcome, x.n, x.bytes, ARRAY(SELECT v::bigint FROM jsonb_array_elements_text(x.ms) WITH ORDINALITY AS e(v, i) ORDER BY i)
           FROM jsonb_to_recordset($1::jsonb) AS x(hour bigint, tool text, outcome text, n bigint, bytes bigint, ms jsonb)
         ON CONFLICT (hour, tool, outcome) DO UPDATE SET n = c.n + excluded.n, bytes = c.bytes + excluded.bytes,
           ms = ARRAY(SELECT coalesce(a, 0) + coalesce(b, 0) FROM unnest(c.ms, excluded.ms) WITH ORDINALITY AS u(a, b, i) ORDER BY i)`, [JSON.stringify(batch)]);
    } catch (err) {
      log(`The MCP counts were not written, and are kept for the next try: ${(err as Error).message}`);
      for (const t of batch) if (t.hour > now() - MAX_HOURS * HOUR) add(t);
      if (held.size) later();
    }
  }
  /** Writes what is held. Never rejects. */
  async function flush(): Promise<void> {
    while (writing) await writing;
    if (!held.size) return;
    writing = write().finally(() => { writing = null; });
    await writing;
  }
  return {
    count(tool: Counted, outcome: Outcome, ms = 0, bytes = 0): void {
      const at = STEPS.findIndex((s) => ms <= s), steps = new Array<number>(STEPS.length + 1).fill(0);
      steps[at < 0 ? STEPS.length : at] = 1;
      add({ hour: Math.floor(now() / HOUR) * HOUR, tool, outcome, n: 1, bytes, ms: steps });
      later();
    },
    flush,
  };
}
export type McpCounts = ReturnType<typeof mcpCounts>;

/** What the service should keep to; the reasons are in docs/ai-infrastructure/mcp-server.md. Judged over hours with enough calls to mean something. */
export const TARGETS = { p95Ms: 1000, failedShare: 0.01, turnedAwayShare: 0.05 };
const ENOUGH = 20, HOURS = 3;

export interface ToolTotals {
  tool: Counted;
  calls: number;
  /** By outcome; those that did not happen are left out. */
  outcomes: Partial<Record<Outcome, number>>;
  /** Share of the calls that Borderless itself failed. */
  failedShare: number | null;
  /** About: read off the time steps. Of calls that were worked on. Null when there were none. */
  medianMs: number | null;
  p95Ms: number | null;
  /** The value lies above the last step, so it is at least that. */
  over: boolean;
  meanBytes: number | null;
}
export interface McpOverview { day: ToolTotals[]; month: ToolTotals[]; /** Why it counts as degraded; empty when it does not. */ degraded: string[]; targets: typeof TARGETS }
interface Row { tool: Counted; outcome: Outcome; n: number; bytes: number; ms: number[] }

/** A percentile out of the steps: the place within its step is a guess in proportion. */
export function fromSteps(ms: number[], p: number): number | null {
  const all = ms.reduce((a, b) => a + b, 0);
  if (!all) return null;
  let left = all * p;
  for (const [i, n] of ms.entries()) {
    if (n && left <= n) { const from = STEPS[i - 1] ?? 0, to = STEPS[i]; return to === undefined ? from : Math.round(from + (to - from) * left / n); }
    left -= n;
  }
  return LAST;
}
const sum = (rows: Row[]) => STEPS.concat(0).map((_, i) => rows.reduce((s, r) => s + (r.ms[i] ?? 0), 0));
/** Calls a tool worked on: those that were turned away took no time and would make it look fast. */
const worked = (rows: Row[]) => rows.filter((r) => r.outcome === 'ok' || r.outcome === 'failed');

export function totals(rows: Row[]): ToolTotals[] {
  return COUNTED.flatMap((tool) => {
    const of = rows.filter((r) => r.tool === tool), calls = of.reduce((s, r) => s + r.n, 0);
    if (!calls) return [];
    const count = (o: Outcome) => of.filter((r) => r.outcome === o).reduce((s, r) => s + r.n, 0);
    const ms = sum(worked(of)), ok = of.filter((r) => r.outcome === 'ok'), p95Ms = fromSteps(ms, 0.95);
    return [{
      tool, calls, outcomes: Object.fromEntries(OUTCOMES.map((o) => [o, count(o)]).filter(([, n]) => n)) as Partial<Record<Outcome, number>>,
      failedShare: count('failed') / calls, medianMs: fromSteps(ms, 0.5), p95Ms, over: p95Ms === LAST,
      meanBytes: ok.length ? Math.round(ok.reduce((s, r) => s + r.bytes, 0) / count('ok')) : null,
    }];
  });
}

/** What misses a target in one hour, in words. */
function misses(rows: Row[]): string[] {
  const calls = rows.reduce((s, r) => s + r.n, 0), n = (...o: Outcome[]) => rows.filter((r) => o.includes(r.outcome)).reduce((s, r) => s + r.n, 0), out: string[] = [];
  if (calls < ENOUGH) return out;
  if (n('failed') / calls > TARGETS.failedShare) out.push('failed');
  // One address over its own limit is that limit at work, not a service in trouble.
  if (n('busy') / calls > TARGETS.turnedAwayShare) out.push('busy');
  if ((fromSteps(sum(worked(rows)), 0.95) ?? 0) > TARGETS.p95Ms) out.push('slow');
  return out;
}
const SAYS: Record<string, string> = {
  failed: `more than ${TARGETS.failedShare * 100}% of the calls failed`, busy: `more than ${TARGETS.turnedAwayShare * 100}% were told “busy”`, slow: `5% or more took longer than ${TARGETS.p95Ms / 1000} second`,
};

/** For the owner's admin page: the last day, the last 30 days, and whether the last hours with enough calls missed a target. */
export async function mcpOverview(db: Queryable, now = new Date()): Promise<McpOverview> {
  const { rows } = await db.query<{ hour: Date; tool: Counted; outcome: Outcome; n: string; bytes: string; ms: string[] }>(
    `SELECT hour, tool, outcome, n, bytes, ms FROM mcp_counts WHERE hour > $1::timestamptz - interval '30 days' ORDER BY hour DESC`, [now]);
  const all = rows.map((r) => ({ hour: r.hour.getTime(), tool: r.tool, outcome: r.outcome, n: Number(r.n), bytes: Number(r.bytes), ms: r.ms.map(Number) }));
  const lastDay = all.filter((r) => r.hour > now.getTime() - 24 * HOUR), byHour = Map.groupBy(lastDay, (r) => r.hour);
  const judged = [...byHour.values()].filter((h) => h.reduce((s, r) => s + r.n, 0) >= ENOUGH).slice(0, HOURS).map(misses);
  const always = judged.length === HOURS ? (judged[0] ?? []).filter((m) => judged.every((h) => h.includes(m))) : [];
  return { day: totals(lastDay), month: totals(all), degraded: always.map((m) => SAYS[m] ?? m), targets: TARGETS };
}
