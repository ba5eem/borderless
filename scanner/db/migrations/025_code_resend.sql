-- A sign-in code that still works is sent again instead of being replaced (#275): when it was last
-- emailed, and how many times.
ALTER TABLE login_codes ADD COLUMN IF NOT EXISTS sent_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE login_codes ADD COLUMN IF NOT EXISTS sends integer NOT NULL DEFAULT 1;
