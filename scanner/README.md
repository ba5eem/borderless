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
