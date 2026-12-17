-- Compatibility checks per provider (issue #163): the result of the last connection test, check by
-- check, and when a test last fully passed. A check that could not reach the server stays
-- unverified; it is not a provider outage. No secrets: tests run without the browser's tokens.
ALTER TABLE mcp_providers ADD COLUMN IF NOT EXISTS validation jsonb;
ALTER TABLE mcp_providers ADD COLUMN IF NOT EXISTS validated_at timestamptz;
