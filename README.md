<div align="center">

# Borderless Pulse

**Which companies that hire worldwide are hiring right now?**

Borderless reads the job boards of 569 remote-first companies every night and shows who is hiring, what kind of roles, and how that changes month by month.

**[borderless.cyclebyte.dev](https://borderless.cyclebyte.dev)** · [About](https://borderless.cyclebyte.dev/about) · [Privacy](https://borderless.cyclebyte.dev/privacy) · [Take the tour](https://borderless.cyclebyte.dev/?tour)

`Free` · `No AI required` · `No tracking` · `Open source (MIT)`

<br>

![Borderless Pulse: 569 companies in a month-by-month hiring matrix, with GitLab's detail panel open](docs/screenshots/overview.png)

</div>

---

## Why

Most "remote" jobs are remote *inside one country*. If you live somewhere else, job boards waste a lot of your time.

Borderless starts from the other end. It begins with **companies** that have a public record of hiring internationally, then tracks whether each one is actually hiring, which kinds of roles it posts, and how often. You can follow a short list of employers that could really hire you, and be ready before the role you want shows up.

## What you get

| | |
|---|---|
| **A hiring matrix** | One row per company, one square per month. Brighter means more roles posted. Striped means there's no readable job board, so the value is unknown, not zero. |
| **Live open roles** | Every open role, read straight from the company's own board (Greenhouse, Lever, Ashby, Workable, Workday, SmartRecruiters and about a dozen more), with links to apply on their site. Companies without a board get the roles on their careers page read every night, or a clear "no openings right now". |
| **Not only for programmers** | Each role is sorted into 65 role types from its title (support, customer success, sales, operations, project management, QA, technical writing, recruiting, teaching, AI training, virtual assistant and more). Filter companies and roles by type. |
| **Company context** | Culture page, headquarters on a small globe, and news and releases from the company's own feeds, with an alert when something is recent. |
| **Job facts** | Each role shows what its posting says: years of experience, seniority, salary, contract or full-time, which job system it goes through (Greenhouse, Ashby…), and how new it is (newer is brighter). Roles that say "remote within the United States" or another country or region are hidden from worldwide lists unless they fit where you live. |
| **New jobs since you last looked** | A popup lists roles posted since your last visit. Close it and reopen it any time from **New jobs**; the last week stays under *Earlier this week*. |
| **Open in Elevé** | One click opens [Elevé](https://eleve.cyclebyte.dev/app/) ("Paste a job. Get the packet.") with that job filled in. |
| **Focus** | A job-search Pomodoro ("you've been looking for a job for 25 minutes, take a break") and a daily goal ("apply to 5 jobs, then you're done"), plus a short encouraging line in the bottom bar. |
| **Stats** | Applications per week, links opened, time spent browsing, prep time, role types, and what happened next (no reply, not a fit, interview, offer), with a response score per company. Counted in your browser only. |
| **Report a bad listing** | A hybrid role, a dead link, a duplicate? **⚑ Report** on any job row, pick what is wrong, and it becomes a GitHub issue tagged `from-app` with what the scanner recorded about the role. The role is then hidden for you. |
| **Themes** | Seven looks in **◐ Theme**: Night Shift, Departures, Blueprint, Island Dusk, Terminal, Paper and Glacier. |
| **Other views** | Besides the matrix: a ranking of who's hiring, role types across companies, and company cards. |
| **Worldwide status with evidence** | Each company is *Sourced*, *Unproven* or *Regional*, with a link to the evidence and its date. |
| **Filters that matter** | Search, worldwide status, role type, tech stack, company size, remote model, *Hiring now*, and *ATS warning* for applications that go through a third-party platform. One click clears them all. Sort by open roles, new in the last 30 days, or fit with your stack. |
| **Your own layer** | Watchlist, applications (with when you applied and "applied there 2 weeks ago" reminders), private notes and your own layout: press **Layout** to drag sections, close them, add them back, resize charts and save named views. All saved in your browser only. Hover or tap anything to see what it means. |
| **A guided tour** | An interactive spotlight tour on the real data. It runs on your first visit, and you can replay it any time from **? How to use**. |
| **Optional Claude** | Bring your own Claude API key to check which new roles are truly worldwide and score them against your profile, The key goes from your browser to Anthropic only. |

<table>
<tr>
<td width="50%"><img src="docs/screenshots/matrix.png" alt="The matrix filtered to Sourced companies that are hiring now, sorted by new roles in 30 days"><br><sub><b>Filtered:</b> Sourced + Hiring now, sorted by new roles in the last 30 days.</sub></td>
<td width="50%"><img src="docs/screenshots/company.png" alt="The company panel for GitLab"><br><sub><b>Company panel:</b> status, profile, 30-day activity, department mix and signals.</sub></td>
</tr>
</table>

## The tour

The page shows a lot at once, so it comes with a 14-step guided tour. It spotlights each part of the real page, explains it in plain words, and asks you to try a few things yourself: turn on *Hiring now*, open a company, watch it. Use the arrow keys to move and Esc to leave. Replay it from **? How to use**, the *Tour* link in the footer, or [`/?tour`](https://borderless.cyclebyte.dev/?tour).

<table>
<tr>
<td width="62%"><img src="docs/screenshots/tour-try-it.png" alt="The tour spotlighting the company list with a 'Try it: click any company name' task"></td>
<td width="38%"><img src="docs/screenshots/mobile.png" alt="The tour on a phone, with the card as a bottom sheet"></td>
</tr>
<tr>
<td><sub>Try-it steps leave the spotlit area clickable and move on when you do the thing.</sub></td>
<td><sub>On phones the card becomes a bottom sheet.</sub></td>
</tr>
</table>

## Free, no AI required, no tracking, open source

- **Free.** No account, no paywall, no paid tier.
- **No AI required.** The nightly scanner is plain code: HTTP requests to public job-board APIs and careers pages, no models and no API keys. Everything in the matrix works without AI. Claude is an opt-in layer that runs in *your* browser with *your* key.
- **No tracking.** No analytics, no ads, no visitor cookies, no third-party scripts, styles or fonts. A strict Content-Security-Policy (`scanner/src/server.js`) allows the page to connect only to its own server and, if you add a key, `api.anthropic.com`. Watchlist, notes, profile and key live in your browser's IndexedDB. See [/privacy](https://borderless.cyclebyte.dev/privacy).
- **Open source.** MIT licensed. Run your own copy with the steps below.

<details>
<summary><b>What Claude does, if you add a key</b></summary>

<br>

![The Matches view with roles scored against a profile (illustration with mocked results)](docs/matches-mocked.png)

<sub>The Matches view. Illustration with mocked results.</sub>

1. **Code filters first (free):** title, stack and location wording narrow thousands of open roles down to the ones worth checking.
2. **Claude Haiku** reads each remaining posting and says where it can really be done from (worldwide, a region, or office-based), quoting the text.
3. **Claude Sonnet** scores fit against the profile you wrote, with reasons.
4. Before a run, the bar shows the number of roles and the estimated cost, and asks first. Results are cached per posting, so you pay for a role once.
5. **MCP research (owner only, #95):** the server's owner, once signed in, gets **🔎 Research**. Visitors don't: the server sends its code (`web/owner/`) only to a signed-in owner, and every `/api/research` route checks the session, its role and a feature flag (`feature_flags`: `research.mcp`, `research.byomcp`). Six presets: Himalayas and Jobicy (their terms allow it), plus HiringCafe, JobRadar, Workable Jobs and Dev Global Jobs, which stay owner-only. The owner can also add their own MCP servers (HTTPS, public addresses only, checked before any connection). The server hands out run tickets with read-only allowlisted tools and daily caps; the owner's browser then asks Claude (Haiku by default; Sonnet or Opus if chosen) through Anthropic's MCP connector, with the owner's own key. Anthropic calls the providers; the browser and the Borderless server never do. Results are sorted into search modes (Worldwide Remote on; US Remote and Unverified Remote off), with expired, unpaid, hybrid and onsite roles dropped and counted, credited to their source, and deleted when the provider's retention runs out. Employers research finds that aren't listed yet are added to the master list as not yet verified, so the hourly scan follows their own job boards; the header shows the company count and how it has grown.

</details>

## How it works

```
 companies.json ──► discover ──► job_boards.json
 (569 companies)    (weekly)     (which board each company uses)
                ──► enrich   ──► company_links.json
                    (weekly)     (culture page, news feeds, HQ from Wikidata)
                                        │
                                        ▼
                         nightly scan (no AI, no keys)
               Greenhouse · Lever · Ashby · Workday · …  + careers pages + news feeds
                                        │
                                        ▼
                     PostgreSQL: postings, events, snapshots
                     (opened / changed / closed / reopened)
                                        │
                                        ▼
               Node web server: read-only JSON API + static app (web/)
                                        │
                                        ▼
         Browser: matrix, filters, watchlist, notes  (IndexedDB, local)
                   └─ optional: your Claude key ──► api.anthropic.com
```

- **Remote-only and followable.** Hybrid companies are left out, and so are companies with no job board or careers page to follow (`scanner/src/curate.js`, plus a hand list in `data/company_exclusions.json`). A site that blocked the check is kept until a check gets through.
- **No guessing.** Unknown values show as unknown. Months before tracking began only count roles that were still open on the first scan, so they are faded.
- **Safe scans.** A failed read changes nothing. A board that suddenly drops to zero must stay empty three nights before its roles close. Running a scan twice on one day is harmless.
- **No build step.** The app in `web/` is plain ES modules and CSS. The server has one runtime dependency (`pg`).

## Run it yourself

You need Node 20+ and PostgreSQL.

```bash
git clone https://github.com/ba5eem/borderless.git
```

```bash
cd borderless/scanner && npm install
```

```bash
export DATABASE_URL=postgres://user:pass@localhost/borderless
```

```bash
node src/cli.js daily
```

```bash
PORT=3000 node src/server.js
```

`daily` creates the tables, loads the companies and their boards, and runs the first scan (a few minutes). Then open http://127.0.0.1:3000.

**With Docker Compose** (Postgres, web server and the nightly scheduler):

```bash
cd deploy/docker && cp .env.example .env
```

```bash
docker compose -p borderless up -d --build
```

```bash
docker compose -p borderless exec cron sh -c 'cd /app/scanner && node src/cli.js daily'
```

The last command runs the first scan now instead of waiting for the night. A single-server setup with systemd and Caddy is in [`deploy/`](deploy/README.md).

**Tests:**

```bash
cd scanner && npm test
```

Set `DATABASE_URL` to a Postgres where the user can create databases to also run the server and scan tests. Each run creates a throwaway database and drops it.

## Repository map

| Path | What it is |
|---|---|
| [`web/`](web) | The app: `app.js` (matrix and detail), `views.js` (other views), `tour.js` (guided tour), `layout.js` (your layout), `tips.js` (tooltips), `globe.js`, `categories.js` and `facts.js` (role types and posting facts, shared with the server), `tracker.js` + `stats.js` (applications and stats), `focus.js` + `motivation.js`, `flags.js`, `newjobs.js`, `jobui.js`, `eleve.js`, `ai-ui.js` + `claude.js` (optional Claude layer), `owner/` (owner-only tools, served only to a signed-in owner), `about.html`, `privacy.html`, `terms.html`, `vault.js` (keys encrypted in the browser), `growth.js` (company count), `mobile.js` + `mobile.css` (the phone layout and PWA, ≤ 820 px) |
| [`ios/`](ios/README.md) | SwiftUI app for iPhone and iPad: open `ios/BorderlessPulse.xcodeproj` in Xcode |
| [`scanner/`](scanner/README.md) | Board discovery, nightly scan, the web server and its API, owner sign-in and admin |
| [`companies.json`](companies.json) | The seed list of 569 companies with their evidence and data-quality flags |
| [`data/`](data) | Source CSV, discovered job boards, company links (culture, feeds, HQ), hand-checked overrides and exclusions |
| [`deploy/`](deploy/README.md) | Docker Compose, or systemd + Caddy on one server |
| [`PROJECT.md`](PROJECT.md) | Requirements, architecture and milestones |

## API

Everything is public and read-only. The main endpoints:

| Endpoint | Returns |
|---|---|
| `GET /api/pulse` | Every company with open roles, roles per role type, 12 months of roles posted by department, 14 days of new/closed, culture link, HQ and latest news date |
| `GET /api/companies/:id` | One company's boards, open and recently closed roles, roles read off its careers page, recent news, and 30 days of activity |
| `GET /api/postings` | Postings, filterable by company, date and state, paged |
| `GET /api/open` | Every open posting in a compact form |
| `GET /health` | Scan health, with HTTP 503 when the last scan failed or is late |

Full reference in [`scanner/README.md`](scanner/README.md).

## Contributing

Bug reports, wrong job boards, companies that should or shouldn't be on the list, and fixes are all welcome. Please [open an issue](https://github.com/ba5eem/borderless/issues) or a pull request. Job-board corrections go in [`data/job_board_overrides.json`](data/job_board_overrides.json).

## License

[MIT](LICENSE). The fonts in `web/fonts/` are under the SIL Open Font License.

---

<div align="center">
Built by <a href="https://cyclebyte.dev"><b>Cyclebyte</b></a>
</div>
