// Research for a visitor who is not signed in (#282). It answers the same calls the owner's
// Research makes to /api/research, from this browser alone: which providers are on, today's runs
// against each provider's daily limit, and how the last 14 days went. The Borderless server is
// asked for one thing, the list of providers open to everyone and their reviewed read-only tools
// (GET /api/research/public); it never learns whether you searched, for what, or what came back.

import * as store from '../store.js';

const KEY = 'researchLocal';
const DAY = 86400e3, KEEP_DAYS = 14, STALE_MS = 20 * 60_000;
const HOLDS = new Set(['reserved', 'started', 'finished', 'abandoned']);
const fail = (status, message) => Object.assign(new Error(message), { status });
const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

/** One provider's last 14 days, in the shape the server gives the owner (scanner/src/research.js). Pure. */
export function statsOf(runs, id, now = Date.now()) {
  const mine = runs.filter((r) => r.provider_id === id);
  if (!mine.length) return null;
  const today = new Date(now).toISOString().slice(0, 10), n = (f) => mine.filter(f).length, sum = (k, list = mine) => list.reduce((a, r) => a + (r[k] ?? 0), 0);
  const isToday = (r) => r.started_at.slice(0, 10) === today, done = (r) => r.state === 'finished', priced = mine.map((r) => r.usd).filter((x) => x > 0), evaluated = mine.filter((r) => r.evaluated);
  return {
    runs: n((r) => ['started', 'finished', 'abandoned'].includes(r.state)), finished: n(done), errors: n((r) => done(r) && !r.ok),
    skipped: n((r) => ['released', 'expired'].includes(r.state)), unknown: n((r) => r.state === 'abandoned'), today: n((r) => HOLDS.has(r.state) && isToday(r)),
    results: sum('results'), kept: sum('kept'), ineligible: sum('ineligible'), median_ms: median(mine.filter((r) => done(r) && r.ok).map((r) => r.latency_ms)),
    usd: sum('usd'), usd_today: sum('usd', mine.filter(isToday)), priced: priced.length, usd_min: priced.length ? Math.min(...priced) : null, usd_med: median(priced), usd_max: priced.length ? Math.max(...priced) : null,
    model: mine.find((r) => r.model)?.model ?? null, evaluated: evaluated.length, eligible: sum('eligible'), unique_new: sum('unique_new'), dupes: sum('dupes'), unresolved: sum('unresolved'), stale: sum('stale'),
    usd_evaluated: sum('usd', evaluated), since: mine.at(-1).started_at,
  };
}

/** → api(method, path, body), like the owner's. `catalogue()` gives { providers, closed }. */
export function localApi({ catalogue, kv = store, now = Date.now } = {}) {
  let D = null;
  const load = async () => {
    D ??= { set: {}, runs: [], ...((await kv.get('kv', KEY).catch(() => null)) ?? {}) };
    for (const r of D.runs) {
      const age = now() - Date.parse(r.started_at);
      if (r.state === 'reserved' && age > STALE_MS) { r.state = 'expired'; r.skip_reason ??= 'never started'; }
      if (r.state === 'started' && age > 3 * STALE_MS) r.state = 'abandoned';
    }
    D.runs = D.runs.filter((r) => now() - Date.parse(r.started_at) < KEEP_DAYS * DAY);
    return D;
  };
  const save = () => kv.put('kv', KEY, D);
  const providers = async () => {
    const { providers: list, closed } = await catalogue();
    await load();
    // On unless you turn it off: nothing is contacted until you press Run.
    return { closed, providers: list.map((p) => ({ ...p, enabled: true, ...(D.set[p.id] ?? {}), stats: statsOf(D.runs, p.id, now()) })) };
  };

  return async function api(method, path, body = {}) {
    let m;
    if (method === 'GET' && path === '/api/research/providers') return { byomcp: false, ...(await providers()) };
    if (method === 'GET' && path === '/api/research/runs') { await load(); return { runs: D.runs }; }
    if ((m = /^\/api\/research\/providers\/([a-z0-9-]+)\/update$/.exec(path))) {
      const p = (await providers()).providers.find((x) => x.id === m[1]);
      if (!p) throw fail(404, 'No such provider');
      const s = { ...(D.set[p.id] ?? {}) };
      if (body.enabled !== undefined) s.enabled = !!body.enabled;
      if (body.allowedTools !== undefined) s.allowedTools = body.allowedTools.filter((t) => p.reviewedTools.includes(t));
      if (body.searchTerms !== undefined) s.searchTerms = body.searchTerms.map((t) => clean(t, 80)).filter(Boolean).slice(0, 6);
      if (body.maxRunsDay !== undefined) { if (!(Number.isInteger(body.maxRunsDay) && body.maxRunsDay >= 0 && body.maxRunsDay <= 48)) throw fail(400, 'Runs a day: 0 to 48'); s.maxRunsDay = body.maxRunsDay; }
      D.set[p.id] = s;
      await save();
      return { ...p, ...s };
    }
    if (path === '/api/research/runs') {
      const want = body.providers?.length ? new Set(body.providers) : null, tickets = [], skipped = [];
      for (const p of (await providers()).providers) {
        if (want && !want.has(p.id)) continue;
        const tools = p.allowedTools.filter((t) => p.reviewedTools.includes(t));
        if (!p.enabled) { if (want) skipped.push({ id: p.id, reason: 'off' }); continue; }
        if (!tools.length) { skipped.push({ id: p.id, reason: 'no tools allowed' }); continue; }
        if ((p.stats?.today ?? 0) >= p.maxRunsDay) { skipped.push({ id: p.id, reason: `daily limit of ${p.maxRunsDay} runs reached` }); continue; }
        const run = { id: crypto.randomUUID(), provider_id: p.id, state: 'reserved', started_at: new Date(now()).toISOString() };
        D.runs.unshift(run);
        tickets.push({ runId: run.id, id: p.id, name: p.name, url: p.url, authKind: p.authKind, tools, searchTerms: p.searchTerms, attribution: p.attribution, link: p.link, retentionDays: p.retentionDays, cacheHours: p.cacheHours });
      }
      await save();
      return { tickets, skipped };
    }
    await load();
    if (path === '/api/research/runs/evaluate') {
      for (const e of body.runs ?? []) {
        const r = D.runs.find((x) => x.id === e.runId);
        if (r) Object.assign(r, { kept: e.kept, eligible: e.eligible, unique_new: e.unique, dupes: e.dupes, unresolved: e.unresolved, stale: e.stale, evaluated: true });
      }
      await save();
      return { ok: true };
    }
    if ((m = /^\/api\/research\/runs\/([0-9a-f-]+)\/(start|release|finish)$/.exec(path))) {
      const r = D.runs.find((x) => x.id === m[1]);
      if (!r) throw fail(404, 'No such run');
      if (m[2] === 'start') { r.state = 'started'; r.dispatched_at = new Date(now()).toISOString(); }
      else if (m[2] === 'release' || body.notSent) { r.state = 'released'; r.skip_reason = clean(body.reason ?? `not sent: ${body.error ?? 'no connection'}`, 120); }
      else Object.assign(r, { state: 'finished', finished_at: new Date(now()).toISOString(), ok: !!body.ok, error: body.error ?? null, latency_ms: Math.round(body.latencyMs ?? 0), results: body.results ?? 0, ineligible: body.ineligible ?? 0,
        input_tokens: body.inputTokens ?? null, output_tokens: body.outputTokens ?? null, cache_tokens: body.cacheTokens ?? null, usd: body.usd ?? null, model: body.model ?? null });
      await save();
      return { ok: true };
    }
    throw fail(404, 'Not available without the owner’s session');
  };
}
