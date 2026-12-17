-- Coverage (issue #132): when a board or careers page was last read successfully, kept apart
-- from the last attempt (last_scanned_at, last_fetched_at), so a failed read never looks like
-- a confirmed zero and earlier counts can be shown as stale.
ALTER TABLE boards ADD COLUMN IF NOT EXISTS last_ok_at timestamptz;
ALTER TABLE careers_pages ADD COLUMN IF NOT EXISTS last_ok_at timestamptz;
UPDATE boards SET last_ok_at = last_scanned_at WHERE last_ok_at IS NULL AND last_status IN ('ok', 'truncated');
UPDATE careers_pages SET last_ok_at = last_fetched_at WHERE last_ok_at IS NULL AND last_status = 'ok';

-- Initial inventory (issue #131): the roles a board already had when it was first read are
-- marked, so they are never counted as openings, while a role that appears in a later scan the
-- same day is. baselined_at says the board has had that first read.
ALTER TABLE boards ADD COLUMN IF NOT EXISTS baselined_at timestamptz;
ALTER TABLE postings ADD COLUMN IF NOT EXISTS baseline boolean NOT NULL DEFAULT false;

-- Existing data: a board read before (it has postings or a job count) is baselined, and its
-- initial inventory is what the first run that read it opened (or, without run ids, its first day).
UPDATE boards b SET baselined_at = coalesce(b.last_scanned_at, now())
 WHERE b.baselined_at IS NULL AND (b.last_job_count IS NOT NULL OR EXISTS (SELECT 1 FROM postings p WHERE p.board_id = b.id));
WITH firsts AS (
  SELECT p.board_id, min(e.run_id) AS run, min(p.first_seen) AS day
    FROM posting_events e JOIN postings p ON p.id = e.posting_id
   WHERE e.kind = 'opened' GROUP BY p.board_id
)
UPDATE postings p SET baseline = true
  FROM posting_events e, firsts f
 WHERE e.posting_id = p.id AND e.kind = 'opened' AND f.board_id = p.board_id AND NOT p.baseline
   AND (e.run_id = f.run OR (f.run IS NULL AND p.first_seen = f.day));
