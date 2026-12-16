-- Roles read from careers pages without AI (pageroles.js), each company's culture link,
-- news feeds and headquarters (enrich.js), and the news items read from those feeds.

ALTER TABLE careers_pages
  ADD COLUMN roles        jsonb,            -- [{ title, url }] read from the page, or null if it could not tell
  ADD COLUMN roles_none   boolean,          -- the page says it has no openings
  ADD COLUMN roles_method text;             -- jsonld | apply-links | job-links | none-phrase

ALTER TABLE companies ADD COLUMN links jsonb,   -- { culture, feeds, hq } from data/company_links.json
  ADD COLUMN excluded text;                          -- why Borderless leaves the company out (curate.js)

CREATE TABLE company_news (
  id            bigserial PRIMARY KEY,
  company_id    text NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  url           text NOT NULL,
  title         text NOT NULL,
  published_on  date,
  feed          text NOT NULL,
  first_seen    date NOT NULL,
  UNIQUE (company_id, url)
);
CREATE INDEX company_news_recent ON company_news (company_id, coalesce(published_on, first_seen) DESC);
