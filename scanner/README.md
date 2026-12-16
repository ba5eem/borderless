# Borderless scanner

Node 20+ tools that read companies' public job boards every night and record what changed. They use no Claude and no API key. See PROJECT.md §15 for the architecture and §16 for the milestones.

```bash
cd scanner
npm install
npm test
```

## Job board discovery (milestone 1)

```bash
node src/cli.js discover                       # all 569 companies, about 2 minutes
node src/cli.js discover --only zapier,gitlab  # just these; other entries are kept
```

Reads `companies.json` and `data/job_board_overrides.json`, and writes `data/job_boards.json`.

For each company it tries, in order, until it finds a board with openings:

1. the jobs URLs in `companies.json`
2. the careers page, or the homepage if that link is dead, plus up to four job-looking links on it
3. guessed board names on Greenhouse, Lever and Ashby. A guess is accepted only if the board names the company **and** mentions the company's own domain. Guesses that only match the name are listed under `unverified_guesses` for review.

Hand-checked corrections go in `data/job_board_overrides.json`:

- `add`: boards confirmed by hand
- `remove`: links that belong to someone else
- `reject`: guesses that turned out to be another company

Re-run `discover --only <ids>` for those companies to apply them.

Supported boards: Greenhouse, Lever, Ashby, Workable, Recruitee, SmartRecruiters, Breezy HR, Teamtailor (including custom domains), Workday, Rippling, BambooHR, Pinpoint, Gem and Homerun. Each adapter in `src/ats/index.js` turns its feed into one posting shape:

- `externalId`
- `title`
- `url`
- `location`
- `departments`
- `workplace`
- `description`
- `postedAt`
- `raw`

## Nightly scan (milestone 2)

Needs Postgres. Set `DATABASE_URL`, for example `postgres://borderless:pw@localhost/borderless`. `SCAN_TZ` sets which calendar day a scan counts as; the default is UTC.

```bash
node src/cli.js daily    # migrate + load companies.json and data/job_boards.json + scan: the nightly job
node src/cli.js weekly   # discover again, then load the new board list
node src/cli.js status   # last runs, open postings, boards that need attention
node src/cli.js scan --only zapier,gitlab
```

What a scan records (tables are in `db/migrations/001_init.sql`):

- **`postings`**: one row per job per board, with `first_seen`, `last_seen` and `closed_on`.
  - Postings belong to a board, not a company, because two companies can share one board.
- **`posting_events`**: `opened`, `changed` (with old and new title, location or workplace), `closed` and `reopened`, one row per posting per day. These rows are never edited; trends come from them.
- **`careers_pages`** and **`page_snapshots`**: text of the careers pages of companies with no board, saved only when it changes.
  - Pages are compared with numbers and long tokens masked, so counters, prices and security tokens don't count as changes.
- **`labels`**: empty until milestone 6, when the owner's browser saves worldwide checks.

Safeguards:

- **A failed read changes nothing.** The board is marked `error` and retried the next night.
- **A board that drops to zero jobs** after having three or more is marked `suspect_empty`. Its postings close only after it stays empty three nights in a row.
- **A cut-short list never closes anything.** Workday and SmartRecruiters stop at 2,000 jobs. Openings recorded from such a read carry `{"truncated_read": true}` so trends can leave them out.
- **Running twice on one day is harmless.** Unchanged postings produce no events.

`npm test` also runs the database tests when `DATABASE_URL` points at a Postgres where the user can create databases; each run creates a throwaway database and drops it.

## Web server and public API (milestones 3 to 5)

```bash
DATABASE_URL=postgres://… PORT=3000 node src/server.js   # serves ../web and the API on 127.0.0.1
```

Everything is public and read-only. Nothing about a visitor is read or stored; the Pulse app keeps
your watchlist, applied marks, notes, profile, Claude key and Claude results in your browser's IndexedDB.

| Endpoint | What it returns |
|---|---|
| `GET /api/pulse` | Every company with its facts from `companies.json`, how it is tracked (`board`, `page` or `none`), open roles, new and closed roles in 30 days, roles posted per month by department for 12 months, and new/closed per day for 14 days. One payload for the whole matrix; cached until the next scan finishes, with an ETag. |
| `GET /api/companies/:id` | One company: its boards, careers page, open roles (with `new`/`reopened` state), roles closed in the last 30 days, and new/closed per day for 30 days. |
| `GET /api/postings?company=&since=YYYY-MM-DD&state=open\|closed\|all&limit=&before=` | Postings without descriptions, newest first, paged with `before=<id>` (the `next` field). `since` keeps postings opened, changed or reopened on or after that day. |
| `GET /api/postings/:id` | One posting with its description and its event history. |
| `GET /api/postings?ids=1,2,…` | Up to 100 postings by id with their descriptions, for the browser to send to Claude. |
| `GET /api/open` | Every open posting as compact rows (`fields` + `rows`: id, board, title, location, workplace, first seen, content hash) and which companies share each board. Cached until the next scan, with an ETag. |
| `GET /api/careers-pages` | Careers pages of companies without a readable board, with the hash, size and change day of their current text. |
| `GET /api/careers-pages/:id` | The current text of one company's careers page. |
| `GET /health` | Scan health; HTTP 503 when the last scan failed or is late. |

How the numbers are counted, so nothing is guessed:

- **Posted month.** The board's own posted date when it gives one. Workday only says "Posted 12 Days Ago", which is counted back from the day the posting was first seen (shown with `~`). Postings that appeared after a board's first scan are dated by that night. Anything else is undated and left out of the months.
- **Before tracking began,** only roles still open on the first scan are known, so those months are undercounts. The app fades them.
- **New roles** are openings recorded after a board's first scan, excluding openings from a list cut short at 2,000 jobs.
- **Unknown is not zero.** Companies with only a careers page have `open: null` and `months: null`.
- **Departments** (Engineering, Product & design, Data, Support, Sales & marketing, Other) come from the job title, then the board's department name (`src/depts.js`). Rough, for colouring charts only.

Headers: a Content-Security-Policy lets the page load only its own files and connect only to this
server and `api.anthropic.com`; no third-party scripts, styles or fonts (the two fonts are in
`web/fonts/`, SIL Open Font License).

### The vendored Claude SDK

`web/vendor/anthropic-sdk.js` is the official `@anthropic-ai/sdk` (version pinned in `package.json`)
bundled for the browser, so the page loads nothing from other hosts. Rebuild after changing the
version with `npm run vendor:sdk`.
