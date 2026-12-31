-- MCP research is open to everyone who brings their own Claude key (#282): 'public' is a new
-- audience for a feature. Visitors get only the providers whose terms allow it (Himalayas,
-- Jobicy); the server keeps nothing about their searches. To close it again:
--   UPDATE feature_flags SET audience = 'owner' WHERE key = 'research.mcp';
-- 'nobody' is left alone: an owner who turned research off meant it.
ALTER TABLE feature_flags DROP CONSTRAINT IF EXISTS feature_flags_audience_check;
ALTER TABLE feature_flags ADD CONSTRAINT feature_flags_audience_check CHECK (audience IN ('owner', 'members', 'nobody', 'public'));
UPDATE feature_flags SET audience = 'public', updated_at = now() WHERE key = 'research.mcp' AND audience = 'owner';
