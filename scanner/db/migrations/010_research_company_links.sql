-- Companies added through the owner's research (issue #112) carried a private posting link as
-- public evidence and as their careers page, and named the provider that found them. Keep only
-- what the privacy page promises: the employer's name and website. The job board found from a
-- posting link stays (it is the employer's own, checked by discovery); the link itself goes.
CREATE OR REPLACE FUNCTION pg_temp.research_clean(r jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT r
    || jsonb_build_object('added_via', 'research')
    || jsonb_build_object('worldwide_hiring', coalesce(r->'worldwide_hiring', '{}'::jsonb) || jsonb_build_object(
         'evidence', '[]'::jsonb,
         'confidence', 'unverified',
         'source_last_updated', NULL,
         'basis', regexp_replace(coalesce(r#>>'{worldwide_hiring,basis}', ''), '^Found through owner research \([^)]*\)', 'Found through owner research')))
    || jsonb_build_object('careers', coalesce(r->'careers', '{}'::jsonb) || jsonb_build_object('careers_url', NULL, 'other_jobs_urls', '[]'::jsonb))
$$;

UPDATE company_edits SET added = pg_temp.research_clean(added), updated_at = now()
 WHERE added->>'added_via' LIKE 'research%';

UPDATE companies SET seed = pg_temp.research_clean(seed), careers_url = NULL, updated_at = now()
 WHERE seed->>'added_via' LIKE 'research%';

-- The admin log kept the posting link and provider too.
UPDATE admin_log SET detail = detail - 'jobUrl' - 'provider'
 WHERE action = 'research_add_company' AND detail ?| array['jobUrl', 'provider'];
