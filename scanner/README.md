# Borderless scanner

Node 20+ tools that read companies' public job boards. See PROJECT.md §15 for the architecture and §16 for the milestones.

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
