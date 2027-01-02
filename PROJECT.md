# Borderless — Project Requirements

> Status: **built and running.** Milestones 1 to 6 (§16) are built: the hourly scanner, the public API and Pulse app, the browser Claude layer, owner sign-in and admin. Since then: six task areas (Discover, Watchlist, Opportunities, Applications, Career, Intelligence), DISC readings of your résumés and LinkedIn text, first-visit setup and key-free Preferences, saved searches, the Applications workspace, the Watchlist digest, Compare, Trends and Skills, dated evidence instead of scores, listing reports, the owner's review queue, MCP research that visitors can run with their own key, Customize résumé with a built-in ATS scanner, issues with pictures, Look ahead, résumés and the job workspace, citizenship and level instead of one country, suggestions when a search is stuck, with Help me choose and How you work (#414), and Quick apply (applications made ready for their forms, sent by you; #415). Milestones 7 and 8 are open; the roadmap is issue #128.
> This file keeps the original requirements (§1–§13) and the architecture as agreed (§15); where the code has moved on, §15 and §16 say so. What the app does today is in [README.md](./README.md), [deploy/README.md](./deploy/README.md) and [scanner/README.md](./scanner/README.md); [docs/RELEASE.md](./docs/RELEASE.md) keeps them current. Last updated: 2027-01-01.

---

## 1. What Borderless is

Borderless is a **worldwide employment intelligence platform**. It is a company-first research tool for job seekers who want to work for employers that **genuinely hire internationally / worldwide**.

It is **not a traditional job board**. Its main job is to help users discover, research, track and understand worldwide-hiring companies, **including companies with no open roles today**.

Priority order (fixed):

1. **Company intelligence** (first)
2. **Career strategy** (second)
3. **Job discovery** (third)

Job listings matter, but they come after company intelligence. The product should help users **prepare for opportunities before they appear**.

### 1.1 Questions the platform must answer

- Which companies can I realistically work for from anywhere in the world?
- Which of those companies are actually hiring right now?
- What kind of people do they hire?
- What skills, technologies, certifications and backgrounds do successful hires have?
- Which companies are financially healthy and growing?
- When do these companies usually hire?
- Which companies are most worth my time applying to?
- Which skills should I learn to maximize my chances at globally hiring companies?
- Which companies on my watchlist are most likely to hire in the next 2–3 months?
- Which employers are active, healthy and worth targeting?
- Which companies have a strong history of hiring candidates with backgrounds like mine?

---

## 2. Company directory

A searchable directory of **hundreds of verified worldwide employers**. The seed list is in [`companies.json`](./companies.json) (569 unique companies; see §12).

### 2.1 Company profile fields

Each profile includes, where possible:

| # | Field | Notes |
|---|---|---|
| 1 | Company name | Plus aliases and former names |
| 2 | Website | |
| 3 | Industry | |
| 4 | Company size | |
| 5 | Remote model | Fully remote, remote-first, remote-friendly, hybrid |
| 6 | Worldwide hiring status | See §11 taxonomy |
| 7 | Confidence / verification level | |
| 8 | Verification date | |
| 9 | Tech stack | |
| 10 | Engineering culture links | |
| 11 | Careers page | |
| 12 | ATS / job platform used | e.g. Greenhouse, Lever, Ashby, Workable, SmartRecruiters |
| 13 | **Warning label** if the company uses an ATS or external job application platform | |
| 14 | Product releases | |
| 15 | Company news | |
| 16 | Engineering blog / technical writing | |
| 17 | Hiring score | See §8 |
| 18 | Financial health | See §7 |
| 19 | Growth potential | See §7 |
| 20 | Headcount trend | |
| 21 | Public salary / compensation info | |
| 22 | Benefits / work style notes | |
| 23 | Location restriction notes | For roles that are not truly worldwide |

Every field carries its **source**, **date** and **certainty** (verified fact / estimate / inference / unknown). See §10.

---

## 3. Hiring intelligence (job monitoring)

### 3.1 Daily monitoring

Automatically monitor company career pages **daily** for new jobs. Track:

- Current openings
- Newly posted roles
- Removed roles
- Reposted roles
- Historical posting activity
- Which openings are **truly worldwide vs region-limited**

### 3.2 User actions

Users can:

- Mark jobs as **Applied**
- **Hide** applied jobs from listings and alerts
- **Undo / restore** applied jobs
- Save companies to a **watchlist**
- Add **personal notes**

---

## 4. Hiring trend analysis

Identify hiring trends over time, including:

- Which months each company hires the most
- Which months are quieter
- How many people they hired this year
- **Confirmed hires vs estimated hires** (shown separately)
- Hiring momentum
- Which departments are growing
- Which kinds of roles are increasing or decreasing
- Changes in skill demand over time

**Forecasting:** forecast likely future hiring windows from historical patterns. Forecasts must be **clearly labeled as estimates**.

---

## 5. Candidate intelligence

Research public hiring announcements (especially LinkedIn-style "I'm happy to share I've started a new position…" posts) as a **signal of real hiring activity**.

For recently hired people, gather public information such as:

- Role hired into
- Date hired
- Prior companies
- Skills
- Certifications
- Education
- Background / seniority level
- Technologies they seem to use

Use this to infer:

- What kind of people the company tends to hire
- What technical background is common among successful hires
- Whether the company is truly active in hiring, not just posting jobs

Rules:

- Keep **observed employee backgrounds** clearly separate from **official company hiring requirements**.
- **Never claim a hiring reason unless evidence supports it.**

> Open concern (to resolve before build): LinkedIn's terms prohibit automated scraping, and these records are personal data about private individuals (GDPR and similar laws may apply). Recommended direction: collect only what people published themselves, show insights **in aggregate** (for example "62% of 2026 engineering hires had prior Go experience") rather than as per-person dossiers, keep source links, and support removal requests. Decide the data source and retention policy in the design phase.

---

## 6. Company health and growth

Evaluate company health from public information:

- Funding
- Profitability (if available)
- Revenue estimates
- Business model strength
- Recent layoffs
- Headcount growth
- Public growth signals
- Product traction
- Market reputation
- Growth potential

Every value is labeled as one of:

- **Verified public financial data**
- **Best-effort estimate**
- **Unknown / unavailable**

---

## 7. Ranking and scoring

### 7.1 Company composite score

Ranks companies using:

- Worldwide hiring eligibility
- Current hiring activity
- Confirmed recent hires
- Financial health
- Growth potential
- Historical hiring consistency
- Personal fit / suitability for the user

### 7.2 Personal opportunity score

A separate, per-user score based on:

- User's background
- User's skills
- User's target role
- User's preferred technologies
- User's location constraints
- User's citizenship / work setup

Scores must show **their inputs** (which factors moved the score and with what certainty). A factor with unknown data counts as unknown; it is never filled with a guess.

### 7.3 User profile inputs

The personal opportunity score reads a user profile: skills and years of experience, target roles, preferred technologies, country of residence, citizenship and work setup (employee, contractor, via EOR). The profile is stored **only in the user's browser** and is never sent to the Borderless server or made part of the shared company dataset (§15.4).

---

## 8. Filters and browsing

Filters and sorting include:

- Company size
- Industry
- Remote model
- **Worldwide hiring verified only**
- Hiring activity
- Tech stack
- ATS used
- Financial health
- Growth level
- Hiring score
- Personal fit score
- Open jobs only
- No current jobs
- Recently active companies
- Saved / watched companies

---

## 9. UI / product design

The site should feel like a **research terminal for job seekers**, not a generic job board.

### 9.1 Themes (all three required)

1. Light
2. Dark
3. Node / terminal-inspired

### 9.2 UI emphasis

- Clear **left-side company navigation**
- Detailed **company intelligence panels**
- **Daily hiring activity** tracking
- Visual **trend charts**
- **Hiring seasonality**
- **Financial / health snapshots**
- Job and company **status badges**
- A clean, premium, modern experience

---

## 10. Data quality rules (apply to everything)

- Strictly prefer companies that **genuinely hire worldwide**.
- **Do not treat generic "remote" as worldwide hiring.**
- Show **evidence and sources** where possible.
- Include **verification dates**.
- Include **confidence levels**.
- Clearly label **uncertainty**.
- **Never fabricate** unavailable data.
- Distinguish **verified facts** from **estimates** and **inferences**.

Every data point therefore carries a certainty label:

| Label | Meaning |
|---|---|
| Verified | From a primary or authoritative source, with a link and a date |
| Estimate | Calculated or modeled; method shown |
| Inference | Drawn from patterns (such as observed hire backgrounds); never presented as official |
| Forecast | Prediction about the future; always marked as an estimate |
| Unknown | Not available. Shown as unknown, never filled in |

---

## 11. Worldwide-hiring status taxonomy

Used in `companies.json` → `companies[].worldwide_hiring`. The counts are the file's own (`meta.counts`), written by the import scripts.

| Status | Meaning | Count |
|---|---|---|
| `source_verified_worldwide` | A company-specific source explicitly says the company hires worldwide. **Source-verified only** while `borderless_verified_on` is `null`; otherwise it is the day Borderless checked the company's own sources. | 815 |
| `requires_verification` | No company-specific worldwide evidence. Usually the company only appears on a generic "remote companies" list. | 1,457 |
| `likely_region_restricted` | The only evidence points to a region (for example a Europe-only remote list), or the company's own sources limit where it hires. | 1,184 |

| Confidence | Meaning | Count |
|---|---|---|
| `high` | Reserved for the company's own careers page or job posts, checked by Borderless within 90 days. Set by the Verified rows of the US-citizen research and of the startup list, by the owner, or by the verification loop when a quote on the company's own page was found again by code ([docs/VERIFY-LOOP.md](./docs/VERIFY-LOOP.md)). Except for the owner's own word, a check older than 90 days counts as `medium` from then on (`scanner/src/catalog.ts`). | 1,778 |
| `medium` | Company-specific curated profile updated in 2024 or later, or an older check of the company's own sources | 38 |
| `low` | Company-specific profile last updated before 2024, an unread company-owned page, or a regional list | 183 |
| `unverified` | Generic list inclusion only | 1,457 |

**Promoting a company to `high`** (future pipeline): fetch the careers page or live job posts, confirm wording such as "work from anywhere" / "worldwide" / "any country", or confirm a hiring model that supports worldwide hiring (EOR or contractor), store the quote, URL and date, and set `borderless_verified_on`. Re-verify every 90 days. Downgrade if postings become region-limited.

---

## 12. Seed dataset: `companies.json`

### 12.1 Inputs

1. **`global_hiring_companies.csv`** (uploaded by the user): 574 rows, 7 columns:
   `company name, url, company size, proof they hire globally url, jobs url, do they hire US citizen, is the company well known or not`.
2. **Remote In Tech** ([remoteintech/remote-jobs](https://github.com/remoteintech/remote-jobs), commit `ebdcfc7`, 878 profiles). 385 CSV rows cite a `remoteintech.company/company/<slug>` page as proof; each of those profiles was matched and read for `region`, `remote_policy`, `technologies` and `updatedAt`. All 385 profiles were found.

No live websites or careers pages were fetched in this phase.

### 12.2 What the CSV's "proof" column actually contains

| Proof source type | Rows | Treatment |
|---|---|---|
| Remote In Tech company profile | 385 | Per-company evidence; region read from the profile |
| Generic listicle (lets-code.co.in, Zapier blog, Jobgether, FlexJobs…) | 89 | Not per-company evidence → `requires_verification` |
| Aggregator directory (Remotivated, Working Nomads, Levels.fyi, Built In) | 54 | Not per-company evidence → `requires_verification` |
| `yanirs/established-remote` GitHub list | 37 | A list of remote companies, not of worldwide hiring → `requires_verification` |
| Job boards (Indeed, We Work Remotely) | 4 | `requires_verification` |
| Europe-focused list (euremotejobs.com) | 3 | `likely_region_restricted` (beehiiv, GiveDirectly, Trust Wallet) |
| Company's own website | 2 | `requires_verification`, low confidence; quick to promote (Better Stack, n8n) |

### 12.3 Duplicates found and merged (574 rows → 569 companies)

All original rows are kept under each company's `source_records`.

| Canonical record | Merged row | Reason |
|---|---|---|
| 37signals | Basecamp | Same entity; Basecamp LLC renamed itself 37signals in 2022 |
| Consensys | ConsenSys Inc | Same company; consensys.net is the old domain |
| Block (Square / Cash App) | Square | Square, Inc. became Block, Inc. in 2021 |
| YNAB | You Need A Budget | Same company; youneedabudget.com is the old domain |
| Platform.sh (Upsun) | Platform.sh | Same company; rebranded as Upsun |

Related but **not merged** (listed in `related_entities_not_merged`): Slack ↔ Salesforce (subsidiary), Trust Wallet ↔ Binance (owned by), Hotjar → Contentsquare (acquired). Name look-alikes checked and confirmed as different companies: Circle (community) / Circle Internet (USDC) / CircleCI, Travis / Travis CI, Convert / Kit / Grow & Convert, Remote / RemoteMore, Cloudbeds / CloudBees, X-Team / CREEX TEAM, Pitch / Pitchup.com.

### 12.4 Data quality flags (per company, `data_quality_flags`)

| Flag | Count | Meaning |
|---|---|---|
| `worldwide_evidence_older_than_2024` | 339 | Remote In Tech profile not updated since before 2024; policy may have changed |
| `worldwide_region_but_source_policy_is_hybrid_review_needed` | 47 | Profile says region "worldwide" but policy "hybrid". Contradictory; review |
| `worldwide_region_but_source_policy_is_remote_friendly_review_needed` | 32 | Region "worldwide" but only "remote-friendly"; worldwide roles may be the exception |
| `large_enterprise_remote_roles_often_country_specific` | 28 | 5,000+ employees with list-only evidence (e.g. Accenture, Cigna, UnitedHealth, Deloitte, SAP, Visa). Remote roles at such firms are usually tied to a country |
| `company_size_unknown` | 26 | CSV size is "Unknown" |
| `jobs_url_is_homepage_no_careers_page_found` | 25 | CSV "jobs url" is just the homepage |
| `no_direct_careers_page_jobs_url_is_third_party_platform` | 16 | Jobs URL is LinkedIn, Wellfound (AngelList) or GitHub |
| `merged_duplicate_rows` | 5 | See §12.3 |
| `website_uses_http` | 5 | Legacy http:// URL |

### 12.5 Input fields treated as unverified

- **`do they hire US citizen`** is "Yes" for **all 574 rows**. It carries no information and is stored as an unverified claim. For citizens living outside their home country, what matters is whether the company hires in **the country where the person lives**, not citizenship.
- **`is the company well known or not`** is subjective and inconsistent (Square and Basecamp are labeled "Less known"). Kept as `recognition`, unverified.
- **`company size`** uses mixed formats (`51-250`, `~150`, `1,000+`, `~250-300`). The raw value is kept and a normalized `band` added.

### 12.6 ATS / job platform detection

Detected from the jobs URL only. 511 jobs URLs are pages on the company's own domain (they may still embed an ATS; to be detected by the daily careers-page scanner). 36 companies trigger the ATS / external platform warning: Workable 6, Greenhouse 2, Lever 2, Ashby 2, Workday 2, SmartRecruiters 1, Teamtailor 1, Breezy HR 1, Jobvite 1, Gem 1, Recruitee 1, LinkedIn 9, Wellfound 6, GitHub 1. 22 jobs URLs are on another domain with no recognized ATS.

The real detection is in [`data/job_boards.json`](./data/job_boards.json) (milestone 1, see §15.2): it reads careers pages and found boards for 265 companies.

### 12.7 Fields not yet collected

`industry` and the whole `intelligence` block (engineering blog, culture links, releases, news, financial health, growth, headcount trend, compensation, benefits, hiring score, open jobs, last scan) are `null` / empty. **`null` means "not collected yet"**, never "none". Tech stack comes from Remote In Tech for 347 companies (broad tags such as `javascript`, `go`, `devops`) and is unverified.

### 12.8 Record shape (abridged)

```jsonc
{
  "id": "37signals",
  "name": "37signals",
  "aliases": ["Basecamp"],
  "website": "https://37signals.com",
  "additional_websites": ["https://basecamp.com"],
  "industry": null,
  "company_size": { "raw": "51-250", "band": "51-250", "source": "input_csv", "verified": false },
  "recognition": { "label": "Well-known", "source": "input_csv", "verified": false },
  "remote_model": { "value": "fully_remote", "source": "remoteintech" },
  "worldwide_hiring": {
    "status": "source_verified_worldwide",
    "confidence": "low",
    "basis": "…",
    "source_region": "worldwide",
    "location_restriction_notes": [],
    "source_last_updated": "2023-10-18",
    "evidence_checked_on": "2026-12-15",
    "borderless_verified_on": null,
    "evidence": [{ "url": "…", "source_type": "curated_company_profile", "region_text": "Worldwide", "source_updated_at": "2023-10-18", "from_csv_line": 4 }]
  },
  "hires_us_citizens": { "value": "Yes", "source": "input_csv", "verified": false },
  "careers": { "careers_url": "…", "ats": { "platform": null, "kind": "company_hosted_page" }, "ats_warning": false },
  "tech_stack": { "values": ["ruby"], "source": "remoteintech", "verified": false },
  "intelligence": { "financial_health": null, "hiring_score": null, "…": null },
  "data_quality_flags": ["merged_duplicate_rows", "worldwide_evidence_older_than_2024"],
  "source_records": [ /* original CSV rows, unchanged, with line numbers */ ]
}
```

---

## 13. Recommended data verification pipeline (for later phases)

1. **Quick wins**: verify Better Stack and n8n (company-owned proof pages) and the 45 medium-confidence companies against their live careers pages.
2. **Re-verify the 339 stale profiles** (pre-2024 evidence) by scanning their careers pages for location wording.
3. **Resolve the 79 hybrid / remote-friendly contradictions.**
4. **Triage the 182 `requires_verification` companies**, starting with the 28 large enterprises, which are most likely to be country-restricted.
5. Detect real ATS from careers page HTML (Greenhouse / Lever / Ashby / Workable board tokens). Once the board is found, use the public job-board APIs for daily job tracking.
6. Fill `industry`, then build the intelligence layers (§4–§7).

---

## 14. Build direction and next phase

Build Borderless as a **serious, production-quality product**, not a quick prototype.

**Mockup phase (done):** before building the final UI, create **3 distinct mockups**, each a different design direction, for the user to choose from. For example:

1. A polished modern SaaS dashboard
2. A premium intelligence / Bloomberg-terminal-inspired dashboard
3. A developer-focused terminal / Node-inspired interface

**Each mockup must include:**

- Main layout
- Navigation (left-side company navigation)
- Company profile view
- Job tracking area
- Filters
- Intelligence panels

Two rounds were made. Round 1 (A Dossier, B Desk, C Shell) was rejected as too text-heavy. Round 2 asked for more data visualization: D Constellation (scatter of every company), E Pulse (company × month hiring matrix) and F Index (unit chart, ranked score strips, comparison lines).

### 14.1 Chosen direction: E · Pulse

Chosen on 2026-12-15 as the most distinctive and the quickest to read. Source: [`design/pulse/`](./design/pulse/) (`python3 -I design/pulse/build.py` builds the artboard).

- **Hiring matrix is the home screen.** One row per company (the row names are the left-side company navigation), with small bars for evidence freshness, size and stack overlap, then 12 monthly hiring cells plus 3 forecast months.
- **Default sort: most likely to hire in the next 90 days.**
- **Top band:** roles per month by department (watchlist or all shown), watchlist ranked by expected roles, daily roles posted vs removed.
- **Right panel:** company profile, last-30-days activity, department mix, score inputs as dots on a 0–100 line, roles with Applied / Undo, evidence and flags, private note.
- **Real vs simulated:** real seed fields in blue with a REAL tag; simulated or forecast values in yellow with a SIMULATED / FORECAST tag. In production every simulated element is replaced by collected data or shown as unknown.
- **Still to design:** light and terminal themes for Pulse (§9.1; the mockup shows dark only).

### 14.2 What the mockup simulates

Hiring per month, forecasts, open roles, daily changes, department mix, hire counts, health, growth and five of the seven score inputs. Seasonality and forecasts need posting **history**: public ATS APIs return only current openings, so these panels stay empty or "unknown" until daily snapshots have accumulated (months, not days).

---

## 15. Architecture (agreed 2026-12-15)

Borderless is first a personal job-search tool for its owner, hosted publicly so it can also serve as a portfolio piece. The design follows one rule: **the server holds only public job data; everything personal stays in the browser.**

### 15.1 Overview

| Part | Runs where | Holds | Uses Claude? |
|---|---|---|---|
| Hourly scanner | Server (DigitalOcean droplet, 138.68.15.152) | Nothing personal | No |
| Database | Postgres on the server | Companies, job boards, postings, change events, careers-page text, worldwide labels | No |
| Public API + site | Server, at `borderless.cyclebyte.dev` | Read-only access to the above | No |
| Admin | Server, behind an emailed sign-in code | Rescan, add/remove companies, fix labels, save labels (milestone 6); the review queue and research run stats, never research results | No |
| Pulse app | The visitor's browser | API key, preferences, fit scores, applications, hidden jobs, watchlist, saved searches, what counts in Overall opportunity, notes | Only if the visitor adds their own key |

DNS: an **A record** for `borderless.cyclebyte.dev` pointing at 138.68.15.152 (a CNAME cannot point at an IP address).

### 15.2 Server: hourly scan (no Claude, no API key)

- Runs every hour at :05 on a timer (agreed as nightly; hourly since 2026-12-16), whether or not anyone opens the app, so the history has no gaps. Every run reads every board, careers page and news feed.
- **Job boards:** reads each company's public job-board feed (Greenhouse, Lever, Ashby, Workable, Recruitee, SmartRecruiters, Breezy, Teamtailor, Workday, Rippling, BambooHR, Pinpoint, Gem, Homerun). Workday is paged slowly; it rate-limits fast paging.
- **Careers pages:** for companies with no job board, fetches the careers page with a plain request and stores its text and a hash. The scan also reads role titles off the page without AI (`scanner/src/pageroles.ts`); Claude in the browser can read it further, only when the text changed.
- **Pulls every job**, relevant or not. Filtering and labeling happen later, so labels can be redone without losing raw data.
- **Stores changes as events:** posting opened, changed, closed, reposted. Raw daily data is never edited; labels live in their own table.
- A board that suddenly returns zero jobs after having several is flagged, not treated as "all jobs closed".
- Weekly: re-check which job board each company uses, so stale links fix themselves.

Job board discovery (milestone 1, first run 2026-12-15; the numbers below are that day's snapshot, not current coverage; output in [`data/job_boards.json`](./data/job_boards.json), code in [`scanner/`](./scanner/)):

- **265 companies have a job board**; 245 of them had openings, about 17,700 in total. Counts are a snapshot, and Workday reports at most 2,000 per board.
- Boards by platform: Greenhouse 99, Ashby 71, Lever 27, Workday 21, Workable 15, Teamtailor 9, Rippling 6, Recruitee 5, BambooHR 3, Breezy 3, Gem 3, Pinpoint 3, SmartRecruiters 2, Homerun 1.
- Found by: careers page 129, a guessed board name confirmed by the company's own domain 54, a linked jobs page 43, confirmed by hand 22, the seed jobs URL 13, the homepage 7.
- **276 companies have only a careers page** (ATS such as UltiPro, SuccessFactors, iCIMS, Jobvite, JazzHR, or plain HTML). The scan stores their text and reads role titles from it.
- Later, curation (`scanner/src/curate.ts`) left out hybrid companies and ones with nothing to follow. The 2026-12-16 re-check listed 460 of the 569 seeds: 243 with a board, 201 careers page only, 16 kept because their site blocked the check. On 2026-12-17 the US-citizen research (`data/us_citizen_research.csv`, 2,608 rows, merged by `scripts/import_research.py`) added 1,760 seeds and settled the status of 561 listed ones; rejected and not-remote employers are left out by curation. That re-check listed 1,780 of 2,329: 740 with a board, 944 careers page only, 96 blocked. On 2026-12-31 four employers and 53 startups (`data/startups.csv`, merged by `scripts/import_startups.py`) were added: 1,839 of 2,386 listed, 785 with a board, 958 careers page only, 96 blocked. Later that day The Agency Fund and 325 employers from a newer research file followed: 2,134 of 2,712 listed, 997 with a board, 1,036 careers page only, 101 blocked. On 2027-01-01 a second version of that file added 744 more: 2,797 of 3,456 listed, 1,334 with a board, 1,332 careers page only, 131 blocked. Then five employers that were listed twice became one entry each (#497): 2,792 of 3,451 listed, 1,333 with a board, 1,328 careers page only, 131 blocked. README.md (How many companies) has the current snapshot; the app and `/health` have the live counts.
- **28 are unreachable** (HTTP 403 bot blocking, dead sites).
- **Name guesses needed checking.** A matching name alone pointed at the wrong company several times, for example Ghost, Float, Calibre and Lightspeed. Those guesses were dropped, and every remaining name-only match was checked by reading the postings.
- Hand-checked corrections live in [`data/job_board_overrides.json`](./data/job_board_overrides.json).
- Some acquired companies' careers pages send applicants to the parent's board, for example Gatsby to Netlify, Slack to Salesforce and SimpleTexting to Sinch. Those are kept. Netlify and Gatsby share one board, so postings are stored per board, not per company.
- Every board platform above except BambooHR allows browsers to read its feed directly (CORS); company careers pages do not.

### 15.3 Public site and API

- Everything is public: anyone can browse companies, jobs, trends and worldwide status without signing in. No day-delay for visitors.
- The API is read-only for anyone not signed in.

### 15.4 Browser: personal layer (the visitor's own AI key)

*Since 1.5.0 (2026-12-31) Claude is the default and OpenAI, Gemini, OpenRouter and Ollama can be chosen instead ([docs/AI-PROVIDERS.md](./docs/AI-PROVIDERS.md)). The steps are the same; the two models are then that service's small and strong one.*

When the app opens:

1. It asks the server for everything new since the last sync, with an animation while it works. Earlier data can be browsed meanwhile.
2. **Code filters first** (free): role, stack and location wording, so Claude only sees jobs worth checking.
3. **Claude Haiku 5.5** checks whether each remaining job is truly worldwide, and reads changed careers pages into job lists.
4. **Claude Sonnet 5.5** scores fit against the user's profile, which is sent as a cached prompt so repeated scoring stays cheap.
5. Before a large batch (for example after a week away), the app shows the count and an estimated cost and asks first.

Storage and the key:

- The API key is entered once and stored in the browser. It is sent **only to the service it belongs to**, enforced by a Content-Security-Policy that allows connections only to the Borderless server and the five addresses in `web/llm/providers.ts`. No third-party scripts.
- Profile, fit scores, applied/hidden jobs, watchlist and notes live in IndexedDB, with export/import so a cleared browser does not lose them.
- Worldwide labels are facts about a job, not about the user. When the owner is signed in, the browser saves them back to the server so they are not paid for twice. Every visitor's browser loads them from `/api/labels` (milestone 6).
- Budget: the owner's account has $100 a month of API credit; Haiku labeling plus Sonnet scoring of pre-filtered jobs is expected to stay well inside it.

### 15.5 Sign-in: emailed code, owner only

- Only the owner signs in. Visitors never need to.
- The owner's email address is in the server's config file, which decides who the owner is. Since accounts came (#95), the first sign-in also stores it in the table `users`; nobody else's address is stored.
- Codes are sent through **Resend** (DigitalOcean blocks outgoing mail ports, and the owner already has Resend). The cyclebyte.dev domain needs Resend's SPF/DKIM records.
- 12-digit code, valid 10 minutes, single use, stored only as a hash. It is long enough that guessing is pointless, so wrong tries do not cancel it and a stranger cannot lock the owner out (#449). Asking again resends the code that still works, at most once a minute and twice per code. After three unused codes in a day a code works for two hours, so a stranger who keeps asking causes about 30 emails a day at most, and the newest email always holds a working code.
- Every address gets the same "check your inbox" reply, so the form never reveals which address is the admin.
- A successful code sets a ~30-day `HttpOnly`, `Secure`, `SameSite=Strict` session cookie, with "sign out everywhere".
- Passkeys (Touch ID) can be added later.

### 15.6 The scan: how it behaves (milestone 2)

Code and table descriptions: [`scanner/README.md`](./scanner/README.md). Measured on 2026-12-15 against the live boards:

- **A full scan takes about 3 minutes.** It reads 267 boards (17,500–17,600 postings) and 276 careers pages.
- **Day-to-day noise is low.** A second scan an hour later recorded 3 genuinely new postings, 0–1 changes and 0–1 closures. Accenture was the exception (next point).
- **Boards with more than 2,000 jobs can't be tracked completely.** Workday reads stop at 2,000, so Accenture and Concentrix show a different subset on each read. Their reads never close postings, and their "opened" events are marked so trends leave them out. Today they are the only two.
- **Careers pages change on every load.** Visitor counters, crypto prices and security tokens are masked before comparing. That cut changes between two scans from 9 to 5 of 276 pages; the rest are real wording or A/B-test changes.
- **Safeguards:**
  - A failed read changes nothing.
  - A board that suddenly lists zero jobs only closes its postings after it is empty on three different days.
  - Running twice on one day adds no events.

### 15.7 Considered and not chosen

- **Browser only, no server:** history would exist only for days the app is opened, and careers pages cannot be read from a browser without paying Claude to fetch them.
- **Claude doing the whole scan:** about 17M tokens a day and noisy day-to-day diffs; job-board feeds are free and exact.
- **GitHub Actions publishing static data files:** free and nothing to maintain, but less room for the weekly customizations the owner expects. Kept as a fallback.
- **Opus for labeling and scoring:** more than these tasks need.
- **LinkedIn scraping:** not planned (see §5 and §17).

---

## 16. Milestones

1. **Job board discovery.** *Done 2026-12-15.* Find each company's job board from its jobs URL, careers page, one linked page or a verified name guess; store the result; review name-guess matches by hand. Result: §15.2.
2. **Scanner and database.** *Done 2026-12-15.* Postgres schema (companies, boards, postings, events, page snapshots, labels), the scan (now hourly), change events, safeguards for empty or failing boards. Result: §15.6.
3. **Server deployment.** *Built 2026-12-15; live once run on the droplet.* Setup script for the droplet (Node, Postgres, Caddy for HTTPS, scan timer, backups), the A record, a health check. The scan starts collecting history from this point.
   - `deploy/setup.sh` (run as root, safe to repeat; Ubuntu 22.04/24.04, Debian 12): Node 22, PostgreSQL, Caddy, a `borderless` service user, the code in `/opt/borderless`, a random database password in `/etc/borderless/borderless.env`, ufw (SSH, 80, 443), 1 GB swap on small droplets, and systemd timers: scan every hour at :05 (02:15 Manila time when first built), weekly board re-check Sunday 01:15 and backup 04:00 Manila time. Docker Compose (`deploy/docker/`) runs the same schedule. Backups keep 14 days in `/var/backups/borderless`.
   - `deploy/update.sh` pulls, migrates and restarts. `deploy/README.md` has the day-to-day commands.
   - `GET /health` reports `waiting` before the first scan, `ok`, or `failing` (HTTP 503) when the last scan failed, finished over `HEALTH_STALE_HOURS` (default 3) hours ago, over half the boards errored, no backup ended well for 26 hours or no weekly re-check for 8 days, so an uptime monitor can alert.
   - Tested here with systemd and ufw stubbed out: two runs of the setup script, the update script, the web server, status and a backup, as the service user. Not yet run on the droplet itself.
   - Owner steps: add the A record `borderless.cyclebyte.dev → 138.68.15.152`; run the script on the droplet; open `/health`.
4. **Public API and Pulse on real data.** *Built 2026-12-15.* Read-only API; Pulse showing real companies, postings and history, with unknown values shown as unknown instead of simulated.
   - API: `/api/pulse`, `/api/companies/:id`, `/api/postings`, `/api/postings/:id` (scanner/README.md). Served by `scanner/src/server.ts` with a strict Content-Security-Policy; the app is HTML, CSS and TypeScript in `web/` with self-hosted fonts; `scripts/build-web.ts` takes the types out and joins the modules into a few files.
   - Pulse shows real data only: roles posted per month by department, the watchlist's open roles, daily new and closed roles, and the company × month matrix. Companies with only a careers page show hatched "unknown" cells, not zeros.
   - Dropped from the mockup until the data exists: forecasts and "likely to hire" (milestone 9), hiring consistency, financial health, growth, confirmed hires, and the combined score (its weights are still an open question, §17).
   - Limits of the first weeks: months before tracking began count only roles still open on the first scan; Workday dates are approximate within 30 days; Rippling, BambooHR and Pinpoint give no dates.
   - Watchlist, applied marks, notes and your stack stay in the browser (moved to IndexedDB in milestone 5).
5. **Browser Claude layer.** *Built 2026-12-15.* Key storage and Content-Security-Policy, sync since last visit, code filters, Haiku worldwide check and careers-page reading, Sonnet fit scoring, cost estimate before large batches, IndexedDB storage with export/import.
   - Your key: entered in ✦ Settings, kept in this browser's IndexedDB ("Remember on this device") or only for the tab ("This tab only"), sent only to `api.anthropic.com` by the official Anthropic SDK (vendored in `web/vendor/`, rebuilt with `npm run vendor:sdk` in `scanner/`). The page's Content-Security-Policy allows no other outside connection (since then also the other AI services a visitor can choose, §15.4). The server never sees it.
   - On each visit the app loads `/api/open` (every open role, compact, with what its text asks: `web/asks.ts`; `web/effort.ts` makes the estimates about applying from it), runs the free title filters, and plans the work: new or changed roles to label, labelled roles to score, careers pages whose text changed. It shows the estimate, split by model, and asks first. Small runs (up to $0.25 and 300 roles, with a known price) start by themselves only if you turned that on in ✦ Settings (#376). A run can be stopped.
   - Claude Haiku 5.5 labels where each role can be done from (worldwide, regional, one country, office or hybrid, unclear) with a quote as evidence, and reads careers pages for roles. Claude Sonnet 5.5 scores fit 0–100 against your profile with strengths and gaps, with server-side refusal fallback on. Structured outputs and prompt caching on both; prompts tell Claude to ignore instructions inside job text.
   - Results are cached by posting and content hash (and profile hash for fit), so a role is paid for once until it or your profile changes. Spend is tracked by month in Settings.
   - ✦ Matches: scored roles by score (80+, 60+, all), new since last visit, mark applied, hide; each role opens its description and the evidence. Job rows in the company panel show the worldwide label and score.
   - Export and import everything (optionally with the key) as one JSON file; clear results. Nothing personal is sent to the server.
   - Tested with Claude mocked in a browser: the full run, persistence across a reload with no repeat calls, no CSP violations, no requests to other hosts. Not yet run against the real API. The first run over today's ~3,800 filtered roles is estimated at about $15 (mostly Sonnet); later visits only pay for new roles.
6. **Owner sign-in and admin.** *Built 2026-12-15; sign-in works once the Resend settings are on the droplet.* Emailed codes through Resend, sessions, rescan, add/remove company, fix labels, label write-back.
   - Sign-in as in §15.5: codes stored as salted hashes, a working code sent again rather than replaced, the same reply for every address (sent before the email goes out, so the slow email call does not show in its timing), a `__Host-` session cookie, and writes accepted only as JSON from this site's own pages. Sessions list the browser name only.
   - Admin: rescan everything or one company in the background (one scan at a time; the scheduled scan waits for one the owner started); add a company, which finds its job board, loads it and scans it at once; re-check a company's job board; remove a company (history kept) and restore it; record the owner's own check of a company's worldwide status (`high` confidence needs the careers page or a job post as evidence, §11), and undo it; correct one role's worldwide label. Every change is logged.
   - Catalog changes live in the `company_edits` table and are applied on top of `companies.json` and `data/job_boards.json` at every reload, so the hourly job keeps them. The weekly re-check covers added companies too.
   - Label write-back: while the owner is signed in, the browser sends its new Claude worldwide checks to the server after each run (only checks made from the posting's current text). Every visitor's browser then uses them instead of paying again; the owner's corrections replace Claude's. Labels carry a prompt version (`ww-1`), so changing the prompt starts afresh.
   - Partial scans (one company) do not count for the health check or the start of tracking.
   - Owner steps: verify `cyclebyte.dev` in Resend (SPF and DKIM records), create a sending-only API key, set `ADMIN_EMAIL`, `MAIL_FROM` and `RESEND_API_KEY` in `/etc/borderless/borderless.env`, restart the web server (deploy/README.md).
   - Tested: 14 new tests (sign-in, codes, sessions, cross-site refusal, add/remove/restore, worldwide checks, label write-back, rescan locking, health). In headless Chromium against a local copy with a real scan: sign-in, adding Tailscale (its Greenhouse board found and scanned: 95 roles), a worldwide check, a label correction, write-back, remove and restore, sign-out; no console errors, CSP violations or outside requests. Not yet tested with a real Resend email.
7. **Themes and alerts.** Light and terminal themes for Pulse (§9.1); optional push alerts for new worldwide matches.
8. **AI around the data.** *Built 2026-12-31 (1.5.0).* An MCP server at `/mcp`, a choice of AI service, ✦ Ask, interview prep, ≈ Closest to you first (on the device), evals for the prompts, and the verification loop (switched off). Each has a page in `docs/`; `/wiring` maps the parts for users, and `/backend` (1.7.0) maps the routes, tables and services. Tested with stand-in answers, not yet with real keys.
9. **Trends, health and forecasts.** Hiring trends, seasonality and forecasts once enough history exists; company health and growth (§6); scoring weights (§7).

---

## 17. Open questions

1. **Candidate-intelligence data source**: given LinkedIn's terms and privacy law, which sources are acceptable, and should insights be aggregate-only? (§5)
2. **Scoring weights**: default weights for the composite and personal opportunity scores.

Resolved on 2026-12-15 (see §15): hosting and stack (Node, Postgres, a DigitalOcean droplet); single user first, with only the owner signing in; monitoring scope (all 569 companies, every job).

---

## 18. Rebuilding `companies.json`

```bash
git clone --depth 1 https://github.com/remoteintech/remote-jobs.git /tmp/remote-jobs
python3 -I scripts/build_companies.py data/global_hiring_companies.csv /tmp/remote-jobs/src/companies "$(git -C /tmp/remote-jobs rev-parse HEAD)" companies.json
```

The input CSV is kept unchanged at `data/global_hiring_companies.csv`. For identical output, check out Remote In Tech commit `ebdcfc75ef3f763a56bc0c5503c44ece3e9a4beb` instead of the latest, and add the day it was made, `2026-12-15`, as a last argument (the default is today). Requires Python 3 and PyYAML. Duplicate merges and related-entity notes are hand-reviewed lists inside the script.
