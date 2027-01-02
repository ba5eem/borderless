-- What a posting's text is about, as 128 numbers of one byte each (web/search/meaning.ts, #588), and what they were made
-- from: the version of the rules and the start of content_hash. Both may be null: such a role is searched by its title.
-- Worked out from the description alone, so it can always be made again, and nothing else reads it.
ALTER TABLE postings ADD COLUMN IF NOT EXISTS meaning bytea;
ALTER TABLE postings ADD COLUMN IF NOT EXISTS meaning_key text;
