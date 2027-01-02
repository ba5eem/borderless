# Borderless scanner

Node 22.18+ tools that read companies' public job boards and careers pages every hour and record what changed. They use no Claude and no API key. See PROJECT.md §15 for the architecture and §16 for the milestones.

```bash
cd scanner
npm install
npm test
```

## Job board discovery (milestone 1)

```bash
node src/cli.js discover                       # every seed company (2,386), about 10 minutes
node src/cli.js discover --only zapier,gitlab  # just these; other entries are kept
```

Reads `companies.json` and `data/job_board_overrides.json`, and writes `data/job_boards.json`.

For each company it tries, in order, until it finds a board with openings:

1. the jobs URLs in `companies.json`
2. the careers page, plus up to four job-looking links on it. A front page, or a careers address that redirects to the front page, is not kept as the careers page (`src/pageroles.ts`).
3. guessed board names on Greenhouse, Lever and Ashby. A guess is accepted only if the board names the company **and** mentions the company's own domain. Guesses that only match the name are listed under `unverified_guesses` for review.

A page can link to other employers' boards: a directory, a portfolio, a wall of customer logos. A board that isn't named like the company is kept only when the page has at most two of them; otherwise they are listed under `unverified_guesses` (`src/ownboards.ts`). `sync` applies the same rule and the corrections below, so a server's own `job_boards.json` is cleaned too.

When a check can't read a site, the board or page that worked before is kept (`kept_from` holds its date). A board that answers "not found" is dropped the second time in a row.

Hand-checked corrections go in `data/job_board_overrides.json`:

- `add`: boards confirmed by hand
- `remove`: links that belong to someone else
- `reject`: guesses that turned out to be another company

Re-run `discover --only <ids>` for those companies to apply them.

Supported boards: Greenhouse, Lever, Ashby, Workable, Recruitee, SmartRecruiters, Breezy HR, Teamtailor (including custom domains), Workday, Rippling, BambooHR, Pinpoint, Gem and Homerun. Each adapter in `src/ats/index.ts` turns its feed into one posting shape:

- `externalId`
- `title`
- `url`
- `location`
- `departments`
- `workplace`
- `description`
- `postedAt`
- `raw`

## Which companies are followed

`src/curate.ts` leaves a company out (hidden, not scanned, history kept) when:

- its remote model is **hybrid**: Borderless is remote-only;
- it has **no job board and no careers page** (a front page doesn't count). A site that blocked the check (403, 429, 5xx, timeouts) is kept until a check gets through;
- it is listed in **`data/company_exclusions.json`**, with the reason.

Companies the owner added in the admin are never left out by rule. The admin lists everything left out, grouped by reason.

## Culture, news feeds and headquarters

```bash
node src/cli.js enrich                 # all companies, about 20 minutes; no database needed
node src/cli.js enrich --only gitlab
```

Writes `data/company_links.json` (or `COMPANY_LINKS_FILE`): per company, its culture / values / about page, up to three RSS or Atom feeds from its own site, and its headquarters from Wikidata (matched by website). `weekly` runs it after `discover`. Every scan reads the feeds into `company_news`.

## Hourly scan (milestone 2)

Needs Postgres. Set `DATABASE_URL`, for example `postgres://borderless:pw@localhost/borderless`. Despite its name, `daily` is what both deployments run every hour, at :05 (`deploy/docker/crontab`, `deploy/systemd/borderless-daily.timer`); every run reads every board, careers page and news feed. `weekly` (Sundays 01:15 Manila time) finds boards, culture pages and feeds again. `SCAN_TZ` sets which calendar day a scan counts as; the default is UTC. `HEALTH_STALE_HOURS` (default 3) is how old the last full scan may be before `/health` reports it late.

```bash
node src/cli.js daily    # migrate + load companies.json and data/job_boards.json + scan: the hourly job
node src/cli.js weekly   # discover again, then load the new board list
node src/cli.js status   # last runs, open postings, boards that need attention
node src/cli.js scan --only zapier,gitlab
```

What a scan records (tables are in `db/migrations/001_init.sql`):

- **`postings`**: one row per job per board, with `first_seen`, `last_seen` and `closed_on`, and what fixed rules read from its text: `facts` (`web/facts.ts`) and `skills` (`web/skillwords.ts`).
  - The scanner writes these, never a visit (#361). After a change to the rules, `migrate` and `daily` read the stored texts again; until then the server reads an old row's text in memory.
  - Postings belong to a board, not a company, because two companies can share one board.
- **`posting_events`**: `opened`, `changed` (with old and new title, location or workplace), `closed` and `reopened`, one row per posting per day. These rows are never edited; trends come from them.
- **`careers_pages`** and **`page_snapshots`**: text of the careers pages of companies with no board, saved only when it changes.
  - On every scan the roles on the page are also read without AI (`src/pageroles.ts`: schema.org JobPosting data, headings followed by an Apply link, or job links), or the page's own "no openings" wording is noted. A careers address that now redirects to the front page is marked `gone`.
- **`company_news`**: recent items (180 days) from each company's feeds.
  - Pages are compared with numbers and long tokens masked, so counters, prices and security tokens don't count as changes.
- **`labels`**: worldwide checks saved by the owner's browser (made with Claude) and the owner's own corrections (milestone 6).

Safeguards:

- **A failed read changes nothing.** The board is marked `error` and retried on the next scan. A reply that is not a list of jobs (a maintenance page, an error sent as 200) is a failed read, not an empty board.
- **A board that drops to zero jobs** after having three or more is marked `suspect_empty`. Its postings close only after three empty reads in a row, each at least 20 hours after the one counted before; the hourly reads between them do not count.
- **A board that loses more than half of 20 or more open roles in one read** is marked `suspect_drop`. Nothing of that read is saved and nothing closes until a read at least 20 hours later still shows the drop.
- **A cut-short list closes nothing it merely left out.** Workday and SmartRecruiters stop at 2,000 jobs; a Teamtailor feed of exactly 100 is taken as cut there, and so is a feed longer than the 3 MB that are read. A role not seen in such a list for 30 days is closed. Openings recorded from such a read carry `{"truncated_read": true}` so trends can leave them out.
- **Running twice on one day is harmless.** Unchanged postings produce no events.

What is deleted (`src/retention.ts`, #365): once a day, after a full scan in which at most a fifth of the boards failed, in small steps.

| Setting | Default | What goes |
|---|---|---|
| `KEEP_RAW_DAYS` | 30 | Of older `board_reads`, all but one a day for each board (a good read before a failed one). Of older `page_snapshots`, all but one a day for each company. |
| `KEEP_PAGE_TEXT_DAYS` | 180 | Older `page_snapshots`, except a page's current text. |

`0` keeps everything; the least is 7. Nothing any page, count or history reads is deleted: `postings` (closed ones too), `posting_events`, `scan_runs`, `labels` and the daily `board_reads` stay for good.

`npm test` also runs the database tests when `DATABASE_URL` points at a Postgres where the user can create databases; each run creates a throwaway database and drops it.

## Web server and public API (milestones 3 to 5)

```bash
npm run build:web                                        # after each change in ../web (or: node ../scripts/build-web.ts --watch)
DATABASE_URL=postgres://… PORT=3000 node src/server.js   # serves ../dist/web and the API on 127.0.0.1
```

Everything is public and read-only. Nothing about a visitor is read or stored; the Pulse app keeps
your watchlist, applied marks, notes, profile, Claude key and Claude results in your browser's IndexedDB.

| Endpoint | What it returns |
|---|---|
| `GET /api/pulse` | Every company with its facts from `companies.json`, how it is tracked (`board`, `page` or `none`), open roles, open roles by where they can be done from (`reach`), new and closed roles in 30 days, roles posted per month by department for 12 months, and new/closed per day for 14 days. One payload for the whole matrix; cached until the next scan finishes or the owner changes the list, with an ETag. |
| `GET /api/companies/:id` | One company: its boards, careers page, open roles (with `new`/`reopened` state), roles closed in the last 30 days, and new/closed per day for 30 days. Kept in memory for a minute (`src/answers.ts`), as is its history. |
| `GET /api/postings?company=&since=YYYY-MM-DD&state=open\|closed\|all&limit=&before=` | Remote postings without descriptions, newest first, paged with `before=<id>` (the `next` field). `since` keeps postings opened, changed or reopened on or after that day. |
| `GET /api/postings/:id` | One posting with its description and its event history. `tracked_until` is the day it was last seen when its board is not read any more (the employer moved): then it is neither open nor closed, but not known. |
| `GET /api/postings/new?since=<mark>&upto=<mark>&limit=` | Roles that opened or reopened after event mark `since` and are still open, oldest first, a batch at a time: keep `through` as the next mark, and pass `latest` as `upto` to page a stable snapshot. Initial inventory, cut-short reads and office or hybrid roles are left out. Without `since`, only `latest`; `after=<posting id>` converts the older mark. |
| `GET /api/postings/untracked` | Every role whose board is not read any more, as `[id, day last seen]`. The same for everyone, so that the browser can look up saved roles itself: it never says which they are. Roles last seen more than 365 days ago are left out; a posting opened on its own still says it. Kept in memory for a minute. |
| `GET /api/postings?ids=1,2,…` | Up to 100 postings by id with their descriptions, for the browser to send to Claude. |
| `GET /api/meaning` | What each posting of `/api/open` with a text is about, as numbers in a binary file (`web/search/meaning.ts`). The same for everyone, cached until the next scan, with an ETag. |
| `GET /api/open` | Every open remote posting (none in an office, on-site or hybrid) as compact rows (`fields` + `rows`: id, board, title, location, workplace, first seen, content hash) and which companies share each board. Cached until the next scan, with an ETag. |
| `GET /api/demand` | What employers ask for now: for each kind of role, how many open remote roles had a text that could be read and how many of them name each skill (`web/demand.ts`). One answer for everyone, counted once after each scan, with an ETag. |
| `GET /api/news` | The latest article titles and links from the employers' own feeds, newest first: at most two of each employer, 60 in all. |
| `GET /api/careers-pages` | Careers pages of companies without a readable board, with the hash, size and change day of their current text. |
| `GET /api/careers-pages/:id` | The current text of one company's careers page. |
| `GET /api/research/public` | Whether visitors may use Research, and with which job boards. |
| `GET /api/issue-pictures/<id>` | A picture the owner attached to an issue (#287). Public, because the issue is; the id is 32 random hex characters. The latest 1,000 are kept. |
| `GET /api/labels` | Worldwide labels saved on the server for open postings (`fields` + `rows`: id, hash, source `claude` or `owner`, prompt version, model, result). Only labels made from a posting's current text; the owner's correction wins. Cached with an ETag. |
| `GET /health` | Scan health; HTTP 503 when the last full scan failed or is late. Scans the owner starts for one company do not count. Also when no backup ended well for 26 hours or no weekly re-check for 8 days (table `job_runs`, written by `deploy/backup.sh` and `cli.js weekly`); a server is judged from the day its tables were made. |

One address may read 600 companies, roles, careers pages and pictures a minute, and ask 120 times for a company's history or
`/health`; past that the answer is HTTP 429 (#340). Requests whose visitor has no public address of their own (the proxy
passes none on) share twenty times that, and those made on the server itself are not counted (#582). `/api/pulse`, `/api/open`, `/api/meaning`, `/api/demand` and `/api/labels` come from memory and are not counted.
A cookie that is not a known session is looked up at most 60 times a minute for one address (#532): past that the owner's routes answer 429 without asking the database,
and the public ones answer as to any visitor.
When the database has no free connection within 5 seconds, a query takes over 20, or 100 requests are waiting already, the answer is HTTP
503 (#341). Scans, migrations and the owner's own scans have connections of their own, without these limits.

`build-web.ts` joins the app's modules into a few files in `js/`, with a hash of the contents in each name, so browsers keep them for
good: one that starts the page (`web/boot.ts`), one with what both layouts need, one for the desktop and one for the phone, and one for each part that loads when it is opened (#530). The single modules stay beside them for the plain pages and the workers. With `NODE_ENV=production` the server reads the build once, when it
starts; without it, a changed file is served at once.

Whether the kept answers are still good is asked of the database every 2 seconds at most, for everyone together (`WATCH_MS` in `src/api.ts`). Someone signed in always gets the newest, so the owner sees a change at once; the cookie is looked up first, and a made-up one gets the kept answers (#531).

How the numbers are counted, so nothing is guessed:

- **Posted month.** The board's own posted date when it gives one. Workday only says "Posted 12 Days Ago", which is counted back from the day the posting was first seen (shown with `~`). Postings that appeared after a board's first scan are dated by the day they were first seen. Anything else is undated and left out of the months.
- **Before tracking began,** only roles still open on the first scan are known, so those months are undercounts. The app fades them.
- **New roles** are openings recorded after a board's first scan, excluding openings from a list that was cut short.
- **Unknown is not zero.** Companies with only a careers page have `months: null`, and `open: null` unless the roles on the page could be read (then `open` is that count and `page.roles` says so).
- **Departments** (Engineering, Product & design, Data, Support, Sales & marketing, Other) come from the job title, then the board's department name (`src/depts.ts`). Rough, for colouring charts only.

Headers: a Content-Security-Policy lets the page load only its own files and connect only to this
server and the AI services a visitor can choose (`CONNECT` in `web/llm/providers.ts`); no third-party scripts, styles or fonts (the two fonts are in
`web/fonts/`, SIL Open Font License).

### The vendored Claude SDK

`web/vendor/anthropic-sdk.js` is the official `@anthropic-ai/sdk` (version pinned in `package.json`)
bundled for the browser, so the page loads nothing from other hosts. Rebuild after changing the
version with `npm run vendor:sdk`.

### The vendored pdf.js

`web/vendor/pdfjs/` is Mozilla's pdf.js, which reads a résumé's PDF in the browser: the published files of
`pdfjs-dist`, unchanged, at the version written in `vendor-pdfjs.ts`. `npm run vendor:pdfjs` fetches them again
and refuses a package that is not the expected one; with `-- --check` it only compares.

## Owner sign-in and admin (milestone 6)

Only the owner signs in; everything above stays public. Research (`web/research/`) is public too since #281: a visitor's run never touches this server, which only answers `GET /api/research/public` with the providers whose terms allow it. Close it to visitors with `UPDATE feature_flags SET audience = 'owner' WHERE key = 'research.mcp'`. Settings, in the server's env file:

| Variable | What it is |
|---|---|
| `ADMIN_EMAIL` | The owner's address: only this one can sign in. The first sign-in also stores it in the table `users`, which sessions belong to. Without it, sign-in is off. |
| `MAIL_FROM` | Sender, on a domain verified in Resend, e.g. `Borderless <login@cyclebyte.dev>` |
| `RESEND_API_KEY` | A Resend key with sending access only |
| `TRUST_PROXY=1` | When the reverse proxy runs on another machine or container, so the sign-in limits count each visitor and not the proxy. `deploy/docker/` sets it. Leave it out when visitors can reach the server directly. With a CDN before the proxy it is `2`: [deploy/README.md](../deploy/README.md) |
| `COOKIE_SECURE=0` | Only to try sign-in over plain http on a host other than localhost |
| `GITHUB_TOKEN` | Optional. A fine-grained GitHub token with **Issues: read and write** on this repository only. With it, **⚑ Report** on a job row files the issue from the server while the owner is signed in (`src/reports.ts`). Without a token the owner gets a draft to read first and send from their own GitHub account. Visitors do not see the button. |
| `SITE_URL` | This site's address, for the pictures in an issue. Without it an issue with pictures is refused. |
| `GITHUB_REPO` | Where those issues go, `owner/name`, for both the server and the drafts (the app reads it from `/health`). Default `ba5eem/borderless`. |

Sign-in (`src/auth.ts`):

- A 12-digit code, emailed through Resend, single use, valid 10 minutes. Spaces and hyphens are accepted when it is typed. Wrong tries never cancel it: with 10^12 codes and the limit below, guessing is pointless, and nobody who knows the owner's address can lock the owner out (#449). Asking again sends the code that still works (at most once a minute, twice per code), or a new one when it has less than 5 minutes left; the old one works until its own end. After three unused codes in a day a code works for two hours, which keeps the emails a stranger can cause at about 30 a day. An email that could not be sent does not count. Codes are stored as salted hashes.
- Every address gets the same reply, sent before the email goes out, so the reply does not tell which address is the owner's and the slow email call does not show in its timing.
- A correct code starts a 30-day session: cookie `__Host-borderless`, `HttpOnly`, `Secure`, `SameSite=Strict`. Only a hash of the token is stored, with a short browser name ("Chrome on macOS") so sessions can be told apart.
- Writes must be JSON from this site's own pages: requests with another `Origin`, or none, are refused. The auth endpoints allow 10 requests per 15 minutes per address, and work on three at a time.

| Endpoint | |
|---|---|
| `GET /api/auth/me` | `{ signedIn, session, sessions }`, or `{ signedIn: false, available }` |
| `POST /api/auth/request` `{ email }` | Emails a code if the address is the owner's. Same reply either way. |
| `POST /api/auth/verify` `{ email, code }` | Sets the session cookie |
| `POST /api/auth/signout`, `POST /api/auth/signout-everywhere` | Ends this session, or all of yours |

Admin (`src/admin.ts`), owner only:

| Endpoint | |
|---|---|
| `GET /api/admin/overview` | Running and recent scans, how far each re-check of a board is and what came of it (the board found, the roles read, why not, or that another scan was running), boards needing attention, the owner's changes, label counts, recent actions |
| `POST /api/admin/rescan` `{ company? }` | Scans everything or one company in the background. 409 while any scan runs. |
| `POST /api/admin/companies` `{ name, website, careers_url?, jobs_url?, status?, evidence_url?, note? }` | Adds a company, finds its job board, loads it and scans it |
| `POST /api/admin/companies/:id/recheck` | Finds the company's job board again |
| `POST /api/admin/companies/:id/remove` `{ reason? }`, `…/restore` | Hides a company and stops scanning it; its history is kept |
| `POST /api/admin/companies/:id/worldwide` `{ status, confidence, evidence_url?, quote?, note? }`, `…/worldwide-clear` | The owner's own check of the worldwide status. `high` needs an evidence URL (PROJECT.md §11). |
| `POST /api/admin/postings/:id/label` `{ scope, regions, timezone?, evidence?, note? }`, `…/label-clear` | The owner's correction of one posting's worldwide label |
| `POST /api/admin/labels` `{ labels: [{ id, hash, promptVersion, model, result }] }` | Saves worldwide checks the owner's browser made with Claude. A check made from text that has since changed is skipped. Up to 1,000 at a time. |

How changes last:

- A posting that names no workplace is taken as remote, unless its board is in `data/office_policies.json`: employers whose own pages say their roles are tied to an office, each with the quote, the address and the day it was checked.
- `companies.json` and `data/job_boards.json` are reloaded on every scan, so the owner's changes are kept in `company_edits` and applied on top of them (`src/catalog.ts`) by both the hourly job and the admin.
- A removed company keeps its rows and history, marked `removed_at`, and drops out of the public API. Its board stops being scanned unless another company shares it.
- The weekly re-check also re-checks companies the owner added. For a board, the newer of the weekly check and the owner's check wins, unless the weekly one could not read the site or the board: then what the owner's check found stays.
- Only one scan runs at a time (a Postgres advisory lock). The scheduled scan waits for one the owner started; the owner's waits for nothing and is refused while another runs.
- Every change is written to `admin_log`.

The browser (`web/admin.ts`) shows **Sign in** at the right of the bar under the header (or open `/#owner`). Signed in, the company panel gets an **Owner** section (rescan, re-check job board, remove, check worldwide status), each role gets a **Label** button, and the browser sends its new Claude worldwide checks to the server after each run. Every visitor's browser uses the labels saved on the server instead of paying for them again.


## Tests and CI

```bash
DATABASE_URL=postgres://user:pw@localhost/postgres npm test           # unit and PostgreSQL tests
DATABASE_URL=postgres://user:pw@localhost/postgres npm run test:browser  # browser journeys
DATABASE_URL=postgres://user:pw@localhost/postgres npm run test:browser -- chat data  # those of browser/journeys/chat.ts and data.ts
```

Both need a Postgres user that may create databases: every run makes its own throwaway databases and drops them. Without `DATABASE_URL` the database tests and journeys are skipped, which CI treats as a failure.

**Browser journeys** (`browser/journeys/`, one file for each part of the app) drive the app in Chromium through Playwright, against this server started in-process on a synthetic fixture (`browser/fixture.ts`): eleven made-up employers on made-up boards, read on two nights, so a browser that last looked after the first night has a 292-role New jobs backlog. They cover first launch and setup, changing location, paging the backlog, Watch, Apply vs Mark applied, reporting (as a visitor, and as the owner with GitHub stubbed), backup and restore, Reset everything across two tabs, a failing API, the 390, 820 and 1100 px layouts, keyboard use and themes. Nothing leaves the machine: any request a page makes to anywhere but this server is refused and fails the journey, the owner's sign-in code comes from a stub mailer, and the browser's clock is fixed at the fixture's morning.

`browser/run.ts` builds the web app once and runs three files at a time; `JOURNEY_JOBS` is another number. Each file has its own database, server and browser, so they do not see each other. What they share is in `browser/journey.ts`. A journey waits for what it expects (`until`, `waitFor`), never for a time; where it shows that nothing happens, `lull` waits a moment and says why.

Playwright comes with `npm install`, at the version in `package.json` (a development package: servers install without it). Its Chromium is fetched once, and again after a new version:

```bash
npx playwright install chromium
```

A failed journey leaves a screenshot of each of its pages in `JOURNEY_ARTIFACTS`, if set. To look at the fixture yourself, seed an empty database with `npm run seed:fixture`, run `npm run build:web` and start the server on it.

**CI** (`.github/workflows/test.yml`, every pull request and every push to `main`): `npm ci --ignore-scripts`, the type check, the linter (`npm run lint`, rules in `.oxlintrc.json`), a build of the web app and the suite on Node 22 and 24 with PostgreSQL 17, a clean migrate of an empty database (twice: the second run changes nothing), an upgrade from the previous commit's schema (`.github/scripts/upgrade-check.sh`: migrated and seeded by the old code, migrated forward by the new, then read through the API), and the browser journeys. Each job publishes its run, failure and skip counts to the job summary and fails if any test was skipped (`.github/scripts/test-summary.ts`).

**Packages.** Every version is pinned. `.github/workflows/audit.yml` asks npm once a week, and on every pull request that changes the packages, whether one of them or the copied pdf.js has a known security problem (high or critical); a failure there does not hold back a deploy. Dependabot (`.github/dependabot.yml`) proposes newer versions of the packages and of the GitHub Actions each week.
