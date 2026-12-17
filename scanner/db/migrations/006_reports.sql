-- Bad listings reported from the app (a hybrid role that should not show, a dead link, ...).
-- Each report becomes a GitHub issue; this table remembers which, so the same role and reason
-- is never filed twice. job_key is 'p:<posting id>' or 'url:<link>' for roles from elsewhere.

CREATE TABLE IF NOT EXISTS listing_reports (
  id            bigserial PRIMARY KEY,
  job_key       text NOT NULL,
  posting_id    bigint,
  reason        text NOT NULL,
  note          text NOT NULL DEFAULT '',
  title         text,
  issue_number  int NOT NULL,
  issue_url     text NOT NULL,
  user_id       int REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (job_key, reason)
);
