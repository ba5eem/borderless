-- Borderless database: public job data only (PROJECT.md §15). Nothing about any user is stored here.

CREATE TABLE companies (
  id                text PRIMARY KEY,               -- companies.json id
  name              text NOT NULL,
  website           text,
  careers_url       text,
  worldwide_status  text,                           -- seed taxonomy (PROJECT.md §11)
  seed              jsonb NOT NULL,                 -- the full companies.json record
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- A job board (one platform + token). Several companies can share one board
-- (Gatsby and Netlify), so postings hang off the board, not the company.
CREATE TABLE boards (
  id                  serial PRIMARY KEY,
  platform            text NOT NULL,
  token               text NOT NULL,
  active              boolean NOT NULL DEFAULT true,  -- false once data/job_boards.json drops it
  last_scanned_at     timestamptz,
  last_status         text,                           -- ok | error | suspect_empty | truncated
  last_error          text,
  last_job_count      integer,
  consecutive_errors  integer NOT NULL DEFAULT 0,
  consecutive_empty   integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX boards_platform_token ON boards (platform, lower(token));

CREATE TABLE board_companies (
  board_id    integer NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  company_id  text    NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  found_via   text,
  evidence    text,
  PRIMARY KEY (board_id, company_id)
);

CREATE TABLE scan_runs (
  id           serial PRIMARY KEY,
  day          date NOT NULL,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  status       text NOT NULL DEFAULT 'running',     -- running | done | failed
  stats        jsonb
);

CREATE TABLE postings (
  id              bigserial PRIMARY KEY,
  board_id        integer NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  external_id     text NOT NULL,
  title           text NOT NULL,
  url             text,
  location        text,
  departments     text[] NOT NULL DEFAULT '{}',
  workplace       text,                             -- remote | hybrid | onsite | null (unknown)
  description     text NOT NULL DEFAULT '',
  content_hash    text NOT NULL,                    -- title, location, workplace, description
  posted_at       timestamptz,                      -- as reported by the board, when it reports one
  first_seen      date NOT NULL,
  last_seen       date NOT NULL,
  closed_on       date,                             -- null while open
  reopened_count  integer NOT NULL DEFAULT 0,
  raw             jsonb,
  UNIQUE (board_id, external_id)
);
CREATE INDEX postings_open ON postings (board_id) WHERE closed_on IS NULL;
CREATE INDEX postings_first_seen ON postings (first_seen);

-- What happened to each posting, day by day. Trends are computed from these rows;
-- they are never edited.
CREATE TABLE posting_events (
  id          bigserial PRIMARY KEY,
  posting_id  bigint  NOT NULL REFERENCES postings(id) ON DELETE CASCADE,
  run_id      integer REFERENCES scan_runs(id),
  day         date    NOT NULL,
  kind        text    NOT NULL CHECK (kind IN ('opened', 'changed', 'closed', 'reopened')),
  detail      jsonb
);
CREATE INDEX posting_events_day ON posting_events (day);
CREATE INDEX posting_events_posting ON posting_events (posting_id);

-- Careers pages of companies with no readable board. Text is stored only when it changes;
-- Claude turns it into jobs in the browser (PROJECT.md §15.4).
CREATE TABLE careers_pages (
  company_id       text PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  url              text NOT NULL,
  final_url        text,
  last_fetched_at  timestamptz,
  last_status      text,                            -- ok | error
  last_error       text,
  current_hash     text,
  changed_on       date
);

CREATE TABLE page_snapshots (
  id            bigserial PRIMARY KEY,
  company_id    text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  day           date NOT NULL,
  content_hash  text NOT NULL,
  text          text NOT NULL,
  UNIQUE (company_id, content_hash)
);

-- Labels written later (worldwide checks saved back by the owner's browser, milestone 6).
-- Kept apart from postings so they can be redone without touching the raw data.
CREATE TABLE labels (
  posting_id      bigint NOT NULL REFERENCES postings(id) ON DELETE CASCADE,
  kind            text   NOT NULL,                  -- e.g. 'worldwide'
  prompt_version  text   NOT NULL,
  content_hash    text   NOT NULL,                  -- posting content the label was made from
  model           text,
  result          jsonb  NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (posting_id, kind, prompt_version, content_hash)
);
