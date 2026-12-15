-- Track the calendar day of the most recent empty read so same-day re-runs do not
-- double-count toward EMPTY_NIGHTS_BEFORE_CLOSING (issue #9).
ALTER TABLE boards ADD COLUMN IF NOT EXISTS last_empty_day date;
