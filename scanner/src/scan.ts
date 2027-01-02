// The scan (hourly in deploy/): read every active job board and careers page, and record what changed.
// No Claude and no API key here (PROJECT.md §15.2).

import crypto from 'node:crypto';
import { fetchJobs, type ReadJobs } from './ats/index.ts';
import { getHtml, pool as runPool } from './http.ts';
import { htmlToText } from './text.ts';
import { datedByItsPage, extractPageRoles, landedOn, redirectedHome, zohoDate, type ReadRole } from './pageroles.ts';
import { readOfficePolicies, type OfficePolicy } from './catalog.ts';
import { parseFeed } from './enrich.ts';
import { tx } from './db.ts';
import { safeJson, storedFacts } from './facts.ts';
import { storedMeaning } from './meaning.ts';
import { RETENTION, prune, type Pruned } from './retention.ts';
import { one } from './sure.ts';
import type { Day, Workplace } from '../../web/types.ts';
import type { BoardPosting, PageRoleRow, Pool, Queryable } from './types.ts';

/** What applyBoardScan did with a board's list. */
export interface BoardScan {
  seen: number;
  opened: number;
  changed: number;
  reopened: number;
  closed: number;
  status: string;
}
/** A scan's numbers, saved on scan_runs.stats. The optional ones come in as the scan goes on. */
export interface ScanStats extends Omit<BoardScan, 'status'> {
  day: Day;
  boards: number;
  board_errors: number;
  suspect_empty: number;
  suspect_drop: number;
  truncated: number;
  pages: number;
  pages_changed: number;
  page_errors: number;
  pages_gone?: number;
  feeds?: number;
  news?: number;
  feed_errors?: number;
  seconds?: number;
  /** What retention.ts deleted after this scan: once a day. */
  pruned?: Pruned;
  error?: string;
}
export interface ScanOptions {
  /** Company ids to scan; null scans everything. */
  only?: string[] | null;
  concurrency?: number;
  log?: (line: string) => void;
  wait?: boolean;
  startedBy?: string;
  /** Reads a board's list (the tests give their own). */
  read?: (platform: string, token: string) => Promise<ReadJobs>;
}
/** A careers page to read, as careers_pages holds it. */
export interface PageToScan { company_id: string; url: string; final_url?: string | null; current_hash?: string | null; roles?: PageRoleRow[] | null }
export type PageScan = 'changed' | 'same' | 'gone' | 'error';
interface BoardState { consecutive_empty: number | null; last_empty: Date | null; baselined_at: Date | null; suspect_drop: Date | null }
interface KnownPosting {
  id: string;
  external_id: string;
  title: string;
  url: string | null;
  location: string | null;
  departments: string[] | null;
  workplace: Workplace | null;
  content_hash: string;
  closed_on: Day | null;
  last_seen: Day;
  posted_text: string | null;
  posted_read: Day | null;
}

// A board that drops from several openings to none is more likely broken than empty.
// Postings are only closed once it has stayed empty this many nights in a row.
export const EMPTY_NIGHTS_BEFORE_CLOSING = 3;
const SUSPECT_EMPTY_MIN_OPEN = 3;
// A sizeable board that suddenly lists less than half of its open postings was more likely read
// in part than emptied (#239). Nothing closes until a read a night later says the same.
const SUSPECT_DROP_MIN_OPEN = 20;
// Scans run every hour, so "a night later" is a time apart, not another date: 23:30 and 00:30 are one outage (#486).
// A little under a day, for a scan that runs once a day and not always at the same minute.
const NIGHT_MS = 20 * 3_600_000;
// A list cut short cannot say what closed. A posting not seen in it for this long is closed (#238).
export const TRUNCATED_EXPIRE_DAYS = 30;
const MAX_PAGE_TEXT = 300_000;

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const cleanText = <T extends string | null | undefined>(s: T): T => (s === null || s === undefined ? s : String(s).replace(/\u0000/g, '')) as T;
const cleanJson = (v: Record<string, unknown> | null): Record<string, unknown> | null => (v === null || v === undefined ? null : JSON.parse(safeJson(v)));
/** What went wrong, for a text column: PostgreSQL takes no NUL there, and a message may quote the reply. */
const errorText = (err: unknown): string => cleanText(String((err as Error | null)?.message ?? err)).slice(0, 500);
const sameArr = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * What a careers page is compared by. Numbers and long hex tokens are masked, since pages
 * change them on every load (counters, prices, CSRF tokens) and those changes would
 * otherwise send unchanged pages to Claude. The stored text is the real text.
 */
export function comparablePageText(text: string): string {
  return text.replace(/\b[0-9a-f]{16,}\b/gi, '#').replace(/\d+(?:[.,]\d+)*/g, '#');
}

export function contentHash(job: Pick<Partial<BoardPosting>, 'title' | 'location' | 'workplace' | 'description'>): string {
  return sha256(JSON.stringify([cleanText(job.title ?? ''), cleanText(job.location ?? ''), cleanText(job.workplace ?? null), cleanText(job.description ?? '')]));
}

/** Today's date as YYYY-MM-DD in SCAN_TZ (default UTC). */
export function scanDay(date = new Date(), timeZone = process.env.SCAN_TZ || 'UTC'): Day {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

/**
 * Records one board's current job list for `day`. `jobs` is the normalized list from an adapter.
 * Returns counts of what happened. Safe to run twice on the same day: unchanged postings
 * produce no events. `at` is when the list was read: noon of the day, unless it is given.
 */
export async function applyBoardScan(client: Queryable, { boardId, jobs, day, at = new Date(`${day}T12:00:00Z`), runId = null, truncated = false }: { boardId: number; jobs: BoardPosting[]; day: Day; at?: Date; runId?: number | null; truncated?: boolean }): Promise<BoardScan> {
  const counts: BoardScan = { seen: 0, opened: 0, changed: 0, reopened: 0, closed: 0, status: 'ok' };

  // The same id twice in one feed (Rippling lists a job once per location) counts once.
  const byId = new Map<string, BoardPosting>();
  for (const j of jobs) {
    const ext = cleanText(String(j.externalId));
    if (!byId.has(ext)) byId.set(ext, j);
  }
  counts.seen = byId.size;

  // Lock the board row BEFORE reading postings so concurrent scans cannot read a stale snapshot.
  const { rows: [board] } = await client.query<BoardState>(
    // A day without its time was written by the version before the times were kept, and so was one whose time is days
    // older than it: it counts from its end.
    `SELECT consecutive_empty, baselined_at,
            CASE WHEN last_empty_at > last_empty_day - 2 THEN last_empty_at ELSE last_empty_day + 1 END AS last_empty,
            CASE WHEN suspect_drop_at > suspect_drop_day - 2 THEN suspect_drop_at ELSE suspect_drop_day + 1 END AS suspect_drop
       FROM boards WHERE id = $1 FOR UPDATE`,
    [boardId],
  );

  const { rows: existing } = await client.query<KnownPosting>(
    `SELECT id, external_id, title, url, location, departments, workplace, content_hash, closed_on, last_seen,
            raw->>'postedOn' AS posted_text, raw->>'postedReadOn' AS posted_read FROM postings WHERE board_id = $1`,
    [boardId],
  );
  const known = new Map(existing.map((r) => [r.external_id, r]));
  // The first read of a board is its initial inventory, not new openings (issue #131).
  const baseline = !board?.baselined_at;
  const openBefore = existing.filter((r) => !r.closed_on).length;

  const nightAfter = (t: Date | null | undefined) => !!t && at.getTime() - t.getTime() >= NIGHT_MS;
  const sameNight = !!board?.last_empty && !nightAfter(board.last_empty);
  const nextEmpty = byId.size === 0
    ? (sameNight ? (board?.consecutive_empty || 1) : (board?.consecutive_empty ?? 0) + 1)
    : 0;
  // The time of the empty read that counted, not of every one since: an hourly scan would push it along for ever.
  const emptyAt = byId.size ? null : sameNight ? board?.last_empty ?? at : at;

  if (byId.size === 0 && openBefore >= SUSPECT_EMPTY_MIN_OPEN) {
    if (nextEmpty < EMPTY_NIGHTS_BEFORE_CLOSING) {
      await client.query(
        `UPDATE boards SET last_scanned_at = now(), last_status = 'suspect_empty', last_error = null,
           last_job_count = 0, consecutive_errors = 0, consecutive_empty = $2, last_empty_day = $3, last_empty_at = $4,
           suspect_drop_day = null, suspect_drop_at = null WHERE id = $1`,
        [boardId, nextEmpty, day, emptyAt],
      );
      return { ...counts, status: 'suspect_empty' };
    }
  }

  // What disappeared is closed below. From a list cut short, only what has not been seen for a long time.
  let gone = existing.filter((r) => !r.closed_on && !byId.has(r.external_id));
  const oldest = new Date(Date.parse(day) - TRUNCATED_EXPIRE_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (truncated) gone = gone.filter((r) => r.last_seen < oldest);
  const bigDrop = !truncated && byId.size > 0 && openBefore >= SUSPECT_DROP_MIN_OPEN && gone.length > openBefore / 2;
  const suspectDrop = bigDrop && !nightAfter(board?.suspect_drop);
  // Asked before anything is written: a list that may be partial changes nothing at all (#360).
  if (suspectDrop) {
    await client.query(
      `UPDATE boards SET last_scanned_at = now(), last_status = 'suspect_drop', last_error = null, last_job_count = $2,
         consecutive_errors = 0, consecutive_empty = 0, last_empty_day = null, last_empty_at = null,
         suspect_drop_day = coalesce(suspect_drop_day, $3), suspect_drop_at = $4 WHERE id = $1`,
      [boardId, byId.size, day, board?.suspect_drop ?? at],
    );
    return { ...counts, status: 'suspect_drop' };
  }

  const event = (postingId: string, kind: string, detail: Record<string, unknown> | null = null) => client.query(
    'INSERT INTO posting_events (posting_id, run_id, day, kind, detail) VALUES ($1, $2, $3, $4, $5)',
    [postingId, runId, day, kind, detail && safeJson(detail)],
  );
  const unchanged: string[] = [];

  for (const [externalId, j] of byId) {
    const title = cleanText(j.title ?? '');
    const url = j.url != null ? cleanText(j.url) : null;
    const location = cleanText(j.location ?? '');
    const departments = (j.departments ?? []).map((d) => cleanText(d)).filter(Boolean);
    const workplace = j.workplace != null ? cleanText(j.workplace) : null;
    const description = cleanText(j.description ?? '');
    const hash = contentHash({ title, location, workplace, description });
    const raw = cleanJson(j.raw ?? null);
    const prev = known.get(externalId);
    // "Posted 3 Days Ago" means nothing without the day it was read. The first pair is kept, so an
    // edit does not move the date; a posting that comes back is read afresh (#242).
    if (raw?.postedOn) {
      const keep = prev && !prev.closed_on && prev.posted_text && prev.posted_read;
      raw.postedOn = keep ? prev.posted_text : raw.postedOn;
      raw.postedReadOn = keep ? prev.posted_read : day;
    }
    const fields = [title, url, location, departments, workplace, description, hash, j.postedAt ?? null, raw];
    const facts = () => [...storedFacts({ title, location, workplace, description }, hash), ...storedMeaning(description, hash)];

    if (!prev) {
      const added = one(await client.query<{ id: string }>(
        `INSERT INTO postings (board_id, external_id, title, url, location, departments, workplace, description, content_hash, posted_at, raw, first_seen, last_seen, facts, skills, skills_key, meaning, meaning_key, baseline)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
        [boardId, externalId, ...fields, day, ...facts(), baseline],
      ));
      // From a cut-short list, "new" may only mean "inside the 2,000 read this time",
      // so these openings are marked for trends to leave out.
      await event(added.id, 'opened', truncated ? { truncated_read: true } : null);
      counts.opened++;
      continue;
    }

    const reopened = prev.closed_on !== null;
    const changed = prev.content_hash !== hash;
    if (!reopened && !changed) {
      const metaChanged = (prev.url ?? null) !== url || !sameArr(prev.departments ?? [], departments);
      if (metaChanged) {
        await client.query(
          `UPDATE postings SET url = $2, departments = $3, posted_at = COALESCE($4, posted_at), raw = $5, last_seen = GREATEST(last_seen, $6::date)
           WHERE id = $1`,
          [prev.id, url, departments, j.postedAt ?? null, raw, day],
        );
      } else {
        unchanged.push(prev.id);
      }
      continue;
    }
    await client.query(
      `UPDATE postings SET title = $2, url = $3, location = $4, departments = $5, workplace = $6, description = $7,
         content_hash = $8, posted_at = COALESCE($9, posted_at), raw = $10, last_seen = $11, closed_on = null,
         reopened_count = reopened_count + $12, facts = $13, skills = $14, skills_key = $15, meaning = $16, meaning_key = $17
       WHERE id = $1`,
      [prev.id, ...fields, day, reopened ? 1 : 0, ...facts()],
    );
    const detail: Record<string, unknown> | null = changed ? {
      title: prev.title !== title ? { from: prev.title, to: title } : undefined,
      location: (prev.location ?? '') !== location ? { from: prev.location ?? '', to: location } : undefined,
      workplace: (prev.workplace ?? null) !== workplace ? { from: prev.workplace ?? null, to: workplace } : undefined,
      description: undefined,
    } : null;
    if (detail && !detail.title && !detail.location && !detail.workplace) detail.description = true;
    if (reopened) {
      const reopenDetail = truncated ? { ...(detail ?? {}), truncated_read: true } : detail;
      await event(prev.id, 'reopened', reopenDetail);
      counts.reopened++;
    } else {
      await event(prev.id, 'changed', detail);
      counts.changed++;
    }
  }

  if (unchanged.length) {
    await client.query('UPDATE postings SET last_seen = $2 WHERE id = ANY($1::bigint[]) AND last_seen < $2', [unchanged, day]);
  }

  if (gone.length) {
    await client.query('UPDATE postings SET closed_on = $2 WHERE id = ANY($1::bigint[])', [gone.map((r) => r.id), day]);
    for (const r of gone) await event(r.id, 'closed', truncated ? { truncated_read: true } : null);
    counts.closed = gone.length;
  }
  counts.status = truncated ? 'truncated' : 'ok';
  await client.query(
    `UPDATE boards SET last_scanned_at = now(), last_ok_at = now(), baselined_at = coalesce(baselined_at, now()), last_status = $2,
       last_error = null, last_job_count = $3, consecutive_errors = 0, consecutive_empty = $4, last_empty_day = $5, last_empty_at = $6,
       suspect_drop_day = null, suspect_drop_at = null WHERE id = $1`,
    [boardId, counts.status, byId.size, nextEmpty, byId.size === 0 ? day : null, emptyAt],
  );
  return counts;
}

/**
 * One line of a board's read history (issue #160): which nights it was read, and how. A failed
 * write here never fails the scan; the month view then says the day was not recorded.
 */
export async function recordRead(client: Queryable, boardId: number, runId: number | null | undefined, day: Day, status: string, jobCount: number | null): Promise<void> {
  if (runId === null || runId === undefined) return;
  await client.query(
    `INSERT INTO board_reads (board_id, run_id, day, status, job_count) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (board_id, run_id) DO UPDATE SET status = EXCLUDED.status, job_count = EXCLUDED.job_count`,
    [boardId, runId, day, status, jobCount],
  ).catch(() => {});
}

/**
 * A failed read: last_scanned_at is the attempt; last_ok_at keeps the last good read. A big drop seen
 * before it is no longer confirmed by the next one: the two must follow each other (#360).
 */
export async function recordBoardError(client: Queryable, boardId: number, err: unknown): Promise<void> {
  await client.query(
    `UPDATE boards SET last_scanned_at = now(), last_status = 'error', last_error = $2,
       consecutive_errors = consecutive_errors + 1, suspect_drop_day = null, suspect_drop_at = null WHERE id = $1`,
    [boardId, errorText(err)],
  );
}

/**
 * Stores a careers page's text when it changed. A page that cannot be read, or not be saved, is an
 * 'error' of its own: it must not end the scan for everyone else (#454).
 */
export async function scanCareersPage(pool: Pool, page: PageToScan, day: Day): Promise<PageScan> {
  try {
    return await readCareersPage(pool, page, day);
  } catch (err) {
    await pool.query(
      `UPDATE careers_pages SET last_fetched_at = now(), last_status = 'error', last_error = $2 WHERE company_id = $1`,
      [page.company_id, errorText(err)],
    ).catch(() => {});
    return 'error';
  }
}

/** How many roles of one careers page are looked up for their day in one scan; the rest follow in the next ones. */
const DATES_PER_SCAN = 40;
/** Puts the day each role was opened on it, from its own page where the list leaves it out (#503). Each is read once. */
async function dateRoles(roles: ReadRole[], before: PageRoleRow[]): Promise<void> {
  const known = new Map(before.filter((r) => r?.url && r.posted !== undefined).map((r) => [r.url, r.posted]));
  const open: ReadRole[] = [];
  for (const r of roles) {
    if (r.posted !== undefined || !datedByItsPage(r)) continue;
    if (known.has(r.url)) r.posted = known.get(r.url); else open.push(r);
  }
  await runPool(open.slice(0, DATES_PER_SCAN), 4, async (r) => {
    // One that cannot be read now has no day yet, and is tried again in the next scan.
    try { if (r.url) r.posted = zohoDate((await getHtml(r.url)).html); } catch { /* not known */ }
  });
}

/** What the employer's own pages say about the office, for postings that leave it out (data/office_policies.json, #508). */
export function withOfficePolicy<J extends BoardPosting>(jobs: J[], policy: OfficePolicy | undefined): J[] {
  if (!policy) return jobs;
  for (const j of jobs) if (!j.workplace && !/\bremote\b/i.test(`${j.title} ${j.location ?? ''}`)) j.workplace = policy.workplace;
  return jobs;
}

async function readCareersPage(pool: Pool, page: PageToScan, day: Day): Promise<PageScan> {
  const { html, finalUrl, cut } = await getHtml(page.final_url || page.url);
  // A careers address that now sends you to the front page has no careers page behind it
  // (issue #51): say so instead of watching the front page. Where it led is not kept, so the next scan
  // tries the careers address itself again (#246).
  if (redirectedHome(page.url, finalUrl)) {
    await pool.query(
      `UPDATE careers_pages SET last_fetched_at = now(), last_status = 'gone', final_url = null,
         last_error = 'The careers address now leads to the front page', roles = null, roles_none = null, roles_method = null
       WHERE company_id = $1`,
      [page.company_id],
    );
    return 'gone';
  }
  const text = cleanText(htmlToText(html)).slice(0, MAX_PAGE_TEXT);
  let found = extractPageRoles(html, finalUrl, day);
  // "No openings" in the part that was read says nothing about the part that was not (#455).
  if (cut && found.none) found = { roles: null, none: false, method: null };
  if (found.roles) await dateRoles(found.roles, page.roles ?? []);
  const hash = sha256(comparablePageText(text));
  return tx(pool, async (c) => {
    const changed = hash !== page.current_hash;
    if (changed) {
      await c.query(
        `INSERT INTO page_snapshots (company_id, day, content_hash, text) VALUES ($1, $2, $3, $4)
         ON CONFLICT (company_id, content_hash) DO UPDATE SET day = EXCLUDED.day, text = EXCLUDED.text`,
        [page.company_id, day, hash, text],
      );
    }
    await c.query(
      `UPDATE careers_pages SET last_fetched_at = now(), last_ok_at = now(), last_status = 'ok', last_error = null, final_url = $2,
         current_hash = $3, changed_on = CASE WHEN $4 THEN $5::date ELSE changed_on END,
         roles = $6, roles_none = $7, roles_method = $8
       WHERE company_id = $1`,
      [page.company_id, landedOn(page.url, finalUrl), hash, changed, day, found.roles && safeJson(found.roles), found.none, found.method],
    );
    return changed ? 'changed' : 'same';
  });
}

const NEWS_DAYS = 180;
const NEWS_PER_FEED = 10;

/** Reads one feed and saves its recent items; returns how many were new. */
export async function scanFeed(pool: Queryable, { company_id: companyId, feed }: { company_id: string; feed: string }, day: Day): Promise<number> {
  const { html, finalUrl } = await getHtml(feed, { maxBytes: 2_000_000, timeoutMs: 15000 });
  const items = parseFeed(html, finalUrl);
  if (!items) throw new Error('not a feed');
  const cutoff = new Date(Date.parse(day) - NEWS_DAYS * 86400000).toISOString().slice(0, 10);
  const recent = items.filter((i) => i.published && i.published >= cutoff && i.published <= day)
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? '')).slice(0, NEWS_PER_FEED);
  let added = 0;
  for (const i of recent) {
    const { rowCount } = await pool.query(
      `INSERT INTO company_news (company_id, url, title, published_on, feed, first_seen) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (company_id, url) DO UPDATE SET title = EXCLUDED.title WHERE company_news.title IS DISTINCT FROM EXCLUDED.title`,
      [companyId, cleanText(i.url), cleanText(i.title), i.published, feed, day],
    );
    added += rowCount ?? 0;
  }
  return added;
}

// Only one scan runs at a time, whether the hourly timer or the owner started it.
const SCAN_LOCK = 4_202_602;
export class ScanBusy extends Error {
  constructor() { super('A scan is already running'); }
}

/**
 * Scans every active board and careers page (or only those of the given company ids).
 * Returns the run's stats, which are also saved on scan_runs. With `wait` it waits for a
 * scan already running to finish; without, it throws ScanBusy.
 */
export async function runScan(pool: Pool, { only = null, concurrency = 8, log = console.log, wait = false, startedBy = 'timer', read = fetchJobs }: ScanOptions = {}): Promise<ScanStats> {
  const lock = await pool.connect();
  try {
    if (wait) await lock.query('SELECT pg_advisory_lock($1)', [SCAN_LOCK]);
    else if (!(await lock.query('SELECT pg_try_advisory_lock($1) AS ok', [SCAN_LOCK])).rows[0].ok) throw new ScanBusy();
    try {
      return await scanLocked(pool, { only, concurrency, log, startedBy, read });
    } finally {
      await lock.query('SELECT pg_advisory_unlock($1)', [SCAN_LOCK]).catch(() => {});
    }
  } finally {
    lock.release();
  }
}

async function scanLocked(pool: Pool, { only, concurrency, log, startedBy, read }: Required<Omit<ScanOptions, 'wait'>>): Promise<ScanStats> {
  const day = scanDay();
  // This scan holds the lock, so a run still marked running was killed (#244).
  await pool.query(`UPDATE scan_runs SET finished_at = now(), status = 'failed', stats = coalesce(stats, '{}'::jsonb) || '{"error": "interrupted"}' WHERE status = 'running'`);
  const run = one(await pool.query<{ id: number }>(
    'INSERT INTO scan_runs (day, only_companies, started_by) VALUES ($1, $2, $3) RETURNING id', [day, only, startedBy],
  ));
  const stats: ScanStats = { day, boards: 0, board_errors: 0, suspect_empty: 0, suspect_drop: 0, truncated: 0, seen: 0, opened: 0, changed: 0, reopened: 0, closed: 0, pages: 0, pages_changed: 0, page_errors: 0 };
  const started = Date.now(), policies = readOfficePolicies();

  try {
    const filter = only ? 'AND b.id IN (SELECT board_id FROM board_companies WHERE company_id = ANY($1))' : '';
    const { rows: boards } = await pool.query<{ id: number; platform: string; token: string }>(
      `SELECT b.id, b.platform, b.token FROM boards b WHERE b.active ${filter} ORDER BY b.id`,
      only ? [only] : [],
    );
    await runPool(boards, concurrency, async (b) => {
      stats.boards++;
      let jobs: ReadJobs;
      try {
        jobs = await read(b.platform, b.token);
        withOfficePolicy(jobs, policies[`${b.platform}:${b.token}`]);
      } catch (err) {
        stats.board_errors++;
        await recordBoardError(pool, b.id, err);
        await recordRead(pool, b.id, run.id, day, 'error', null);
        log(`  ${b.platform}/${b.token}: ${(err as Error).message}`);
        return;
      }
      try {
        const r = await tx(pool, (c) => applyBoardScan(c, { boardId: b.id, jobs, day, at: new Date(), runId: run.id, truncated: jobs.truncated }));
        for (const k of ['seen', 'opened', 'changed', 'reopened', 'closed'] as const) stats[k] += r[k];
        if (r.status === 'suspect_empty') stats.suspect_empty++;
        if (r.status === 'suspect_drop') stats.suspect_drop++;
        if (r.status === 'truncated') stats.truncated++;
        await recordRead(pool, b.id, run.id, day, r.status, r.seen);
      } catch (err) {
        stats.board_errors++;
        await recordBoardError(pool, b.id, err).catch(() => {});
        await recordRead(pool, b.id, run.id, day, 'error', null);
        log(`  ${b.platform}/${b.token}: saving failed: ${(err as Error).message}`);
      }
    });

    const pageFilter = only ? 'WHERE company_id = ANY($1)' : '';
    const { rows: pages } = await pool.query<PageToScan>(
      `SELECT company_id, url, final_url, current_hash, roles FROM careers_pages ${pageFilter} ORDER BY company_id`,
      only ? [only] : [],
    );
    await runPool(pages, concurrency, async (p) => {
      stats.pages++;
      const r = await scanCareersPage(pool, p, day);
      if (r === 'changed') stats.pages_changed++;
      if (r === 'error') stats.page_errors++;
      if (r === 'gone') stats.pages_gone = (stats.pages_gone ?? 0) + 1;
    });

    // News and releases from each company's feeds (issue #67). A failed feed only costs its news.
    const newsFilter = only ? 'AND id = ANY($1)' : '';
    const { rows: feeds } = await pool.query<{ company_id: string; feed: string }>(
      `SELECT id AS company_id, jsonb_array_elements_text(links->'feeds') AS feed FROM companies
        WHERE removed_at IS NULL AND jsonb_typeof(links->'feeds') = 'array' ${newsFilter}`,
      only ? [only] : [],
    );
    stats.feeds = feeds.length;
    stats.news = 0;
    await runPool(feeds, concurrency, async (f) => {
      try { const n = await scanFeed(pool, f, day); stats.news = (stats.news ?? 0) + n; } catch (err) {
        stats.feed_errors = (stats.feed_errors ?? 0) + 1;
        log(`  feed ${f.feed}: ${(err as Error).message}`);
      }
    });

    stats.seconds = Math.round((Date.now() - started) / 1000);
    await pool.query(`UPDATE scan_runs SET finished_at = now(), status = 'done', stats = $2 WHERE id = $1`, [run.id, safeJson(stats)]);
    // The scan is over and counts as done; what is deleted now cannot fail it.
    if (!only) {
      const pruned = await prune(pool, { runId: run.id, stats, ...RETENTION, log }).catch((err) => log(`  old rows were not deleted: ${(err as Error).message}`));
      if (pruned) stats.pruned = pruned;
    }
    return stats;
  } catch (err) {
    stats.error = (err as Error).message;
    await pool.query(`UPDATE scan_runs SET finished_at = now(), status = 'failed', stats = $2 WHERE id = $1`, [run.id, safeJson(stats)]);
    throw err;
  }
}
