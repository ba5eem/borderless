// Loads companies.json and data/job_boards.json into the database.
// Runs at the start of every scan, so editing those files and redeploying is enough
// to change what gets scanned.

import { tx } from './db.js';

/**
 * @param companies   companies.json `companies` array
 * @param jobBoards   data/job_boards.json `companies` object
 */
export async function syncCatalog(pool, companies, jobBoards) {
  return tx(pool, async (c) => {
    for (const co of companies) {
      await c.query(
        `INSERT INTO companies (id, name, website, careers_url, worldwide_status, seed, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())
         ON CONFLICT (id) DO UPDATE SET name = $2, website = $3, careers_url = $4, worldwide_status = $5, seed = $6, updated_at = now()
         WHERE companies.seed IS DISTINCT FROM EXCLUDED.seed`,
        [co.id, co.name, co.website, co.careers?.careers_url ?? null, co.worldwide_hiring?.status ?? null, co],
      );
    }

    const known = new Set(companies.map((co) => co.id));
    const activeBoards = new Set();
    const links = [];
    for (const [companyId, entry] of Object.entries(jobBoards)) {
      if (!known.has(companyId)) continue;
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
    return { companies: companies.length, boards: activeBoards.size, deactivated };
  });
}
