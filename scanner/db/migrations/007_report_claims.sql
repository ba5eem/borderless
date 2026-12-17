-- A report claims its role and reason before GitHub is asked (issue #142), so two reports sent at
-- once file one issue. status: pending while GitHub is asked, unknown when the answer was lost
-- (a timeout: the issue may exist), filed once the issue is known. attempt counts takeovers of a
-- lost or stale claim, so only one caller recovers it.
-- job_key for roles from outside the database is now 'role:<sha256>' of employer, source, title
-- and the full link (issue #141); older 'url:<link>' rows stay as they were.

ALTER TABLE listing_reports
  ALTER COLUMN issue_number DROP NOT NULL,
  ALTER COLUMN issue_url DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'filed' CHECK (status IN ('pending', 'unknown', 'filed')),
  ADD COLUMN IF NOT EXISTS attempt int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz NOT NULL DEFAULT now();
