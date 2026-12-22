-- The day a board first listed less than half of its open postings (#239): a drop counts once a
-- read on a later day says the same.
ALTER TABLE boards ADD COLUMN IF NOT EXISTS suspect_drop_day date;

-- "Posted 3 Days Ago" is counted from the day it was read (#242). For postings stored before that
-- day was kept, it is the last time their text was written: when they opened, changed or reopened.
UPDATE postings p
   SET raw = p.raw || jsonb_build_object('postedReadOn', coalesce(
         (SELECT max(e.day) FROM posting_events e WHERE e.posting_id = p.id AND e.kind IN ('opened', 'changed', 'reopened')),
         p.first_seen)::text)
 WHERE jsonb_typeof(p.raw) = 'object' AND p.raw->>'postedOn' IS NOT NULL AND p.raw->>'postedReadOn' IS NULL;

-- Careers pages marked gone are tried from their own address again (#246).
UPDATE careers_pages SET final_url = NULL WHERE last_status = 'gone';
