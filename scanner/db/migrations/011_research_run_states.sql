-- Research run slots (issue #164) and provider evaluation (issue #167).
-- A run ticket used to be a finished-or-not row; now it says how far it got:
--   reserved   a ticket is out, the provider has not been contacted yet
--   started    the browser sent the Claude request (billable from here on)
--   finished   the browser reported the outcome
--   released   given back before any contact (stopped, budget, no token, signed out): a skip, not a failure
--   expired    reserved but never started or given back (a closed tab): freed, not a failure
--   abandoned  started but never finished: the outcome is unknown, the slot stays used
-- Only reserved, started, finished and abandoned rows take a daily slot.
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS skip_reason text;
-- Rows from before: finished ones are finished; unfinished ones may have been contacted, so they
-- keep their slot as abandoned.
UPDATE research_runs SET state = CASE WHEN finished_at IS NOT NULL THEN 'finished' ELSE 'abandoned' END WHERE state IS NULL;
ALTER TABLE research_runs ALTER COLUMN state SET DEFAULT 'reserved';
ALTER TABLE research_runs ALTER COLUMN state SET NOT NULL;

-- What a provider added to a run, counted in the browser once every provider of the run had
-- answered, so it does not depend on provider order. Aggregates only: never a posting.
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS eligible int;      -- results that passed the always-on rules
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS unique_new int;    -- eligible roles no other provider or earlier run had
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS dupes int;         -- eligible results another provider, earlier run or Borderless already had
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS unresolved int;    -- eligible results with no clear place you may work from
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS stale int;         -- results that were expired or closed
ALTER TABLE research_runs ADD COLUMN IF NOT EXISTS evaluated_at timestamptz;
