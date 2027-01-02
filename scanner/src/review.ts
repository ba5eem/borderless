// The owner's review queue (issues #144 and #162). Owner only: nothing here is read by a public
// endpoint, and nothing about visitors is collected.
//
// Employers research finds wait in employer_candidates until the owner approves them (#144).
// Each is checked against its own website (discovery, the same public first-party check every
// company gets); only one with a job board or careers page there can be approved. One that
// cannot be read stays pending and is tried again later. Finding an employer again, under its
// name or its website, never makes a second row.
//
// The queue also lists what needs the owner's eye on the public list (#162), found each time
// from the tables that hold it: weak or conflicting worldwide evidence, boards and careers pages
// that keep failing, culture links that no longer open, listing reports, and research imports
// from before the queue. review_items remembers when each problem was first seen and what the
// owner decided (corrected, verified, deferred), with the evidence before a correction.

import { slug, BadInput, NotFound, Conflict, newCompanyRecord } from './admin.ts';
import { TRACKED_UNTIL } from './api.ts';
import { applyOverride, boardEntry } from './discover.ts';
import { safeJson } from './facts.ts';
import { isHomepage } from './pageroles.ts';
import { BLOCKED } from './curate.ts';
import { scanDay } from './scan.ts';
import { staleUpTo } from '../../web/age.ts';
import { getHtml, pool } from './http.ts';
import { REASONS as REPORT_REASONS } from './reports.ts';
import { itemAt, one } from './sure.ts';
import type { NewCompanyInput, WorldwideInput } from './admin.ts';
import type { Discovery } from './discover.ts';
import type { BoardEntry, BoardOverride, CompanyLinks, FetchOptions, Pool, SeedCompany } from './types.ts';
import type { Day, IsoTime, WorldwideLabel } from '../../web/types.ts';

export type ReviewKind = 'employer' | 'import' | 'evidence' | 'board' | 'page' | 'culture' | 'report';
export type Resolution = 'corrected' | 'verified' | 'rechecked' | 'wont_fix';
/** What the last check of a research find's own site said. */
export type CheckState = 'unchecked' | 'checking' | 'confirmed' | 'guess' | 'no_source' | 'unreachable';
/** A row of employer_candidates. */
export interface CandidateRow {
  id: string;
  name: string;
  website: string;
  host: string;
  status: 'pending' | 'approved' | 'rejected';
  check_state: CheckState;
  discovery: BoardEntry | null;
  last_error: string | null;
  checks: number;
  checked_at: Date | null;
  next_check_at: Date | null;
  seen: number;
  first_seen: Date;
  last_seen: Date;
  decided_at: Date | null;
  reason: string | null;
  company_id: string | null;
}
/** A row of review_items. */
export interface ReviewRow {
  key: string;
  kind: ReviewKind;
  company_id: string | null;
  state: 'open' | 'deferred' | 'resolved';
  signature: string | null;
  defer_until: Day | null;
  resolution: string | null;
  note: string | null;
  previous: unknown;
  detail: CultureFailure | null;
  opened_at: Date;
  resolved_at: Date | null;
  updated_at: Date;
}
interface CultureFailure { url: string; error: string; on: Day }
export interface CompanyRef { id?: string; name: string; website?: string | null }
/** One problem in the queue, as found now. */
export interface ReviewItem {
  key: string;
  kind: ReviewKind;
  companyId: string | null;
  candidateId?: string;
  cause: string;
  title: string;
  company: CompanyRef | null;
  companies?: CompanyRef[];
  detail: string;
  warning?: string;
  sources: { label: string; url?: string | null }[];
  issue?: { number: number; url: string } | null;
  canApprove?: boolean;
  since: Day | null;
  /** What the problem looks like now: a resolved one with another signature comes back. */
  signature: string;
  weight: number;
  current?: { status?: string | null; confidence?: string | null; culture?: string | null };
}
export type OpenItem = ReviewItem & { openedAt: Day; note: string | null };
export type DeferredItem = OpenItem & { deferUntil: Day };
export interface ReviewGroup { kind: ReviewKind; cause: string; items: OpenItem[] }
export interface CultureJob { startedAt: IsoTime; done: number; total: number; broken: number; error?: string }
interface Settlement {
  state?: ReviewRow['state'];
  resolution?: string | null;
  note?: string | null;
  signature?: string | null;
  previous?: unknown;
  deferUntil?: Day | null;
}
/** What the review queue needs of the admin (admin.ts). */
export interface ReviewOptions {
  discover: (company: SeedCompany, override: BoardOverride | null) => Promise<Discovery>;
  sync: (db: Pool) => Promise<unknown>;
  note: (action: string, target: string | null, detail?: unknown) => Promise<unknown>;
  edit: (id: string, patch: Record<string, unknown>) => Promise<void>;
  addRecord: (record: SeedCompany, discovery?: BoardEntry | null) => Promise<{ id: string; done: Promise<void> }>;
  taken: (id: string) => Promise<boolean>;
  recheck: (id: string) => Promise<{ id: string; done: Promise<void> }>;
  setWorldwide: (id: string, input: WorldwideInput) => Promise<unknown>;
  overrideFor?: (id: string) => BoardOverride | null;
  fetchPage?: (url: string, opts?: FetchOptions) => Promise<{ finalUrl: string }>;
  now?: () => Date;
  log?: (message: unknown) => void;
  /** Told of checks that go on after the answer, so that a stop waits for them (#379). */
  track?: <T>(work: Promise<T>) => Promise<T>;
}
/** A filed listing report with what is known of its posting; all of that is null for a role from elsewhere. */
interface ReportRow {
  id: string;
  reason: string;
  note: string;
  title: string | null;
  issue_number: number | null;
  issue_url: string | null;
  created_at: Date;
  posting_id: string | null;
  posting_title: string | null;
  posting_url: string | null;
  closed_on: Day | null;
  tracked_until: Day | null;
  workplace: string | null;
  location: string | null;
  company_id: string | null;
  owner_label: WorldwideLabel | null;
}
export type Review = ReturnType<typeof createReview>;

export const KINDS: ReviewKind[] = ['employer', 'import', 'evidence', 'board', 'page', 'culture', 'report'];
export const RESOLUTIONS: Resolution[] = ['corrected', 'verified', 'rechecked', 'wont_fix'];
const RETRY_DAYS = [1, 3, 7, 14];
// A check may take this long, far more than its page reads can add up to. One still "checking"
// after it was cut off by a restart, and is started again (#379).
const CHECK_MINUTES = 30;
const MAX_DEFER_DAYS = 180;
// Flags that say the sources disagree about where the company hires.
const CONFLICT_FLAGS = new Set([
  'worldwide_region_but_source_policy_is_hybrid_review_needed',
  'worldwide_region_but_source_policy_is_remote_friendly_review_needed',
  'large_enterprise_remote_roles_often_country_specific',
]);

export const hostOf = (u: string | null | undefined) => { try { return new URL(u ?? '').hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const day = (d: Date | string | null | undefined): Day | null => (d ? new Date(d).toISOString().slice(0, 10) : null);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** The root cause of a board or page failure, from its last error. */
export function failureCause(error: string | null | undefined, status: string | null = null) {
  const e = String(error ?? '');
  if (status === 'suspect_empty') return 'Board reads empty';
  if (status === 'suspect_drop') return 'Board lost most of its roles';
  if (/HTTP (404|410)\b/.test(e)) return 'Gone (404)';
  if (/HTTP (401|403)\b/.test(e)) return 'Blocked (401/403)';
  if (/HTTP 429\b/.test(e)) return 'Rate limited (429)';
  if (/ENOTFOUND|certificate|EAI_AGAIN/i.test(e)) return 'Site unreachable';
  if (/HTTP 5\d\d|timed? ?out|aborted|ECONN|fetch failed/i.test(e)) return 'Server errors or timeouts';
  return 'Other errors';
}

/**
 * What a check of a research find's own site says: confirmed (a board or careers page found from
 * its site), guess (only a board guessed from its name), unreachable, or no_source.
 */
export function candidateState(entry: BoardEntry): 'confirmed' | 'guess' | 'unreachable' | 'no_source' {
  const own = (entry.boards ?? []).filter((b) => b.found_via !== 'name_probe');
  const page = entry.careers_page;
  if (own.length || (page && !isHomepage(page.final_url || page.url))) return 'confirmed';
  if ((entry.boards ?? []).length) return 'guess';
  if ((entry.errors ?? []).some((e) => BLOCKED.test(e))) return 'unreachable';
  return 'no_source';
}

/** Why a company's worldwide evidence is weak, or null when it is fine (#162). Stale is what the site shows as stale (#551). */
export function evidenceProblem(seed: Pick<SeedCompany, 'worldwide_hiring' | 'data_quality_flags'> | null | undefined, today: Day) {
  const wh = seed?.worldwide_hiring ?? {};
  if (wh.owner_check) return null;
  if ((seed?.data_quality_flags ?? []).some((f) => CONFLICT_FLAGS.has(f))) return 'Sources disagree';
  if (!wh.source_last_updated) return 'Undated evidence';
  if (String(wh.source_last_updated) <= staleUpTo(today)) return 'Evidence two years old or older';
  return null;
}

export function createReview(db: Pool, { discover, sync, note, edit, addRecord, taken, recheck, setWorldwide, overrideFor = () => null, fetchPage = getHtml, now = () => new Date(), log = console.error, track = (work) => work }: ReviewOptions = {} as ReviewOptions) {
  const checking = new Set<string>(); // candidate ids being checked
  let cultureJob: CultureJob | null = null, lastCultureJob: (CultureJob & { finishedAt: IsoTime }) | null = null;

  // ---------- employers research found (#144) ----------
  async function candidate(id: string) {
    const { rows: [c] } = await db.query<CandidateRow>('SELECT * FROM employer_candidates WHERE id = $1', [id]);
    if (!c) throw new NotFound('No such employer in the queue');
    return c;
  }

  /**
   * Queues an employer research found, or counts it again if it is already known. Only the name
   * and website are taken. Returns { id, state }: queued (new), pending, approved or rejected.
   */
  async function queueCandidate(input: Pick<NewCompanyInput, 'name' | 'website'> | null | undefined): Promise<{ id: string; state: string; done?: Promise<string> }> {
    const name = text(input?.name, 120);
    const id = slug(name);
    const website = (() => { try { const u = new URL(String(input?.website)); return /^https?:$/.test(u.protocol) ? u.origin + '/' : null; } catch { return null; } })();
    const host = website && hostOf(website);
    if (!id) throw new BadInput('Name needs at least one letter or digit');
    if (!host) throw new BadInput('Website is not a URL');
    const again = () => db.query<{ id: string; status: string }>(
      `UPDATE employer_candidates SET seen = seen + 1, last_seen = now() WHERE id = $1 OR host = $2 RETURNING id, status`, [id, host],
    );
    let { rows: [hit] } = await again();
    if (hit) return { id: hit.id, state: hit.status };
    const { rowCount } = await db.query(
      `INSERT INTO employer_candidates (id, name, website, host, next_check_at) VALUES ($1, $2, $3, $4, now()) ON CONFLICT DO NOTHING`,
      [id, name, website, host],
    );
    if (!rowCount) { ({ rows: [hit] } = await again()); return { id: hit?.id ?? id, state: hit?.status ?? 'pending' }; }
    const { done } = startCandidateCheck(id);
    return { id, state: 'queued', done };
  }

  /**
   * Checks a queued employer's own site in the background. The row is claimed first, with the time
   * it is free again in next_check_at: during a deploy two servers run side by side, and the new one
   * must not repeat a check the old one is still making (#379).
   */
  function startCandidateCheck(id: string) {
    if (checking.has(id)) throw new Conflict('Already checking this employer');
    checking.add(id);
    const done = track((async () => {
      const { rows: [c] } = await db.query<CandidateRow>(
        `UPDATE employer_candidates SET check_state = 'checking', next_check_at = now() + make_interval(mins => $2::int)
          WHERE id = $1 AND (check_state <> 'checking' OR next_check_at IS NULL OR next_check_at <= now()) RETURNING *`, [id, CHECK_MINUTES],
      );
      if (!c) return (await candidate(id)).check_state; // being checked elsewhere
      const record = newCompanyRecord({ name: c.name, website: c.website }, scanDay());
      let r: Discovery;
      const override = overrideFor(id); // what was ruled out by hand is not looked at (#391)
      try { r = await discover(record, override); } catch (err) { r = { boards: [], page: null, errors: [`discovery failed: ${(err as Error).message}`] }; }
      r = await applyOverride(r, override);
      const entry = boardEntry(record, r, scanDay());
      const state = candidateState(entry);
      const found = state === 'confirmed' || state === 'guess';
      // An employer that cannot be confirmed yet is tried again later, less often each time.
      const wait = RETRY_DAYS[Math.min(c.checks, RETRY_DAYS.length - 1)];
      await db.query(
        `UPDATE employer_candidates SET check_state = $2::text, discovery = CASE WHEN $3::boolean THEN $4::jsonb ELSE discovery END,
                last_error = $5, checks = checks + 1, checked_at = now(),
                next_check_at = CASE WHEN $2::text = 'confirmed' THEN NULL ELSE now() + make_interval(days => $6::int) END
          WHERE id = $1 AND check_state = 'checking'`,
        [id, state, found, safeJson(entry), found ? null : (entry.errors ?? []).slice(0, 3).join('; ').slice(0, 500) || null, wait],
      );
      return state;
    })().catch(async (err) => {
      log(err);
      await db.query(`UPDATE employer_candidates SET check_state = 'unreachable', last_error = $2 WHERE id = $1 AND check_state = 'checking'`, [id, err.message.slice(0, 500)]).catch(() => {});
      return 'unreachable';
    }).finally(() => checking.delete(id)));
    return { done };
  }

  /** Checks again the pending employers whose retry is due, and those whose check was cut off (the hourly job calls this). */
  async function retryDue({ limit = 20 } = {}) {
    const { rows } = await db.query<{ id: string }>(
      `SELECT id FROM employer_candidates WHERE status = 'pending' AND (next_check_at <= now() OR (check_state = 'checking' AND next_check_at IS NULL)) ORDER BY next_check_at LIMIT $1`, [limit],
    );
    const states: string[] = [];
    for (const r of rows) {
      const state = checking.has(r.id) ? 'checking' : await startCandidateCheck(r.id).done;
      if (state !== 'checking') states.push(state); // else another server took it first
    }
    return { checked: states.length, confirmed: states.filter((s) => s === 'confirmed').length };
  }

  async function recheckCandidate(id: string) {
    const c = await candidate(id);
    if (c.status !== 'pending') throw new Conflict('Only a pending employer is checked');
    if (c.check_state === 'checking' && c.next_check_at && c.next_check_at > now()) throw new Conflict('Already checking this employer');
    const r = startCandidateCheck(id);
    await note('recheck_employer', id);
    return { id, checking: true, done: r.done };
  }

  /** Puts a confirmed employer on the public list. Approving twice makes one company. */
  async function approve(id: string, input: { reason?: unknown } = {}) {
    const reason = text(input.reason, 500);
    const c = await candidate(id);
    if (c.status === 'approved') return { id, companyId: c.company_id, already: true };
    if (c.status !== 'pending') throw new Conflict('That employer was rejected; reopen it first');
    if (c.check_state !== 'confirmed') throw new BadInput('Not confirmed yet: no job board or careers page was found on its own site. Check again, or add it by hand if you know better.');
    // Claim it first, so two approvals at once add it once.
    const { rowCount } = await db.query(
      `UPDATE employer_candidates SET status = 'approved', decided_at = now(), reason = $2, company_id = id WHERE id = $1 AND status = 'pending' AND check_state = 'confirmed'`,
      [id, reason || null],
    );
    if (!rowCount) return { id, companyId: (await candidate(id)).company_id, already: true };
    // Already on the list under its id (added by hand meanwhile): one company, nothing added.
    if (await taken(id)) {
      await note('approve_employer', id, { merged: true });
      return { id, companyId: id, merged: true };
    }
    const on = scanDay();
    const record = newCompanyRecord({
      name: c.name, website: c.website, status: 'requires_verification', via: 'research',
      note: `Found through owner research; its own site checked and approved on ${on}. Worldwide hiring not yet checked.`,
    }, on);
    // Its own careers page is public and first-party; anything research returned is not kept.
    record.careers.careers_url = c.discovery?.careers_page?.url ?? null;
    record.research_review = { on, decision: 'approved' };
    let r: Awaited<ReturnType<typeof addRecord>>;
    try { r = await addRecord(record, { ...c.discovery, name: c.name, checked_on: on }); } catch (err) {
      await db.query(`UPDATE employer_candidates SET status = 'pending', decided_at = NULL, company_id = NULL, reason = $2 WHERE id = $1`, [id, c.reason]);
      throw err;
    }
    // On the list from here on: a failed log line does not take the approval back (#356).
    await note('approve_employer', id, { reason: reason || null }).catch(log);
    return { id, companyId: r.id, done: r.done };
  }

  async function reject(id: string, input: { reason?: unknown } = {}) {
    const reason = text(input.reason, 500);
    if (!reason) throw new BadInput('Say why it is rejected');
    const c = await candidate(id);
    if (c.status === 'approved') throw new Conflict('It is already on the list; remove the company instead');
    await db.query(`UPDATE employer_candidates SET status = 'rejected', decided_at = now(), reason = $2, next_check_at = NULL WHERE id = $1`, [id, reason]);
    await note('reject_employer', id, { reason });
    return { id, rejected: true };
  }

  /** Takes a rejected employer back into the queue and checks it again. */
  async function reopen(id: string) {
    const { rowCount } = await db.query(
      `UPDATE employer_candidates SET status = 'pending', decided_at = NULL, reason = NULL, next_check_at = now() WHERE id = $1 AND status = 'rejected'`, [id],
    );
    if (!rowCount) throw new NotFound('That employer is not rejected');
    await note('reopen_employer', id);
    return { id, pending: true, done: checking.has(id) ? null : startCandidateCheck(id).done };
  }

  /** The owner added a company by hand: a pending research find of it is settled. */
  async function settleCandidates(record: SeedCompany) {
    await db.query(
      `UPDATE employer_candidates SET status = 'approved', decided_at = now(), reason = 'Added by hand', company_id = $1, next_check_at = NULL
        WHERE status = 'pending' AND (id = $1 OR host = $2)`, [record.id, hostOf(record.website)],
    );
  }

  /** A research import from before the queue, reviewed: it follows the usual rules from now on. */
  async function confirmImport(companyId: string) {
    const { rows: [e] } = await db.query<{ added: SeedCompany }>('SELECT added FROM company_edits WHERE company_id = $1 AND added IS NOT NULL', [companyId]);
    if (!e || !String(e.added.added_via ?? '').startsWith('research')) throw new NotFound('Not a research import');
    await edit(companyId, { added: { ...e.added, research_review: { on: scanDay(), decision: 'kept' } } });
    await sync(db);
    await note('confirm_import', companyId);
    await settle(`import:${companyId}`, 'import', companyId, { resolution: 'verified' });
    return { id: companyId, reviewed: true };
  }

  // ---------- culture links (#162) ----------
  /** Opens each culture link once; ones that fail go in the queue, ones that work again leave it. */
  function checkCultureLinks({ only = null, concurrency = 6 }: { only?: string[] | null; concurrency?: number } = {}) {
    if (cultureJob) throw new Conflict('Already checking culture links');
    const job: CultureJob = cultureJob = { startedAt: now().toISOString(), done: 0, total: 0, broken: 0 };
    const finished = track((async () => {
      const { rows } = await db.query<{ id: string; url: string }>(
        `SELECT id, links->>'culture' AS url FROM companies WHERE removed_at IS NULL AND links->>'culture' IS NOT NULL ${only ? 'AND id = ANY($1)' : ''} ORDER BY id`,
        only ? [only] : [],
      );
      job.total = rows.length;
      await pool(rows, concurrency, async (r) => {
        let error: string | null = null;
        try {
          const { finalUrl } = await fetchPage(r.url, { timeoutMs: 15000, maxBytes: 200_000 });
          // A culture page that now lands on the front page is gone too.
          if (!isHomepage(r.url) && isHomepage(finalUrl)) error = `Now redirects to the front page (${finalUrl})`;
        } catch (err) { error = (err as Error).message; }
        job.done++;
        const key = `culture:${r.id}`;
        if (error) {
          job.broken++;
          const detail = { url: r.url, error: error.slice(0, 300), on: scanDay() };
          // One the owner settled comes back only for another link; one that had recovered by itself, whenever it breaks (#491).
          await db.query(
            `INSERT INTO review_items (key, kind, company_id, detail) VALUES ($1, 'culture', $2, $3)
             ON CONFLICT (key) DO UPDATE SET detail = EXCLUDED.detail, updated_at = now(),
               (state, opened_at, resolution, resolved_at) = (SELECT CASE WHEN back THEN 'open' ELSE review_items.state END, CASE WHEN back THEN now() ELSE review_items.opened_at END,
                 CASE WHEN back THEN NULL ELSE review_items.resolution END, CASE WHEN back THEN NULL ELSE review_items.resolved_at END
                 FROM (SELECT review_items.state = 'resolved' AND (review_items.resolution = 'recovered' OR review_items.signature IS DISTINCT FROM $4::text) AS back) x)`,
            [key, r.id, safeJson(detail), r.url],
          );
        } else {
          await db.query(
            `UPDATE review_items SET state = 'resolved', resolution = 'recovered', resolved_at = now(), signature = $2, updated_at = now()
              WHERE key = $1 AND state <> 'resolved'`, [key, r.url],
          );
        }
      });
    })().catch((err) => { job.error = err.message; log(err); }).finally(() => { lastCultureJob = { ...job, finishedAt: now().toISOString() }; cultureJob = null; }));
    return { job, done: finished };
  }

  // ---------- the queue (#162) ----------
  /** Every problem found now, each { key, kind, companyId, cause, signature, ... }. */
  async function found(): Promise<ReviewItem[]> {
    const [cos, boards, pages, culture, reports, cands] = await Promise.all([
      db.query<{ id: string; name: string; website: string | null; seed: SeedCompany | null; links: CompanyLinks | null; open: number; failed_check: BoardEntry['failed_check'] | null }>(`SELECT c.id, c.name, c.website, c.seed, c.links,
                       (SELECT count(*) FROM board_companies bc JOIN postings p ON p.board_id = bc.board_id AND p.closed_on IS NULL WHERE bc.company_id = c.id)::int AS open,
                       e.discovery->'failed_check' AS failed_check
                  FROM companies c LEFT JOIN company_edits e ON e.company_id = c.id WHERE c.removed_at IS NULL`),
      db.query<{ id: number; platform: string; token: string; last_status: string | null; last_error: string | null; consecutive_errors: number; consecutive_empty: number; last_ok_at: Date | null; companies: string[] }>(`SELECT b.id, b.platform, b.token, b.last_status, b.last_error, b.consecutive_errors, b.consecutive_empty, b.last_ok_at,
                       array_agg(bc.company_id ORDER BY bc.company_id) AS companies
                  FROM boards b JOIN board_companies bc ON bc.board_id = b.id
                 WHERE b.active AND (b.consecutive_errors >= 2 OR (b.last_status = 'suspect_empty' AND b.consecutive_empty >= 2) OR b.last_status = 'suspect_drop')
                 GROUP BY b.id`),
      db.query<{ company_id: string; url: string; final_url: string | null; last_error: string | null; last_ok_at: Date | null; last_fetched_at: Date | null }>(`SELECT p.company_id, p.url, p.final_url, p.last_error, p.last_ok_at, p.last_fetched_at FROM careers_pages p
                  JOIN companies c ON c.id = p.company_id AND c.removed_at IS NULL
                 WHERE p.last_status = 'error' AND (p.last_ok_at IS NULL OR p.last_ok_at < now() - interval '2 days')`),
      db.query<{ key: string; company_id: string; detail: CultureFailure | null; url: string | null }>(`SELECT r.key, r.company_id, r.detail, c.links->>'culture' AS url FROM review_items r JOIN companies c ON c.id = r.company_id AND c.removed_at IS NULL
                 WHERE r.kind = 'culture' AND r.state <> 'resolved'`),
      db.query<ReportRow>(`SELECT r.id, r.reason, r.note, r.title, r.issue_number, r.issue_url, r.created_at, r.posting_id,
                       p.title AS posting_title, p.url AS posting_url, p.closed_on, ${TRACKED_UNTIL} AS tracked_until, p.workplace, p.location,
                       (SELECT bc.company_id FROM board_companies bc WHERE bc.board_id = p.board_id ORDER BY bc.company_id LIMIT 1) AS company_id,
                       (SELECT l.result FROM labels l WHERE l.posting_id = p.id AND l.kind = 'worldwide' AND l.source = 'owner' ORDER BY l.created_at DESC LIMIT 1) AS owner_label
                  FROM listing_reports r LEFT JOIN postings p ON p.id = r.posting_id LEFT JOIN boards b ON b.id = p.board_id WHERE r.status = 'filed'`),
      db.query<CandidateRow>(`SELECT * FROM employer_candidates WHERE status = 'pending'`),
    ]);
    const co = new Map(cos.rows.map((c) => [c.id, c]));
    const ref = (id: string): CompanyRef => { const c = co.get(id); return c ? { id, name: c.name, website: c.website } : { id, name: id }; };
    const items: ReviewItem[] = [], today = scanDay();

    for (const c of cands.rows) {
      const d = c.discovery ?? {};
      items.push({
        key: `employer:${c.id}`, kind: 'employer', companyId: null, candidateId: c.id,
        cause: { checking: 'Being checked', unchecked: 'Not checked yet', confirmed: 'Confirmed on its own site', guess: 'Only a board guessed from its name', unreachable: 'Site could not be read', no_source: 'No job board or careers page found' }[c.check_state as CheckState] ?? c.check_state,
        title: c.name, company: { name: c.name, website: c.website },
        detail: [
          d.boards?.length ? `Board ${d.boards.map((b) => `${b.platform}/${b.token} (${b.open_jobs ?? '?'} open)`).join(', ')}` : null,
          d.careers_page ? `Careers page ${d.careers_page.final_url || d.careers_page.url}` : null,
          c.last_error ? `Last check: ${c.last_error}` : null,
          `Found ${c.seen}× since ${day(c.first_seen)}`,
          c.next_check_at && c.check_state !== 'checking' ? `next check ${day(c.next_check_at)}` : null,
        ].filter(Boolean).join(' · '),
        sources: [{ label: 'Website', url: c.website }, ...(d.careers_page ? [{ label: 'Careers page', url: d.careers_page.final_url || d.careers_page.url }] : [])],
        canApprove: c.check_state === 'confirmed', since: day(c.first_seen), signature: `${c.check_state}`, weight: c.check_state === 'confirmed' ? 1 : 0,
      });
    }

    for (const c of cos.rows) {
      const s: Partial<SeedCompany> = c.seed ?? {};
      if (s.added_by_owner && String(s.added_via ?? '').startsWith('research') && !s.research_review) {
        items.push({ key: `import:${c.id}`, kind: 'import', companyId: c.id, company: ref(c.id), cause: 'Imported by research before review',
          title: c.name, detail: `Added ${s.added_by_owner}; ${c.open} open roles. Kept until you review it.`, sources: [{ label: 'Website', url: c.website }],
          since: s.added_by_owner, signature: 'import', weight: c.open });
      }
      const why = evidenceProblem(s, today);
      if (why) {
        const wh = s.worldwide_hiring ?? {};
        items.push({ key: `evidence:${c.id}`, kind: 'evidence', companyId: c.id, company: ref(c.id), cause: why, title: c.name,
          detail: `${String(wh.status ?? 'no status').replace(/_/g, ' ')}, ${wh.confidence ?? 'unrated'} confidence, source dated ${wh.source_last_updated ?? 'never'} · ${c.open} open roles`,
          sources: (wh.evidence ?? []).slice(0, 3).filter((e) => e?.url).map((e) => ({ label: e.source_name || 'Evidence', url: e.url })),
          since: wh.source_last_updated ?? null, signature: `${wh.source_last_updated ?? ''}|${(s.data_quality_flags ?? []).filter((f) => CONFLICT_FLAGS.has(f)).join(',')}`, weight: c.open,
          current: { status: wh.status ?? null, confidence: wh.confidence ?? null } });
      }
      if (c.failed_check) {
        items.push({ key: `recheck:${c.id}`, kind: 'board', companyId: c.id, company: ref(c.id), cause: 'Re-check failed; last good kept', title: c.name,
          detail: (c.failed_check.errors ?? []).join('; ').slice(0, 300), warning: `The re-check on ${c.failed_check.on} could not read anything. The board or page that last worked is still used.`,
          sources: [{ label: 'Website', url: c.website }], since: c.failed_check.on, signature: c.failed_check.on, weight: c.open });
      }
    }

    for (const b of boards.rows) {
      const first = itemAt(b.companies, 0); // the query lists only boards that have one
      items.push({ key: `board:${b.platform}/${b.token.toLowerCase()}`, kind: 'board', companyId: first, company: ref(first), companies: b.companies.map(ref),
        cause: failureCause(b.last_error, b.last_error ? null : b.last_status), title: `${b.platform}/${b.token}`,
        detail: `${b.last_status}${b.consecutive_errors ? `, failed ${b.consecutive_errors} times in a row` : ''}${b.consecutive_empty >= 2 ? `, empty ${b.consecutive_empty} times` : ''}${b.last_error ? ` · ${String(b.last_error).slice(0, 200)}` : ''}`,
        warning: b.last_ok_at ? `Last read cleanly ${day(b.last_ok_at)}; its roles from then are still shown.` : 'Never read cleanly.',
        sources: [], since: day(b.last_ok_at), signature: day(b.last_ok_at) ?? 'never', weight: b.consecutive_errors });
    }
    for (const p of pages.rows) {
      items.push({ key: `page:${p.company_id}`, kind: 'page', companyId: p.company_id, company: ref(p.company_id), cause: failureCause(p.last_error), title: ref(p.company_id).name,
        detail: String(p.last_error ?? '').slice(0, 200), warning: p.last_ok_at ? `Last read cleanly ${day(p.last_ok_at)}.` : 'Never read cleanly.',
        sources: [{ label: 'Careers page', url: p.final_url || p.url }], since: day(p.last_ok_at), signature: day(p.last_ok_at) ?? 'never', weight: co.get(p.company_id)?.open ?? 0 });
    }
    for (const r of culture.rows) {
      // A link the owner or the weekly re-check changed since it failed is no longer the problem.
      const gone = r.detail;
      if (!gone || r.url !== gone.url) continue;
      items.push({ key: r.key, kind: 'culture', companyId: r.company_id, company: ref(r.company_id), cause: /HTTP (404|410)\b|front page|ENOTFOUND/.test(gone.error) ? 'Link is gone' : 'Link could not be read',
        title: ref(r.company_id).name, detail: gone.error, sources: [{ label: 'Culture link', url: gone.url }], since: gone.on, signature: gone.url, weight: 0, current: { culture: r.url } });
    }
    for (const r of reports.rows) {
      const state = r.posting_id == null ? 'A role from outside the database: check it by its link.'
        : r.closed_on ? `The role closed on ${day(r.closed_on)}.`
          : r.tracked_until ? `Its board is not read any more; last seen ${day(r.tracked_until)}.`
          : `Still open${r.workplace ? `, board says ${r.workplace}` : ''}${r.location ? ` (${r.location})` : ''}${r.owner_label ? `; your label: ${r.owner_label.scope}` : ''}.`;
      items.push({ key: `report:${r.id}`, kind: 'report', companyId: r.company_id, company: r.company_id ? ref(r.company_id) : null,
        cause: REPORT_REASONS[r.reason as keyof typeof REPORT_REASONS]?.label ?? r.reason, title: r.posting_title || r.title || 'Reported role',
        detail: `${r.note ? `“${r.note}” · ` : ''}Now: ${state}`, issue: r.issue_url && r.issue_number !== null ? { number: r.issue_number, url: r.issue_url } : null,
        sources: r.posting_url ? [{ label: 'Posting', url: r.posting_url }] : [], since: day(r.created_at), signature: `${day(r.closed_on) ?? ''}|${r.workplace ?? ''}|${r.owner_label?.scope ?? ''}`, weight: 1 });
    }
    return items;
  }

  /** The queue: open problems grouped by kind and cause, deferred ones, and the measures. */
  async function queue() {
    const items = await found();
    const { rows } = await db.query<ReviewRow>('SELECT * FROM review_items');
    const row = new Map(rows.map((r) => [r.key, r]));
    const today = scanDay();
    // First sight of a problem is remembered; a resolved one that changed since comes back.
    const fresh = items.filter((i) => !row.has(i.key));
    if (fresh.length) {
      await db.query(
        `INSERT INTO review_items (key, kind, company_id) SELECT * FROM unnest($1::text[], $2::text[], $3::text[]) ON CONFLICT (key) DO NOTHING`,
        [fresh.map((i) => i.key), fresh.map((i) => i.kind), fresh.map((i) => i.companyId ?? null)],
      );
    }
    const back = items.filter((i) => { const r = row.get(i.key); return r?.state === 'resolved' && r.signature !== i.signature; });
    if (back.length) {
      await db.query(`UPDATE review_items SET state = 'open', resolution = NULL, resolved_at = NULL, opened_at = now(), updated_at = now() WHERE key = ANY($1)`, [back.map((i) => i.key)]);
    }
    // A problem that is no longer found has been dealt with, by the owner or by itself.
    const current = new Set(items.map((i) => i.key));
    const gone = rows.filter((r) => r.state !== 'resolved' && !current.has(r.key));
    for (const r of gone) {
      const resolution = r.kind === 'board' || r.kind === 'page' ? 'recovered' : r.kind === 'evidence' || r.kind === 'culture' ? 'corrected' : r.kind === 'employer' || r.kind === 'import' ? 'decided' : 'gone';
      await db.query(`UPDATE review_items SET state = 'resolved', resolution = $2, resolved_at = now(), updated_at = now() WHERE key = $1`, [r.key, resolution]);
    }
    const { rows: fresh2 } = await db.query<Pick<ReviewRow, 'key' | 'state' | 'defer_until' | 'opened_at' | 'note' | 'resolution'>>('SELECT key, state, defer_until::text, opened_at, note, resolution FROM review_items');
    const cur = new Map(fresh2.map((r) => [r.key, r]));
    const open: OpenItem[] = [], deferred: DeferredItem[] = [];
    for (const i of items) {
      const r = cur.get(i.key);
      if (r?.state === 'resolved') continue;
      const item: OpenItem = { ...i, openedAt: day(r?.opened_at) ?? today, note: r?.note ?? null };
      if (r?.state === 'deferred' && r.defer_until && r.defer_until > today) deferred.push({ ...item, deferUntil: r.defer_until });
      else open.push(item);
    }
    // Most-read employers first; then the longest-standing.
    const order = (a: ReviewItem, b: ReviewItem) => (b.weight - a.weight) || String(a.since ?? '').localeCompare(String(b.since ?? ''));
    const groups: ReviewGroup[] = [];
    for (const kind of KINDS) {
      const of = open.filter((i) => i.kind === kind);
      const weight = (c: string) => of.filter((i) => i.cause === c).reduce((n, i) => n + i.weight, 0);
      const causes = [...new Set(of.map((i) => i.cause))].sort((a, b) => weight(b) - weight(a));
      for (const cause of causes) groups.push({ kind, cause, items: of.filter((i) => i.cause === cause).sort(order) });
    }
    const m = one(await db.query<{ active: number; dated: number; undated: number }>(
      `SELECT count(*)::int AS active,
              count(*) FILTER (WHERE seed#>>'{worldwide_hiring,owner_check}' IS NOT NULL OR seed#>>'{worldwide_hiring,source_last_updated}' > $1)::int AS dated,
              count(*) FILTER (WHERE seed#>>'{worldwide_hiring,source_last_updated}' IS NULL AND seed#>>'{worldwide_hiring,owner_check}' IS NULL)::int AS undated
         FROM companies WHERE removed_at IS NULL`, [staleUpTo(today)],
    ));
    const rec = one(await db.query<{ opened: number; resolved: number; recovered: number }>(
      `SELECT count(*)::int AS opened, count(*) FILTER (WHERE state = 'resolved')::int AS resolved,
              count(*) FILTER (WHERE resolution = 'recovered')::int AS recovered
         FROM review_items WHERE opened_at > now() - interval '90 days'`,
    ));
    const oldest = open.slice().sort((a, b) => String(a.openedAt).localeCompare(String(b.openedAt)))[0] ?? null;
    const { rows: recent } = await db.query<Pick<ReviewRow, 'key' | 'kind' | 'resolution' | 'note' | 'resolved_at' | 'previous'>>(
      `SELECT key, kind, resolution, note, resolved_at, previous FROM review_items WHERE state = 'resolved' AND resolved_at IS NOT NULL ORDER BY resolved_at DESC LIMIT 15`,
    );
    const { rows: rejected } = await db.query<Pick<CandidateRow, 'id' | 'name' | 'website' | 'reason' | 'decided_at'>>(`SELECT id, name, website, reason, decided_at FROM employer_candidates WHERE status = 'rejected' ORDER BY decided_at DESC LIMIT 30`);
    return {
      groups, deferred,
      rejected: rejected.map((r) => ({ ...r, decided_at: day(r.decided_at) })),
      recent: recent.map((r) => ({ ...r, resolved_at: day(r.resolved_at) })),
      culture: { job: cultureJob, last: lastCultureJob },
      measures: {
        active: m.active, dated: m.dated, undated: m.undated,
        open: open.length, deferred: deferred.length,
        oldest: oldest ? { key: oldest.key, title: oldest.title, openedAt: oldest.openedAt } : null,
        opened90: rec.opened, resolved90: rec.resolved, recovered90: rec.recovered,
      },
    };
  }

  async function itemNow(key: string) {
    const item = (await found()).find((i) => i.key === key);
    if (!item) throw new NotFound('That problem is no longer in the queue');
    return item;
  }
  async function settle(key: string, kind: ReviewKind, companyId: string | null, { state = 'resolved', resolution = null, note: why = null, signature = null, previous = null, deferUntil = null }: Settlement = {}) {
    await db.query(
      `INSERT INTO review_items (key, kind, company_id, state, resolution, note, signature, previous, defer_until, resolved_at)
       VALUES ($1, $2, $3, $4::text, $5, $6::text, $7, $8::jsonb, $9::date, CASE WHEN $4::text = 'resolved' THEN now() END)
       ON CONFLICT (key) DO UPDATE SET state = $4::text, resolution = $5, note = coalesce($6::text, review_items.note), signature = $7,
         previous = coalesce($8::jsonb, review_items.previous), defer_until = $9::date, resolved_at = CASE WHEN $4::text = 'resolved' THEN now() END, updated_at = now()`,
      [key, kind, companyId, state, resolution, why, signature, previous && safeJson(previous), deferUntil],
    );
  }

  /** Puts a problem off for some days. */
  async function defer(key: string, input: { days?: unknown; note?: unknown } = {}) {
    const days = Number(input.days ?? 14);
    if (!Number.isInteger(days) || days < 1 || days > MAX_DEFER_DAYS) throw new BadInput(`days is 1 to ${MAX_DEFER_DAYS}`);
    const i = await itemNow(key);
    const until = new Date(now().getTime() + days * 86_400_000).toISOString().slice(0, 10);
    await settle(key, i.kind, i.companyId, { state: 'deferred', note: text(input.note, 500) || null, signature: i.signature, deferUntil: until });
    await note('review_defer', key, { until });
    return { key, deferUntil: until };
  }

  /** Marks a problem dealt with: verified as fine, corrected elsewhere, or not worth fixing. */
  async function resolve(key: string, input: { resolution?: unknown; note?: unknown } = {}) {
    const resolution = input.resolution as Resolution | undefined ?? 'verified';
    if (!RESOLUTIONS.includes(resolution)) throw new BadInput(`resolution is one of ${RESOLUTIONS.join(', ')}`);
    const i = await itemNow(key);
    await settle(key, i.kind, i.companyId, { resolution, note: text(input.note, 500) || null, signature: i.signature });
    await note('review_resolve', key, { resolution });
    return { key, resolution };
  }

  async function reopenItem(key: string) {
    const { rowCount } = await db.query(`UPDATE review_items SET state = 'open', defer_until = NULL, resolution = NULL, resolved_at = NULL, updated_at = now() WHERE key = $1 AND state <> 'open'`, [key]);
    if (!rowCount) throw new NotFound('Nothing to reopen');
    return { key };
  }

  /** Checks the source again: the board and page by discovery and a scan, a culture link by opening it. */
  async function recheckItem(key: string) {
    const i = await itemNow(key);
    if (i.candidateId) return recheckCandidate(i.candidateId);
    if (i.kind === 'culture' && i.companyId) { const r = checkCultureLinks({ only: [i.companyId] }); return { key, checking: true, done: r.done }; }
    if (!i.companyId) throw new BadInput('Nothing to check again for this one');
    const r = await recheck(i.companyId);
    return { key, checking: true, done: r.done };
  }

  /** The owner's correction: worldwide evidence (#162) or a culture link. Keeps what was there before. */
  async function correct(key: string, input: WorldwideInput & { culture?: unknown } = {}) {
    const i = await itemNow(key);
    if (i.kind === 'evidence' && i.companyId) {
      const { rows: [c] } = await db.query<{ seed: SeedCompany | null }>('SELECT seed FROM companies WHERE id = $1', [i.companyId]);
      const before = c?.seed?.worldwide_hiring ?? null;
      await setWorldwide(i.companyId, input);
      const previous = before && { status: before.status, confidence: before.confidence, source_last_updated: before.source_last_updated ?? null, evidence: (before.evidence ?? []).slice(0, 5) };
      await settle(key, i.kind, i.companyId, { resolution: 'corrected', note: text(input.note, 500) || null, signature: i.signature, previous });
      return { key, corrected: true };
    }
    if (i.kind === 'culture') {
      let url: string | null = null;
      if (input.culture) {
        try { const u = new URL(String(input.culture)); if (!/^https?:$/.test(u.protocol)) throw new Error(); url = u.href; } catch { throw new BadInput('Culture link must be a URL starting with https://'); }
      }
      // Only this link: the owner's other corrections stay (#385).
      await db.query(
        `INSERT INTO company_edits (company_id, links) VALUES ($1, $2)
         ON CONFLICT (company_id) DO UPDATE SET links = coalesce(company_edits.links, '{}'::jsonb) || EXCLUDED.links, updated_at = now()`,
        [i.companyId, { culture: url }],
      );
      await sync(db);
      await settle(key, i.kind, i.companyId, { resolution: 'corrected', note: url ? null : 'Link removed', signature: i.signature, previous: { culture: i.current?.culture ?? null } });
      await note('correct_culture', i.companyId, { culture: url });
      return { key, corrected: true, culture: url };
    }
    throw new BadInput('Correct this one from the company’s owner tools, then mark it verified');
  }

  return {
    queueCandidate, approve, reject, reopen, recheckCandidate, retryDue, settleCandidates, confirmImport,
    checkCultureLinks, queue, defer, resolve, reopenItem, recheckItem, correct,
  };
}
