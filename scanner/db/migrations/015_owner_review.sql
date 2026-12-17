-- Owner review (issues #144, #162). Both tables are private: only the owner's admin reads them,
-- and no public endpoint does. Nothing about visitors is stored.

-- Employers research found, held here until the owner approves them (#144). They are not in
-- companies, so they never reach Pulse, counts, feeds, evidence or exports. One row per
-- employer: the id is the slug of its name and its website's host is unique too, so finding
-- the same employer again (under either) adds to `seen` rather than making a second row.
-- Only the name and website are kept from research: never a provider's listings or links.
CREATE TABLE IF NOT EXISTS employer_candidates (
  id             text PRIMARY KEY,
  name           text NOT NULL,
  website        text NOT NULL,
  host           text NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  -- What the last check of the employer's own site found:
  --   unchecked | checking | confirmed (a job board or careers page on its own site)
  --   | guess (only a board guessed from its name) | no_source | unreachable
  check_state    text NOT NULL DEFAULT 'unchecked',
  discovery      jsonb,            -- a job_boards.json-shaped entry from the last check that got through
  last_error     text,
  checks         int NOT NULL DEFAULT 0,
  checked_at     timestamptz,
  next_check_at  timestamptz,      -- when an unreachable or empty check is tried again
  seen           int NOT NULL DEFAULT 1,
  first_seen     timestamptz NOT NULL DEFAULT now(),
  last_seen      timestamptz NOT NULL DEFAULT now(),
  decided_at     timestamptz,
  reason         text,             -- why it was approved or rejected
  company_id     text              -- the company it became (or already was)
);
CREATE UNIQUE INDEX IF NOT EXISTS employer_candidates_host ON employer_candidates (host);
CREATE INDEX IF NOT EXISTS employer_candidates_due ON employer_candidates (next_check_at) WHERE status = 'pending';

-- The owner's review queue (#162): one row per problem, keyed kind:target. Most problems are
-- found from other tables each time the queue is read; a row remembers when it was first seen,
-- what the owner decided and what the evidence was before a correction. `signature` is what the
-- problem looked like when it was decided, so a resolved problem that comes back shows again.
CREATE TABLE IF NOT EXISTS review_items (
  key          text PRIMARY KEY,
  kind         text NOT NULL,      -- employer | import | evidence | board | page | culture | report
  company_id   text,
  state        text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'deferred', 'resolved')),
  signature    text,
  defer_until  date,
  resolution   text,               -- corrected | verified | rechecked | recovered | gone | wont_fix ...
  note         text,
  previous     jsonb,              -- the evidence before the owner's correction
  detail       jsonb,              -- for problems no other table holds (a culture link that failed)
  opened_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS review_items_kind ON review_items (kind, state);

-- The owner's correction of a company's links (a broken culture page), applied on top of
-- data/company_links.json like the other edits.
ALTER TABLE company_edits ADD COLUMN IF NOT EXISTS links jsonb;
