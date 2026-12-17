-- Facts read from each posting without AI (web/facts.js, issues #82 and #83): years of
-- experience, seniority, salary, employment type and whether "remote" is limited to a place.
-- Filled by the scan when a posting is added or changes, and by the API for older rows.

ALTER TABLE postings ADD COLUMN IF NOT EXISTS facts jsonb;
