// The nightly scan: read every active job board and careers page, and record what changed.
// No Claude and no API key here (PROJECT.md §15.2).

import crypto from 'node:crypto';
import { fetchJobs } from './ats/index.js';
import { getHtml, pool as runPool } from './http.js';
import { htmlToText } from './text.js';
import { tx } from './db.js';

// A board that drops from several openings to none is more likely broken than empty.
// Postings are only closed once it has stayed empty this many nights in a row.
export const EMPTY_NIGHTS_BEFORE_CLOSING = 3;
const SUSPECT_EMPTY_MIN_OPEN = 3;
const MAX_PAGE_TEXT = 300_000;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/**
 * What a careers page is compared by. Numbers and long hex tokens are masked, since pages
 * change them on every load (counters, prices, CSRF tokens) and those changes would
 * otherwise send unchanged pages to Claude. The stored text is the real text.
 */
export function comparablePageText(text) {
  return text.replace(/\b[0-9a-f]{16,}\b/gi, '#').replace(/\d+(?:[.,]\d+)*/g, '#');
}

export function contentHash(job) {
  return sha256(JSON.stringify([job.title ?? '', job.location ?? '', job.workplace ?? null, job.description ?? '']));
}

/** Today's date as YYYY-MM-DD in SCAN_TZ (default UTC). */
export function scanDay(date = new Date(), timeZone = process.env.SCAN_TZ || 'UTC') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/**
 * Records one board's current job list for `day`. `jobs` is the normalized list from an adapter.
 * Returns counts of what happened. Safe to run twice on the same day: unchanged postings
 * produce no events.
 */
export async function applyBoardScan(client, { boardId, jobs, day, runId = null, truncated = false }) {
  const counts = { seen: 0, opened: 0, changed: 0, reopened: 0, closed: 0, status: 'ok' };

  // The same id twice in one feed (Rippling lists a job once per location) counts once.
  const byId = new Map();
  for (const j of jobs) if (!byId.has(String(j.externalId))) byId.set(String(j.externalId), j);
  counts.seen = byId.size;

  const { rows: existing } = await client.query(
    'SELECT id, external_id, title, location, workplace, content_hash, closed_on FROM postings WHERE board_id = $1',
    [boardId],
  );
  const known = new Map(existing.map((r) => [r.external_id, r]));
  const openBefore = existing.filter((r) => !r.closed_on).length;

  const { rows: [board] } = await client.query('SELECT consecutive_empty FROM boards WHERE id = $1 FOR UPDATE', [boardId]);
  if (byId.size === 0 && openBefore >= SUSPECT_EMPTY_MIN_OPEN) {
    const empty = (board?.consecutive_empty ?? 0) + 1;
    if (empty < EMPTY_NIGHTS_BEFORE_CLOSING) {
      await client.query(
        `UPDATE boards SET last_scanned_at = now(), last_status = 'suspect_empty', last_error = null,
           last_job_count = 0, consecutive_errors = 0, consecutive_empty = $2 WHERE id = $1`,
        [boardId, empty],
      );
      return { ...counts, status: 'suspect_empty' };
    }
  }

  const event = (postingId, kind, detail = null) => client.query(
    'INSERT INTO posting_events (posting_id, run_id, day, kind, detail) VALUES ($1, $2, $3, $4, $5)',
    [postingId, runId, day, kind, detail],
  );
  const unchanged = [];

  for (const [externalId, j] of byId) {
    const hash = contentHash(j);
    const prev = known.get(externalId);
    const fields = [j.title, j.url ?? null, j.location ?? '', j.departments ?? [], j.workplace ?? null, j.description ?? '', hash, j.postedAt ?? null, j.raw ?? null];

    if (!prev) {
      const { rows } = await client.query(
        `INSERT INTO postings (board_id, external_id, title, url, location, departments, workplace, description, content_hash, posted_at, raw, first_seen, last_seen)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12) RETURNING id`,
        [boardId, externalId, ...fields, day],
      );
      // From a cut-short list, "new" may only mean "inside the 2,000 read this time",
      // so these openings are marked for trends to leave out.
      await event(rows[0].id, 'opened', truncated ? { truncated_read: true } : null);
      counts.opened++;
      continue;
    }

    const reopened = prev.closed_on !== null;
    const changed = prev.content_hash !== hash;
    if (!reopened && !changed) {
      unchanged.push(prev.id);
      continue;
    }
    await client.query(
      `UPDATE postings SET title = $2, url = $3, location = $4, departments = $5, workplace = $6, description = $7,
         content_hash = $8, posted_at = COALESCE($9, posted_at), raw = $10, last_seen = $11, closed_on = null,
         reopened_count = reopened_count + $12
       WHERE id = $1`,
      [prev.id, ...fields, day, reopened ? 1 : 0],
    );
    const detail = changed ? {
      title: prev.title !== j.title ? { from: prev.title, to: j.title } : undefined,
      location: (prev.location ?? '') !== (j.location ?? '') ? { from: prev.location, to: j.location } : undefined,
      workplace: (prev.workplace ?? null) !== (j.workplace ?? null) ? { from: prev.workplace, to: j.workplace } : undefined,
      description: undefined,
    } : null;
    if (detail && !detail.title && !detail.location && !detail.workplace) detail.description = true;
    if (reopened) { await event(prev.id, 'reopened', detail); counts.reopened++; }
    else { await event(prev.id, 'changed', detail); counts.changed++; }
  }

  if (unchanged.length) {
    await client.query('UPDATE postings SET last_seen = $2 WHERE id = ANY($1::bigint[]) AND last_seen < $2', [unchanged, day]);
  }

  // Close what disappeared, unless the list was cut short.
  if (!truncated) {
    const gone = existing.filter((r) => !r.closed_on && !byId.has(r.external_id)).map((r) => r.id);
    if (gone.length) {
      await client.query('UPDATE postings SET closed_on = $2 WHERE id = ANY($1::bigint[])', [gone, day]);
      for (const id of gone) await event(id, 'closed');
      counts.closed = gone.length;
    }
  }

  counts.status = truncated ? 'truncated' : 'ok';
  await client.query(
    `UPDATE boards SET last_scanned_at = now(), last_status = $2, last_error = null, last_job_count = $3,
       consecutive_errors = 0, consecutive_empty = $4 WHERE id = $1`,
    [boardId, counts.status, byId.size, byId.size === 0 ? (board?.consecutive_empty ?? 0) + 1 : 0],
  );
  return counts;
}

export async function recordBoardError(client, boardId, err) {
  await client.query(
    `UPDATE boards SET last_scanned_at = now(), last_status = 'error', last_error = $2,
       consecutive_errors = consecutive_errors + 1 WHERE id = $1`,
    [boardId, String(err?.message ?? err).slice(0, 500)],
  );
}

/** Stores a careers page's text when it changed. Returns 'changed' | 'same' | 'error'. */
export async function scanCareersPage(pool, page, day) {
  let text;
  let finalUrl;
  try {
    const res = await getHtml(page.final_url || page.url);
    finalUrl = res.finalUrl;
    text = htmlToText(res.html).slice(0, MAX_PAGE_TEXT);
  } catch (err) {
    await pool.query(
      `UPDATE careers_pages SET last_fetched_at = now(), last_status = 'error', last_error = $2 WHERE company_id = $1`,
      [page.company_id, String(err.message).slice(0, 500)],
    );
    return 'error';
  }
  const hash = sha256(comparablePageText(text));
  return tx(pool, async (c) => {
    const changed = hash !== page.current_hash;
    if (changed) {
      await c.query(
        `INSERT INTO page_snapshots (company_id, day, content_hash, text) VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, content_hash) DO NOTHING`,
        [page.company_id, day, hash, text],
      );
    }
    await c.query(
      `UPDATE careers_pages SET last_fetched_at = now(), last_status = 'ok', last_error = null, final_url = $2,
         current_hash = $3, changed_on = CASE WHEN $4 THEN $5::date ELSE changed_on END
       WHERE company_id = $1`,
      [page.company_id, finalUrl, hash, changed, day],
    );
    return changed ? 'changed' : 'same';
  });
}

// Only one scan runs at a time, whether the nightly timer or the owner started it.
const SCAN_LOCK = 4_202_602;
export class ScanBusy extends Error {
  constructor() { super('A scan is already running'); }
}

/**
 * Scans every active board and careers page (or only those of the given company ids).
 * Returns the run's stats, which are also saved on scan_runs. With `wait` it waits for a
 * scan already running to finish; without, it throws ScanBusy.
 */
export async function runScan(pool, { only = null, concurrency = 8, log = console.log, wait = false, startedBy = 'timer' } = {}) {
  const lock = await pool.connect();
  try {
    if (wait) await lock.query('SELECT pg_advisory_lock($1)', [SCAN_LOCK]);
    else if (!(await lock.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) throw new ScanBusy();
    try {
      return await scanLocked(pool, { only, concurrency, log, startedBy });
    } finally {
      await lock.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    }
  } finally {
    lock.release();
  }
}

async function scanLocked(pool, { only, concurrency, log, startedBy }) {
  const day = scanDay();
  const { rows: [run] } = await pool.query(
    'INSERT INTO scan_runs (day, only_companies, started_by) VALUES ($1, $2, $3) RETURNING id', [day, only, startedBy],
  );
  const stats = { day, boards: 0, board_errors: 0, suspect_empty: 0, truncated: 0, seen: 0, opened: 0, changed: 0, reopened: 0, closed: 0, pages: 0, pages_changed: 0, page_errors: 0 };
  const started = Date.now();

  try {
    const filter = only ? 'AND b.id IN (SELECT board_id FROM board_companies WHERE company_id = ANY($1))' : '';
    const { rows: boards } = await pool.query(
      `SELECT b.id, b.platform, b.token FROM boards b WHERE b.active ${filter} ORDER BY b.id`,
      only ? [only] : [],
    );
    await runPool(boards, concurrency, async (b) => {
      stats.boards++;
      let jobs;
      try {
        jobs = await fetchJobs(b.platform, b.token);
      } catch (err) {
        stats.board_errors++;
        await recordBoardError(pool, b.id, err);
        log(`  ${b.platform}/${b.token}: ${err.message}`);
        return;
      }
      try {
        const r = await tx(pool, (c) => applyBoardScan(c, { boardId: b.id, jobs, day, runId: run.id, truncated: jobs.truncated }));
        for (const k of ['seen', 'opened', 'changed', 'reopened', 'closed']) stats[k] += r[k];
        if (r.status === 'suspect_empty') stats.suspect_empty++;
        if (r.status === 'truncated') stats.truncated++;
      } catch (err) {
        stats.board_errors++;
        log(`  ${b.platform}/${b.token}: saving failed: ${err.message}`);
      }
    });

    const pageFilter = only ? 'WHERE company_id = ANY($1)' : '';
    const { rows: pages } = await pool.query(
      `SELECT company_id, url, final_url, current_hash FROM careers_pages ${pageFilter} ORDER BY company_id`,
      only ? [only] : [],
    );
    await runPool(pages, concurrency, async (p) => {
      stats.pages++;
      const r = await scanCareersPage(pool, p, day);
      if (r === 'changed') stats.pages_changed++;
      if (r === 'error') stats.page_errors++;
    });

    stats.seconds = Math.round((Date.now() - started) / 1000);
    await pool.query(`UPDATE scan_runs SET finished_at = now(), status = 'done', stats = $2 WHERE id = $1`, [run.id, stats]);
    return stats;
  } catch (err) {
    stats.error = err.message;
    await pool.query(`UPDATE scan_runs SET finished_at = now(), status = 'failed', stats = $2 WHERE id = $1`, [run.id, stats]);
    throw err;
  }
}
