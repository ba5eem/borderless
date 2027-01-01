-- When the jobs besides the scan last ended well, for /health (#480): deploy/backup.sh and the weekly re-check
-- write here. watched_since is when this began, so a server where one never worked is late too, and a new one is not at once.
CREATE TABLE IF NOT EXISTS job_runs (
  job            text PRIMARY KEY,
  ok_at          timestamptz,
  watched_since  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO job_runs (job) VALUES ('backup'), ('weekly') ON CONFLICT (job) DO NOTHING;
