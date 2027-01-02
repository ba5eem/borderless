// MCP research on the server side (issue #95). Research itself runs in the user's browser with
// the user's own Claude key; this module is what Borderless offers around it, enforced here:
//   - who may use research (session + role + feature flag), per provider;
//   - each user's provider settings and custom MCP servers (rows are always scoped to the user);
//   - connection tests and tool discovery (SSRF-guarded, no AI, see mcp.ts);
//   - run tickets: which providers and tools a run may use, within each provider's daily cap;
//     a ticket holds a slot until it is started, given back or expires (#164);
//   - run stats for reliability, cost and what each provider adds (#165, #167);
//   - compatibility checks per provider (#163, compat.ts);
//   - adding the companies research finds to the master list, so the hourly scan covers them.
// No secrets are stored or accepted: Claude keys and provider tokens stay in the browser.

import crypto from 'node:crypto';
import { PRESETS, presetById, neverAllowed } from './providers.ts';
import { discover as discoverMcp, checkUrl, UnsafeUrl, McpError, TOOL_NAME } from './mcp.ts';
import { validate } from './compat.ts';
import { slug, BadInput, Conflict, NotFound as NotFoundR } from './admin.ts';
import { tx } from './db.ts';
import { safeJson } from './facts.ts';
import { rateLimiter } from './auth.ts';
import { one } from './sure.ts';
import type { CompatOutcome, CompatReport } from './compat.ts';
import type { DiscoveredTool, Discovery } from './mcp.ts';
import type { Preset } from './providers.ts';
import type { Pool, Queryable, SeedCompany } from './types.ts';

type AuthKind = 'none' | 'bearer';
/** A failed test has no tool list and no server info. */
type Tested = Partial<Omit<Discovery, 'tools' | 'serverInfo'>> & { tools: DiscoveredTool[] | null; serverInfo: Discovery['serverInfo'] | null };

/** The signed-in user (auth.ts session). */
export interface ResearchUser { userId: number | null; role: string }
export interface ResearchOptions {
  admin?: { queueCandidate(input: { name: string; website: string }): Promise<{ id: string; state: string }> } | null;
  discover?: (url: string) => Promise<Discovery>;
  testsPerMin?: number;
}
export type Research = ReturnType<typeof createResearch>;
/** Who a feature is open to, by feature key. */
export type Flags = Record<string, string>;
/** A row of mcp_providers. */
export interface ProviderRow {
  id: string;
  user_id: number;
  preset: string | null;
  name: string;
  url: string;
  auth_kind: AuthKind;
  enabled: boolean;
  read_only_only: boolean;
  allowed_tools: string[];
  max_runs_day: number;
  search_terms: string[];
  tools: DiscoveredTool[] | null;
  server_info: Discovery['serverInfo'] | null;
  last_check_at: Date | null;
  last_status: string | null;
  last_error: string | null;
  validation: (CompatReport & { at: string }) | null;
  validated_at: Date | null;
}
/** A provider's runs over the last 14 days. */
export interface ProviderStats {
  provider_id: string;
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
  since: Date;
}
export type RunState = 'reserved' | 'started' | 'finished' | 'released' | 'expired' | 'abandoned';
export interface RunRow {
  id: string;
  provider_id: string;
  state: RunState;
  started_at: Date;
  dispatched_at: Date | null;
  finished_at: Date | null;
  ok: boolean | null;
  error: string | null;
  skip_reason: string | null;
  latency_ms: number | null;
  results: number | null;
  kept: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_tokens: number | null;
  usd: number | null;
  model: string | null;
  eligible: number | null;
  unique_new: number | null;
  dupes: number | null;
}
export interface Skipped { id: string; reason: string }
// What the browser sends: every field is checked before it is used.
export interface ProviderPatch { enabled?: unknown; readOnlyOnly?: unknown; authKind?: unknown; allowedTools?: unknown; maxRunsDay?: unknown; searchTerms?: unknown; name?: unknown }
export interface CustomInput { name?: unknown; url?: unknown; authKind?: unknown }
export interface RunOutcome {
  ok?: unknown;
  notSent?: unknown;
  error?: unknown;
  latencyMs?: unknown;
  results?: unknown;
  kept?: unknown;
  ineligible?: unknown;
  inputTokens?: unknown;
  outputTokens?: unknown;
  cacheTokens?: unknown;
  usd?: unknown;
  model?: unknown;
}
/** What the tool rules need to know about a provider (see toolProblem). */
interface ToolRules { preset: string | null; tools: DiscoveredTool[] | null; readOnlyOnly: boolean; authKind: AuthKind; lastStatus: string | null }

export class Forbidden extends Error {}

const MAX_CUSTOM = 20;
const MAX_TERMS = 6;
const TESTS_PER_MIN = 6;
const COMPANIES_PER_CALL = 25;
const COMPANIES_PER_DAY = 150;
// A ticket not started within this long is freed: the tab closed, or the run stopped and could
// not say so (signed out). Longer than a whole run takes. A started run never finished after
// ABANDON_MIN is marked abandoned: it may have been billed, so its slot stays used.
const RESERVE_MIN = 20;
const ABANDON_MIN = 60;
// States that hold a daily slot (migration 011).
const HOLDS = `('reserved', 'started', 'finished', 'abandoned')`;

/** Strips anything shaped like a key or token from text that is stored or shown (#165). */
export function scrub(text: unknown): string {
  return String(text ?? '')
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, '[key]')
    .replace(/\b(bearer|token|authorization)(\s*[:=]?\s*)[A-Za-z0-9._~+/-]{12,}=*/gi, '$1$2[token]')
    .replace(/([?&][^=&#\s]*(key|token|secret|auth|sig)[^=&#\s]*=)[^&#\s]+/gi, '$1[redacted]')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]');
}
// Job boards and aggregators: their host is not the employer's website.
const NOT_EMPLOYER = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|workday\.com|bamboohr\.com|recruitee\.com|breezy\.hr|jobvite\.com|icims\.com|teamtailor\.com|personio\.(de|com)|rippling\.com|rippling-ats\.com|pinpointhq\.com|homerun\.co|join\.com|jazzhr\.com|applytojob\.com|gem\.com|dover\.com|wellfound\.com|angel\.co|linkedin\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|himalayas\.app|jobicy\.com|hiringcafe\.com|jobradar\.ai|devglobaljobs\.com|remoteok\.com|weworkremotely\.com|remotive\.com|otta\.com|welcometothejungle\.com|google\.com|notion\.site|notion\.so|github\.io|ycombinator\.com|workatastartup\.com)$/i;

const hostOf = (u: string | null | undefined) => { try { return new URL(u ?? '').hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const cleanStr = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const httpsUrl = (v: unknown) => { try { const u = new URL(String(v)); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; } };

export function createResearch(db: Pool, { admin, discover = discoverMcp, testsPerMin = TESTS_PER_MIN }: ResearchOptions = {}) {
  const testLimit = rateLimiter({ limit: testsPerMin, windowMs: 60_000 }); // by user id; forgets old ones (#347)

  // ---------- access ----------
  async function flags(): Promise<Flags> {
    const { rows } = await db.query<{ key: string; audience: string }>('SELECT key, audience FROM feature_flags');
    return Object.fromEntries(rows.map((r) => [r.key, r.audience]));
  }
  const allowed = (audience: string, user: ResearchUser | null | undefined) => audience === 'members' || audience === 'public' ? !!user : audience === 'owner' ? user?.role === 'owner' : false;
  const signedIn = (user: ResearchUser | null | undefined): number => { if (!user?.userId) throw new Forbidden('Sign in first'); return user.userId; };
  /** The features, if research is open to this signed-in user; otherwise throws Forbidden. */
  async function gate(user: ResearchUser | null | undefined, key = 'research.mcp') {
    signedIn(user);
    const f = await flags();
    if (!allowed(f[key] ?? 'nobody', user)) throw new Forbidden('Research is not open to this account');
    return f;
  }
  /**
   * For a visitor who is not signed in (#282): the presets whose terms allow anyone, with their
   * reviewed tools, and the names of the ones they do not. Nothing about the visitor is asked or
   * kept; their runs stay in their browser (web/research/local.ts).
   */
  async function publicList() {
    const f = await flags();
    if (f['research.mcp'] !== 'public') throw new Forbidden('Research is not open to visitors');
    return {
      providers: PRESETS.filter((p) => p.audience === 'flag').map((p) => view(p.id, null, null)),
      closed: PRESETS.filter((p) => p.audience === 'owner').map((p) => ({ name: p.name, terms: p.terms })),
    };
  }
  const presetAllowed = (p: Preset, user: ResearchUser, f: Flags) => (p.audience === 'owner' ? user.role === 'owner' : allowed(f['research.mcp'] ?? 'nobody', user));

  // ---------- providers ----------
  async function rows(userId: number) {
    const { rows: r } = await db.query<ProviderRow>('SELECT * FROM mcp_providers WHERE user_id = $1 ORDER BY created_at', [userId]);
    return new Map(r.map((x) => [x.id, x]));
  }
  /** Frees tickets never started and marks started runs that never finished (#164). */
  async function reconcile(c: Queryable, userId: number) {
    await c.query(
      `UPDATE research_runs SET state = 'expired', skip_reason = coalesce(skip_reason, 'never started')
        WHERE user_id = $1 AND state = 'reserved' AND started_at < now() - make_interval(mins => $2)`, [userId, RESERVE_MIN]);
    await c.query(
      `UPDATE research_runs SET state = 'abandoned'
        WHERE user_id = $1 AND state = 'started' AND dispatched_at < now() - make_interval(mins => $2)`, [userId, ABANDON_MIN]);
  }
  // Runs: providers actually contacted. Skips (given back, expired) are counted apart and are
  // never errors; abandoned runs are unknown, not errors (#167).
  async function stats(userId: number) {
    await reconcile(db, userId);
    const { rows: r } = await db.query<ProviderStats>(
      `SELECT provider_id,
              count(*) FILTER (WHERE state IN ('started', 'finished', 'abandoned'))::int AS runs,
              count(*) FILTER (WHERE state = 'finished')::int AS finished,
              count(*) FILTER (WHERE state = 'finished' AND ok IS FALSE)::int AS errors,
              count(*) FILTER (WHERE state IN ('released', 'expired'))::int AS skipped,
              count(*) FILTER (WHERE state = 'abandoned')::int AS unknown,
              count(*) FILTER (WHERE state IN ${HOLDS} AND started_at >= date_trunc('day', now()))::int AS today,
              coalesce(sum(results), 0)::int AS results, coalesce(sum(kept), 0)::int AS kept,
              coalesce(sum(ineligible), 0)::int AS ineligible,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE state = 'finished' AND ok)::int AS median_ms,
              coalesce(sum(usd), 0)::float AS usd,
              coalesce(sum(usd) FILTER (WHERE started_at >= date_trunc('day', now())), 0)::float AS usd_today,
              count(usd) FILTER (WHERE usd > 0)::int AS priced,
              min(usd) FILTER (WHERE usd > 0)::float AS usd_min,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY usd) FILTER (WHERE usd > 0)::float AS usd_med,
              max(usd) FILTER (WHERE usd > 0)::float AS usd_max,
              (array_agg(model ORDER BY started_at DESC) FILTER (WHERE model IS NOT NULL))[1] AS model,
              count(*) FILTER (WHERE evaluated_at IS NOT NULL)::int AS evaluated,
              coalesce(sum(eligible), 0)::int AS eligible, coalesce(sum(unique_new), 0)::int AS unique_new,
              coalesce(sum(dupes), 0)::int AS dupes, coalesce(sum(unresolved), 0)::int AS unresolved,
              coalesce(sum(stale), 0)::int AS stale,
              coalesce(sum(usd) FILTER (WHERE evaluated_at IS NOT NULL), 0)::float AS usd_evaluated,
              min(started_at) AS since
         FROM research_runs WHERE user_id = $1 AND started_at > now() - interval '14 days' GROUP BY provider_id`, [userId]);
    return new Map(r.map((x) => [x.provider_id, x]));
  }
  function view(p: string | null, row: ProviderRow | null | undefined, st: ProviderStats | null | undefined) {
    const preset = p ? presetById(p) : null;
    const tools = row?.tools ?? null, from = row ?? preset;
    if (!from) throw new Error('A provider is a preset or a row');
    return {
      id: from.id,
      preset: preset ? preset.id : null,
      name: from.name,
      url: from.url,
      authKind: row?.auth_kind ?? 'none',
      ownerOnly: preset ? preset.audience === 'owner' : true,
      enabled: row?.enabled ?? false,
      readOnlyOnly: row?.read_only_only ?? true,
      allowedTools: 'allowed_tools' in from ? from.allowed_tools : from.tools,
      reviewedTools: preset?.reviewed ?? null,
      maxRunsDay: row?.max_runs_day ?? 6,
      searchTerms: row?.search_terms ?? [],
      tools,
      serverInfo: row?.server_info ?? null,
      lastCheckAt: row?.last_check_at ?? null,
      lastStatus: row?.last_status ?? null,
      lastError: row?.last_error ?? null,
      validation: row?.validation ?? null,
      validatedAt: row?.validated_at ?? null,
      compat: preset?.compat ?? null,
      terms: preset?.terms ?? 'A server you added. Its own terms apply; you are responsible for having the right to use it this way.',
      termsUrl: preset?.termsUrl ?? null,
      attribution: preset?.attribution ?? `via ${row?.name ?? 'custom server'}`,
      link: preset?.link ?? null,
      cacheHours: preset?.cacheHours ?? 24,
      retentionDays: preset?.retentionDays ?? 7,
      geo: preset?.geo ?? 'unknown',
      stats: st ?? null,
    };
  }
  async function list(user: ResearchUser) {
    const f = await gate(user), uid = signedIn(user);
    const [r, st] = await Promise.all([rows(uid), stats(uid)]);
    const out = PRESETS.filter((p) => presetAllowed(p, user, f)).map((p) => view(p.id, r.get(p.id), st.get(p.id)));
    if (allowed(f['research.byomcp'] ?? 'nobody', user)) {
      for (const row of r.values()) if (!row.preset) out.push(view(null, row, st.get(row.id)));
    }
    return { providers: out, byomcp: allowed(f['research.byomcp'] ?? 'nobody', user), flags: user.role === 'owner' ? f : undefined };
  }
  async function find(user: ResearchUser, id: string) {
    const f = await gate(user), uid = signedIn(user);
    const r = (await rows(uid)).get(id) ?? null;
    const p = presetById(id);
    if (p) {
      if (!presetAllowed(p, user, f)) throw new NotFoundR('No such provider');
      return { preset: p, row: r, url: (r ?? p).url, uid };
    }
    if (!r || r.preset) throw new NotFoundR('No such provider');
    if (!allowed(f['research.byomcp'] ?? 'nobody', user)) throw new NotFoundR('No such provider');
    return { preset: null, row: r, url: r.url, uid };
  }
  async function ensureRow(uid: number, preset: Preset) {
    await db.query(
      `INSERT INTO mcp_providers (id, user_id, preset, name, url, allowed_tools) VALUES ($1, $2, $1, $3, $4, $5)
       ON CONFLICT (user_id, id) DO NOTHING`,
      [preset.id, uid, preset.name, preset.url, preset.tools],
    );
  }

  /**
   * Why a tool can't be turned on for a provider, or null if it can. `p` has preset, tools (the
   * last tools/list, or null), readOnlyOnly, authKind and lastStatus. The same rules decide what
   * a user may pick, what a test keeps and what a run ticket carries.
   */
  function toolProblem(name: unknown, p: ToolRules): string | null {
    if (typeof name !== 'string' || !TOOL_NAME.test(name)) return 'Bad tool name';
    if (neverAllowed(name)) return `${name} can act on an account or spend money, so it can't be turned on`;
    const preset = p.preset ? presetById(p.preset) : null;
    // Presets: only the job-search tools reviewed for that server, whatever the toggle says.
    if (preset && !preset.reviewed.includes(name)) return `${name} is not one of the job-search tools reviewed for ${preset.name}`;
    const known = Array.isArray(p.tools) ? p.tools.find((t) => t.name === name) : undefined;
    if (Array.isArray(p.tools) && !known) return `${name} is not one of this server's tools; test the connection again`;
    if (preset) return null;
    if (known) return p.readOnlyOnly && !known.readOnly ? `${name} is not marked read-only` : null;
    // A custom server that lists its tools only with a token: the token stays in the browser, so
    // Borderless can't see the list. The user may name tools from the server's documentation, but
    // only with the read-only check off, since nothing here can confirm it.
    if (p.authKind !== 'bearer' || p.lastStatus !== 'auth_required') return 'Test the connection first, so Borderless can check the tools';
    if (p.readOnlyOnly) return `${name} can't be checked as read-only without the token; turn off “Read-only tools only” to allow it by name`;
    return null;
  }
  const rowTools = (row: ProviderRow): ToolRules => ({ preset: row.preset, tools: row.tools, readOnlyOnly: row.read_only_only, authKind: row.auth_kind, lastStatus: row.last_status });

  /** Checks a tool list a user wants to allow against what the server has and the safety rules. */
  function cleanTools(list: unknown, p: ToolRules) {
    if (!Array.isArray(list) || list.length > 50) throw new BadInput('allowedTools is a list of tool names');
    const out: string[] = [];
    for (const name of list) {
      const problem = toolProblem(name, p);
      if (problem) throw new BadInput(problem);
      if (!out.includes(name)) out.push(name);
    }
    return out;
  }

  async function update(user: ResearchUser, id: string, patch: ProviderPatch = {}) {
    const { preset, row, uid } = await find(user, id);
    if (preset && !row) await ensureRow(uid, preset);
    const cur = (await rows(uid)).get(id);
    if (!cur) throw new NotFoundR('No such provider'); // removed in another tab a moment ago
    const set: Partial<ProviderRow> = {};
    if (patch.enabled !== undefined) set.enabled = !!patch.enabled;
    if (patch.readOnlyOnly !== undefined) set.read_only_only = !!patch.readOnlyOnly;
    if (patch.authKind !== undefined && !preset) {
      if (!['none', 'bearer'].includes(patch.authKind as string)) throw new BadInput('authKind is none or bearer');
      set.auth_kind = patch.authKind as AuthKind;
    }
    const next = { ...rowTools(cur), readOnlyOnly: set.read_only_only ?? cur.read_only_only, authKind: set.auth_kind ?? cur.auth_kind };
    if (patch.allowedTools !== undefined) set.allowed_tools = cleanTools(patch.allowedTools, next);
    else if (set.read_only_only !== undefined || set.auth_kind !== undefined) set.allowed_tools = cur.allowed_tools.filter((n) => !toolProblem(n, next));
    if (patch.maxRunsDay !== undefined) {
      const n = Number(patch.maxRunsDay);
      if (!Number.isInteger(n) || n < 0 || n > 48) throw new BadInput('maxRunsDay is 0 to 48');
      set.max_runs_day = n;
    }
    if (patch.searchTerms !== undefined) {
      if (!Array.isArray(patch.searchTerms)) throw new BadInput('searchTerms is a list');
      set.search_terms = patch.searchTerms.map((t) => cleanStr(t, 80)).filter(Boolean).slice(0, MAX_TERMS);
    }
    if (patch.name !== undefined && !preset) set.name = cleanStr(patch.name, 60) || cur.name;
    const cols = Object.keys(set) as (keyof ProviderRow)[];
    if (cols.length) {
      await db.query(
        `UPDATE mcp_providers SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')}, updated_at = now() WHERE user_id = $1 AND id = $2`,
        [uid, id, ...cols.map((c) => set[c])],
      );
    }
    return (await list(user)).providers.find((p) => p.id === id);
  }

  async function addCustom(user: ResearchUser, input: CustomInput = {}) {
    const f = await gate(user, 'research.byomcp'), uid = signedIn(user);
    void f;
    const name = cleanStr(input.name, 60);
    if (!name) throw new BadInput('Give the server a name');
    let url: string;
    try { url = checkUrl(input.url as string).href; } catch (err) { throw new BadInput((err as Error).message); }
    const authKind = input.authKind === 'bearer' ? 'bearer' : 'none';
    const id = 'c-' + crypto.randomBytes(5).toString('hex');
    await tx(db, async (c) => {
      // One at a time per person, so servers added at once cannot pass the limit together (#380).
      await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [uid]);
      const { n } = one(await c.query<{ n: number }>('SELECT count(*)::int AS n FROM mcp_providers WHERE user_id = $1 AND preset IS NULL', [uid]));
      if (n >= MAX_CUSTOM) throw new BadInput(`At most ${MAX_CUSTOM} servers`);
      await c.query(
        'INSERT INTO mcp_providers (id, user_id, name, url, auth_kind, allowed_tools) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, uid, name, url, authKind, []],
      );
    });
    return (await list(user)).providers.find((p) => p.id === id);
  }

  /** Revokes a custom server: its row and run history go. Presets go back to their defaults
   *  (their run history stays, so the daily cap still counts today's runs). */
  async function remove(user: ResearchUser, id: string) {
    const { preset, uid } = await find(user, id);
    await tx(db, async (c) => {
      await c.query('DELETE FROM mcp_providers WHERE user_id = $1 AND id = $2', [uid, id]);
      if (!preset) await c.query('DELETE FROM research_runs WHERE user_id = $1 AND provider_id = $2', [uid, id]);
    });
    return { id, removed: true };
  }

  async function test(user: ResearchUser, id: string) {
    const { preset, row, url, uid } = await find(user, id);
    if (!testLimit(String(uid))) throw new BadInput('Too many tests; wait a minute');
    if (preset && !row) await ensureRow(uid, preset);
    let result: Tested, status: string, error: string | null = null, thrown: McpError | null = null;
    try {
      const found = await discover(url);
      result = found;
      status = found.status;
    } catch (err) {
      status = 'error';
      thrown = err as McpError;
      error = err instanceof UnsafeUrl || err instanceof McpError ? err.message : 'The test failed';
      result = { tools: null, serverInfo: null };
    }
    const cur = (await rows(uid)).get(id);
    if (!cur) throw new NotFoundR('No such provider'); // removed while it was being checked (#311)
    const v = validate({ preset: preset?.id ?? null, authKind: cur.auth_kind, allowedTools: cur.allowed_tools, tools: cur.tools },
      thrown ? { error: thrown.kind ? thrown : { message: error ?? '' } } : { result } as CompatOutcome);
    // A preset whose approved tools went missing keeps its last good tool list and selection:
    // the change is shown for review instead of quietly taking effect (#163).
    const keepLastGood = preset && v.status === 'changed' && v.missing.length && Array.isArray(cur.tools);
    const tools = status === 'ok' && !keepLastGood ? result.tools : null;
    // Keep only allowed tools that still exist and pass the rules.
    let allowedTools: string[] | undefined;
    if (tools) allowedTools = cur.allowed_tools.filter((n) => !toolProblem(n, { ...rowTools(cur), tools }));
    const at = new Date().toISOString();
    await db.query(
      `UPDATE mcp_providers SET tools = coalesce($3, tools), server_info = coalesce($4, server_info), last_check_at = now(),
              last_status = $5, last_error = $6, allowed_tools = coalesce($7, allowed_tools), validation = $8,
              validated_at = CASE WHEN $9 THEN now() ELSE validated_at END, updated_at = now()
        WHERE user_id = $1 AND id = $2`,
      [uid, id, tools ? safeJson(tools) : null, result.serverInfo ? safeJson(result.serverInfo) : null, status, error, allowedTools ?? null,
        safeJson({ ...v, at }), v.status === 'verified'],
    );
    return { status, error, validation: v.status, ms: result.ms ?? null, serverInfo: result.serverInfo, toolCount: result.tools?.length ?? null, provider: (await list(user)).providers.find((p) => p.id === id) };
  }

  // ---------- runs ----------
  /** Today's slots a provider holds, after freeing stale tickets. Call with its provider row locked. */
  async function used(c: Queryable, userId: number, providerId: string) {
    await reconcile(c, userId);
    const { n } = one(await c.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM research_runs WHERE user_id = $1 AND provider_id = $2 AND state IN ${HOLDS} AND started_at >= date_trunc('day', now())`, [userId, providerId]));
    return n;
  }

  /**
   * Which of the asked-for providers may run now, with the tools they may use. Each ticket holds
   * a slot (reserved); the browser starts it just before it contacts the provider, or gives it
   * back. Tickets neither started nor given back free themselves after RESERVE_MIN.
   */
  async function startRun(user: ResearchUser, ids: unknown) {
    const { providers } = await list(user), uid = signedIn(user);
    const want = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
    const tickets = [], skipped: Skipped[] = [];
    for (const p of providers) {
      if (want && !want.has(p.id)) continue;
      if (!p.enabled) { if (want) skipped.push({ id: p.id, reason: 'off' }); continue; }
      // Tools a check found gone stay out until the list is reviewed (#163).
      const gone = new Set(p.validation?.status === 'changed' ? p.validation.missing ?? [] : []);
      const tools = p.allowedTools.filter((n) => !toolProblem(n, p) && !gone.has(n));
      if (!tools.length) { skipped.push({ id: p.id, reason: 'no tools allowed' }); continue; }
      // Check the cap and take a slot in one step: the provider's row is locked, so runs started
      // at the same time from other tabs or devices wait and then see this one.
      const r = await tx(db, async (c) => {
        const { rows: [row] } = await c.query<{ max_runs_day: number }>('SELECT max_runs_day FROM mcp_providers WHERE user_id = $1 AND id = $2 FOR UPDATE', [uid, p.id]);
        if (!row) return null;
        if (await used(c, uid, p.id) >= row.max_runs_day) return null;
        return one(await c.query<{ id: string }>('INSERT INTO research_runs (user_id, provider_id) VALUES ($1, $2) RETURNING id', [uid, p.id]));
      });
      if (!r) { skipped.push({ id: p.id, reason: `daily limit of ${p.maxRunsDay} runs reached` }); continue; }
      tickets.push({
        runId: String(r.id), id: p.id, name: p.name, url: p.url, authKind: p.authKind, tools,
        searchTerms: p.searchTerms, attribution: p.attribution, link: p.link, retentionDays: p.retentionDays, cacheHours: p.cacheHours,
      });
    }
    return { tickets, skipped };
  }

  const runIdOk = (runId: unknown) => { if (!/^\d{1,18}$/.test(String(runId))) throw new BadInput('runId'); };
  const int = (v: unknown, max = 1e9) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.round(Number(v)))) : null);

  /**
   * The browser is about to contact the provider: the ticket's slot is now a billable attempt.
   * A ticket that expired meanwhile gets its slot back only if the provider still has room.
   * → { ok: true }, or Conflict when it can no longer run.
   */
  async function dispatchRun(user: ResearchUser, runId: string) {
    await gate(user);
    const uid = signedIn(user);
    runIdOk(runId);
    const off = await tx(db, async (c) => {
      const { rows: [run] } = await c.query<{ provider_id: string; state: RunState }>('SELECT provider_id, state FROM research_runs WHERE id = $1 AND user_id = $2', [runId, uid]);
      if (!run) throw new NotFoundR('No such run');
      const { rows: [prov] } = await c.query<{ max_runs_day: number; enabled: boolean }>('SELECT max_runs_day, enabled FROM mcp_providers WHERE user_id = $1 AND id = $2 FOR UPDATE', [uid, run.provider_id]);
      const { rows: [cur] } = await c.query<{ state: RunState }>('SELECT state FROM research_runs WHERE id = $1 FOR UPDATE', [runId]);
      // Its server was removed, with its runs, while this waited for the lock (#380).
      if (!cur) throw new NotFoundR('No such run');
      if (cur.state === 'started') return false;
      if (!prov?.enabled) {
        // Given back (kept, unlike a throw inside the transaction), then refused below.
        if (cur.state === 'reserved') await c.query(`UPDATE research_runs SET state = 'released', skip_reason = 'turned off' WHERE id = $1`, [runId]);
        return true;
      }
      if (cur.state === 'expired') {
        if (await used(c, uid, run.provider_id) >= prov.max_runs_day) throw new Conflict(`Daily limit of ${prov.max_runs_day} runs reached`);
      } else if (cur.state !== 'reserved') throw new Conflict('This run ticket was already used or given back');
      await c.query(`UPDATE research_runs SET state = 'started', dispatched_at = now(), skip_reason = NULL WHERE id = $1`, [runId]);
      return false;
    });
    if (off) throw new Conflict('This provider was turned off');
    return { ok: true };
  }

  /** Gives back a ticket that was never started: a deliberate skip, not a failure (#164). */
  async function releaseRun(user: ResearchUser, runId: string, reason?: unknown) {
    await gate(user);
    const uid = signedIn(user);
    runIdOk(runId);
    const r = await db.query(
      `UPDATE research_runs SET state = 'released', skip_reason = $3 WHERE id = $1 AND user_id = $2 AND state IN ('reserved', 'expired') RETURNING id`,
      [runId, uid, scrub(cleanStr(reason, 120)) || 'skipped'],
    );
    if (!r.rowCount) {
      const { rows: [x] } = await db.query<{ state: RunState }>('SELECT state FROM research_runs WHERE id = $1 AND user_id = $2', [runId, uid]);
      if (!x) throw new NotFoundR('No such run');
      return { ok: true, state: x.state };
    }
    return { ok: true, state: 'released' };
  }

  async function finishRun(user: ResearchUser, runId: string, s: RunOutcome = {}) {
    await gate(user);
    const uid = signedIn(user);
    runIdOk(runId);
    // The request never left the browser (no connection to Anthropic) and nothing was billed:
    // the provider was not contacted, so this is a skip and the slot is free again (#164).
    if (s.notSent === true && !(Number(s.usd) > 0) && !(Number(s.inputTokens) > 0)) {
      const r = await db.query(
        `UPDATE research_runs SET state = 'released', skip_reason = $3, finished_at = now()
          WHERE id = $1 AND user_id = $2 AND finished_at IS NULL AND state IN ('reserved', 'started')`,
        [runId, uid, scrub(cleanStr(`not sent: ${s.error ?? 'no connection'}`, 120))],
      );
      if (!r.rowCount) throw new NotFoundR('No such run');
      return { ok: true, state: 'released' };
    }
    // A ticket finished without being started (older browsers) counts as started now. Error text
    // is scrubbed of anything shaped like a key or token before it is stored.
    const r = await db.query(
      `UPDATE research_runs SET state = 'finished', finished_at = now(), dispatched_at = coalesce(dispatched_at, now()), ok = $3, error = $4, latency_ms = $5, results = $6, kept = $7, ineligible = $8,
              input_tokens = $9, output_tokens = $10, cache_tokens = $11, usd = $12, model = $13
        WHERE id = $1 AND user_id = $2 AND finished_at IS NULL AND state IN ('reserved', 'started', 'abandoned', 'expired')`,
      [runId, uid, !!s.ok, s.error ? scrub(cleanStr(s.error, 300)) : null, int(s.latencyMs, 600_000), int(s.results, 10_000), int(s.kept, 10_000), int(s.ineligible, 10_000),
        int(s.inputTokens), int(s.outputTokens), int(s.cacheTokens), Number.isFinite(Number(s.usd)) ? Math.max(0, Math.min(100, Number(s.usd))) : null, cleanStr(s.model, 60) || null],
    );
    if (!r.rowCount) throw new NotFoundR('No such run');
    return { ok: true };
  }

  /**
   * What each provider added to a finished run, counted in the browser after every provider had
   * answered (#167). Aggregates only; each run is evaluated once.
   */
  async function evaluateRuns(user: ResearchUser, list: unknown) {
    await gate(user);
    const uid = signedIn(user);
    if (!Array.isArray(list) || list.length > 50) throw new BadInput('runs is a list');
    let n = 0;
    for (const e of list) {
      runIdOk(e?.runId);
      const r = await db.query(
        `UPDATE research_runs SET kept = coalesce($3, kept), eligible = $4, unique_new = $5, dupes = $6, unresolved = $7, stale = $8, evaluated_at = now()
          WHERE id = $1 AND user_id = $2 AND state = 'finished' AND ok AND evaluated_at IS NULL`,
        [e.runId, uid, int(e.kept, 10_000), int(e.eligible, 10_000), int(e.unique, 10_000), int(e.dupes, 10_000), int(e.unresolved, 10_000), int(e.stale, 10_000)],
      );
      n += r.rowCount ?? 0;
    }
    return { ok: true, evaluated: n };
  }

  /** The last 14 days of runs, newest first: usage and outcome per run, never results (#165). */
  async function history(user: ResearchUser) {
    await gate(user);
    const uid = signedIn(user);
    await reconcile(db, uid);
    const { rows: r } = await db.query<RunRow>(
      `SELECT id::text, provider_id, state, started_at, dispatched_at, finished_at, ok, error, skip_reason, latency_ms, results, kept,
              input_tokens, output_tokens, cache_tokens, usd::float AS usd, model, eligible, unique_new, dupes
         FROM research_runs WHERE user_id = $1 AND started_at > now() - interval '14 days' ORDER BY started_at DESC, id DESC LIMIT 200`, [uid]);
    return { runs: r };
  }

  // ---------- companies research found ----------
  async function knownCompanies() {
    const { rows: r } = await db.query<{ id: string; name: string; website: string | null; seed: SeedCompany | null }>('SELECT id, name, website, seed FROM companies');
    const ids = new Set<string>(), hosts = new Set<string>(), names = new Set<string>();
    for (const c of r) {
      ids.add(c.id);
      names.add(slug(c.name));
      for (const w of [c.website, ...(c.seed?.additional_websites ?? [])]) { const h = hostOf(w); if (h) hosts.add(h); }
    }
    const { rows: e } = await db.query<{ company_id: string }>('SELECT company_id FROM company_edits WHERE added IS NOT NULL');
    for (const x of e) ids.add(x.company_id);
    return { ids, hosts, names };
  }

  /**
   * Queues companies found by research for the owner's review (owner only, issue #144). Each
   * waits, private, in the admin's review queue while its own site is checked for a job board or
   * careers page; only the owner's approval puts it on the public list. Only the company's name
   * and website are taken from research: never a provider's listings, posting links or which
   * provider found it.
   */
  async function addCompanies(user: ResearchUser, list: unknown) {
    await gate(user);
    if (user.role !== 'owner') throw new Forbidden('Only the owner adds companies');
    if (!admin) throw new Error('admin not configured');
    if (!Array.isArray(list)) throw new BadInput('companies is a list');
    const { n } = one(await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM admin_log WHERE action IN ('research_add_company', 'research_queue_company') AND at > now() - interval '1 day'`,
    ));
    let room = Math.max(0, COMPANIES_PER_DAY - n);
    const known = await knownCompanies();
    const queued: { id: string; name: string }[] = [], skipped: { name: string; reason: string }[] = [];
    const site = (u: unknown) => { const x = httpsUrl(u); return x && !NOT_EMPLOYER.test(hostOf(x) ?? '') ? new URL(x).origin + '/' : null; };
    for (const raw of list.slice(0, COMPANIES_PER_CALL)) {
      const name = cleanStr(raw?.name, 120);
      // The employer's site as a tool gave it, else the site a posting was on if that is the
      // employer's own (a job board's is not). Only the site's root is kept, never the posting.
      const given = httpsUrl(raw?.website);
      const website = (given && !NOT_EMPLOYER.test(hostOf(given) ?? '') ? given : null) ?? site(raw?.postingSite ?? raw?.jobUrl);
      const id = slug(name);
      const host = website ? hostOf(website) : null;
      if (!name || !id) { skipped.push({ name, reason: 'no name' }); continue; }
      if (known.ids.has(id) || known.names.has(id) || (host && known.hosts.has(host))) { skipped.push({ name, reason: 'already on the list' }); continue; }
      if (!website) { skipped.push({ name, reason: 'no company website found' }); continue; }
      if (!room) { skipped.push({ name, reason: 'daily limit reached' }); continue; }
      try {
        const r = await admin.queueCandidate({ name, website });
        known.ids.add(r.id); known.names.add(id); if (host) known.hosts.add(host);
        if (r.state !== 'queued') { skipped.push({ name, reason: { pending: 'already waiting for review', rejected: 'rejected before', approved: 'already on the list' }[r.state as 'pending'] ?? r.state }); continue; }
        await db.query('INSERT INTO admin_log (action, target, detail) VALUES ($1, $2, $3)', ['research_queue_company', r.id, { website }]);
        queued.push({ id: r.id, name });
        room--;
      } catch (err) {
        skipped.push({ name, reason: (err as Error).message });
      }
    }
    // `added` stays for older pages: nothing research finds is listed until the owner approves it.
    return { added: [], queued, skipped };
  }

  return { list, publicList, update, addCustom, remove, test, startRun, dispatchRun, releaseRun, finishRun, evaluateRuns, history, addCompanies, gate };
}
