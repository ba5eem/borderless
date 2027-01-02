<div align="center">

# Borderless Pulse

**Which companies that hire worldwide are hiring right now?**

Borderless reads the job boards and careers pages of a few hundred remote-first companies every hour and shows who is hiring, what kind of roles, and how that changes month by month. Employers with no openings stay on the list.

**[borderless.cyclebyte.dev](https://borderless.cyclebyte.dev)** · [Features](https://borderless.cyclebyte.dev/features) · [How it is wired](https://borderless.cyclebyte.dev/wiring) · [The backend](https://borderless.cyclebyte.dev/backend) · [About](https://borderless.cyclebyte.dev/about) · [Privacy](https://borderless.cyclebyte.dev/privacy) · [Take the tour](https://borderless.cyclebyte.dev/?tour)

`Free` · `No AI required` · `No tracking` · `Open source (MIT)`

<br>

![Borderless Pulse: companies in a month-by-month hiring matrix, with the panel of one company open](docs/screenshots/overview.png)

</div>

---

## Why

Most "remote" jobs are remote *inside one country*. If you live somewhere else, job boards waste a lot of your time.

Borderless starts from the other end. It begins with **companies** that have a public record of hiring internationally, then tracks whether each one is actually hiring, which kinds of roles it posts, and how often. You can follow a short list of employers that could really hire you, and be ready before the role you want shows up.

## What you get

| | |
|---|---|
| **Six areas** | **Discover** (employers and their hiring), **Watchlist**, **Opportunities**, **Applications**, **Career** and **Intelligence**. Settings, theme, layout and help are in **☰ More**. On a phone the areas are tabs. |
| **A hiring matrix** | One row per company, one square per month. Brighter means more roles posted. Striped means there's no readable job board, so the value is unknown, not zero. |
| **Live open roles** | Every open role, read straight from the company's own board (Greenhouse, Lever, Ashby, Workable, Workday, SmartRecruiters and about a dozen more), with links to apply on their site. Companies without a board get the roles on their careers page read every hour (titles only), or a clear "no openings right now". |
| **Not only for programmers** | Each role is sorted into 65 role types from its title (support, customer success, sales, operations, project management, QA, technical writing, recruiting, teaching, AI training, virtual assistant and more). Filter companies and roles by type. |
| **Company context** | Culture page, headquarters on a small globe, and news and releases from the company's own feeds, with an alert when something is recent. |
| **Roles first** | A company's panel starts with its open roles, and how many there are. Every other section is one line with what matters most, and opens with a click. |
| **When they hire, and what to prepare** | The company panel shows the months an employer is busiest, and ideas to prepare for it: a skill to show, one to learn, their news. |
| **A project to show them** | One thing to build for an employer, close to its newest role that fits what you look for, with a plan by day. Where enough of its roles closed lately, the plan says how long those had been open. With your own AI key, a plan made from the posting. |
| **Tips for each hiring system** | In the company panel and on each posting: what Greenhouse, Workable, Ashby and Workday say on their own pages about reading a résumé, with the sources, and a button that copies it for your AI. Others get general tips, and are said to. |
| **Baby mode** | Control it by voice when your hands are full. Each job and company has a number: say “open job 3” or “open company 2”, or only a job's number for its buttons, or the name on any button, with a dictation app or with a browser that listens on your computer. Nothing you say is sent. [How](docs/BABY-MODE.md) |
| **Startups** | A small sprout follows a startup's name everywhere. The company panel says when it was founded, its funding and team size where known, with the source, and the **Startups** filter shows only those. |
| **Job facts** | Each role shows what its posting says: years of experience, seniority, salary, contract or full-time, which job system it goes through (Greenhouse, Ashby…), and how new it is (newer is brighter). Roles that say "remote within the United States" or another country or region are flagged. |
| **New jobs since you last looked** | A popup lists roles posted since your last visit. Close it and reopen it any time from **New jobs**; the last week stays under *Earlier this week*. It never opens while you are typing, and a check that got no answer is shown as **New jobs ?** with Retry, not as “nothing new”. |
| **Customize résumé** | On any role: see which of your saved résumés would go, to which AI service and for about how much, and turn off any. Then the AI you picked (your own key) writes a résumé for that posting from them, an ATS scanner in your browser scores the Word file, and the AI improves it up to three rounds, aiming for 90. Only what your résumés already say goes in; what the posting asks for and you do not show is listed. You choose at most one, two or three pages, and it says so if it came out longer. Download it as Word or PDF, with web and email addresses as links. Each of your projects links to its own page, with the address from your files (also one behind words in a Word file or PDF); one that is not known is asked for once, never guessed. |
| **Cover letters** | On any application: a letter from your résumés, your earlier letters and the posting, with your own key, or a blank one without. You change it by hand and download it as Word or PDF. |
| **⚡ Quick apply** | On every role, without saving it first. Three steps: the résumé, with its ATS score for this posting its DISC reading and what the posting’s words ask more of, and one click to have AI build one for the role; what the form asks (read from Greenhouse and Lever today), with your name, email and links put in from your own résumé and every value marked with where it came from; then the employer's page, with the steps shown before the form opens until you turn them off. One button always says what is next. What it does not know it asks you, and a question about your right to work is never answered for you. Its tab in Applications lists the roles you started, prepares saved ones all at once, and lets you remove any. You submit it yourself: no hiring system takes an application from outside without the employer's own key. An optional **browser extension** (Chrome, Edge, Brave) puts an approved application into a Greenhouse or Lever form for you in your own browser, reads every box back and says what it could not fill; it never presses Send. [How, and what was looked into](docs/QUICK-APPLY.md) |
| **What works** | In Applications: the lines of the résumés you sent, with the interviews and rejections that followed, for all jobs or one kind. An interview counts at once; rejections count against a line only after 8 answers for the same kind of job. Customize résumé uses it to choose between lines that fit equally well. Counted in your browser. |
| **Interview prep** | **✦ Interview prep** on an application: what to say, what they may probe, what to ask and what to review, from the posting and the résumé you sent. Each point quotes your résumé and code checks the quote. [How](docs/INTERVIEW-PREP.md) |
| **Describe it** | In Opportunities: search in your own words, with level, place, passport and what to leave out. It runs in your browser, no key, and says why each role is there. [How](docs/AI-SEARCH.md) |
| **Closest to you first** | Orders Matches by meaning as well as by words, with a small model that runs in your browser: no key, no cost. A search in Opportunities also lists similar titles. [How it was measured](docs/SEMANTIC-SEARCH.md) |
| **Chat** | The simple way to use Borderless, chosen on the first visit or with the **Chat** button. Every job is a conversation: ask what the work is, where it can be done from, what it pays or whether you fit, then keep it, pass, or apply. The set questions need no key; with your own AI key you can ask anything about a posting. What you keep and send shows in both ways. [How](docs/CHAT.md) |
| **Ask Borderless** | **✦ Ask** answers questions about companies, roles and your own search, with your own AI key. It can only look things up, and links only to what it found. [How](docs/COPILOT.md) |
| **In your AI app** | An MCP server at `https://borderless.cyclebyte.dev/mcp`, for Claude, Cursor and others. No key. [Connect it](#use-it-from-claude-or-cursor) |
| **Hide an employer** | Leave one out of every list, in your browser only, or note how often it lets you apply and see where you stand. |
| **More job boards** | Anyone can open **🔎 More job boards** in Opportunities; with your own Claude key it searches Himalayas and Jobicy through MCP and shows each board's progress. |
| **Application insights** | In Applications, Insights: the funnel, where your applications seem to stop, when the rejections came, what the postings asked for beside what your résumés show, and recommendations with their evidence, the number of applications behind them and a confidence. Each line is a fact, a pattern, a possible explanation or something an employer told you; under 5 applications it says there is too little. Experiments compare before and after a change, once each side has 8 answers. Works with rejections alone and without AI; with your own key, a button asks the AI for guesses about the page’s counts and patterns (no employer’s name, posting or file is sent), shown as guesses. |
| **Import applications** | A spreadsheet of earlier applications, saved as CSV, becomes the same records. Read in the browser and shown first, each status with how it was read, for you to correct; what cannot be read is kept as not known. |
| **Applications from elsewhere** | Add a job Borderless does not list by hand; it gets the same timeline, reminders and stats. |
| **Opportunities** | Search open role titles across every employer, no key needed, grouped by employer, with where each listing comes from (a job board, or a careers page that only gives titles) and why it may or may not be open to you. **✦ Matches** lists the roles that fit your preferences with the reasons kept apart. |
| **Watchlist** | What changed at the employers you watch since you last looked: new and reopened roles, changes in their hiring-policy evidence, news and gaps in coverage. Quiet employers stay listed. |
| **Intelligence** | **Compare** two or three employers side by side with dated sources, **Trends** (openings, closures and how much of each month was observed) and **Skills** that keep coming up in watched employers' postings. |
| **Career profile** | In Career: your skills by kind, and what your own applications say so far: strengths, gaps, opportunities and how you apply. Each line is a fact, a pattern (only after 8 answers) or an AI guess you asked for. |
| **Full ATS report** | On every résumé, and for anyone at [`/ats-scanner`](https://borderless.cyclebyte.dev/ats-scanner): what a hiring system would read in the file, the three things to fix first, the skills a posting names that it does not, and how often open roles of that kind name each skill. Fixed rules in the browser; the score is an estimate, never an employer’s. The DISC reading has a page of its own too, [`/disc`](https://borderless.cyclebyte.dev/disc). |
| **How your words come across** | In Career, and beside each résumé: a DISC reading of your résumés and your LinkedIn profile (its data export, its PDF, or pasted text; Borderless never goes to LinkedIn). Percentages, 13 traits with the lines behind each, what it may suggest, two readings side by side, and every one so far. Beside a posting it says which of the four the posting’s own words ask more of than the résumé shows, and quotes them. Fixed rules in your browser, free and the same each time; with a key, ✦ AI can look for the lines instead, and code checks each quote. An estimate from the words, not a test of the person. |
| **A next step when stuck** | Notices four patterns in your own activity (many roles read and none applied to, one role reopened on several days, one résumé edited again and again, an application started and left) and offers one step in the message bar, at most twice a day. **Help me choose** shows one role with its reasons and the steps left; **How you work**, in Career, shows your hours, how far roles get and where they stop. Fixed rules in your browser, no AI. Every number can be changed, and all of it turned off or deleted. |
| **Hiring systems** | In Intelligence: the system each employer takes applications through, how sure that is, and what is known about the vendor, with sources. A note says when you applied to another employer on the same one. |
| **Focus and goals** | Applications sent today, this week and this month, beside goals you can set. A job-search Pomodoro ("you've been looking for a job for 25 minutes, take a break") that also counts applications and time at a résumé. A break starts by itself and fills the screen for its five minutes (you can set another length): a minute of breathing, a stretch, then something else each minute, with reminders of your own and a gentle record of what you did. It cannot be skipped or closed before its time is up; breaks can be turned off in Focus. It waits while a dialog is open or you are typing, and in Chat until you pause for a minute. And a short encouraging line in the bottom bar. Quiet mode turns every prompt off. |
| **Stats** | Applications per week, links opened, time spent browsing, prep time, role types, and what happened next (no reply, not a fit, turned down with a reason such as your region, interview, offer, withdrawn), with a response score per company. Counted in your browser only. |
| **Report a bad listing** | A hybrid role, a dead link, a duplicate? The signed-in owner has **⚑ Report** on every job row: pick what is wrong, and the server files it as a public GitHub issue (tagged `from-app`, with what the scanner recorded) on the repository it is configured with (`GITHUB_REPO`). Signed in, hiding an employer asks why, and a reason other than not wanting to see it is filed the same way (`/api/issues`). **+ New issue** can be tidied first with **✦ Refine with AI** (Claude Haiku, your own key). Visitors see none of this. They can hide a role in ✦ Matches or a whole employer, in their own browser, or [open an issue](https://github.com/ba5eem/borderless/issues). |
| **Themes** | Seven looks in **◐ Theme**: Night Shift, Departures, Blueprint, Island Dusk, Terminal, Paper and Glacier. |
| **Other views** | Besides the matrix, Discover has a ranking of who's hiring, role types across companies, company cards, and **Look ahead**: pick a month and see which employers posted more than usual in it last year, so you can prepare in time. It rests on one year of data and says so. |
| **Worldwide status with evidence** | Each company is *Sourced*, *Unproven* or *Regional*, with the dated source and an explanation of how strong it is, not a percentage. Each role says separately where it can be done from: *Worldwide*, *Fits your location*, *Location restricted* or *Check requirements*. |
| **US citizens abroad** | For employers in the US-citizen research, the company panel says whether they accept US citizens and whether a US citizen may live outside the US, with *unconfirmed* where it isn't settled. The **US citizens abroad** filter keeps only those checked against their own sources to allow both. Unknown is shown as unanswered, never as no, and a single role can still say otherwise (some crypto employers exclude US persons for some roles). |
| **Remote only** | Roles that the employer says are hybrid or in an office are in no list and no count. Where postings say nothing and the employer's own page says what it expects, that page decides (`data/office_policies.json`, each with its source and date). |
| **Worldwide only** | Every list (Opportunities, Matches, company panels, New jobs, the phone layout) starts with **Worldwide only**: a role limited to a country or region, in its location line *or* its description, is hidden, and so is one that does not say where it can be done from. Buttons add them back one kind at a time (**+ US-only**, **+ your countries-only**, **+ Not stated**; one button for a US citizen), or **Anywhere** shows every remote role. The choice is saved in your browser and counts show what each button would add. In a company panel it is for that visit only, until you press *Use it in every list*. |
| **Filters that matter** | Search, worldwide status, role type, tech stack, company size, remote model, how long ago a role was posted (a day to a month), *Hiring now*, *US citizens abroad* and *Startups*. One click clears them all. Companies with nothing open are left out until you ask for them (**Show them too**). Companies with open roles but none for your Where choice are grey, and *Roles for me* leaves them out too. Sort by open roles, size, new in the last 30 days, or fit with your stack. |
| **Is it worth applying?** | Six estimates for every open role, and for an employer from its roles: application difficulty (1 to 100), time to apply, match with you, hiring competitiveness, how likely a person reads it, and the overall opportunity. The matrix shows the difficulty, or the one you sort by, and filters keep employers with a role that asks little: no degree, no cover letter, no test, few years. Each opens to its factors with the posting's words, its confidence and what is not known. You set what counts more. Fixed rules in your browser, not measured chances; what a posting does not say moves no score. |
| **Your own layer** | Preferences (citizenship, languages, level and how far below it you would go, role types, title words, skills; no key needed), watchlist, saved searches, private notes and your own layout: **▦ Layout** drags sections, closes them, adds them back, resizes charts and saves named views. **Applications** keeps the roles you saved, are preparing, applied to and need to follow up on. **Open posting ↗** only opens it; a role counts as applied when you press **Mark applied**, answer *Yes* when the app asks after you come back, or press **I sent it** in ⚡ Quick apply. **Timeline** draws each application from the day you applied to what came back. **📄 Résumés & letters** keeps your files and which one went with which role, and **✎ Work on it** puts a posting beside your résumé, with the skills it names that yours does not and a quick scan for what a résumé parser needs. All saved in your browser only, with a backup you can preview before restoring. Hover or tap anything to see what it means. |
| **Setup and a guided tour** | A first visit offers four optional steps (citizenship and languages, the kind of role and your skills, your level and how far you would go, an employer to watch); Skip goes straight to the results. The interactive spotlight tour on the real data is under **? Help**. |
| **Optional AI** | Bring your own key for Claude, OpenAI, Gemini or OpenRouter, or use a model on your own computer with Ollama, to check which new roles are truly worldwide, score a shortlist against your profile, and write with you. The cost is shown first, and the key goes from your browser to that service only. [What works with what](docs/AI-PROVIDERS.md) |

<table>
<tr>
<td width="50%"><img src="docs/screenshots/matrix.png" alt="The matrix filtered to Sourced companies that are hiring now, sorted by open roles"><br><sub><b>Filtered:</b> Sourced + Hiring now, sorted by open roles.</sub></td>
<td width="50%"><img src="docs/screenshots/company.png" alt="The company panel for Welo Global"><br><sub><b>Company panel:</b> evidence, tips for its hiring system, and each open role.</sub></td>
</tr>
</table>

## The tour

The page shows a lot at once, so it comes with a guided tour of up to 15 steps (a step is skipped when its part of the page isn't there, for example a company with no job board). It spotlights each part of the real page, explains it in plain words, and asks you to try a few things yourself: turn on *Hiring now*, open a company, watch it. Use the arrow keys to move and Esc to leave. Start it from **☰ More → ? Help**, the *Help* link in the footer, or [`/?tour`](https://borderless.cyclebyte.dev/?tour). The tour is for the desktop layout; on a phone (820 px wide or less) Help offers the quick setup and Preferences instead.

<table>
<tr>
<td><img src="docs/screenshots/tour-try-it.png" alt="The tour spotlighting the company list with a 'Try it: click any company name' task"></td>
</tr>
<tr>
<td><sub>Try-it steps leave the spotlit area clickable and move on when you do the thing.</sub></td>
</tr>
</table>

## Free, no AI required, no tracking, open source

- **Free.** No account, no paywall, no paid tier.
- **No AI required.** The hourly scanner is plain code: HTTP requests to public job-board APIs and careers pages, no models and no API keys. Everything in the matrix works without AI. AI is an opt-in layer that runs in *your* browser with *your* key.
- **No tracking.** No analytics, no ads, no visitor cookies, no third-party scripts, styles or fonts. A strict Content-Security-Policy (`scanner/src/server.ts`) allows the page to connect only to its own server and the five AI addresses you can choose from. Watchlist, applications, notes, preferences, saved searches and key live in your browser's IndexedDB. The one thing you can send is a listing report (above). See [/privacy](https://borderless.cyclebyte.dev/privacy).
- **Open source.** MIT licensed. Run your own copy with the steps below.

<details>
<summary><b>What the AI does, if you add a key</b></summary>

<br>

![The Matches view with roles scored against a profile (illustration with mocked results)](docs/matches-mocked.png)

<sub>The Matches view. Illustration with mocked results.</sub>

1. **Code filters first (free):** title, stack and location wording narrow thousands of open roles down to the ones worth checking.
2. A small model (**Claude Haiku** by default) reads each remaining posting and says where it can really be done from (worldwide, a region, or office-based), quoting the text.
3. A stronger one (**Claude Sonnet** by default) scores fit against the profile you wrote, with reasons.
4. Before a run, the bar shows the number of roles and the estimated cost, and asks first. A model whose price Borderless does not know is said to be just that. Only if you turn it on in ✦ AI settings do small runs (up to $0.25 and 300 roles) start by themselves when you open the app. Results are cached per posting, so you pay for a role once.
5. **MCP research (#95, #281):** **🔎 More job boards** is public and needs a Claude key. A visitor's run goes from their browser to Anthropic with their own key, using the two providers whose terms allow it (Himalayas, Jobicy); the server only answers `GET /api/research/public` and keeps nothing. To close it to visitors: `UPDATE feature_flags SET audience = 'owner' WHERE key = 'research.mcp'`. The code is in [`web/research/`](web/research). The rest is for the signed-in owner, checked by session, role and feature flag (`research.mcp`, `research.byomcp`) on every other `/api/research` route. Six presets: Himalayas and Jobicy (their terms allow it), plus HiringCafe, JobRadar, Workable Jobs and Dev Global Jobs, which stay owner-only. The owner can also add their own MCP servers (HTTPS, public addresses only, checked before any connection). The server hands out run tickets with read-only allowlisted tools and daily caps; the browser then asks Claude (Haiku by default; Sonnet or Opus if chosen) through Anthropic's MCP connector, with your own key. Anthropic calls the providers; the browser and the Borderless server never do. Results are sorted into search modes (Worldwide Remote on; US Remote and Unverified Remote off), with expired, unpaid, hybrid and onsite roles dropped and counted, credited to their source, and deleted when the provider's retention runs out. Before a run the owner sees a cost range and a daily spending limit stops automatic runs. Provider tokens stay encrypted in the owner's browser. Employers research finds that aren't listed yet wait in the owner's private review queue (name and website only) while their own site is checked; only those the owner approves join the public list, and from then on the hourly scan follows their own job boards. Nothing a provider returns is published.

</details>

## How it works

```
 companies.json ──► discover ──► job_boards.json
 (3,451 seeds)      (weekly)     (which board each company uses)
                ──► enrich   ──► company_links.json
                    (weekly)     (culture page, news feeds, HQ from Wikidata)
                                        │
                                        ▼
                    hourly scan, at :05 (no AI, no keys)
               Greenhouse · Lever · Ashby · Workday · …  + careers pages + news feeds
                                        │
                                        ▼
                     PostgreSQL: postings, events, snapshots
                     (opened / changed / closed / reopened)
                                        │
                                        ▼
               Node web server: read-only JSON API + MCP server + static app (web/)
                                        │
                                        ▼
         Browser: matrix, filters, watchlist, notes  (IndexedDB, local)
                   └─ optional: your AI key ──► the service you picked
```

- **Remote-only and followable.** Hybrid companies are left out, and so are companies with no job board or careers page to follow (`scanner/src/curate.ts`, plus a hand list in `data/company_exclusions.json`). A site that blocked the check is kept until a check gets through.
- **No guessing.** Unknown values show as unknown. Months before tracking began only count roles that were still open on the first scan, so they are faded.
- **Safe scans.** A failed read changes nothing. A board of three or more roles that suddenly drops to zero must stay empty for three reads, each at least 20 hours after the last, before its roles close; one of twenty or more that loses over half must still say so at least 20 hours later. A page that is not a list of jobs is a failed read. Running a scan twice on one day is harmless.
- **TypeScript, no framework.** The app in `web/` is ES modules and CSS; one short script (`scripts/build-web.ts`) takes the types out for the browser and joins the modules into a few files, so the first visit loads fast. Node runs the server's TypeScript as it is. The server has one runtime dependency (`pg`).

### How many companies

Three different numbers, easy to mix up:

| | Count | Where it comes from |
|---|---|---|
| **Seed list** | 3,451 | `companies.json`: 569 built from a CSV and Remote In Tech ([PROJECT.md §12](PROJECT.md#12-seed-dataset-companiesjson)), plus 2,824 from the US-citizen research (1,755 on 2026-12-17, 325 on 2026-12-31 and 744 on 2027-01-01; `data/us_citizen_research.csv`, merged by `scripts/import_research.py`), 5 the owner asked for and 53 startups (`data/startups.csv`, merged by `scripts/import_startups.py`). It only changes when the seed is rebuilt or the research is re-imported. |
| **Listed employers** | 2,792 on 2027-01-01 | The seeds left after `scanner/src/curate.ts` drops hybrid companies, ones the research rejected or found not remote, ones with no job board or careers page, and the hand list in `data/company_exclusions.json`, plus companies the owner added or approved. 165 of them are marked as startups and 469 are on the *US citizens abroad* list. |
| **How each is followed** | 1,333 job board · 1,328 careers page only · 131 no working source | From `data/job_boards.json` (checked 2026-12-17, corrected 2026-12-22, new employers added 2026-12-31 and 2027-01-01). The 131 are nearly all sites that blocked the check; they stay listed until a check gets through. |

The second and third rows are a dated snapshot, computed from the repository data with the catalog and curation code. They move with every weekly re-check and every company the owner adds, approves or removes. The live numbers are in the app (the company count next to the logo, with its growth) and in [`/health`](https://borderless.cyclebyte.dev/health) (active boards, open postings and the last scan's counts of boards and careers pages read). Recompute the snapshot with the snippet in [`docs/RELEASE.md`](docs/RELEASE.md).

## Use it from Claude or Cursor

Borderless is an [MCP](https://modelcontextprotocol.io) server with read-only tools: search open roles, list companies, look one up, see its hiring history. There is no account and no key.

**Claude Code**

```bash
claude mcp add --transport http borderless https://borderless.cyclebyte.dev/mcp
```

**Claude (web and desktop):** Settings → Connectors → Add custom connector, and paste `https://borderless.cyclebyte.dev/mcp`.

**Cursor**, in `~/.cursor/mcp.json`:

```json
{ "mcpServers": { "borderless": { "url": "https://borderless.cyclebyte.dev/mcp" } } }
```

Then ask, for example, *“Which companies that hire worldwide opened support roles this week?”* Tools, limits and other apps are in [`docs/MCP.md`](docs/MCP.md).

## Run it yourself

You need Node 22.18+ and PostgreSQL.

```bash
git clone https://github.com/ba5eem/borderless.git
```

```bash
cd borderless/scanner && npm install
```

```bash
npm run build:web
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

`daily` creates the tables, loads the companies and their boards, and runs the first scan (a few minutes). Then open http://127.0.0.1:3000. When you work on `web/`, keep `npm run dev:web` running: it builds again on every change.

**With Docker Compose** (Postgres, web server and the scheduler: a scan every hour, the weekly re-check and a nightly backup):

```bash
cd deploy/docker && cp .env.example .env
```

```bash
docker compose -p borderless up -d --build
```

```bash
docker compose -p borderless exec --user node cron sh -c 'cd /app/scanner && node src/cli.js daily'
```

The last command runs the first scan now instead of waiting for the next hour. A single-server setup with systemd and Caddy, backups and a restore drill are in [`deploy/README.md`](deploy/README.md); what to check before a release is in [`docs/RELEASE.md`](docs/RELEASE.md).

**Tests:**

```bash
cd scanner && npm test
```

Set `DATABASE_URL` to a Postgres where the user can create databases to also run the server and scan tests. Each run creates a throwaway database and drops it.

## Repository map

| Path | What it is |
|---|---|
| [`web/`](web) | The app: `boot.ts` (the first file: asks for the hiring data, then loads the layout for the screen), `desktop.ts` with `desktop-nav.ts` + `header.ts` + `charts.ts` + `matrix.ts` + `company-panel.ts` + `moves.ts` (the desktop), `mobile.ts` + `mobile-matches.ts` + `mobile-parts.ts` + `mobile.css` (the phone layout and PWA, ≤ 820 px), what both layouts share: `shell.ts` (what a part may ask of the layout), `services.ts` + `parts.ts` (the parts, made once), `popups.ts` + `talk.ts` (what opens over the page), `data.ts` (the hiring data), `mine.ts` (what you keep), `companies.ts` (the filters and the list they show), `company-view.ts` (what a company's page says), `chart-data.ts` and `constants.ts`, `layout-switch.ts` (from one layout to the other, or onto a new version, without losing your place), `chat/` (Chat), `nav.ts` (the six areas), `keepfocus.ts` (the keyboard stays where it was when a part is drawn again), `modes.ts` (the tour, Chat, explaining a chart and picking parts for an issue never run into each other), `views.ts` (other views), `setup-start.ts` + `setup.ts` + `prefs.ts` (first-visit setup, Help and Preferences), `searches.ts` (saved searches), `asks.ts` + `effort.ts` + `effort-ui.ts` (what a posting asks, and whether it is worth applying), `opportunities.ts` + `matches.ts` + `explain.ts`, `seeker.ts` (citizenship, languages, level), `places.ts` (which country a place is in, one reading for every part), `keeper.ts` (your data written safely: never over what was not read, and tried again), `season.ts` + `prepare.ts` + `project.ts` (Look ahead, what to prepare, a project to show), `fold.ts` (a section as one line), `ats-tips.ts` (tips for each hiring system), `voice.ts` + `babymode.ts` + `handsfree.ts` (Baby mode), `documents.ts` + `workspace.ts` + `timeline.ts` (résumés, the job workspace, the timeline), `career.ts` + `career-stats.ts` + `career-ui.ts` + `career-aside.ts` (the career profile and its next steps), `disc.ts` + `disc-store.ts` + `disc-ui.ts` + `linkedin.ts` (the DISC reading and the LinkedIn text), `watchlist.ts`, `app-lists.ts` + `apps-area.ts` + `applications.ts` + `add-company.ts` (an employer Borderless does not have), `pulse.ts` (the last hiring data, kept for when you come back), `compare-pick.ts` + `compare.ts` + `trends.ts` + `skills.ts` (Intelligence), `evidence.ts`, `report-button.ts` + `report.ts` (⚑ Report), `sign-in.ts` + `admin.ts` (the owner's tools), `ondemand.ts` + `later.ts` (popups and views whose code loads when they are opened), `backup.ts` + `backup-io.ts` + `data-ui.ts` (Your data), `tour.ts` (guided tour), `layout.ts` (your layout), `tips.ts` (tooltips), `globe.ts`, `categories.ts` and `facts.ts` (role types and posting facts, shared with the server), `tracker.ts` + `stats.ts` (applications and stats), `focus.ts` + `breaks.ts` + `breaks-ui.ts` + `motivation.ts` (the timer, what to do in a break, and the habits), `flags.ts`, `newjobs.ts`, `jobui.ts`, `customize.ts` + `resume-file.ts` + `ats-worker.ts` + `vendor/ats/` (Customize résumé and its ATS scanner), `issue-menu.ts` + `issue.ts` + `picker.ts` + `redraw.ts` + `capture.ts` (issues with pictures) + `private.ts` (what such a public issue never shows of you), `research/` (🔎 More job boards), `ai-ui.ts` + `ai-settings.ts` + `claude.ts` + `llm/` (the optional AI and its providers), `copilot.ts` + `copilot-tools.ts` (✦ Ask), `interview.ts`, `semantic/` (≈ Closest to you first and its model), `query.ts` (searches shared with the MCP server), `avoid.ts` (employers you hid), `pdf-text.ts` + `vendor/pdfjs/`, `wiring.html` + `wiring-data.ts` (the map), `owner/` (the review queue, served only to a signed-in owner), `loops.html` (how the loops work), `features.html` (the feature tour and Hire me, screenshots in `shots/`), `about.html`, `security.html`, `privacy.html`, `terms.html`, `version.js` (the version in the bottom bar), `vault.ts` (keys encrypted in the browser), `growth.ts` (company count) |
| [`ios/`](ios/README.md) | SwiftUI app for iPhone and iPad: open `ios/BorderlessPulse.xcodeproj` in Xcode |
| [`scanner/`](scanner/README.md) | Board discovery, the hourly scan, the web server and its API, owner sign-in, admin and the review queue |
| [`companies.json`](companies.json) | The seed list of 3,451 companies with their evidence, US-citizen research and data-quality flags. Not all are listed: see [How many companies](#how-many-companies) |
| [`data/`](data) | Source CSV, discovered job boards, company links (culture, feeds, HQ), hand-checked overrides and exclusions |
| [`deploy/`](deploy/README.md) | Docker Compose, or systemd + Caddy on one server; backups and the restore drill |
| [`docs/RELEASE.md`](docs/RELEASE.md) | The release checklist that keeps this README, the tour and the About, Privacy and Terms pages true |
| [`docs/BOARD-LOOP.md`](docs/BOARD-LOOP.md) | The maintenance loop for failing job boards: how it works, its limits and its off switch |
| [`docs/VERIFY-LOOP.md`](docs/VERIFY-LOOP.md) | The loop that checks where companies really hire (built, switched off) |
| [`docs/EVALS.md`](docs/EVALS.md) | Known answers for the AI prompts, and how to run them |
| [`docs/MCP.md`](docs/MCP.md) · [`mcp/`](mcp/README.md) | The MCP server, and a wrapper for apps that start a command |
| [`docs/AI-PROVIDERS.md`](docs/AI-PROVIDERS.md) · [`COPILOT`](docs/COPILOT.md) · [`CHAT`](docs/CHAT.md) · [`BABY-MODE`](docs/BABY-MODE.md) · [`INTERVIEW-PREP`](docs/INTERVIEW-PREP.md) · [`SEMANTIC-SEARCH`](docs/SEMANTIC-SEARCH.md) · [`AI-SEARCH`](docs/AI-SEARCH.md) | How the AI parts and the on-device search work |
| [`PROJECT.md`](PROJECT.md) | Requirements, architecture and milestones |

## API

Everything is public and read-only. The main endpoints:

| Endpoint | Returns |
|---|---|
| `GET /api/pulse` | Every company with open roles, roles per role type, 12 months of roles posted by department, 14 days of new/closed, culture link, HQ and latest news date |
| `GET /api/companies/:id` | One company's boards, open and recently closed roles, roles read off its careers page, recent news, and 30 days of activity |
| `GET /api/postings` | Postings, filterable by company, date and state, paged |
| `GET /api/open` | Every open posting in a compact form, with what it asks of you |
| `GET /api/meaning` | What each open posting is about, as numbers in a binary file, for the search in the browser |
| `GET /api/demand` | Which skills open roles name most, by kind of role |
| `POST /mcp` | The same data as MCP tools ([`docs/MCP.md`](docs/MCP.md)) |
| `GET /health` | Scan health: the last full scan, open postings and active boards, with HTTP 503 when the last scan failed or finished more than `HEALTH_STALE_HOURS` (default 3) hours ago, or when no backup ended well for 26 hours or no weekly re-check for 8 days |

Full reference in [`scanner/README.md`](scanner/README.md).

## Contributing

Bug reports, wrong job boards, companies that should or shouldn't be on the list, and fixes are all welcome. Please [open an issue](https://github.com/ba5eem/borderless/issues) or a pull request. Job-board corrections go in [`data/job_board_overrides.json`](data/job_board_overrides.json).

## License

[MIT](LICENSE). The fonts in `web/fonts/` are under the SIL Open Font License, pdf.js in `web/vendor/pdfjs/` under Apache-2.0, and the word model in `web/semantic/model/` under its own [MIT license](web/semantic/model/LICENSE).

---

<div align="center">
Built by <a href="https://cyclebyte.dev"><b>Cyclebyte</b></a>
</div>
