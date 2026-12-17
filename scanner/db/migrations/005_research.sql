-- MCP research (issue #95): accounts with roles, feature flags, the MCP provider registry,
-- research run stats, and the company count over time (so the list can be seen growing).
-- No secrets live here: Claude keys and provider tokens stay in the user's browser.

CREATE TABLE IF NOT EXISTS users (
  id          serial PRIMARY KEY,
  email       text NOT NULL UNIQUE,
  role        text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_id int REFERENCES users(id) ON DELETE CASCADE;

-- Who may use a feature: the owner only, every signed-in user, or nobody.
CREATE TABLE IF NOT EXISTS feature_flags (
  key         text PRIMARY KEY,
  audience    text NOT NULL CHECK (audience IN ('owner', 'members', 'nobody')),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO feature_flags (key, audience) VALUES
  ('research.mcp', 'owner'),      -- run MCP research with your own Claude key
  ('research.byomcp', 'owner')    -- add your own MCP servers
ON CONFLICT (key) DO NOTHING;

-- One row per user per provider: a preset's settings, or a server the user added.
-- user_id is never null: every row belongs to one user (tenant isolation).
CREATE TABLE IF NOT EXISTS mcp_providers (
  id              text NOT NULL,                     -- preset id, or 'c-' + random for a custom server
  user_id         int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preset          text,                              -- null for a custom server
  name            text NOT NULL,
  url             text NOT NULL,
  auth_kind       text NOT NULL DEFAULT 'none' CHECK (auth_kind IN ('none', 'bearer')),
  enabled         boolean NOT NULL DEFAULT false,
  read_only_only  boolean NOT NULL DEFAULT true,
  allowed_tools   text[] NOT NULL DEFAULT '{}',
  max_runs_day    int NOT NULL DEFAULT 6 CHECK (max_runs_day BETWEEN 0 AND 48),
  search_terms    text[] NOT NULL DEFAULT '{}',
  tools           jsonb,                             -- last tools/list: [{ name, description, readOnly }]
  server_info     jsonb,
  last_check_at   timestamptz,
  last_status     text,                              -- ok | auth_required | error
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);

-- What each research run did, per provider, for reliability tracking and daily caps.
CREATE TABLE IF NOT EXISTS research_runs (
  id            bigserial PRIMARY KEY,
  user_id       int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id   text NOT NULL,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  ok            boolean,
  error         text,
  latency_ms    int,
  results       int,
  kept          int,
  ineligible    int,
  input_tokens  int,
  output_tokens int,
  cache_tokens  int,
  usd           numeric(10, 5),
  model         text
);
CREATE INDEX IF NOT EXISTS research_runs_user_day ON research_runs (user_id, provider_id, started_at);

-- Companies on the list, per day.
CREATE TABLE IF NOT EXISTS catalog_counts (
  day        date PRIMARY KEY,
  companies  int NOT NULL
);
-- Backfill from the first scan: seed companies, plus owner-added ones from the day they were added.
INSERT INTO catalog_counts (day, companies)
SELECT d::date,
       (SELECT count(*) FROM companies c
         WHERE c.removed_at IS NULL
           AND (c.seed->>'added_by_owner' IS NULL OR (c.seed->>'added_by_owner')::date <= d::date))
  FROM generate_series(coalesce((SELECT min(day) FROM scan_runs), current_date), current_date, interval '1 day') AS d
ON CONFLICT (day) DO NOTHING;
