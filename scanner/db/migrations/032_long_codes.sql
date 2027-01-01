-- Sign-in codes are 12 digits since #449, so wrong tries need not cancel them. A code the version before
-- it makes during a deploy gets the default, 6: it is too short to be tried without a limit, so the new
-- version does not take it. The column attempts is not written any more.
ALTER TABLE login_codes ADD COLUMN IF NOT EXISTS digits integer NOT NULL DEFAULT 6;
