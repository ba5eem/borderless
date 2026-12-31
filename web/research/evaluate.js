// What each provider adds (issue #167), on top of de-duplication across providers (#166).
// combine() turns one run's results from every provider into the roles to show and, per
// provider, what it contributed; it does not depend on the order providers answered in.
// report() turns the server's 14-day aggregates into rates with their denominators, and says
// when there is too little history to compare providers at all.

import { groupRows, withSources, similarKey, linkRank } from '../dedupe.js';

// Most restrictive first wins: a limit one source states is not lost to another's looser data.
const RANK = { worldwide: 0, unverified: 1, us: 2 };
const DROP_ORDER = ['expired', 'elsewhere', 'unpaid', 'hybrid', 'onsite'];

const blank = () => ({ results: 0, eligible: 0, unique: 0, dupes: 0, unresolved: 0, stale: 0, kept: 0 });

/**
 * rows: one per result: { provider, keys, c: classify() result, item: the role as this provider gave it }.
 * isSeen(keys) says whether an earlier run or Borderless itself already had the role.
 * modes: the search modes that are on.
 * → { items, drops: { reason: groups }, dupes, per: Map(provider → counts) }
 *   eligible   results that pass the always-on rules (also when another source's data rules them out)
 *   unique     roles only this provider found in this run and nobody had before
 *   dupes      eligible results another provider, an earlier run or Borderless also had
 *   unresolved eligible results with no clear place you may work from
 *   stale      results that were expired or closed
 *   kept       shown roles this provider found
 */
export function combine(rows, { isSeen = () => false, modes = { worldwide: true } } = {}) {
  const per = new Map();
  const of = (id) => { if (!per.has(id)) per.set(id, blank()); return per.get(id); };
  const drops = {};
  const items = [];
  let dupes = 0;
  for (const r of rows) of(r.provider).results++;
  for (const g of groupRows(rows, (r) => r.keys)) {
    for (const r of g) if (r.c.drop === 'expired') of(r.provider).stale++;
    const drop = DROP_ORDER.find((d) => g.some((r) => r.c.drop === d));
    if (drop) { drops[drop] = (drops[drop] ?? 0) + 1; continue; }
    const providers = new Set(g.map((r) => r.provider));
    const seen = isSeen(g.flatMap((r) => r.keys));
    const counted = new Set();
    for (const r of g) {
      const s = of(r.provider);
      s.eligible++;
      if (r.c.mode === 'unverified') s.unresolved++;
      if (providers.size > 1 || seen || counted.has(r.provider)) s.dupes++;
      counted.add(r.provider);
    }
    if (providers.size === 1 && !seen) of(g[0].provider).unique++;
    if (g.length > 1) { dupes += g.length - 1; drops.dupe = (drops.dupe ?? 0) + g.length - 1; }
    const strict = [...g].sort((a, b) => RANK[b.c.mode] - RANK[a.c.mode])[0];
    if (!modes[strict.c.mode]) { drops.mode = (drops.mode ?? 0) + 1; continue; }
    for (const p of providers) of(p).kept++;
    // One source per provider: its own best link. Each keeps its credit, link, rule and expiry.
    const sources = [...providers].sort().map((p) => {
      const r = g.filter((x) => x.provider === p).sort((a, b) => (linkRank(b.item.url) - linkRank(a.item.url)) || String(a.item.url).localeCompare(String(b.item.url)))[0];
      return { source: r.item.source, sourceName: r.item.sourceName, sourceLabel: r.item.sourceLabel, url: r.item.url, expiresAt: r.item.expiresAt, platform: r.item.platform, mode: r.c.mode, modeNote: r.c.why ?? r.c.missing ?? null };
    });
    const first = withSources({}, sources);
    const base = g.find((r) => r.item.url === first.url && r.item.source === first.source) ?? g[0];
    const item = withSources({ ...base.item, mode: strict.c.mode, modeNote: strict.c.why ?? strict.c.missing ?? null }, sources);
    items.push({ item, keys: [...new Set(g.flatMap((r) => r.keys))], seen, sim: similarKey(item.companyName, item.title) });
  }
  // Same employer and title, different openings: kept apart, flagged for a look.
  const sims = new Map();
  for (const x of items) sims.set(x.sim, (sims.get(x.sim) ?? 0) + 1);
  for (const x of items) if (sims.get(x.sim) > 1) x.item.similar = sims.get(x.sim) - 1;
  return { items, drops, dupes, per };
}

export const MIN_RUNS = 3;
export const MIN_ELIGIBLE = 10;
const share = (a, b) => (b ? a / b : null);

/**
 * One provider's 14-day aggregates (research.js stats) as rates with their denominators.
 * state: 'none' (never contacted), 'empty' (contacted, nothing eligible), 'thin' (too little to
 * compare) or 'ok'. Skipped and given-back tickets are never failures.
 */
export function report(st) {
  if (!st || !st.runs) return { state: 'none', runs: 0, skipped: st?.skipped ?? 0 };
  const r = {
    runs: st.runs, finished: st.finished ?? st.runs, skipped: st.skipped ?? 0, unknown: st.unknown ?? 0, errors: st.errors ?? 0,
    failureRate: share(st.errors ?? 0, st.finished ?? st.runs),
    medianMs: st.median_ms ?? null,
    evaluated: st.evaluated ?? 0, results: st.results ?? 0, eligible: st.eligible ?? 0, unique: st.unique_new ?? 0,
    dupeShare: share(st.dupes ?? 0, st.eligible ?? 0),
    unresolvedShare: share(st.unresolved ?? 0, st.eligible ?? 0),
    staleShare: share(st.stale ?? 0, st.results ?? 0),
    costPerUnique: st.unique_new ? (st.usd_evaluated ?? 0) / st.unique_new : null,
    usd: st.usd ?? 0, since: st.since ?? null,
  };
  r.state = !r.evaluated ? 'thin' : !r.eligible ? 'empty' : r.evaluated < MIN_RUNS || r.eligible < MIN_ELIGIBLE ? 'thin' : 'ok';
  return r;
}

/** Providers with enough history, best first: most unique roles, then cheapest per unique role.
 *  The rest are not ranked. Ties break on the id, never on list order. */
export function rank(list) {
  return list.filter((x) => x.report.state === 'ok')
    .sort((a, b) => (b.report.unique - a.report.unique)
      || ((a.report.costPerUnique ?? Infinity) - (b.report.costPerUnique ?? Infinity) || 0)
      || String(a.id).localeCompare(String(b.id)))
    .map((x) => x.id);
}
