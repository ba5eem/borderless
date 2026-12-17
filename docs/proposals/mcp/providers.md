# Job-search MCP servers: compatibility with Anthropic's MCP connector, for Borderless

**Date checked:** 2026-12-16 (all probes, page fetches and quotes below are from that date unless marked otherwise).
**Method:** Each endpoint was probed from this machine with `curl` (outbound HTTPS goes through a sandbox egress proxy). I sent a JSON-RPC `initialize` (`protocolVersion: "2025-06-18"`, `Accept: application/json, text/event-stream`), then `notifications/initialized`, then `tools/list`. After that I made **one** read-only `search_jobs` call per server ("node developer", tiny limit). I did not call any write, apply, profile or messaging tool. I did not sign up for anything, request a key, or pay.
**Raw data:** `tools/list` JSON for each provider is saved next to this file as `<provider>.tools-list.json`. Raw headers and bodies for the probe, search and robots/llms/terms fetches are in `raw/`.

Legend: ✅ verified first-hand · ⚠️ partly verified or from a secondary source · ❌ could not verify.

---

## 1. Summary table

| Provider | Reachable | Auth for search | Transport (observed) | Tools (read-only*) | Read-only search? | Free limits | Terms verdict for a third-party site | Geo-eligibility data |
|---|---|---|---|---|---|---|---|---|
| **HiringCafe** | ✅ 200 | None (OAuth 2.1 only for optional account tools) | Streamable HTTP, JSON responses, no session id | 2 (2) | ✅ yes, `readOnlyHint` | Per-IP, no number published ⚠️ | **Unclear / could not verify.** Docs and T&C pages are behind a Cloudflare challenge (403). I found no text that forbids third-party sites, and none that allows it | Weak to medium. Free-text location plus Remote/Hybrid/Onsite. No structured "hireable from" field |
| **Himalayas** | ✅ 200 | None for public tools. OAuth 2.1 + PKCE for account and employer tools | Streamable HTTP, SSE-framed responses, no session id | 78 (34) | ✅ for the 10 public search/browse tools. Many write and destructive tools also exist | "Generous", per-server, no number for MCP. REST API: 60 req/min and 10k/day with a free key | **Allowed, with conditions:** attribution and a link back. T&C 30A exempts the MCP server, but a personal agent "must not collect or republish data in bulk" | **Best.** Worldwide flag, country list and timezone restrictions |
| **Jobicy** | ✅ 200 | None | Streamable HTTP, SSE-framed, no session id | 15 (15) | ✅ all read-only | Observed `RateLimit-Policy: 1000;w=900` (1000 per 15 min). REST: 30 req/s per IP | **Allowed.** Commercial use, caching and AI processing are all explicitly permitted. Credit Jobicy and keep Jobicy links | Medium. `jobGeo` string (country, region or "Anywhere") and a `geo` eligibility filter |
| **Workable Jobs** | ✅ 200 | None for search. OAuth (`openid`) for the profile and application tools | Streamable HTTP, SSE-framed, no session id | 10 (8) | ✅ for search, get_job, get_company, get_job_locations. `withdraw_application` and `update_my_profile` are destructive | None published ❌ | **Unclear, leans restrictive.** Job-board T&C grants use "only for the purpose of looking for a job and applying". Nothing on API/MCP, third parties or redistribution | Weak. Location string plus `workplace: remote`. No eligibility field |
| **Dev Global Jobs** | ✅ 200 | None | Streamable HTTP, JSON responses, no session id | 11 (11) | ✅ all marked read-only | 60 req/min per IP for MCP (FAQ) | **Unclear for MCP, not allowed commercially for the API/RSS.** API/RSS are "internal, research and non-commercial" only, and need "Powered by Dev Global Jobs". MCP isn't named in the terms | Weak. Country code plus a `remote` boolean |
| **JobRadar** | ✅ 200 | None. Optional free key via `?key=` in the URL | Streamable HTTP, JSON responses, no session id | 4 (4) | ✅ all read-only | Per-IP fair use. A free key gets its own limit and 1,000 jobs/month | **Unclear: no terms found.** The site says the API is for "your own apps", but there is no ToS page | Medium-good. `facts.rs` remote scope (anywhere/region/country/unknown) plus structured locations |

\* Read-only count = tools with `annotations.readOnlyHint: true` in `tools/list`.

**Cross-cutting finding (important):** with Anthropic's MCP connector, **Anthropic's servers** call the MCP server, not the user's browser and not Borderless's server. So:
1. CORS headers on the MCP servers do not matter.
2. Every **per-IP** rate limit (HiringCafe, Jobicy, Dev Global Jobs, JobRadar, probably Himalayas) is counted against Anthropic's shared egress IPs, which every other API customer also uses. JobRadar says this outright: "Behind a shared address, like a hosted assistant's, add a free API key to the server URL for a limit of your own." Expect occasional 429s that Borderless can't control. I can't verify Anthropic's egress IP behaviour from here.

---

## 2. Per-provider details

### 2.1 HiringCafe: `https://hiringcafe.com/api/mcp`

**Probe ✅**
- `initialize` returned HTTP 200, `Content-Type: application/json` (plain JSON, no SSE), no `Mcp-Session-Id`. Server: `{"name":"hiringcafe","title":"HiringCafe Job Search Claude Connector","version":"1.0.0"}`. Capabilities: tools and resources.
- Server instructions: *"Always present job titles as markdown links to the returned URLs, with the query parameters left intact. … Searching needs no account."*
- `notifications/initialized` returned 202. `tools/list` returned 200 with **2 tools**.
- CORS: `Access-Control-Allow-Origin: *`.
- OAuth metadata ✅ at `https://hiringcafe.com/.well-known/oauth-protected-resource`: scopes `profile:read`, `saved_searches:read`, `resume:read`, and `resource_documentation` pointing at the connector docs. The docs reportedly describe 3 optional account tools that appear only after OAuth ⚠️. Unauthenticated `tools/list` shows only the 2 public tools.
- `resources/list`: one resource, `ui://hiringcafe/job-carousel` (an MCP-Apps UI). The Anthropic connector ignores resources.

**Tools**

| Tool | Description | Key inputs | Read-only | Pagination |
|---|---|---|---|---|
| `search_jobs` | Search live postings scraped from employers' own ATSs. Rich structured filters | `search`, `location`, `workplace_types` [Remote/Hybrid/Onsite], `seniority_levels`, `employment_types`, `min_salary`, `posted_within_days`, `company_hq_countries`, `limit` (1-25, default 10), `max_per_company` (1-5) … 67 params in total | ✅ readOnlyHint true, destructive false | ❌ No cursor or page param. Only `limit` ≤ 25 |
| `get_job_details` | Full posting, compensation and apply link | `job_id` | ✅ | n/a |

**Sample search** (`search:"node developer", workplace_types:["Remote"], limit:3`): 200, 0.4 s, 3.5 KB.
- The result is **markdown text**: "showing 3 of 2,128 matches". There is no `structuredContent`. A `_meta["hiringcafe.com/job-cards"]` block holds id, title, company, logo, a `meta` string array and url.
- Fields seen: title, company, Location ("United States", "United States or Europe", "Montevideo, Montevideo, Uruguay"), Workplace, Compensation, Employment type, Seniority, Posted date, Job ID, and a one-paragraph summary.
- URLs are HiringCafe job pages with `utm_source=claude&utm_medium=llm-app&utm_campaign=mcp`. The direct ATS apply URL is not in the search result.

**Limits ⚠️** I couldn't read the docs (403). A search-engine summary of the docs page says: "Requests are limited per IP address. Heavy automated use may receive an HTTP 429 response with a Retry-After header; normal conversational use will not reach the limit." No number is published. No API key or signup is needed for search. No rate-limit headers were seen.

**Terms ❌ (not verified)**
- `https://hiringcafe.com/documentation/hiringcafe-claude-connector` and `https://hiringcafe.com/terms-and-conditions`: both **HTTP 403 Cloudflare "Just a moment…" challenge**, from curl and from WebFetch. The `.md` variants listed in llms.txt also return 403.
- The Wayback Machine has a snapshot of the T&C (2026-10-24), but `web.archive.org` connections were reset by the network here, so I could not read it.
- Search results and third-party listings do **not** show any clause about embedding in third-party websites. A search-engine summary of the docs page says: *"The connector is a remote Model Context Protocol server. Any MCP-compatible client can connect to it."* That is about technical access, not a licence. A third-party directory, apppage.net, lists "Claude API" among the supported clients, but that isn't HiringCafe's own statement.
- **I could not confirm or refute the claim that HiringCafe forbids use inside a third-party website.** Treat it as open until someone reads the T&C and docs in a normal browser.
- robots.txt ✅ (`https://hiringcafe.com/robots.txt`) allows `/job/` and `/jobs/`. It disallows `/api/applyclick/`, `/*?searchState=*` and `/*?page=*`, and blocks `meta-externalagent` and `Applebot-Extended` entirely. It does not disallow `/api/mcp`.
- The privacy policy, per search summary ⚠️, makes HiringCafe the controller for data processed "through its Claude Connector and ChatGPT app".

**Geo:** a free-text `location` and a `workplace_types` filter only. No structured "eligible countries" field. Eligibility sometimes shows up only in the prose summary (e.g. "reside in Eastern or Central time zones"). Reliability for "hire worldwide" is **low to medium**.

---

### 2.2 Himalayas: `https://mcp.himalayas.app/mcp`

**Probe ✅**
- `initialize` returned 200, `Content-Type: text/event-stream` (each response is one SSE `event: message`), no `Mcp-Session-Id`. Server: `"Himalayas Remote Jobs MCP Server"` v1.0.0. Capabilities: tools (listChanged) and prompts.
- `tools/list` returned 200 with **78 tools**. That is 80 KB of JSON, roughly 20k tokens if every tool is sent to the model.
- CORS `*`.
- OAuth metadata ✅ at `https://mcp.himalayas.app/.well-known/oauth-protected-resource`, with scopes `read_profile`, `write_profile`, `read_jobs`, `write_jobs`, `read_company`, `write_company`, `read_company_jobs`, `write_company_jobs`, `purchase_job_extras`, `read_messages`, `write_messages`.

**Public read-only tools (no auth)**

| Tool | Description | Key inputs | Pagination |
|---|---|---|---|
| `search_jobs` | Keyword search filtered by eligible countries, worldwide flag, seniority, type, salary, markets, benefits, companies, languages | `keyword`, `country`, `worldwide`, `exclude_worldwide`, `experience`, `type`, `salary_min/max`, `currency`, `languages`, `hide_ai_training`, `sort`, `page` | `page` (1-based) |
| `get_jobs` | Browse the latest jobs | `page`, `country`, `worldwide` | `page` |
| `get_job_details` | Full job | `company_slug`, `job_slug` | – |
| `get_related_jobs` | Similar jobs | `company_slug`, `job_slug` | – |
| `get_companies` / `search_companies` / `get_company_details` | Companies | `keyword`, `country`, `worldwide`, `benefits`, `tech_stack`, `page` | `page` |
| `get_salary_data`, `get_remote_work_statistics`, `get_correct_country_name` | Salary and market data, country-name normaliser | | |

**Tools to deny:** the other 68 tools. Examples:
- **Account tools:** `save_job`, `update_profile`, `delete_*`, `reply_to_message`, `generate_application_documents`.
- **Employer and payment tools:** `create_company_job`, `purchase_job_extras` (Stripe), `get_plus_checkout_link`.
- **Other side-effect tools:** `get_apply_link` (`readOnlyHint: false`), `submit_feedback` (sends a report to Himalayas engineers).
- **Talent tools:** `search_talent` and `get_talent_profile` are read-only but need an account and expose candidate data.

**Sample search** (`keyword:"node developer", worldwide:true`): 200, 0.7 s.
- The result is **markdown text only**, with no `structuredContent`: "Found 5 jobs … (showing page 1)".
- Per job: title, company (✅ verified badge), type, "🌍 Worldwide Remote", posted date, salary (with a yearly conversion), categories, key skills, `company_slug` / `job_slug`, and links to the Himalayas job page, company page, tech stack and benefits, all with `utm_source=mcp`.

**Limits:** MCP page: *"The MCP server includes built-in rate limiting. The limits are generous for typical use … For automated tools making many requests, contact hi@himalayas.app."* No number is given and no rate-limit headers were seen. Search needs no key. The separate REST API takes an optional free key: "60 requests per minute and 10,000 per day".

**Terms ✅** (https://himalayas.app/terms, https://himalayas.app/mcp, https://himalayas.app/api)
- T&C §30 bans scraping "(including … reproducing information contained on our Site on another website …) without Himalayas' prior written approval". But **§30A**: *"Clauses 30 and 93 do not restrict: use of our public API, job feeds and MCP server in line with their published documentation and rate limits; or an AI assistant or other software acting for one individual or organisation that has authorised it ("Personal Agent"). A Personal Agent must act only for that individual or organisation, using their own account or no account. It must give only truthful information, must not bypass any security feature, access control or use limit, and must not collect or republish data in bulk."*
- MCP page, "Attribution requirements": *"If you build an application or tool that uses the Himalayas MCP server, include a mention of Himalayas as the data source and link back to himalayas.app where the data is displayed."*
- API terms §113 cover the REST API, which is a fallback, not MCP. *"You may use the API in personal and commercial integrations, including showing Himalayas jobs on your own job board, website or app. You do not need to ask us first."* The conditions:
  - Use the supplied `applicationLink` for Apply.
  - Give visible credit with a link.
  - *"Show the jobs only on sites and apps you operate. Do not pass them on to third parties … Google Jobs or LinkedIn Jobs, including through feeds or JobPosting structured data."*
  - *"Cache job data where you can … remove jobs once they expire."*
  - *"Keep your API keys private and use them only from your own servers."*
- **Verdict:** allowed for a third-party site, provided Borderless shows Himalayas attribution with a link, keeps Himalayas apply links, doesn't emit JobPosting structured data for these jobs, and doesn't bulk-harvest through MCP (one user, on-demand queries).

**Geo:** strongest of the six. Results say "Worldwide Remote" or list countries. The `worldwide` and `exclude_worldwide` filters exist. The REST docs describe `locationRestrictions` (countries) and `timezoneRestrictions` (UTC offsets): *"A job is open to a country when locationRestrictions is empty or includes that country, and timezoneRestrictions includes one of the country's standard … UTC offsets."* Employer-entered, so reliability is **good**.

---

### 2.3 Jobicy: `https://jobicy.com/mcp`

**Probe ✅**
- `initialize` returned 200, SSE-framed, no session id. Server `"Jobicy Remote Jobs"` v2.3.0. Capabilities: tools and resources (`resources/list` is empty).
- `tools/list` returned 200 with **15 tools, all `readOnlyHint: true`, `destructiveHint: false`**.
- Rate-limit headers on every response: `ratelimit-policy: 1000;w=900`, `ratelimit-limit: 1000`, `ratelimit-remaining: 999`. That means 1000 requests per 15-minute window, presumably per IP.
- No OAuth metadata (404). CORS `*`.

**Tools:**
- `search_jobs`: `query` (2-140 chars, comma-separated = OR), `geo` (eligibility slug), `industry`, `jobType`, `jobLevel`, `company`/`employer`, `postedAfter`, `salaryMin/Max`, `currency`, `onlyWithPay`, `limit` ≤ 50, `cursor` (opaque).
- Other tools: `get_jobs` (legacy feed, `count` ≤ 100, cursor), `get_job`, `get_jobs_by_ids` (≤ 10), `compare_jobs`, `get_similar_jobs`, `search_companies`, `get_company`, `get_company_jobs` (cursor), `get_role`, `get_related_roles`, `resolve_taxonomy`, `list_taxonomies`, `get_taxonomies`, `get_job_statuses` (≤ 100 ids).
- Has an `outputSchema` and returns `structuredContent`.
- Pagination: ✅ opaque cursor. The feed covers jobs published in the last 7 days. `get_job` works for older active jobs.

**Sample search** (`query:"node developer", limit:3`): 200, 0.4 s, 8 KB.
- `structuredContent: {jobs[], jobCount, nextCursor, hasMore, appliedFilters}`.
- Job fields: `id`, `url` (jobicy.com page), `jobTitle`, `companyName`, `companySlug`, `companyLogo`, `jobIndustry`, `jobType`, `jobGeo` (e.g. "Brazil"), `jobLevel`, `jobExcerpt`, `pubDate`, `expiryDate`.
- No salary on these three results. Salary fields exist when published.
- Relevance was weak: the first hit was "Senior Security Engineer".

**Limits ✅** No key needed. The observed MCP limit is 1000 per 15 min. REST: *"30 requests per second per IP address, with a limited burst allowance."* A paid "Commercial Jobs API" ($0.01 per job) returns direct ATS links. It is optional.

**Terms ✅** (https://jobicy.com/jobs-rss-feed.md, the "Jobs API / MCP / RSS" developer page; https://jobicy.com/terms-and-conditions §4.7)
- Developer page: *"The hosted MCP server is read-only and needs no API key."*
- Fair use: *"You may use Jobicy listings in your own products and user experiences without requesting individual permission. Clearly credit Jobicy as the original source when displaying listings. … Do not present Jobicy listings as your own original job postings or remove source attribution. … You may store, cache, process, and retain Jobicy API data without a fixed retention period … You may use AI models to analyze job data and generate derived outputs."*
- FAQ: *"Our free Jobs API can be used in commercial projects … No separate commercial agreement or approval is required."* Also: *"keep apply links from the free API pointing to the original job pages on Jobicy."*
- T&C §4.7: *"users may access, store, cache, process, display, and integrate API data into personal and commercial products and services, including websites, mobile applications, job aggregators, research tools, and AI-powered applications. This permission includes processing data through third-party AI providers…"* T&C §(prohibited) bans scraping "other than via our official API under its terms".
- robots.txt has `Content-Signal: ai-train=yes, search=yes, ai-input=yes`.
- Caveat: the fair-use text says "API". The MCP server is documented on the same developer page and the MCP README calls it a "free, public, read-only MCP service". I read MCP as covered, but that is an inference.
- **Verdict: allowed.**

**Geo:** `jobGeo` is a free string of countries or regions such as "USA", "EMEA", "LATAM" or "Anywhere". The `geo` filter is documented as *"candidate eligibility: country, parent region, or globally available jobs may match"*. A taxonomy of about 60 location slugs is available via `list_taxonomies`. Reliability is **medium**: region-level, employer or editor curated.

---

### 2.4 Workable Jobs: `https://jobs.workable.com/mcp`

**Probe ✅**
- `initialize` returned 200, SSE-framed, no session id. Server `"workable-jobs"` v1.745.0, tools `listChanged: true`.
- `tools/list` returned 200 with **10 tools**. Unauthenticated `tools/list` includes the account tools too.
- CORS `Access-Control-Allow-Origin: http://jobs.workable.com` (restricted). That doesn't matter via the Anthropic connector, but it would block direct browser calls.
- OAuth metadata ✅: `authorization_servers: ["https://jobs.workable.com"]`, scope `openid`. **Note:** this is the job-seeker board server, not the recruiter MCP at `mcp.workable.com`.

**Tools**

| Tool | Read-only | Notes |
|---|---|---|
| `search_jobs` | ✅ | `query`, `location`, `workplace` [on_site/hybrid/remote], `employment_type`, `day_range`, `companyId`, `pageToken` (cursor). **No `limit` param** |
| `get_job` | ✅ | `uid` |
| `get_company` | ✅ | `companyId` |
| `get_job_locations` | ✅ | `query`, `size`, `after` (cursor) |
| `get_recent_searches` | ✅ | personalised |
| `get_my_profile`, `get_my_applications`, `get_recommendations` | ✅ but need OAuth | personal data |
| `update_my_profile` | ❌ destructive | deny |
| `withdraw_application` | ❌ destructive, irreversible | deny |

**Sample search** (`query:"node developer", workplace:["remote"]`): 200, 0.46 s, but **256 KB**.
- It returned 30 jobs, **each with the full markdown description**, roughly 60k+ tokens per call. That cost would land on the end user's Claude API key.
- `structuredContent: {totalItems: 115, jobs[], nextPageToken}`.
- Job fields: `uid`, `title`, `company{name,id}`, `location` ("Latvia"), `workplace`, `employmentType`, `remote`, `url` (jobs.workable.com/view/… with `utm_source=<client user-agent>&utm_medium=mcp`), `description`.
- Relevance was weak: the first hit was "Scala Developer".

**Limits ❌** None published. No rate-limit headers. No key needed for search.

**Terms ⚠️** (https://jobs.workable.com/terms)
- No API, MCP or AI clause. The licence is narrow. §15.2: *"Workable grants You a limited, non-exclusive right to access and use the Website and the Services, only for the purpose of looking for a job and applying to job Openings published on the Website in accordance with these Terms."*
- §4 bans implementing "any form of software or scripts onto the Website".
- robots.txt: `Content-Signal: search=yes, ai-input=yes, ai-train=no`.
- llms.txt points agents to `https://jobs.workable.com/jobs.md` ("Results are capped at 30").
- An end user searching for jobs through Borderless arguably fits "looking for a job". Nothing addresses a third-party site displaying the results, caching, or attribution.
- **Verdict: unclear.** Ask Workable before shipping.

**Geo:** a `location` string (city or country) plus `workplace: remote`. No eligibility or worldwide signal. A "remote … in Latvia" job may or may not be open worldwide. Reliability for Borderless's purpose is **low**.

---

### 2.5 Dev Global Jobs: `https://devglobaljobs.com/api/v1/mcp`

**Probe ✅**
- `initialize` returned 200, plain JSON, no session id (it does send an `mcp-protocol-version` header). Server `"dev-global-jobs"` v1.0.0, `websiteUrl: https://devglobaljobs.com/ai-agents`.
- Server instructions: *"Always show the link of each job on devglobaljobs.com and credit "Dev Global Jobs"."*
- `tools/list` returned 200 with **11 tools, all readOnlyHint true**.
- Server card ✅ at `/.well-known/mcp/server-card.json`: `"authentication":{"required":false}`, transport `streamable-http`.
- No OAuth metadata. CORS `*`.
- `resources/list`: `llms.txt` and `facts.json`.

**Tools:**
- `search_jobs` (`query`, `country` ISO2 or name, `category`, `remote` bool, `easy_apply`, `posted_within_days` ≤ 90, `limit` ≤ 20, `offset` ≤ 200, so offset pagination with `hasMore` and `nextOffset`)
- `get_job`, `job_is_open`, `similar_jobs`, `employer_jobs` (offset)
- `job_market_stats`, `salary_lookup`, `visa_info`, `hiring_index`
- `prepare_easy_apply` (returns one link; the user applies on the site; marked read-only)
- `ask_csi` (free-text question to their "career assistant" LLM; marked read-only but returns generated advice)

**Sample search** (`query:"node developer", remote:true, limit:3`): 200, 2.2 s, **0 results** (`{"count":0,"hasMore":false,"jobs":[]}`). I kept to one call, so I didn't see real result fields. Per their OpenAPI (`/openapi.json`), a job has: `id`, `title`, `organization`, `location`, `country` (ISO2, "where known"), `category`, `skillCategory`, `jobType`, `salary` (string), `postedAt`, `closingDate`, `featured`, `isEmployerPosted`, `easyApply`, `url` (job page on devglobaljobs.com). The MCP `outputSchema` only types `jobs` as generic objects ⚠️.

**Limits ✅** MCP FAQ (via `https://devglobaljobs.com/llms-full.txt`, since `/ai-agents` is behind a Cloudflare 403): *"Searching needs no key and no account. Each address can make up to 60 requests a minute."* REST API: 120 req/min per IP.

**Terms ✅/⚠️** (https://devglobaljobs.com/terms, last updated 24 October 2026)
- §12: *"Our free Jobs API (/api/v1/jobs) and RSS feed (/jobs.rss) may be used to display our listings for internal, research and non-commercial purposes within the published rate limit. Wherever you display this data you must show a visible link with the text "Powered by Dev Global Jobs" to https://devglobaljobs.com and keep the link of each job to its page on Dev Global Jobs. Commercial redistribution or higher limits need our written permission."*
- §11 bans scraping "without authorisation".
- llms.txt: *"Job adverts belong to the employers and sources named on each job page. Link to the job page instead of copying the advert."*
- robots.txt disallows `/api/` for all crawlers. That covers crawlers, not an MCP client the site invites.
- The MCP server isn't named in the terms. Its guide addresses end users connecting their own assistant.
- **Verdict:** unclear for MCP. If the API rule is applied by analogy, a non-commercial open-source site is fine with "Powered by Dev Global Jobs" plus job links; any monetisation needs written permission.

**Geo:** `country` (ISO2, nullable) plus a `remote` boolean. No "hire from anywhere" or eligibility list. The site is a global aggregator including UN/NGO/onsite jobs. Reliability for remote-worldwide is **low**.

---

### 2.6 JobRadar: `https://jobradar.ai/v1/mcp`

**Probe ✅**
- `initialize` returned 200, plain JSON, no session id. Server `"jobradar"` v1.0.0 (`server: railway-hikari`).
- `tools/list` returned 200 with **4 tools, all readOnlyHint true**.
- No OAuth metadata. **No CORS headers** on responses. That doesn't matter via the connector.

**Tools:**
- `search_jobs`: `q` (multilingual, semantic plus keyword), `titles`, `technologies` include/exclude, `locations.places[]` (`country` ISO2, `admin1`, `near` lat/lng/km, `workplace`), `postedWithinDays`, `pay.min` (USD), `yoe`, `companies`, `attributes` (`wp` workplace, **`rs` remote scope: anywhere/region/country/unknown**, `sen`, `sch`, `arr`, `visa`, `occ`, …), `limit` ≤ 50, `cursor`.
- `get_job` (the description is included only "where the source's licence allows"), `companies_suggest`, `locations_suggest`.
- Pagination: ✅ cursor.

**Sample search** (`q:"node developer", limit:3`): 200, 1.6 s, 6 KB.
- `structuredContent: {jobs[], nextCursor}`.
- Job fields: `id`, `title`, `company{id,name}`, `postedAt`, `url` and `applyUrl` (the **employer's own ATS**, e.g. Greenhouse or Workable), `locations[{city,region,country,countryCode}]`, `facts{wp, rs, sch, arr, sen, edu, yoe, pay, visa, ben, …}`, `technologies`, `annualPayUsd`, `attribution` (null in all 3), `promoted`.

**Limits ✅** (https://jobradar.ai/mcp, https://jobradar.ai/keys)
- *"It's free, with fair-use limits per IP address … Behind a shared address, like a hosted assistant's, add a free API key to the server URL for a limit of your own."*
- Key page: *"A key gets a limit of its own and 1,000 jobs a month … add it to the MCP server's URL: https://jobradar.ai/v1/mcp?key=<your key>. Search counts each job it returns, and getting one job counts one."*
- I did not request a key.

**Terms ❌**
- No ToS or privacy page found: `/terms`, `/privacy`, `/docs` and `/developers` all return 404, and the site bundle has no legal route. `docs.jobradar.ai` was unreachable from here (proxy 502).
- Web search found only unrelated "JobRadar" projects.
- The API page says it's for building "into your own apps, scripts and tools". `get_job` hints at per-source licences (some descriptions are withheld). robots.txt: `Allow: /`.
- **Verdict: unclear.** There are no written terms, so nothing grants permission and nothing forbids use.

**Geo:** structured `locations` plus the classified `facts.rs` ("Where remote or hybrid applicants may be": anywhere/region/country/unknown), filterable. Values are machine-extracted from descriptions, and many will be `unknown`. Reliability is **medium-good**. Coverage is employer career sites, not remote-only.

---

## 3. Anthropic MCP connector constraints

Source: https://platform.claude.com/docs/en/agents-and-tools/mcp-connector (fetched as `.md`, 2026-12-16).

- **Beta header:** `anthropic-beta: mcp-client-2025-11-20`, or the newer `mcp-client-2026-09-15`, which "includes everything `mcp-client-2025-11-20` does" and adds tool-list pinning. The old `mcp-client-2025-04-04` is deprecated. The feature is "in beta on every model".
- **Transports:** *"The server must be publicly exposed through HTTP (supports both Streamable HTTP and SSE transports). Local STDIO servers cannot be connected directly."* `url` "Must start with `https://`". All six servers meet this. Three reply with SSE-framed Streamable HTTP and three with plain JSON. All accept POST without a session id.
- **Tools only:** *"Of the feature set of the MCP specification, only tool calls are currently supported."* So HiringCafe's UI resource, DGJ's prompts and resources, and the server `instructions` text don't reach Claude. Attribution and link rules from server instructions (HiringCafe, DGJ) must go into **Borderless's own system prompt and UI**.
- **Server definition:** `mcp_servers: [{ "type": "url", "url": "...", "name": "...", "authorization_token": "..." }]`. `authorization_token` is an "OAuth authorization token if required … API consumers are expected to handle the OAuth flow and obtain the access token prior to making the API call, and to refresh the token as needed." None of the six needs a token for search.
  - JobRadar's optional key goes in the **URL query** (`?key=`), not in `authorization_token`.
  - Himalayas, Workable and HiringCafe account tools would need Borderless to run an OAuth flow, so deny them.
- **Tool configuration (one `mcp_toolset` per server, in `tools`):** `{ "type": "mcp_toolset", "mcp_server_name": "...", "default_config": {"enabled": bool, "defer_loading": bool}, "configs": { "<tool_name>": {"enabled": bool, "defer_loading": bool} }, "cache_control": {...} }`.
  - **Allowlist:** `default_config.enabled: false` plus `configs.<tool>.enabled: true`.
  - **Denylist:** `configs.<tool>.enabled: false`.
  - `configs` takes precedence over `default_config`.
  - Validation: every server must be referenced by exactly one toolset, and the names must match. Unknown tool names in `configs` only log a warning, so a typo silently leaves a tool off. With `default_config.enabled: false` that fails safe.
  - `defer_loading: true` works with the Tool search tool for large tool sets, which is relevant for Himalayas' 78 tools.
- **Pinning** (`mcp-client-2026-09-15`): the response begins with an `mcp_tool_listing` block. You can copy its tools into `mcp_toolset.tools` so the API doesn't re-fetch the server's list and a server-side tool change can't alter behaviour mid-conversation. Recommended for Himalayas and Workable, whose tool lists are dynamic (`listChanged: true`).
- **Response blocks:** `mcp_tool_use` (`id`, `name`, `server_name`, `input`) and `mcp_tool_result` (`tool_use_id`, `is_error`, `content`). Tool results land in the model context and are billed as input tokens on the user's key. This matters for Workable's 256 KB results and Himalayas' 80 KB tool list.
- **Multiple servers** in one request are supported. The Batches API also supports `mcp_servers`.
- **Data retention:** *"The MCP connector is not covered by ZDR arrangements."* Not HIPAA eligible. Worth a privacy-notice line.
- **Platforms:** Claude API, Claude Platform on AWS, Google Cloud (Anthropic-managed) and Microsoft Foundry, all beta. AWS and Foundry accept only `mcp-client-2025-11-20`.
- **Calling from a browser ⚠️:** the connector doc doesn't mention browsers.
  - Secondary sources (e.g. Simon Willison, 2024-08-23, https://simonwillison.net/2024/Aug/23/anthropic-dangerous-direct-browser-access) say the Messages API allows CORS only when the request sends `anthropic-dangerous-direct-browser-access: true`. I didn't verify this against current Anthropic docs.
  - With a user's own key in the browser, the key is visible to page scripts. Borderless must not proxy or log it, and should keep it in memory or session storage only.
  - Because Anthropic's servers make the MCP calls, the MCP servers' CORS policies are irrelevant (Workable's restrictive CORS and JobRadar's missing CORS don't matter). Per-IP limits are shared across Anthropic traffic (see §1).

Example allowlist for Himalayas (deny everything else by default):
```json
{"type":"mcp_toolset","mcp_server_name":"himalayas",
 "default_config":{"enabled":false},
 "configs":{"search_jobs":{"enabled":true},"get_job_details":{"enabled":true},
            "get_related_jobs":{"enabled":true},"get_company_details":{"enabled":true},
            "get_correct_country_name":{"enabled":true}}}
```
Suggested allowlists for the others:
- HiringCafe: `search_jobs`, `get_job_details`.
- Jobicy: `search_jobs`, `get_job`, `get_job_statuses`, `resolve_taxonomy`.
- Workable: `search_jobs`, `get_job`. Never enable `update_my_profile` or `withdraw_application`.
- DGJ: `search_jobs`, `get_job`, `job_is_open`. Leave `ask_csi` and `prepare_easy_apply` off.
- JobRadar: all 4.

---

## 4. Recommendations

| Provider | Recommendation | Reasons |
|---|---|---|
| **Himalayas** | **Integrate with conditions** (best fit) | Remote-only board with the best worldwide and country eligibility data. Terms §30A explicitly exempt MCP use, and attribution rules are clear. Conditions: strict allowlist (78 tools, many destructive or paid); show "Jobs from Himalayas" with a link and keep Himalayas apply links; don't emit JobPosting schema or re-feed these jobs; on-demand per user only, no bulk harvesting; pin the tool list |
| **Jobicy** | **Integrate** | Remote-focused, fully read-only, explicit permission for commercial, third-party, AI and caching use, structured output with cursor pagination, published rate limit. Conditions: credit Jobicy, keep Jobicy job URLs, mark closed jobs. Geo is region-level, so treat "Anywhere" as the worldwide signal |
| **JobRadar** | **Integrate with conditions** (or wait) | Technically excellent: structured facts, `rs` remote-scope filter, direct employer apply URLs. But **no terms of use exist** to rely on, and per-IP limits will be shared across Anthropic egress, so a free key is advisable, which would be Borderless's or the user's. Email the operator for written OK before shipping. Show source links |
| **HiringCafe** | **Don't integrate yet** (re-check) | Works technically and is read-only. But its docs and T&C are behind Cloudflare and **could not be read**, so the reported "not for third-party websites" restriction is **neither confirmed nor refuted**. Geo eligibility is unstructured and there's no pagination. Have a human read https://hiringcafe.com/terms-and-conditions and the connector docs in a browser, or ask HiringCafe, before deciding |
| **Workable Jobs** | **Don't integrate** (for now) | The job-board terms grant a narrow personal licence and say nothing about API, MCP or third-party display. There is no eligibility data. Search returns about 256 KB (30 full descriptions, no limit param), which is costly on users' keys. Destructive account tools exist on the same server. Revisit if Workable publishes MCP terms |
| **Dev Global Jobs** | **Don't integrate** (or only non-commercially with permission) | The terms limit their data to "internal, research and non-commercial purposes" with "Powered by Dev Global Jobs", and MCP isn't explicitly covered. Geo is just country plus a remote boolean. Broad global (often onsite, UN/NGO) inventory, and a remote query returned 0 results. Low fit for "remote, hire worldwide" |

### Open items / not verified
- HiringCafe connector docs and T&C text (Cloudflare 403; Wayback unreachable from this sandbox).
- JobRadar terms (none found; `docs.jobradar.ai` unreachable, proxy 502).
- Exact MCP rate limits for HiringCafe, Himalayas and Workable (not published). Jobicy's 1000/15 min is from response headers, not docs.
- Whether Anthropic's connector egress uses shared IPs that hit per-IP limits. This is inferred, not tested: I didn't call the Messages API.
- Browser CORS header name for the Messages API (secondary sources only).
- Dev Global Jobs result shape via MCP (the one allowed search returned 0 results; fields are taken from their OpenAPI).

### Compatibility checks (issue #163)
Each preset carries what this probe saw (`compat` in `scanner/src/providers.js`): server name, reply framing, sign-in, search paging and whether its terms could be read. A connection check (Research → Compatibility → Check, or Test connection in a provider's settings) lists the server's tools from the Borderless server with no Claude request, nothing billed and no account, and `scanner/src/compat.js` compares it check by check: identity, transport, sign-in, paging, approved tools, required arguments, terms, attribution and retention. Outcomes:

| Status | Meaning | What happens |
|---|---|---|
| verified | Every check passed | The "verified" date moves |
| changed | Another identity, or an approved tool is renamed or gone | Presets keep the last good tool list and selection; runs leave the missing tools out until someone reviews them |
| needs token | The tool list asks for a token or OAuth | Presets keep the last good setup; custom servers name their tools by hand |
| unverified | No answer: DNS, network or timeout | Not an outage: may be the network the check ran from. Nothing changes |
| failed | The server answered, but not with working MCP | Nothing changes |

`scanner/test/compat.test.js` replays the six `tools/` snapshots offline, as JSON and as server-sent events, paged, behind an auth challenge, renamed, slow and unreachable. It makes no live or paid calls. A live check from a given network is the Check button; it should run only where that network allows the hosts.

### Adding a provider
No provider is added until the six above are reviewed. A proposal for another one needs all of:
- **Documented terms** that allow this use (an agent acting for one person, results shown with credit), read by a person, quoted and linked here.
- **Added coverage**: evidence from the provider evaluation in the research panel ("What each provider adds") that the current set misses roles it has: unique eligible roles, not volume.
- **A maintenance owner**: someone who re-runs its compatibility check, reviews tool-list changes and watches its terms.
- A `tools/list` snapshot under `tools/` and a `compat` entry, so the offline tests cover it.
