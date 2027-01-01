// Loads companies.json and data/job_boards.json into the database, with the owner's changes
// from the admin applied on top (catalog.ts). Runs at the start of every scan, so editing those
// files and redeploying is enough to change what gets scanned.

import { tx } from './db.ts';
import { safeJson } from './facts.ts';
import type { CompanyLinks, JobBoards, Pool, SeedCompany } from './types.ts';

export interface SyncOptions { removed?: string[]; excluded?: Record<string, string>; links?: Record<string, CompanyLinks> }
export interface SyncResult { companies: number; removed: number; dropped: number; boards: number; deactivated: number | null }

// Two syncs at once (the hourly one and one started from the admin) would both rebuild
// board_companies; this lock makes the second wait for the first.
const SYNC_LOCK = 4_202_604; // 601 is migrations, 602 scans, 603 sign-in codes
// Companies no longer in the lists are hidden, unless so many went at once that the lists look
// damaged: more than this many and more than this share of what is shown.
const MAX_DROPPED = 20, MAX_DROPPED_SHARE = 0.1;
/** The lists look damaged. Nothing was changed: what was loaded before stays in use (#368). */
export class DamagedLists extends Error {}

/**
 * @param companies   companies.json `companies` array (plus companies the owner added)
 * @param jobBoards   data/job_boards.json `companies` object
 * @param removed     ids of companies the owner removed: kept in the table but hidden, not scanned
 * @param excluded    { id: reason } for companies Borderless leaves out (curate.ts); also in removed
 * @param links       { id: { culture, feeds, hq } } from data/company_links.json
 */
export async function syncCatalog(pool: Pool, companies: SeedCompany[], jobBoards: JobBoards, { removed = [], excluded = {}, links: companyLinks = {} }: SyncOptions = {}): Promise<SyncResult> {
  const gone = new Set(removed);
  return tx(pool, async (c) => {
    await c.query('SELECT pg_advisory_xact_lock($1)', [SYNC_LOCK]);
    // Asked first: a damaged list must not take a company's boards or careers page either (#368).
    const known = new Set(companies.map((co) => co.id));
    const { rows: shown } = await c.query<{ id: string }>('SELECT id FROM companies WHERE removed_at IS NULL');
    const dropped = shown.map((r) => r.id).filter((id) => !known.has(id));
    if (dropped.length > MAX_DROPPED && dropped.length > shown.length * MAX_DROPPED_SHARE) {
      throw new DamagedLists(`${dropped.length} of ${shown.length} companies are missing from the lists; nothing was changed. Check companies.json.`);
    }
    for (const co of companies) {
      await c.query(
        `INSERT INTO companies (id, name, website, careers_url, worldwide_status, seed, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT (id) DO UPDATE SET name = $2, website = $3, careers_url = $4, worldwide_status = $5, seed = $6, updated_at = now()
         WHERE companies.seed IS DISTINCT FROM EXCLUDED.seed`,
        [co.id, co.name, co.website, co.careers?.careers_url ?? null, co.worldwide_hiring?.status ?? null, safeJson(co)],
      );
    }

    for (const co of companies) {
      const own = <T>(o: Record<string, T>) => (Object.hasOwn(o, co.id) ? o[co.id] : null); // ids like "constructor" are not object keys
      const l = own(companyLinks);
      await c.query(
        `UPDATE companies SET links = $2, excluded = $3, updated_at = now() WHERE id = $1
         AND (links IS DISTINCT FROM $2::jsonb OR excluded IS DISTINCT FROM $3::text)`,
        [co.id, l && safeJson(l), own(excluded)],
      );
    }

    const activeBoards = new Set<number>();
    const links: [boardId: number, companyId: string, foundVia: string | null, evidence: string | null][] = [];
    for (const [companyId, entry] of Object.entries(jobBoards)) {
      if (!known.has(companyId)) continue;
      if (gone.has(companyId)) {
        await c.query('DELETE FROM careers_pages WHERE company_id = $1', [companyId]);
        continue;
      }
      for (const b of entry.boards ?? []) {
        const { rows } = await c.query(
          `INSERT INTO boards (platform, token) VALUES ($1, $2)
           ON CONFLICT (platform, lower(token)) DO UPDATE SET active = true, token = EXCLUDED.token
           RETURNING id`,
          [b.platform, b.token],
        );
        activeBoards.add(rows[0].id);
        links.push([rows[0].id, companyId, b.found_via ?? null, b.evidence ?? null]);
      }
      // Only companies without a board get their careers page scanned.
      if (!(entry.boards ?? []).length && entry.careers_page?.url) {
        await c.query(
          `INSERT INTO careers_pages (company_id, url, final_url) VALUES ($1, $2, $3)
           ON CONFLICT (company_id) DO UPDATE
           SET url = EXCLUDED.url,
               final_url = CASE WHEN careers_pages.url IS DISTINCT FROM EXCLUDED.url THEN EXCLUDED.final_url ELSE careers_pages.final_url END`,
          [companyId, entry.careers_page.url, entry.careers_page.final_url ?? null],
        );
      } else {
        await c.query('DELETE FROM careers_pages WHERE company_id = $1', [companyId]);
      }
    }

    await c.query('DELETE FROM board_companies');
    for (const l of links) {
      await c.query(
        `INSERT INTO board_companies (board_id, company_id, found_via, evidence) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`, l,
      );
    }
    // Boards no longer listed stop being scanned; their postings and history stay.
    const { rowCount: deactivated } = await c.query(
      'UPDATE boards SET active = false WHERE active AND NOT (id = ANY($1::int[]))', [[...activeBoards]],
    );
    // Companies deleted from the lists go like removed ones (#243).
    if (dropped.length) await c.query('DELETE FROM careers_pages WHERE company_id = ANY($1)', [dropped]);
    // Removed companies keep their rows and history but drop out of the public API.
    await c.query('UPDATE companies SET removed_at = now(), updated_at = now() WHERE id = ANY($1) AND removed_at IS NULL', [[...gone, ...dropped]]);
    await c.query('UPDATE companies SET removed_at = NULL, updated_at = now() WHERE id = ANY($1) AND removed_at IS NOT NULL', [[...known].filter((id) => !gone.has(id))]);
    // The size of the list, per day, so it can be seen growing (issue #95).
    await c.query(
      `INSERT INTO catalog_counts (day, companies) SELECT current_date, count(*) FROM companies WHERE removed_at IS NULL
       ON CONFLICT (day) DO UPDATE SET companies = EXCLUDED.companies`,
    );
    return { companies: companies.length - [...known].filter((id) => gone.has(id)).length, removed: gone.size, dropped: dropped.length, boards: activeBoards.size, deactivated };
  });
}
