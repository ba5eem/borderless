-- The skills each posting names, read once when it is scanned and not at every visit (#345, #340):
-- [[key, sentence], ...] as web/skillwords.ts finds them. skills_key says which word rules and which text
-- they were read from, so a version of the scanner that does not know this column cannot leave
-- old skills beside a new text. Filled by the scan, and for older rows by `migrate` and the next scan.
-- On its own, without the indexes of 029: adding a column locks the table, for a moment only.
ALTER TABLE postings
  ADD COLUMN IF NOT EXISTS skills     jsonb,
  ADD COLUMN IF NOT EXISTS skills_key text;
