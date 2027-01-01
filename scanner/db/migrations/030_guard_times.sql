-- When a board was first read without most of its roles, and when its last empty read was counted (#486):
-- days alone let a read at 23:30 be confirmed at 00:30. The day columns stay and are still written, so the
-- older code keeps working while this is put in place; a time counts only while its day is set.
ALTER TABLE boards ADD COLUMN IF NOT EXISTS suspect_drop_at timestamptz;
ALTER TABLE boards ADD COLUMN IF NOT EXISTS last_empty_at timestamptz;
