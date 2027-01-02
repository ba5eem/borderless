// Research for a visitor who is not signed in (#282). It answers the same calls the owner's
// Research makes to /api/research, from this browser alone: which providers are on, today's runs
// against each provider's daily limit, and how the last 14 days went. The Borderless server is
// asked for one thing, the list of providers open to everyone and their reviewed read-only tools
// (GET /api/research/public); it never learns whether you searched, for what, or what came back.

import * as store from '../store.ts';
import { newId } from '../browser-safe.ts';
import { sure } from '../sure.ts';
import type { IsoTime } from '../types.ts';
import type { ReviewedCompat, Validation } from './compat.ts';

declare module '../store.ts' {
  interface KvSchema { researchLocal: Partial<LocalResearch>; }
}

// What /api/research answers, to the owner from the server and to a visitor from this file.
export interface ProviderTool { name: string; description?: string; readOnly: boolean; required?: string[] }
/** One provider's last 14 days. */
export interface ProviderStats {
  runs: number;
  finished: number;
  errors: number;
  skipped: number;
  unknown: number;
  today: number;
  results: number;
  kept: number;
  ineligible: number;
  median_ms: number | null;
  usd: number;
  usd_today: number;
  priced: number;
  usd_min: number | null;
  usd_med: number | null;
  usd_max: number | null;
  model: string | null;
  evaluated: number;
  eligible: number;
  unique_new: number;
  dupes: number;
  unresolved: number;
  stale: number;
  usd_evaluated: number;
  since: IsoTime;
}
/** A job board that can be searched: its settings, its last check and how its runs went. */
export interface Provider {
  id: string;
  /** null for a server the owner added. */
  preset: string | null;
  name: string;
  url: string;
  authKind: 'none' | 'bearer';
  ownerOnly: boolean;
  enabled: boolean;
  readOnlyOnly: boolean;
  allowedTools: string[];
  reviewedTools: string[] | null;
  maxRunsDay: number;
  searchTerms: string[];
  tools: ProviderTool[] | null;
  serverInfo: { name: string; version: string; protocol: string } | null;
  lastCheckAt: IsoTime | null;
  lastStatus: string | null;
  lastError: string | null;
  validation: Validation | null;
  validatedAt: IsoTime | null;
  compat: ReviewedCompat | null;
  terms: string;
  termsUrl: string | null;
  attribution: string;
  link: string | null;
  cacheHours: number;
  retentionDays: number;
  geo: string;
  stats: ProviderStats | null;
}
/** A provider only the owner may use, named to visitors. */
export interface ClosedProvider { name: string; terms: string }
export interface Catalogue { providers: Provider[]; closed: ClosedProvider[] }
export interface ProviderList { providers: Provider[]; byomcp: boolean; closed?: ClosedProvider[] }
export type RunState = 'reserved' | 'started' | 'finished' | 'released' | 'expired' | 'abandoned';
/** One search of one provider. What is not known yet is missing here, and null from the server. */
export interface ResearchRun {
  id: string;
  provider_id: string;
  state: RunState;
  started_at: IsoTime;
  dispatched_at?: IsoTime | null;
  finished_at?: IsoTime | null;
  ok?: boolean | null;
  error?: string | null;
  skip_reason?: string | null;
  latency_ms?: number | null;
  results?: number | null;
  kept?: number | null;
  ineligible?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_tokens?: number | null;
  usd?: number | null;
  model?: string | null;
  eligible?: number | null;
  unique_new?: number | null;
  dupes?: number | null;
  unresolved?: number | null;
  stale?: number | null;
  evaluated?: boolean;
}
/** Leave to search one provider once, with the tools it may use. */
export interface RunTicket extends Pick<Provider, 'id' | 'name' | 'url' | 'authKind' | 'searchTerms' | 'attribution' | 'link' | 'retentionDays' | 'cacheHours'> { runId: string; tools: string[] }
export interface RunTickets { tickets: RunTicket[]; skipped: { id: string; reason: string }[] }
/** How a run ended, as the browser reports it. */
export interface RunOutcome {
  ok: boolean;
  notSent?: boolean;
  error?: string;
  latencyMs?: number;
  results: number;
  ineligible: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheTokens?: number;
  usd?: number;
  model?: string | null;
}
export interface RunEvaluation { runId: string; kept: number; eligible: number; unique: number; dupes: number; unresolved: number; stale: number }
export type ProviderPatch = Partial<Pick<Provider, 'enabled' | 'readOnlyOnly' | 'allowedTools' | 'searchTerms' | 'maxRunsDay'>>;
/** api(method, path, body): the caller names the answer it expects from that path. */
export type ResearchApi = <T = unknown>(method: string, path: string, body?: object) => Promise<T>;
/** What a visitor's browser keeps about research. */
export interface LocalResearch { set: Record<string, ProviderPatch>; runs: ResearchRun[] }
export interface LocalApiOptions { catalogue: () => Promise<Catalogue>; kv?: Pick<typeof store, 'get' | 'update'>; now?: () => number }
type LocalBody = ProviderPatch & Partial<RunOutcome> & { providers?: string[]; runs?: RunEvaluation[]; reason?: string };
type SumKey = 'results' | 'kept' | 'ineligible' | 'usd' | 'eligible' | 'unique_new' | 'dupes' | 'unresolved' | 'stale';

const KEY = 'researchLocal';
const DAY = 86400e3, KEEP_DAYS = 14, STALE_MS = 20 * 60_000;
const HOLDS = new Set(['reserved', 'started', 'finished', 'abandoned']);
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const clean = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const median = (xs: (number | null | undefined)[]) => { const s = xs.filter((x): x is number => x != null).sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)] ?? null; };

/** One provider's last 14 days, in the shape the server gives the owner (scanner/src/research.ts). Pure. */
export function statsOf(runs: ResearchRun[], id: string, now = Date.now()): ProviderStats | null {
  const mine = runs.filter((r) => r.provider_id === id), oldest = mine.at(-1);
  if (!oldest) return null;
  const today = new Date(now).toISOString().slice(0, 10), n = (f: (r: ResearchRun) => boolean) => mine.filter(f).length, sum = (k: SumKey, list = mine) => list.reduce((a, r) => a + (r[k] ?? 0), 0);
  const isToday = (r: ResearchRun) => r.started_at.slice(0, 10) === today, done = (r: ResearchRun) => r.state === 'finished', priced = mine.map((r) => r.usd).filter((x): x is number => x != null && x > 0), evaluated = mine.filter((r) => r.evaluated);
  return {
    runs: n((r) => ['started', 'finished', 'abandoned'].includes(r.state)), finished: n(done), errors: n((r) => done(r) && !r.ok),
    skipped: n((r) => ['released', 'expired'].includes(r.state)), unknown: n((r) => r.state === 'abandoned'), today: n((r) => HOLDS.has(r.state) && isToday(r)),
    results: sum('results'), kept: sum('kept'), ineligible: sum('ineligible'), median_ms: median(mine.filter((r) => done(r) && r.ok).map((r) => r.latency_ms)),
    usd: sum('usd'), usd_today: sum('usd', mine.filter(isToday)), priced: priced.length, usd_min: priced.length ? Math.min(...priced) : null, usd_med: median(priced), usd_max: priced.length ? Math.max(...priced) : null,
    model: mine.find((r) => r.model)?.model ?? null, evaluated: evaluated.length, eligible: sum('eligible'), unique_new: sum('unique_new'), dupes: sum('dupes'), unresolved: sum('unresolved'), stale: sum('stale'),
    usd_evaluated: sum('usd', evaluated), since: oldest.started_at,
  };
}

/** → api(method, path, body), like the owner's. `catalogue()` gives { providers, closed }. */
export function localApi({ catalogue, kv = store, now = Date.now }: LocalApiOptions = {} as LocalApiOptions): ResearchApi {
  // Nothing is held between calls: another tab may have run a search or changed a setting since (#452).
  const tidy = (kept: Partial<LocalResearch> | null | undefined): LocalResearch => {
    const D: LocalResearch = { set: {}, runs: [], ...(kept ?? {}) };
    for (const r of D.runs) {
      const age = now() - Date.parse(r.started_at);
      if (r.state === 'reserved' && age > STALE_MS) { r.state = 'expired'; r.skip_reason ??= 'never started'; }
      if (r.state === 'started' && age > 3 * STALE_MS) r.state = 'abandoned';
    }
    D.runs = D.runs.filter((r) => now() - Date.parse(r.started_at) < KEEP_DAYS * DAY);
    return D;
  };
  const load = async () => tidy(await kv.get('kv', KEY).catch(() => null));
  /** Changes what is stored now, whichever tab wrote it, in one step. → what fn returned; when it throws, nothing is changed. */
  const change = async <T>(fn: (D: LocalResearch) => T): Promise<T> => {
    const made: { out?: { value: T } | { err: unknown } } = {};
    await kv.update('kv', KEY, (was) => {
      const D = tidy(was);
      try { made.out = { value: fn(D) }; return D; } catch (err) { made.out = { err }; return was ?? D; }
    });
    const out = sure(made.out, 'what the change came to');
    if ('err' in out) throw out.err;
    return out.value;
  };
  // On unless you turn it off: nothing is contacted until you press Run.
  const withSet = (list: Provider[], D: LocalResearch): Provider[] => list.map((p) => ({ ...p, enabled: true, ...(D.set[p.id] ?? {}), stats: statsOf(D.runs, p.id, now()) }));
  const providers = async () => { const { providers: list, closed } = await catalogue(); return { closed, providers: withSet(list, await load()) }; };

  return async function api(method: string, path: string, body: LocalBody = {}) {
    if (method === 'GET' && path === '/api/research/providers') return { byomcp: false, ...(await providers()) };
    if (method === 'GET' && path === '/api/research/runs') return { runs: (await load()).runs };
    const which = /^\/api\/research\/providers\/([a-z0-9-]+)\/update$/.exec(path);
    if (which) {
      const p = (await providers()).providers.find((x) => x.id === which[1]);
      if (!p) throw fail(404, 'No such provider');
      const s: ProviderPatch = {};
      if (body.enabled !== undefined) s.enabled = !!body.enabled;
      if (body.allowedTools !== undefined) s.allowedTools = body.allowedTools.filter((t) => p.reviewedTools?.includes(t));
      if (body.searchTerms !== undefined) s.searchTerms = body.searchTerms.map((t) => clean(t, 80)).filter(Boolean).slice(0, 6);
      if (body.maxRunsDay !== undefined) { if (!(Number.isInteger(body.maxRunsDay) && body.maxRunsDay >= 0 && body.maxRunsDay <= 48)) throw fail(400, 'Runs a day: 0 to 48'); s.maxRunsDay = body.maxRunsDay; }
      return { ...p, ...await change((D) => (D.set[p.id] = { ...D.set[p.id], ...s })) };
    }
    if (path === '/api/research/runs') {
      const want = body.providers?.length ? new Set(body.providers) : null, { providers: list } = await catalogue();
      // Counted and reserved in one step, so two tabs cannot both take the last run of the day.
      return change((D) => {
        const tickets: RunTicket[] = [], skipped: RunTickets['skipped'] = [];
        for (const p of withSet(list, D)) {
          if (want && !want.has(p.id)) continue;
          const tools = p.allowedTools.filter((t) => p.reviewedTools?.includes(t));
          if (!p.enabled) { if (want) skipped.push({ id: p.id, reason: 'off' }); continue; }
          if (!tools.length) { skipped.push({ id: p.id, reason: 'no tools allowed' }); continue; }
          if ((p.stats?.today ?? 0) >= p.maxRunsDay) { skipped.push({ id: p.id, reason: `daily limit of ${p.maxRunsDay} runs reached` }); continue; }
          const run: ResearchRun = { id: newId(), provider_id: p.id, state: 'reserved', started_at: new Date(now()).toISOString() };
          D.runs.unshift(run);
          tickets.push({ runId: run.id, id: p.id, name: p.name, url: p.url, authKind: p.authKind, tools, searchTerms: p.searchTerms, attribution: p.attribution, link: p.link, retentionDays: p.retentionDays, cacheHours: p.cacheHours });
        }
        return { tickets, skipped };
      });
    }
    if (path === '/api/research/runs/evaluate') {
      await change((D) => { for (const e of body.runs ?? []) {
        const r = D.runs.find((x) => x.id === e.runId);
        if (r) Object.assign(r, { kept: e.kept, eligible: e.eligible, unique_new: e.unique, dupes: e.dupes, unresolved: e.unresolved, stale: e.stale, evaluated: true });
      } });
      return { ok: true };
    }
    const step = /^\/api\/research\/runs\/([0-9a-f-]+)\/(start|release|finish)$/.exec(path);
    if (step) {
      const [, id, what] = step;
      await change((D) => {
        const r = D.runs.find((x) => x.id === id);
        if (!r) throw fail(404, 'No such run');
        if (what === 'start') { r.state = 'started'; r.dispatched_at = new Date(now()).toISOString(); }
        else if (what === 'release' || body.notSent) { r.state = 'released'; r.skip_reason = clean(body.reason ?? `not sent: ${body.error ?? 'no connection'}`, 120); }
        else Object.assign(r, { state: 'finished', finished_at: new Date(now()).toISOString(), ok: !!body.ok, error: body.error ?? null, latency_ms: Math.round(body.latencyMs ?? 0), results: body.results ?? 0, ineligible: body.ineligible ?? 0,
          input_tokens: body.inputTokens ?? null, output_tokens: body.outputTokens ?? null, cache_tokens: body.cacheTokens ?? null, usd: body.usd ?? null, model: body.model ?? null });
      });
      return { ok: true };
    }
    throw fail(404, 'Not available without the owner’s session');
  } as ResearchApi;
}
