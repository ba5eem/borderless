// What is deleted from the scan history, and when (#365). Everything a page, a count or a history
// reads stays: postings, closed ones too, posting_events, scan_runs and labels are never touched.
//
//   board_reads      Hourly rows older than KEEP_RAW_DAYS become one a day for each board, a good read
//                    before a failed one: the history asks only whether a day had a good read.
//   page_snapshots   The page's current text always stays; nothing reads the older ones. After
//                    KEEP_RAW_DAYS one a day is kept, after KEEP_PAGE_TEXT_DAYS none. Those of a company
//                    whose careers page is no longer read go the same way.
//   mcp_counts       Hourly totals of the MCP server, after KEEP_COUNT_DAYS.
//
// Runs once a day, after a full scan that went well, in small steps.

import { KEEP_COUNT_DAYS } from './mcp-counts.ts';
import type { Day } from '../../web/types.ts';
import type { Pool } from './types.ts';

export interface Pruned { reads: number; pages: number }
export interface Retention { rawDays: number; pageTextDays: number }
interface PruneOptions extends Retention {
  runId: number;
  stats: { day: Day; boards: number; board_errors: number };
  log?: (line: string) => void;
  budgetMs?: number;
}

/** A number of days from the settings: 0 keeps everything, a week is the least. */
export function keepDays(value: string | undefined, fallback: number): number {
  const n = Number(value?.trim() || fallback);
  return Number.isInteger(n) && n >= 0 ? (n === 0 ? 0 : Math.max(n, 7)) : fallback;
}
export const RETENTION: Retention = { rawDays: keepDays(process.env.KEEP_RAW_DAYS, 30), pageTextDays: keepDays(process.env.KEEP_PAGE_TEXT_DAYS, 180) };

/** With more than this share of the boards unreadable, something is wrong: nothing is deleted. */
const MAX_FAILED = 0.2;
const BATCH = 500;
const back = (day: Day, days: number): Day | null => (days ? new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10) : null);

/**
 * Deletes what is past its time. Null when it was not the moment: already done today, or too many
 * boards failed. When the time is up it stops, and the next scan goes on.
 */
export async function prune(pool: Pool, { runId, stats, rawDays, pageTextDays, log = () => {}, budgetMs = 120_000 }: PruneOptions): Promise<Pruned | null> {
  // Counts, not history: they go whatever the settings and the boards say (mcp-counts.ts).
  await pool.query(`DELETE FROM mcp_counts WHERE hour < $1::date - $2::int`, [stats.day, KEEP_COUNT_DAYS]);
  if (!rawDays && !pageTextDays) return null;
  if (!stats.boards || stats.board_errors > stats.boards * MAX_FAILED) {
    log(`  old rows were not deleted: ${stats.board_errors} of ${stats.boards} boards failed, more than ${MAX_FAILED * 100}%`);
    return null;
  }
  if ((await pool.query(`SELECT 1 FROM scan_runs WHERE day = $1 AND stats ? 'pruned' LIMIT 1`, [stats.day])).rows.length) return null;
  const until = Date.now() + budgetMs;
  const raw = back(stats.day, rawDays), text = back(stats.day, pageTextDays);
  const out: Pruned = { reads: 0, pages: 0 };

  if (raw) {
    const { rows: boards } = await pool.query<{ id: number }>('SELECT id FROM boards ORDER BY id');
    for (const b of boards) {
      if (Date.now() > until) return out;
      const { rowCount } = await pool.query(
        `DELETE FROM board_reads r
          USING (SELECT run_id, row_number() OVER (PARTITION BY day ORDER BY (status IN ('ok', 'truncated')) DESC, run_id DESC) AS n
                   FROM board_reads WHERE board_id = $1 AND day < $2) x
          WHERE r.board_id = $1 AND r.run_id = x.run_id AND x.n > 1`, [b.id, raw],
      );
      out.reads += rowCount ?? 0;
    }
  }
  for (;;) {
    if (Date.now() > until) return out;
    // A page that cannot be read now keeps what it has.
    const { rowCount } = await pool.query(
      `DELETE FROM page_snapshots WHERE day < greatest($1::date, $2::date) AND id IN (
         SELECT s.id FROM page_snapshots s LEFT JOIN careers_pages cp ON cp.company_id = s.company_id
          WHERE s.content_hash IS DISTINCT FROM cp.current_hash AND cp.last_status IS DISTINCT FROM 'error'
            AND (s.day < $2::date OR (s.day < $1::date AND EXISTS (SELECT 1 FROM page_snapshots t WHERE t.company_id = s.company_id AND t.day = s.day AND t.id > s.id)))
          ORDER BY s.id LIMIT ${BATCH})`, [raw, text],
    );
    out.pages += rowCount ?? 0;
    if ((rowCount ?? 0) < BATCH) break;
  }
  await pool.query(`UPDATE scan_runs SET stats = stats || jsonb_build_object('pruned', $2::jsonb) WHERE id = $1`, [runId, JSON.stringify(out)]);
  if (out.reads || out.pages) log(`  deleted ${out.reads} old board reads and ${out.pages} old page texts`);
  return out;
}
