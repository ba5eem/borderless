-- Milestone 6: owner sign-in and admin (PROJECT.md §15.5). Still nothing about visitors.
-- Who the owner is, the server's config file says (ADMIN_EMAIL); since 005_research.sql the address is also in
-- the table users. Codes and session tokens are stored only as hashes.

-- Scans the owner starts for one company are partial; the health check and trends look at
-- full scans only.
ALTER TABLE scan_runs ADD COLUMN IF NOT EXISTS only_companies text[];               -- null: a full scan
ALTER TABLE scan_runs ADD COLUMN IF NOT EXISTS started_by text NOT NULL DEFAULT 'timer'; -- timer | owner

-- A company the owner removed stays in the table (its history is kept) but is hidden.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS removed_at timestamptz;

-- The owner's changes to the catalog. companies.json and data/job_boards.json are reloaded
-- every night, so changes made in the admin live here and are applied on top of them.
CREATE TABLE IF NOT EXISTS company_edits (
  company_id  text PRIMARY KEY,
  added       jsonb,         -- a companies.json-shaped record, for companies the owner added
  discovery   jsonb,         -- a job_boards.json-shaped entry found when the owner added or re-checked it
  removed_at  timestamptz,   -- removed by the owner; null to keep or restore
  worldwide   jsonb,         -- the owner's correction of the worldwide status
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Emailed sign-in codes: 6 digits, 10 minutes, single use, five tries.
CREATE TABLE IF NOT EXISTS login_codes (
  id            bigserial PRIMARY KEY,
  salt          text NOT NULL,
  code_hash     text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  attempts      integer NOT NULL DEFAULT 0,
  used_at       timestamptz,
  cancelled_at  timestamptz
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash    text PRIMARY KEY,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  agent         text          -- browser name, so the owner can tell sessions apart
);

-- What the owner changed, newest last.
CREATE TABLE IF NOT EXISTS admin_log (
  id      bigserial PRIMARY KEY,
  at      timestamptz NOT NULL DEFAULT now(),
  action  text NOT NULL,
  target  text,
  detail  jsonb
);

-- Labels now come from Claude (saved back by the owner's browser) or from the owner by hand.
ALTER TABLE labels ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'claude' CHECK (source IN ('claude', 'owner'));
CREATE INDEX IF NOT EXISTS labels_posting ON labels (posting_id, kind);
