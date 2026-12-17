-- Coverage history (issue #160): one row per board per scan run, so a month can say which days
-- a company's job board was actually read, which reads failed and which nights had no scan at
-- all. boards.last_status only keeps the latest read. Public job data only, like the rest.
CREATE TABLE IF NOT EXISTS board_reads (
  board_id   integer NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  run_id     integer NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
  day        date    NOT NULL,
  status     text    NOT NULL,           -- ok | truncated | suspect_empty | error
  job_count  integer,
  PRIMARY KEY (board_id, run_id)
);
CREATE INDEX IF NOT EXISTS board_reads_day ON board_reads (board_id, day);
