// What the signed-in owner can do (PROJECT.md §15.5, milestone 6): rescan, add and remove
// companies, re-check a company's job board, correct worldwide labels, and save the worldwide
// checks their browser made with Claude so no one pays for them twice.
//
// Catalog changes are stored in company_edits and applied on top of companies.json and
// data/job_boards.json (catalog.ts), so the hourly reload keeps them. The review queue for
// research finds and for stale or broken evidence (issues #144, #162) is in review.ts.

import { background } from './background.ts';
import { discoverCompany, applyOverride, boardEntry } from './discover.ts';
import { safeJson } from './facts.ts';
import { runScan, ScanBusy, scanDay } from './scan.ts';
import { syncAll, readSeed, readJobBoards, readOverrides, entryInUse, WORLDWIDE_STATUSES, CONFIDENCES } from './catalog.ts';
import type { CompanyEdit } from './catalog.ts';
import { createReview } from './review.ts';
import { mcpOverview } from './mcp-counts.ts';
import type { OwnerWorldwide } from './catalog.ts';
import type { Discovery } from './discover.ts';
import type { FetchOptions, BoardEntry, BoardOverride, FoundBoard, JobBoards, Pool, SeedCompany } from './types.ts';
import type { Day, IsoTime, LabelScope } from '../../web/types.ts';

/** What the owner, or an approved research find, says about a new company: checked field by field. */
export interface NewCompanyInput {
  name?: unknown;
  website?: unknown;
  careers_url?: unknown;
  jobs_url?: unknown;
  evidence_url?: unknown;
  status?: unknown;
  note?: unknown;
  via?: unknown;
}
export type NewCompany = SeedCompany & { careers: NonNullable<SeedCompany['careers']> };
export interface LabelInput { scope?: unknown; regions?: unknown; timezone?: unknown; evidence?: unknown; confidence?: unknown; note?: unknown }
export interface WorldwideInput { status?: unknown; confidence?: unknown; note?: unknown; evidence_url?: unknown; quote?: unknown }
export interface AdminJob { kind: string; company: string | null; startedAt: IsoTime }
export interface FinishedJob extends AdminJob { finishedAt: IsoTime; stats?: unknown; error?: string }
/** How far the re-check of one company's board has got. */
export interface BoardCheck {
  state: 'checking' | 'scanning' | 'done' | 'failed';
  at: IsoTime;
  boards?: FoundBoard[];
  page?: BoardEntry['careers_page'];
  warning?: string;
  error?: string;
  /** Why nothing was found, in the words of the site or the network. */
  why?: string;
  /** What came of reading its roles: how many, or why not. `waiting`: another scan was running, the next one reads them (#570). */
  scan?: { state: 'read'; seen: number; errors: number } | { state: 'waiting' } | { state: 'failed'; error: string };
}
type ScanEnd = NonNullable<BoardCheck['scan']>;
/** The end of a scan as a check tells it. */
const readEnd = (stats: unknown): ScanEnd => { const s = (stats ?? {}) as { seen?: number; board_errors?: number; page_errors?: number }; return { state: 'read', seen: s.seen ?? 0, errors: (s.board_errors ?? 0) + (s.page_errors ?? 0) }; };
export interface AdminOptions {
  log?: (message: unknown) => void;
  discover?: (company: SeedCompany, override: BoardOverride | null) => Promise<Discovery>;
  scan?: (db: Pool, opts: { only: string[] | null; concurrency: number; startedBy: string; log: (message: string) => void }) => Promise<unknown>;
  sync?: (db: Pool) => Promise<unknown>;
  seed?: () => SeedCompany[];
  jobBoards?: () => JobBoards;
  overrides?: () => Record<string, BoardOverride>;
  fetchPage?: (url: string, opts?: FetchOptions) => Promise<{ finalUrl: string }>;
  scanConcurrency?: number;
  /** How many companies' finished checks the admin page still shows. */
  maxChecks?: number;
}
export type Admin = ReturnType<typeof createAdmin>;
interface CompanyHead { id: string; name: string; removed_at: Date | null; seed: SeedCompany | null }

export const SCOPES: LabelScope[] = ['worldwide', 'regional', 'single_country', 'onsite_or_hybrid', 'unclear'];
export const LABEL_CONFIDENCES = ['high', 'medium', 'low'];
export const MAX_LABELS_PER_SAVE = 1000;

export class BadInput extends Error {}
export class NotFound extends Error {}
export class Conflict extends Error {}

const str = (v: unknown, max: number, name: string, { required = false }: { required?: boolean } = {}): string => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new BadInput(`${name} is required`);
    return '';
  }
  if (typeof v !== 'string') throw new BadInput(`${name} must be text`);
  const t = v.trim();
  if (t.length > max) throw new BadInput(`${name} is longer than ${max} characters`);
  if (required && !t) throw new BadInput(`${name} is required`);
  return t;
};
const httpUrl = (v: unknown, name: string, opts?: { required?: boolean }): string | null => {
  const t = str(v, 500, name, opts);
  if (!t) return null;
  let u;
  try { u = new URL(t); } catch { throw new BadInput(`${name} is not a URL`); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new BadInput(`${name} must start with https://`);
  return u.toString();
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], name: string): T => {
  if (!list.includes(v as T)) throw new BadInput(`${name} must be one of ${list.join(', ')}`);
  return v as T;
};
export const slug = (name: string): string => name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/** A companies.json-shaped record for a company the owner adds. Unknown fields stay null. */
export function newCompanyRecord(input: NewCompanyInput, today: Day): NewCompany {
  const name = str(input.name, 120, 'Name', { required: true });
  const id = slug(name);
  if (!id) throw new BadInput('Name needs at least one letter or digit');
  const website = httpUrl(input.website, 'Website', { required: true });
  const careersUrl = httpUrl(input.careers_url, 'Careers page');
  const jobsUrl = httpUrl(input.jobs_url, 'Job board URL');
  const evidenceUrl = httpUrl(input.evidence_url, 'Evidence URL');
  const status = oneOf(input.status ?? 'requires_verification', WORLDWIDE_STATUSES, 'Worldwide status');
  const note = str(input.note, 1000, 'Note');
  return {
    id,
    name,
    aliases: [],
    website,
    additional_websites: [],
    industry: null,
    company_size: { raw: null, band: 'unknown', source: 'owner', verified: false },
    recognition: null,
    remote_model: { value: null, source: null },
    worldwide_hiring: {
      status,
      confidence: evidenceUrl ? 'low' : 'unverified',
      basis: note || 'Added by the owner. Worldwide hiring not yet checked.',
      source_region: null,
      location_restriction_notes: [],
      source_last_updated: evidenceUrl ? today : null,
      evidence_checked_on: today,
      borderless_verified_on: null,
      evidence: evidenceUrl ? [{ url: evidenceUrl, source_name: 'Given by the owner', source_type: 'owner_added', region_text: '' }] : [],
    },
    hires_us_citizens: null,
    careers: {
      careers_url: careersUrl ?? jobsUrl,
      other_jobs_urls: jobsUrl && careersUrl ? [jobsUrl] : [],
      ats: { platform: null, kind: 'unknown_not_yet_detected' },
      ats_warning: false,
    },
    tech_stack: { values: [], source: null, verified: false },
    intelligence: {},
    data_quality_flags: [],
    source_records: [],
    added_by_owner: today,
    ...(input.via ? { added_via: str(input.via, 60, 'Via') } : {}),
  };
}

/** A worldwide label from the browser or the owner, checked field by field. */
export function cleanLabel(r: LabelInput | null | undefined) {
  if (!r || typeof r !== 'object') throw new BadInput('label must be an object');
  const regions = r.regions ?? [];
  if (!Array.isArray(regions) || regions.length > 30) throw new BadInput('regions must be a list of at most 30');
  return {
    scope: oneOf(r.scope, SCOPES, 'scope'),
    regions: regions.map((x) => str(x, 80, 'region')).filter(Boolean),
    timezone: str(r.timezone, 200, 'timezone'),
    evidence: str(r.evidence, 400, 'evidence'),
    confidence: oneOf(r.confidence ?? 'high', LABEL_CONFIDENCES, 'confidence'),
    ...(r.note ? { note: str(r.note, 500, 'note') } : {}),
  };
}

export function createAdmin(db: Pool, { log = console.error, discover = discoverCompany, scan = runScan, sync = syncAll, seed = readSeed, jobBoards = readJobBoards, overrides = readOverrides, fetchPage, scanConcurrency = 4, maxChecks = 200 }: AdminOptions = {}) {
  const work = background();
  // Work started from the admin runs in the background; its state is kept here for the page.
  let job: AdminJob | null = null, lastJob: FinishedJob | null = null;
  const checks = new Map<string, BoardCheck>(); // by company id, the newest last

  const note = (action: string, target: string | null, detail: unknown = null) => db.query('INSERT INTO admin_log (action, target, detail) VALUES ($1, $2, $3)', [action, target, detail === null ? null : safeJson(detail)]);

  async function companyRow(id: string): Promise<CompanyHead | null> {
    const { rows: [r] } = await db.query<CompanyHead>('SELECT id, name, removed_at, seed FROM companies WHERE id = $1', [id]);
    return r ?? null;
  }
  async function edit(id: string, patch: Record<string, unknown>) {
    const cols = Object.keys(patch);
    await db.query(
      `INSERT INTO company_edits (company_id, ${cols.join(', ')}) VALUES ($1, ${cols.map((_, i) => '$' + (i + 2)).join(', ')})
       ON CONFLICT (company_id) DO UPDATE SET ${cols.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, updated_at = now()`,
      [id, ...cols.map((c) => patch[c]).map((v) => (v && typeof v === 'object' && !(v instanceof Date) ? safeJson(v) : v))],
    );
  }

  /** Starts a scan of everything, or of one company. Throws ScanBusy if one is running. */
  function startRescan(company: string | null = null, { reason = 'rescan' } = {}) {
    if (job) throw new ScanBusy();
    job = { kind: reason, company, startedAt: new Date().toISOString() };
    const mine = job;
    const done = work.track(scan(db, { only: company ? [company] : null, concurrency: scanConcurrency, startedBy: 'owner', log: () => {} })
      .then((stats): ScanEnd => { lastJob = { ...mine, finishedAt: new Date().toISOString(), stats }; return readEnd(stats); })
      .catch((err): ScanEnd => { lastJob = { ...mine, finishedAt: new Date().toISOString(), error: err instanceof ScanBusy ? 'The scheduled scan was running; try again when it ends.' : err.message }; if (err instanceof ScanBusy) return { state: 'waiting' }; log(err); return { state: 'failed', error: (err as Error).message }; })
      .finally(() => { job = null; }));
    return { job: mine, done };
  }

  async function rescan(company: string | null) {
    if (job) throw new ScanBusy();
    if (company) {
      const row = await companyRow(company);
      if (!row || row.removed_at) throw new NotFound('No such company');
    }
    const r = startRescan(company);
    await note('rescan', company ?? 'all');
    return r;
  }

  /** Finds a company's job board again, saves it as the owner's check, reloads and scans it. */
  const checking = (company: string) => ['checking', 'scanning'].includes(checks.get(company)?.state as string);
  function startCheck(company: string, record: SeedCompany) {
    if (checking(company)) throw new Conflict('Already checking this company');
    const state: BoardCheck = { state: 'checking', at: new Date().toISOString() };
    checks.delete(company);
    checks.set(company, state);
    // The oldest finished ones go; one that is still running stays (#347).
    for (const id of checks.keys()) {
      if (checks.size <= maxChecks) break;
      if (!checking(id)) checks.delete(id);
    }
    const done = work.track((async () => {
      let r: Discovery;
      // Told what was ruled out by hand, so a wrong board does not end the search for the right one (#391).
      const override = overrideFor(company);
      try { r = await discover(record, override); } catch (err) { r = { boards: [], page: null, errors: [`discovery failed: ${(err as Error).message}`] }; }
      r = await applyOverride(r, override);
      let entry: BoardEntry = boardEntry(record, r, scanDay());
      // A check that could not read anything keeps the last board or page that worked, with a
      // warning, rather than dropping a company that was fine yesterday (#162).
      const last = await lastEntry(record);
      const errors = entry.errors?.slice(0, 6) ?? [];
      if (!followable(entry) && errors.length && followable(last)) {
        entry = { ...last, failed_check: { on: scanDay(), errors } };
        state.warning = 'The re-check could not read anything; the last board or page that worked is kept.';
        await note('recheck_failed', company, { errors });
      }
      if (!followable(entry) && errors[0]) state.why = errors[0].slice(0, 300);
      await edit(company, { discovery: entry });
      await sync(db);
      Object.assign(state, { state: 'scanning', boards: entry.boards, page: entry.careers_page });
      // Scan just this company so its roles show at once; if a scan is running, the next hourly one picks it up.
      try { state.scan = await startRescan(company, { reason: 'check' }).done; } catch (err) { if (!(err instanceof ScanBusy)) throw err; state.scan = { state: 'waiting' }; }
      Object.assign(state, { state: 'done', at: new Date().toISOString() });
    })().catch((err) => { Object.assign(state, { state: 'failed', error: err.message }); log(err); }));
    return { state, done };
  }
  const followable = (e: BoardEntry | null | undefined) => !!(e && ((e.boards ?? []).length || e.careers_page));
  /** The board entry in use now, from the owner's check and data/job_boards.json. */
  async function lastEntry(record: SeedCompany): Promise<BoardEntry | null> {
    const { rows: [e] } = await db.query<{ discovery: BoardEntry | null }>('SELECT discovery FROM company_edits WHERE company_id = $1', [record.id]);
    const all = jobBoards();
    return entryInUse(record, e?.discovery, Object.hasOwn(all, record.id) ? all[record.id] : null);
  }
  /** The hand-checked correction of a company's boards, or null. */
  function overrideFor(id: string): BoardOverride | null {
    try { const all = overrides(); return Object.hasOwn(all, id) ? all[id] ?? null : null; } catch { return null; }
  }

  async function recordFor(id: string): Promise<SeedCompany | null> {
    const { rows: [e] } = await db.query<{ added: SeedCompany | null }>('SELECT added FROM company_edits WHERE company_id = $1', [id]);
    return e?.added ?? seed().find((c) => c.id === id) ?? null;
  }

  async function taken(id: string) {
    const { rows: [t] } = await db.query(
      'SELECT 1 FROM companies WHERE id = $1 UNION ALL SELECT 1 FROM company_edits WHERE company_id = $1 AND added IS NOT NULL', [id],
    );
    return !!t || seed().some((c) => c.id === id);
  }

  /**
   * Puts a new company record on the list. With a board entry already found (an approved
   * research find, #144) it is scanned straight away; without one its board is looked for first.
   */
  async function addRecord(record: SeedCompany, discovery: BoardEntry | null = null) {
    const exists = () => new Conflict(`A company with the id "${record.id}" already exists`);
    if (await taken(record.id)) throw exists();
    // One statement, so of two requests at once only the first adds it (#356).
    const { rows: [before] } = await db.query<Pick<CompanyEdit, 'discovery' | 'removed_at'>>('SELECT discovery, removed_at FROM company_edits WHERE company_id = $1', [record.id]);
    const { rowCount } = await db.query(
      `INSERT INTO company_edits (company_id, added, discovery) VALUES ($1, $2, $3)
       ON CONFLICT (company_id) DO UPDATE SET added = EXCLUDED.added, removed_at = NULL, discovery = coalesce(EXCLUDED.discovery, company_edits.discovery), updated_at = now()
       WHERE company_edits.added IS NULL`,
      [record.id, safeJson(record), discovery && safeJson(discovery)],
    );
    if (!rowCount) throw exists();
    try { await sync(db); } catch (err) {
      // Not on the list after all: leave no half-added company for the next sync to pick up.
      await (before
        ? db.query('UPDATE company_edits SET added = NULL, discovery = $2, removed_at = $3 WHERE company_id = $1', [record.id, before.discovery && safeJson(before.discovery), before.removed_at])
        : db.query('DELETE FROM company_edits WHERE company_id = $1', [record.id])).catch(log);
      throw err;
    }
    if (discovery) {
      let done = Promise.resolve();
      try { done = startRescan(record.id, { reason: 'check' }).done.then(() => {}); } catch (err) { if (!(err instanceof ScanBusy)) throw err; }
      return { id: record.id, record, done };
    }
    const { done } = startCheck(record.id, record);
    return { id: record.id, record, done };
  }

  async function addCompany(input: NewCompanyInput | null | undefined) {
    const record = newCompanyRecord(input ?? {}, scanDay());
    const r = await addRecord(record);
    await note('add_company', record.id, { name: record.name, website: record.website });
    // The owner's own addition settles any research find of the same employer.
    await review.settleCandidates(record);
    return r;
  }

  async function recheck(id: string) {
    if (checking(id)) throw new Conflict('Already checking this company');
    const row = await companyRow(id);
    if (row?.removed_at) throw new NotFound('No such company');
    const record = await recordFor(id);
    if (!record) throw new NotFound('No such company');
    const r = startCheck(id, record);
    await note('recheck_board', id);
    return { id, ...r };
  }

  async function removeCompany(id: string, reason: unknown = '') {
    const cleanReason = str(reason, 500, 'Reason') || null;
    const row = await companyRow(id);
    if (!row) throw new NotFound('No such company');
    await edit(id, { removed_at: new Date() });
    await sync(db);
    await note('remove_company', id, { name: row.name, reason: cleanReason });
    return { id, removed: true };
  }

  async function restoreCompany(id: string) {
    const { rowCount } = await db.query('UPDATE company_edits SET removed_at = NULL, updated_at = now() WHERE company_id = $1 AND removed_at IS NOT NULL', [id]);
    if (!rowCount) throw new NotFound('That company is not removed');
    await sync(db);
    await note('restore_company', id);
    return { id, removed: false };
  }

  /** The owner's own check of a company's worldwide status. */
  async function setWorldwide(id: string, input: WorldwideInput | null | undefined) {
    const row = await companyRow(id);
    if (!row || row.removed_at) throw new NotFound('No such company');
    const w = {
      status: oneOf(input?.status, WORLDWIDE_STATUSES, 'Worldwide status'),
      confidence: oneOf(input?.confidence, CONFIDENCES, 'Confidence'),
      note: str(input?.note, 1000, 'Note'),
      evidence_url: httpUrl(input?.evidence_url, 'Evidence URL'),
      quote: str(input?.quote, 400, 'Quote'),
      on: scanDay(),
    };
    // Confidence "high" is for the company's own careers page or job posts (PROJECT.md §11).
    if (w.confidence === 'high' && !w.evidence_url) throw new BadInput('High confidence needs the careers page or job post as evidence URL');
    await edit(id, { worldwide: w });
    await sync(db);
    await note('set_worldwide', id, { ...w, previous: row.seed?.worldwide_hiring?.status ?? null });
    return { id, worldwide: w };
  }

  async function clearWorldwide(id: string) {
    const { rowCount } = await db.query('UPDATE company_edits SET worldwide = NULL, updated_at = now() WHERE company_id = $1 AND worldwide IS NOT NULL', [id]);
    if (!rowCount) throw new NotFound('No owner check to undo');
    await sync(db);
    // The old evidence shows again, so what the correction settled in the review queue is open again (#491).
    await db.query(
      `UPDATE review_items SET state = 'open', resolution = NULL, resolved_at = NULL, signature = NULL, opened_at = now(), updated_at = now()
        WHERE key = $1 AND state = 'resolved' AND resolution = 'corrected'`, [`evidence:${id}`]);
    await note('clear_worldwide', id);
    return { id };
  }

  /** The owner's correction of one posting's worldwide label. */
  async function labelPosting(postingId: string | number, input: LabelInput | null | undefined) {
    const { rows: [p] } = await db.query<{ id: string; content_hash: string }>('SELECT id, content_hash FROM postings WHERE id = $1', [postingId]);
    if (!p) throw new NotFound('No such posting');
    const result = { ...cleanLabel({ ...input, confidence: 'high' }), at: new Date().toISOString() };
    await db.query(
      `INSERT INTO labels (posting_id, kind, prompt_version, content_hash, model, result, source)
       VALUES ($1, 'worldwide', 'owner', $2, 'owner', $3, 'owner')
       ON CONFLICT (posting_id, kind, prompt_version, content_hash) DO UPDATE SET result = EXCLUDED.result, created_at = now()`,
      [p.id, p.content_hash, safeJson(result)],
    );
    await note('label_posting', String(postingId), result);
    return { id: Number(p.id), result };
  }

  async function clearPostingLabel(postingId: string | number) {
    const { rowCount } = await db.query(`DELETE FROM labels WHERE posting_id = $1 AND kind = 'worldwide' AND source = 'owner'`, [postingId]);
    if (!rowCount) throw new NotFound('No owner label on this posting');
    await note('clear_posting_label', String(postingId));
    return { id: Number(postingId) };
  }

  /**
   * Saves worldwide checks the owner's browser made with Claude. Each is
   * { id, hash, promptVersion, model, result }; a check made from text that has since changed is skipped.
   */
  async function saveLabels(list: unknown) {
    if (!Array.isArray(list) || !list.length) throw new BadInput('labels must be a non-empty list');
    if (list.length > MAX_LABELS_PER_SAVE) throw new BadInput(`at most ${MAX_LABELS_PER_SAVE} labels at a time`);
    const clean = list.map((l) => {
      if (!l || !/^\d{1,18}$/.test(String(l.id))) throw new BadInput('each label needs a posting id');
      if (!/^[0-9a-f]{16}$/.test(String(l.hash))) throw new BadInput('each label needs the posting hash it was made from');
      return { id: String(l.id), hash: l.hash, promptVersion: str(l.promptVersion, 40, 'promptVersion', { required: true }), model: str(l.model, 80, 'model'), result: cleanLabel(l.result) };
    });
    if (clean.some((l) => l.promptVersion === 'owner')) throw new BadInput('promptVersion "owner" is reserved');
    const { rowCount } = await db.query(
      `INSERT INTO labels (posting_id, kind, prompt_version, content_hash, model, result, source)
       SELECT p.id, 'worldwide', x.v, p.content_hash, nullif(x.m, ''), x.r, 'claude'
         FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, h text, v text, m text, r jsonb)
         JOIN postings p ON p.id = x.id AND left(p.content_hash, 16) = x.h
       ON CONFLICT (posting_id, kind, prompt_version, content_hash) DO NOTHING`,
      [safeJson(clean.map((l) => ({ id: l.id, h: l.hash, v: l.promptVersion, m: l.model, r: l.result })))],
    );
    return { received: clean.length, saved: rowCount };
  }

  /** Everything the admin page shows. */
  async function overview() {
    const [runs, attention, edits, labels, log, excluded, mcp] = await Promise.all([
      db.query<{ id: number; day: Day; status: string; started_by: string; only_companies: string[] | null; started_at: Date; finished_at: Date | null; stats: Record<string, unknown> | null }>(`SELECT id, day::text, status, started_by, only_companies, started_at, finished_at, stats FROM scan_runs ORDER BY id DESC LIMIT 12`),
      db.query<{ platform: string; token: string; last_status: string | null; consecutive_errors: number; consecutive_empty: number; error: string | null; companies: string[] | null }>(`SELECT b.platform, b.token, b.last_status, b.consecutive_errors, b.consecutive_empty, left(b.last_error, 160) AS error,
                       (SELECT array_agg(company_id ORDER BY company_id) FROM board_companies WHERE board_id = b.id) AS companies
                  FROM boards b WHERE b.active AND (b.last_status <> 'ok' OR b.consecutive_errors > 0)
                 ORDER BY b.consecutive_errors DESC, b.platform, b.token LIMIT 100`),
      db.query<{ id: string; name: string | null; added: boolean; removed_at: Date | null; worldwide: OwnerWorldwide | null; boards: FoundBoard[] | null; page: BoardEntry['careers_page']; updated_at: Date }>(`SELECT e.company_id AS id, coalesce(c.name, e.added->>'name') AS name, e.added IS NOT NULL AS added, e.removed_at, e.worldwide,
                       e.discovery->'boards' AS boards, e.discovery->'careers_page' AS page, e.updated_at
                  FROM company_edits e LEFT JOIN companies c ON c.id = e.company_id ORDER BY e.updated_at DESC`),
      db.query<{ source: string; n: number; postings: number }>(`SELECT source, count(*)::int AS n, count(DISTINCT posting_id)::int AS postings FROM labels GROUP BY source`),
      db.query<{ at: Date; action: string; target: string | null }>(`SELECT at, action, target FROM admin_log ORDER BY id DESC LIMIT 30`),
      db.query<{ id: string; name: string; website: string | null; excluded: string }>(`SELECT id, name, website, excluded FROM companies WHERE excluded IS NOT NULL ORDER BY excluded, lower(name)`),
      mcpOverview(db),
    ]);
    return {
      job, lastJob,
      checks: Object.fromEntries(checks),
      runs: runs.rows,
      attention: attention.rows,
      edits: edits.rows,
      labels: Object.fromEntries(labels.rows.map((r) => [r.source, { labels: r.n, postings: r.postings }])),
      log: log.rows,
      excluded: excluded.rows,
      mcp,
    };
  }

  const review = createReview(db, { discover, sync, note, edit, addRecord, taken, recheck, setWorldwide, overrideFor, fetchPage, log, track: work.track });

  return { overview, rescan, addCompany, review, queueCandidate: review.queueCandidate, recheck, removeCompany, restoreCompany, setWorldwide, clearWorldwide, labelPosting, clearPostingLabel, saveLabels, get busy() { return !!job; }, /** Resolves when no scan or check is under way (#379). */ idle: work.idle };
}
