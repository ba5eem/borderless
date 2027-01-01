# Proposal: modular MCP research, BYOK and BYOMCP (issue #95)

Status: **proposal, waiting for approval**. Nothing in this document has been built yet,
except where it says *exists today*.

## 1. Audit: what exists today

| Area | Today | Notes |
|---|---|---|
| Claude key (BYOK) | Typed into ✦ Settings. Stored in this browser only: IndexedDB (`kv.settings.apiKey`, "Remember on this device") or `sessionStorage` ("This tab only"). Test, replace and remove all exist. | Stored **in plain text** in IndexedDB. Left out of backups unless you tick "include API key". |
| Calls to Anthropic | From the browser, with the official SDK vendored in `web/vendor/` (`dangerouslyAllowBrowser`, which is fine because it's the visitor's own key). CSP `connect-src 'self' https://api.anthropic.com`. | The Borderless server never sees the key. Strict CSP, no inline scripts, and DOM built with `h()` (no `innerHTML`) keep XSS risk low, and XSS is the main way a browser-stored key could be stolen. |
| Models | Fixed: Haiku 5.5 checks where a role can be done from, Sonnet 5.5 scores fit. | No model choice. |
| Cost | `cost()` converts each response's `usage` into dollars at list prices. A monthly total shows in Settings. A pre-run estimate is shown for worldwide checks and fit scores. | Token counts aren't shown, only dollars. |
| HiringCafe | One MCP server, hard-coded in `web/owner/hiringcafe.js`. Called through Anthropic's MCP connector (`mcp-client-2025-11-20`). (Since #281 it is a preset in `web/research/`, still owner-only.) Owner-only since #94: the server sends `web/owner/*` only to a signed-in owner session. | Its search code, prompt and schema all live in one provider-specific file. |
| Accounts | One owner, defined by `ADMIN_EMAIL`. Emailed (or logged) 12-digit codes. Sessions in `sessions` (hashed tokens, HttpOnly `__Host-` cookie, SameSite=Strict). | No user table, no roles, no feature flags. |
| Eligibility | `web/facts.ts` reads "remote within X" limits from postings. Claude Haiku labels `worldwide / regional / single_country / onsite_or_hybrid / unclear`, with a quote. | These are good building blocks for search modes. |

### Security findings to fix regardless of MCP

1. **Key at rest in plain text.** Proposed: wrap it with a WebCrypto AES-GCM key that is
   *non-extractable* and kept in IndexedDB. This protects the key in disk copies, browser
   profile backups and our own JSON export. It does **not** protect against XSS, which can call
   the decrypt function. CSP stays the main defence. A UI line will say this honestly.
2. **The export can include the key** if you tick the box. Keep it, but warn harder: the file
   can be used to spend your money.
3. **Error text.** `describeError` returns the SDK message. Check that no path ever echoes request
   headers into the UI or a log. Today none does, and a test would keep it that way.

## 2. The central decision: where research runs

Two honest options. Everything else follows from this choice.

### Option A: browser-direct (recommended)
```
Browser (your key, in your browser)
  ├─► api.anthropic.com  /v1/messages + mcp_servers[...]   ──►  MCP provider (called by Anthropic)
  └─► Borderless server   (session cookie)
         • sends owner-only code and the provider registry
         • validates MCP URLs and discovers tools (SSRF-guarded, no AI)
         • stores your provider settings (no secrets), feature flags, provider health
         • optionally stores your private results (never served publicly)
```
* Your Claude key and provider tokens **never leave your browser** except to Anthropic. This
  keeps today's promise.
* The backend enforces **what Borderless offers**: research code, provider registry, discovery,
  storage and flags are all behind a session and a feature flag. It cannot stop anyone using
  their own key against Anthropic directly, and it doesn't need to: what we enforce is our own
  surface.
* Cost to run the server: about zero (no AI calls, no proxying).

### Option B: server-proxied
The browser sends your key (or a stored, encrypted copy) to Borderless, and the server calls
Anthropic.
* Gives full backend control: per-user rate limits, server-side caching, cross-provider dedupe
  on the server.
* But the server then holds secrets. That needs envelope encryption with a key outside the DB,
  secret-safe logging and breach handling, and it breaks "the server never sees your key".

**Recommendation: A.** It meets every requirement in #95: the backend enforces access to
Borderless's research surface, keys stay in the browser, and nothing costs the server money.
Option B can be added later for a feature that truly needs it.

## 3. Components (Option A)

### 3.1 Accounts, roles and feature flags (server)
* New tables: `users (id, email, role: owner|member, created_at)`, and
  `feature_flags (key, enabled_for: 'owner'|'members'|'nobody')`. The owner becomes user #1
  from `ADMIN_EMAIL`. `sessions` gains `user_id`.
* Flags: `research.mcp`, `research.byomcp`, `research.provider.<id>`. All are `owner` at first.
  Opening a feature to signed-in members later is a one-row change, not a code change.
* Every research route checks session + flag on the server. The owner-only static gate from #94
  becomes a flag-aware gate (`web/research/*`).

### 3.2 Provider registry (server, no secrets)
```
mcp_providers (
  id, owner_user_id NULL = preset, name, url, transport, auth_kind: none|bearer,
  enabled, read_only_only, rate_per_hour, daily_tool_calls,
  allowed_tools text[], terms_url, attribution, cache_ttl_hours, retention_days,
  last_check_at, last_status, last_error, tools_json, created_at
)
```
* **Presets** ship in code (`scanner/src/providers.ts`), one entry per supported provider:
  URL, terms link, attribution text, default allowed tools, cache and retention rules, and the
  tool → schema mapping. Providers whose terms forbid this use are left out, or shipped
  disabled with the reason shown.
* **Custom servers (BYOMCP)** are rows with `owner_user_id`. Each user sees only their own rows:
  `WHERE owner_user_id = $session.user_id` on every query. That is the tenant isolation.
* Provider **credentials are not stored here.** They stay in the browser, wrapped like the
  Claude key, and go out only inside the Anthropic request (`authorization_token`).

### 3.3 Discovery and health (server, SSRF-guarded, no AI)
`POST /api/research/providers/:id/test` does an MCP `initialize` + `tools/list` from the
server:
* URL rules: `https:` only, port 443, no userinfo, a hostname rather than an IP literal, at most
  2048 characters.
* DNS is resolved once, and every address must be public. Loopback, private, link-local, CGNAT,
  multicast, `::ffff:` mapped and metadata ranges (169.254.169.254, fd00::/8) are blocked. The
  connection is pinned to that address, so a second DNS lookup can't swap in an internal one.
* No redirects, a 5 s connect and 15 s total timeout, a 1 MB response cap, a JSON-RPC shape check,
  and tool names checked against `^[a-zA-Z0-9_.-]{1,64}$`.
* Per-user rate limit on tests. Results are stored as `last_status`, `last_error`, `tools_json`.
  Health shows as green (ok), amber (slow or degraded) or red (failing), with the last error
  text.
* Read-only detection: the tool's `annotations.readOnlyHint === true`. Tools without it are
  **off by default** and can't be turned on while "read-only tools only" is set.

### 3.4 Research runner (browser)
* One generic module, `web/research/run.ts`, replaces the HiringCafe-specific code. HiringCafe
  becomes the first preset and keeps today's behaviour (schedule, daily cap, New jobs popup).
* The request to Anthropic: `mcp_servers` (url, name, `authorization_token` if any) plus one
  `mcp_toolset` per provider, with `default_config.enabled: false` and only the allowed tools
  enabled. Tool allowlisting is enforced by Anthropic, not just by our prompt.
* **Prompt-injection safeguards:**
  * Only read-only tools are allowed.
  * Output goes through a strict JSON schema, so the model can only return fields we parse.
  * The system prompt treats posting text as data.
  * We never follow instructions found in results.
  * Every link must be `https:` and is shown as plain text before you click.
  * No result can trigger another tool call outside the allowlist.
* **Token economy:**
  * Haiku by default, with a model picker.
  * Cached system prompt.
  * `effort: low`.
  * Results capped per provider.
  * Each posting is described in at most 1,500 characters.
  * Deterministic code does what it can before Claude is asked: dedupe, facts, eligibility rules.
* Estimated cost before a run, from token counts. Actual input, output and cache tokens and
  dollars after it, per run and per provider.

### 3.5 Normalized schema and dedupe (shared module, `web/research/normalize.js`)
```
Job { key, title, company { name, domain }, url (original apply link), source { provider, tool, fetched_at },
      posted_on, employment: full_time|part_time|contract|unknown, pay { min, max, cur, per, unpaid:boolean },
      workplace: remote|hybrid|onsite|unknown, eligibility { mode: worldwide|us|unverified|excluded,
      countries[], regions[], citizenship_required, work_auth_required, residency_required,
      evidence_quote, missing[] }, expired:boolean, sources[] }
```
* Dedupe key: canonical apply URL (tracking parameters stripped, ATS job id where known).
  Fallback: normalized company + title + posted week. Duplicates merge their `sources[]`, so
  attribution is kept for every provider that listed the job.
* Company dedupe: domain first, then a normalized name. This links results to the 461 known
  companies, so a result from a known company shows "also on their own board" with Borderless's
  own verified data.
* **Verification against the employer:** if the company is known and its board is scanned, the
  job is checked against our own postings table (free, no AI). If the job isn't there, it is
  marked "not on the company's own board".

### 3.6 Search modes (filters on the normalized eligibility)
| Mode | Default | Includes | Rule |
|---|---|---|---|
| Worldwide Remote | **on** | Global hiring, open to US citizens abroad; full-time, part-time, contractor | `eligibility.mode = worldwide` **with** an evidence quote, or a known company with source-verified worldwide status |
| US Remote | off | Remote for US citizens, including US-residency roles | `mode = us`. Separate list. Shows citizenship / work authorization / residency as separate chips |
| Unverified Remote | off | Remote, but where you can work from isn't confirmed | `mode = unverified`. Shows what's missing ("no country stated", "timezone only") |
| Always excluded | n/a | Expired, unpaid, hybrid, onsite | dropped before display, and counted ("12 hidden: 7 hybrid, 3 expired, 2 unpaid") |

Rules run in code first (`facts.ts` already reads limits, pay and type). Claude is asked only
about postings the rules can't decide.

### 3.7 Companies with worldwide policies but no openings
Provider company tools, where they exist, plus our own catalog: companies whose evidence says
they hire worldwide stay listed with "no openings now". New companies a provider surfaces go to
the owner as **suggestions** to review. They are never added to the public catalog
automatically.

### 3.8 Privacy and redistribution
* Private research results are stored only in your browser by default. Optional server
  storage is per user, never in public API responses or the public matrix.
* Each provider's `cache_ttl_hours` and `retention_days` (from its terms) are enforced: results
  older than allowed are deleted, not just hidden.
* Attribution is shown on every result ("via Himalayas"), with the original link. Nothing from
  a provider is republished on public pages.
* A provider is switched off the moment its terms change; its row explains why.

### 3.9 Reliability tracking
Per provider and per day: runs, errors, median latency, results, results surviving dedupe, and
results that turned out expired or ineligible. A small table in the research panel lets you
drop a provider that wastes money.

## 3.10 Provider decisions (from `providers.md`, probed 2026-12-16)
| Provider | Proposal | Why |
|---|---|---|
| Himalayas | **Preset, on** | Terms §30A allow MCP use within documented limits by an agent acting for one person, with no bulk collection. Credit and link required. Best eligibility data (worldwide flag, countries, timezones). 78 tools, 34 read-only: allowlist only `search_jobs`, `get_job_details`, `search_companies`, `get_correct_country_name`. `get_apply_link` is not read-only, so the apply link comes from job details instead. |
| Jobicy | **Preset, on** | Commercial use, caching and AI processing are explicitly allowed. Credit Jobicy and keep its links. All 15 tools are read-only. |
| HiringCafe | **Preset, owner only (as today)** | Terms pages are behind Cloudflare and couldn't be read. Not offered to anyone else unless you confirm the terms. |
| JobRadar | **Preset, off until written OK** | No terms page exists. A free key in the URL (`?key=`) gives its own limit, which matters because Anthropic's shared IPs would otherwise share one per-IP limit. |
| Workable Jobs | **Not offered** | Its licence is "only for the purpose of looking for a job and applying" on its own website. It has write tools (`withdraw_application`, `update_my_profile`). Its responses are about 256 KB, which would cost tokens. |
| Dev Global Jobs | **Not offered** | The API is for non-commercial use only and requires "Powered by Dev Global Jobs". The terms don't mention MCP. |

Things the probes changed in the design:
* **Shared per-IP limits.** Anthropic's servers make the MCP calls, so per-IP limits are shared
  with every Anthropic customer. Keep our own run caps low, and support per-user provider keys
  where a provider offers them (JobRadar).
* **Tools only.** The connector passes no server instructions, resources or prompts, so each
  provider's attribution rules live in our preset and UI, not in the server's own text.
* **Token cost.** Tool lists can be large (Himalayas is about 80 KB), and they land on the user's
  key. Use the newer `mcp-client-2026-09-15` beta for tool-list pinning, check that it works
  from the browser, and fall back to `mcp-client-2025-11-20`.
* **Browser call header.** Check once, against the live API, that MCP connector requests work
  from the browser with the SDK's `dangerouslyAllowBrowser`, as HiringCafe already does today.

## 4. Public pages
* **About:** a new "How it's built" section with the architecture diagram, and BYOK and BYOMCP
  explained. Every capability is labelled **Live**, **Private (owner only)** or **Planned**. No
  private data, credentials or admin screens. A line saying Borderless isn't affiliated with any
  provider.
* **Terms (new `/terms`) and Privacy:** every point in #95 §8, including exactly what goes to
  Anthropic and to each MCP provider, how keys are stored and removed, and that a disclaimer
  doesn't grant rights to third-party data.

## 5. Build order after approval
1. Accounts, roles and flags (server) + tests.
2. Key hardening (WebCrypto wrap), model picker, token display.
3. Provider registry + presets + SSRF-guarded discovery and health + tests (SSRF test matrix).
4. Generic runner + normalize/dedupe + search modes. Port HiringCafe onto it and check it behaves
   the same.
5. Research panel UI (mockups) + custom server form.
6. About, Terms, Privacy.
7. Live test with your key against each approved provider (no mock data).
