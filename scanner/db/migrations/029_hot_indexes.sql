-- What the cached answers are checked by every few seconds (#347).
CREATE INDEX IF NOT EXISTS companies_updated ON companies (updated_at);
CREATE INDEX IF NOT EXISTS company_edits_updated ON company_edits (updated_at);
-- One company's recently closed roles; postings_open has the open ones. Building it lets reads through
-- and makes a scan wait, a second or so.
CREATE INDEX IF NOT EXISTS postings_closed ON postings (board_id, closed_on) WHERE closed_on IS NOT NULL;
