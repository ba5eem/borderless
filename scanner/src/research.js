// MCP research on the server side (issue #95). Research itself runs in the user's browser with
// the user's own Claude key; this module is what Borderless offers around it, enforced here:
//   - who may use research (session + role + feature flag), per provider;
//   - each user's provider settings and custom MCP servers (rows are always scoped to the user);
//   - connection tests and tool discovery (SSRF-guarded, no AI, see mcp.js);
//   - run tickets: which providers and tools a run may use, within each provider's daily cap;
//   - run stats for reliability tracking;
//   - adding the companies research finds to the master list, so the hourly scan covers them.
// No secrets are stored or accepted: Claude keys and provider tokens stay in the browser.

import crypto from 'node:crypto';
import { PRESETS, presetById, NEVER } from './providers.js';
import { discover as discoverMcp, checkUrl, UnsafeUrl, McpError, TOOL_NAME } from './mcp.js';
import { slug, BadInput, NotFound as NotFoundR } from './admin.js';
import { tx } from './db.js';

export class Forbidden extends Error {}

const MAX_CUSTOM = 20;
const MAX_TERMS = 6;
const TESTS_PER_MIN = 6;
const COMPANIES_PER_CALL = 25;
const COMPANIES_PER_DAY = 150;

// Job boards and aggregators: their host is not the employer's website.
const NOT_EMPLOYER = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|myworkdayjobs\.com|workday\.com|bamboohr\.com|recruitee\.com|breezy\.hr|jobvite\.com|icims\.com|teamtailor\.com|personio\.(de|com)|rippling\.com|rippling-ats\.com|pinpointhq\.com|homerun\.co|join\.com|jazzhr\.com|applytojob\.com|gem\.com|dover\.com|wellfound\.com|angel\.co|linkedin\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|himalayas\.app|jobicy\.com|hiringcafe\.com|jobradar\.ai|devglobaljobs\.com|remoteok\.com|weworkremotely\.com|remotive\.com|otta\.com|welcometothejungle\.com|google\.com|notion\.site|notion\.so|github\.io|ycombinator\.com|workatastartup\.com)$/i;

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const cleanStr = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; } };

export function createResearch(db, { admin, discover = discoverMcp, now = () => new Date(), testsPerMin = TESTS_PER_MIN } = {}) {
  const testTimes = new Map(); // userId → recent test timestamps

  // ---------- access ----------
  async function flags() {
    const { rows } = await db.query('SELECT key, audience FROM feature_flags');
    return Object.fromEntries(rows.map((r) => [r.key, r.audience]));
  }
  const allowed = (audience, user) => audience === 'members' ? !!user : audience === 'owner' ? user?.role === 'owner' : false;
  /** The signed-in user, if the research feature is open to them; otherwise throws Forbidden. */
  async function gate(user, key = 'research.mcp') {
    if (!user?.userId) throw new Forbidden('Sign in first');
    const f = await flags();
    if (!allowed(f[key] ?? 'nobody', user)) throw new Forbidden('Research is not open to this account');
    return f;
  }
  const presetAllowed = (p, user, f) => (p.audience === 'owner' ? user.role === 'owner' : allowed(f['research.mcp'] ?? 'nobody', user));

  // ---------- providers ----------
  async function rows(userId) {
    const { rows: r } = await db.query('SELECT * FROM mcp_providers WHERE user_id = $1 ORDER BY created_at', [userId]);
    return new Map(r.map((x) => [x.id, x]));
  }
  async function stats(userId) {
    const { rows: r } = await db.query(
      `SELECT provider_id,
              count(*)::int AS runs,
              count(*) FILTER (WHERE ok IS FALSE)::int AS errors,
              count(*) FILTER (WHERE started_at >= date_trunc('day', now()))::int AS today,
              coalesce(sum(results), 0)::int AS results, coalesce(sum(kept), 0)::int AS kept,
              coalesce(sum(ineligible), 0)::int AS ineligible,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)::int AS median_ms,
              coalesce(sum(usd), 0)::float AS usd
         FROM research_runs WHERE user_id = $1 AND started_at > now() - interval '14 days' GROUP BY provider_id`, [userId]);
    return new Map(r.map((x) => [x.provider_id, x]));
  }
  function view(p, row, st) {
    const preset = p ? presetById(p) : null;
    const tools = row?.tools ?? null;
    return {
      id: row?.id ?? preset.id,
      preset: preset ? preset.id : null,
      name: row?.name ?? preset.name,
      url: row?.url ?? preset.url,
      authKind: row?.auth_kind ?? 'none',
      ownerOnly: preset ? preset.audience === 'owner' : true,
      enabled: row?.enabled ?? false,
      readOnlyOnly: row?.read_only_only ?? true,
      allowedTools: row ? row.allowed_tools : preset.tools,
      reviewedTools: preset?.reviewed ?? null,
      maxRunsDay: row?.max_runs_day ?? 6,
      searchTerms: row?.search_terms ?? [],
      tools,
      serverInfo: row?.server_info ?? null,
      lastCheckAt: row?.last_check_at ?? null,
      lastStatus: row?.last_status ?? null,
      lastError: row?.last_error ?? null,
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
  async function list(user) {
    const f = await gate(user);
    const [r, st] = await Promise.all([rows(user.userId), stats(user.userId)]);
    const out = PRESETS.filter((p) => presetAllowed(p, user, f)).map((p) => view(p.id, r.get(p.id), st.get(p.id)));
    if (allowed(f['research.byomcp'] ?? 'nobody', user)) {
      for (const row of r.values()) if (!row.preset) out.push(view(null, row, st.get(row.id)));
    }
    return { providers: out, byomcp: allowed(f['research.byomcp'] ?? 'nobody', user), flags: user.role === 'owner' ? f : undefined };
  }
  async function find(user, id) {
    const f = await gate(user);
    const r = (await rows(user.userId)).get(id) ?? null;
    const p = presetById(id);
    if (p) {
      if (!presetAllowed(p, user, f)) throw new NotFoundR('No such provider');
      return { preset: p, row: r, f };
    }
    if (!r || r.preset) throw new NotFoundR('No such provider');
    if (!allowed(f['research.byomcp'] ?? 'nobody', user)) throw new NotFoundR('No such provider');
    return { preset: null, row: r, f };
  }
  async function ensureRow(user, preset) {
    await db.query(
      `INSERT INTO mcp_providers (id, user_id, preset, name, url, allowed_tools) VALUES ($1, $2, $1, $3, $4, $5)
       ON CONFLICT (user_id, id) DO NOTHING`,
      [preset.id, user.userId, preset.name, preset.url, preset.tools],
    );
  }

  /**
   * Why a tool can't be turned on for a provider, or null if it can. `p` has preset, tools (the
   * last tools/list, or null), readOnlyOnly, authKind and lastStatus. The same rules decide what
   * a user may pick, what a test keeps and what a run ticket carries.
   */
  function toolProblem(name, p) {
    if (typeof name !== 'string' || !TOOL_NAME.test(name)) return 'Bad tool name';
    if (NEVER.test(name)) return `${name} can act on an account or spend money, so it can't be turned on`;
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
  const rowTools = (row) => ({ preset: row.preset, tools: row.tools, readOnlyOnly: row.read_only_only, authKind: row.auth_kind, lastStatus: row.last_status });

  /** Checks a tool list a user wants to allow against what the server has and the safety rules. */
  function cleanTools(list, p) {
    if (!Array.isArray(list) || list.length > 50) throw new BadInput('allowedTools is a list of tool names');
    const out = [];
    for (const name of list) {
      const problem = toolProblem(name, p);
      if (problem) throw new BadInput(problem);
      if (!out.includes(name)) out.push(name);
    }
    return out;
  }

  async function update(user, id, patch = {}) {
    const { preset, row } = await find(user, id);
    if (preset && !row) await ensureRow(user, preset);
    const cur = (await rows(user.userId)).get(id);
    const set = {};
    if (patch.enabled !== undefined) set.enabled = !!patch.enabled;
    if (patch.readOnlyOnly !== undefined) set.read_only_only = !!patch.readOnlyOnly;
    if (patch.authKind !== undefined && !preset) {
      if (!['none', 'bearer'].includes(patch.authKind)) throw new BadInput('authKind is none or bearer');
      set.auth_kind = patch.authKind;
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
    const cols = Object.keys(set);
    if (cols.length) {
      await db.query(
        `UPDATE mcp_providers SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')}, updated_at = now() WHERE user_id = $1 AND id = $2`,
        [user.userId, id, ...cols.map((c) => set[c])],
      );
    }
    return (await list(user)).providers.find((p) => p.id === id);
  }

  async function addCustom(user, input = {}) {
    const f = await gate(user, 'research.byomcp');
    void f;
    const name = cleanStr(input.name, 60);
    if (!name) throw new BadInput('Give the server a name');
    let url;
    try { url = checkUrl(input.url).href; } catch (err) { throw new BadInput(err.message); }
    const authKind = input.authKind === 'bearer' ? 'bearer' : 'none';
    const { rows: [{ n }] } = await db.query('SELECT count(*)::int AS n FROM mcp_providers WHERE user_id = $1 AND preset IS NULL', [user.userId]);
    if (n >= MAX_CUSTOM) throw new BadInput(`At most ${MAX_CUSTOM} servers`);
    const id = 'c-' + crypto.randomBytes(5).toString('hex');
    await db.query(
      'INSERT INTO mcp_providers (id, user_id, name, url, auth_kind, allowed_tools) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, user.userId, name, url, authKind, []],
    );
    return (await list(user)).providers.find((p) => p.id === id);
  }

  /** Revokes a custom server: its row and run history go. Presets go back to their defaults
   *  (their run history stays, so the daily cap still counts today's runs). */
  async function remove(user, id) {
    const { preset } = await find(user, id);
    await tx(db, async (c) => {
      await c.query('DELETE FROM mcp_providers WHERE user_id = $1 AND id = $2', [user.userId, id]);
      if (!preset) await c.query('DELETE FROM research_runs WHERE user_id = $1 AND provider_id = $2', [user.userId, id]);
    });
    return { id, removed: true };
  }

  async function test(user, id) {
    const { preset, row } = await find(user, id);
    const recent = (testTimes.get(user.userId) ?? []).filter((t) => Date.now() - t < 60_000);
    if (recent.length >= testsPerMin) throw new BadInput('Too many tests; wait a minute');
    recent.push(Date.now()); testTimes.set(user.userId, recent);
    if (preset && !row) await ensureRow(user, preset);
    const url = row?.url ?? preset.url;
    let result, status, error = null;
    try {
      result = await discover(url);
      status = result.status;
    } catch (err) {
      status = 'error';
      error = err instanceof UnsafeUrl || err instanceof McpError ? err.message : 'The test failed';
      result = { tools: null, serverInfo: null };
    }
    const tools = status === 'ok' ? result.tools : null;
    // Keep only allowed tools that still exist and pass the rules.
    let allowedTools;
    const cur = (await rows(user.userId)).get(id);
    if (tools) allowedTools = cur.allowed_tools.filter((n) => !toolProblem(n, { ...rowTools(cur), tools }));
    await db.query(
      `UPDATE mcp_providers SET tools = coalesce($3, tools), server_info = coalesce($4, server_info), last_check_at = now(),
              last_status = $5, last_error = $6, allowed_tools = coalesce($7, allowed_tools), updated_at = now()
        WHERE user_id = $1 AND id = $2`,
      [user.userId, id, tools ? JSON.stringify(tools) : null, result.serverInfo ? JSON.stringify(result.serverInfo) : null, status, error, allowedTools ?? null],
    );
    return { status, error, ms: result.ms ?? null, serverInfo: result.serverInfo, toolCount: tools?.length ?? null, provider: (await list(user)).providers.find((p) => p.id === id) };
  }

  // ---------- runs ----------
  /** Which of the asked-for providers may run now, with the tools they may use. */
  async function startRun(user, ids) {
    const { providers } = await list(user);
    const want = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
    const tickets = [], skipped = [];
    for (const p of providers) {
      if (want && !want.has(p.id)) continue;
      if (!p.enabled) { if (want) skipped.push({ id: p.id, reason: 'off' }); continue; }
      const tools = p.allowedTools.filter((n) => !toolProblem(n, p));
      if (!tools.length) { skipped.push({ id: p.id, reason: 'no tools allowed' }); continue; }
      // Check the cap and take a slot in one step: the provider's row is locked, so runs started
      // at the same time from other tabs or devices wait and then see this one.
      const r = await tx(db, async (c) => {
        const { rows: [row] } = await c.query('SELECT max_runs_day FROM mcp_providers WHERE user_id = $1 AND id = $2 FOR UPDATE', [user.userId, p.id]);
        if (!row) return null;
        const { rows: [{ n }] } = await c.query(
          `SELECT count(*)::int AS n FROM research_runs WHERE user_id = $1 AND provider_id = $2 AND started_at >= date_trunc('day', now())`, [user.userId, p.id]);
        if (n >= row.max_runs_day) return null;
        return (await c.query('INSERT INTO research_runs (user_id, provider_id) VALUES ($1, $2) RETURNING id', [user.userId, p.id])).rows[0];
      });
      if (!r) { skipped.push({ id: p.id, reason: `daily limit of ${p.maxRunsDay} runs reached` }); continue; }
      tickets.push({
        runId: String(r.id), id: p.id, name: p.name, url: p.url, authKind: p.authKind, tools,
        searchTerms: p.searchTerms, attribution: p.attribution, link: p.link, retentionDays: p.retentionDays, cacheHours: p.cacheHours,
      });
    }
    return { tickets, skipped };
  }

  async function finishRun(user, runId, s = {}) {
    await gate(user);
    if (!/^\d{1,18}$/.test(String(runId))) throw new BadInput('runId');
    const int = (v, max = 1e9) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.round(Number(v)))) : null);
    const r = await db.query(
      `UPDATE research_runs SET finished_at = now(), ok = $3, error = $4, latency_ms = $5, results = $6, kept = $7, ineligible = $8,
              input_tokens = $9, output_tokens = $10, cache_tokens = $11, usd = $12, model = $13
        WHERE id = $1 AND user_id = $2 AND finished_at IS NULL`,
      [runId, user.userId, !!s.ok, s.error ? cleanStr(s.error, 300) : null, int(s.latencyMs, 600_000), int(s.results, 10_000), int(s.kept, 10_000), int(s.ineligible, 10_000),
        int(s.inputTokens), int(s.outputTokens), int(s.cacheTokens), Number.isFinite(Number(s.usd)) ? Math.max(0, Math.min(100, Number(s.usd))) : null, cleanStr(s.model, 60) || null],
    );
    if (!r.rowCount) throw new NotFoundR('No such run');
    return { ok: true };
  }

  // ---------- companies research found ----------
  async function knownCompanies() {
    const { rows: r } = await db.query('SELECT id, name, website, seed FROM companies');
    const ids = new Set(), hosts = new Set(), names = new Set();
    for (const c of r) {
      ids.add(c.id);
      names.add(slug(c.name));
      for (const w of [c.website, ...(c.seed?.additional_websites ?? [])]) { const h = hostOf(w); if (h) hosts.add(h); }
    }
    const { rows: e } = await db.query('SELECT company_id FROM company_edits WHERE added IS NOT NULL');
    for (const x of e) ids.add(x.company_id);
    return { ids, hosts, names };
  }

  /**
   * Adds companies found by research to the master list (owner only). Each is checked like an
   * owner-added company: its job board is discovered and scanned, and the hourly scan covers it
   * from then on. Companies with no followable board drop out on their own (curation).
   * Only the company's identity is taken from research, never a provider's listings.
   */
  async function addCompanies(user, list) {
    await gate(user);
    if (user.role !== 'owner') throw new Forbidden('Only the owner adds companies');
    if (!admin) throw new Error('admin not configured');
    if (!Array.isArray(list)) throw new BadInput('companies is a list');
    const { rows: [{ n }] } = await db.query(
      `SELECT count(*)::int AS n FROM admin_log WHERE action = 'research_add_company' AND at > now() - interval '1 day'`,
    );
    let room = Math.max(0, COMPANIES_PER_DAY - n);
    const known = await knownCompanies();
    const added = [], skipped = [];
    for (const raw of list.slice(0, COMPANIES_PER_CALL)) {
      const name = cleanStr(raw?.name, 120);
      const provider = cleanStr(raw?.provider, 40);
      const jobUrl = httpsUrl(raw?.jobUrl);
      let website = httpsUrl(raw?.website);
      if (website && NOT_EMPLOYER.test(hostOf(website) ?? '')) website = null;
      if (!website && jobUrl && !NOT_EMPLOYER.test(hostOf(jobUrl) ?? '')) website = new URL(jobUrl).origin + '/';
      const id = slug(name);
      const host = website ? hostOf(website) : null;
      if (!name || !id) { skipped.push({ name, reason: 'no name' }); continue; }
      if (known.ids.has(id) || known.names.has(id) || (host && known.hosts.has(host))) { skipped.push({ name, reason: 'already on the list' }); continue; }
      if (!website) { skipped.push({ name, reason: 'no company website found' }); continue; }
      if (!room) { skipped.push({ name, reason: 'daily limit reached' }); continue; }
      const atsJobs = jobUrl && NOT_EMPLOYER.test(hostOf(jobUrl) ?? '') && !/himalayas|jobicy|hiringcafe|jobradar|devglobaljobs|linkedin|indeed|glassdoor|ziprecruiter|wellfound|angel\.co|remoteok|weworkremotely|remotive|otta|welcometothejungle/i.test(hostOf(jobUrl)) ? jobUrl : null;
      try {
        const r = await admin.addCompany({
          name, website, jobs_url: atsJobs ?? undefined,
          evidence_url: raw?.worldwide && jobUrl ? jobUrl : undefined,
          status: 'requires_verification',
          note: `Found through owner research${provider ? ` (${provider})` : ''} on ${now().toISOString().slice(0, 10)}. Worldwide hiring not yet checked.`,
          via: provider ? `research:${provider}` : 'research',
        });
        await db.query('INSERT INTO admin_log (action, target, detail) VALUES ($1, $2, $3)', ['research_add_company', r.id, { provider, jobUrl }]);
        added.push({ id: r.id, name });
        known.ids.add(r.id); known.names.add(r.id); if (host) known.hosts.add(host);
        room--;
      } catch (err) {
        skipped.push({ name, reason: err.message });
      }
    }
    return { added, skipped };
  }

  return { list, update, addCustom, remove, test, startRun, finishRun, addCompanies, gate };
}
