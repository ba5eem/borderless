// Read-only public API behind the Pulse app (PROJECT.md §15.3, milestone 4).
// Everything here is public job data. Nothing about any visitor is read or stored.
//
// Dates: a posting's "posted" day comes from the board when it reports one. Workday only says
// "Posted 3 Days Ago", which is turned into a day counted back from when it was first seen
// (marked approximate). Postings that appear after a board's first read are dated by the day
// they were first seen, and say so (source 'first_seen', issue #135). Everything else is left
// unknown rather than guessed.
//
// Openings (issue #131): a board's first read is its initial inventory (postings.baseline) and is
// never counted as new; a role that appears in any later read, even the same day, is. A reopened
// role counts once and says it reopened. Openings from a cut-short read are left out everywhere.

import { deptOf, DEPTS } from './depts.ts';
// The role categories are shared with the browser, so they live with the web files.
import { CATEGORIES, categoriesOf } from '../../web/categories.ts';
import { evidenceFacts } from './evidence.ts';
import { currentRoles } from './pageroles.ts';
import { itemAt, one } from './sure.ts';
import { reachKind } from '../../web/filters.ts';
import { FACT_COLS, readFacts, readSkillPlaces, SKILL_KEY_COLS, type FactRow } from './facts.ts';
import { packAsks } from '../../web/asks.ts';
import { loadMeanings } from './meaning.ts';
import { demandOf } from '../../web/demand.ts';
import { SKILLS } from '../../web/skillwords.ts';
import type { FormRef } from './ats/forms.ts';
import type {
  Article, CareersPage, CareersPageText, CompanyDetail, CompanyFacts, Counts, Coverage, Day, DetailPosting, IsoTime, LabelList, LabelRow, NewPosting, NewPostings, NewsItem,
  OpenList, OpenRow, PostedSource, PostingBrief, PostingDetail, PostingText, Pulse, PulseCompany, ReachCounts, Startup, UntrackedRoles, UsCitizen, Workplace, WorldwideLabel,
} from '../../web/types.ts';
import type { CompanyRow, PageRoleRow, Queryable, SeedCompany, SeedEvidence, StartupResearch, UsCitizenResearch, WorldwideHiring } from './types.ts';

/** A time column. The database gives a Date; it is this text once the answer is sent as JSON. */
type DbTime = IsoTime;
/** The columns a posting's day is worked out from (postedOn). */
export interface DatedPosting { posted_on?: Day | null; posted_text?: string | null; posted_read?: Day | null; first_seen: Day; baseline?: boolean | null }
export interface PostedDay { day: Day | null; approx: boolean; source: PostedSource | null }
/** What tells a new opening from the rest (isOpening). */
export interface PostingEvent { kind: string; truncated?: boolean | null; baseline?: boolean | null }
/** How the last read of a board or a careers page went. */
export interface ReadState { last_status: string | null; last_ok_at: DbTime | null }
type Titles = [title: string, departments: string[] | null][];

const catKeys = (title: string, departments?: string[] | null) => categoriesOf(title, departments).map((i) => itemAt(CATEGORIES, i).key);
function countCats(titles: Titles) {
  const out: Record<string, number> = {};
  for (const [t, d] of titles) for (const k of catKeys(t, d)) out[k] = (out[k] ?? 0) + 1;
  return out;
}

const DAY = 86_400_000;
const addDays = (iso: Day, n: number): Day => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: Day, b: Day) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
const DEPT_KEYS = DEPTS.map((d) => d[0]);

/**
 * The posted day of a posting, whether it is exact, and where it came from: 'board' (the
 * employer's date), 'relative' (counted back from "Posted 3 Days Ago"), 'first_seen' (the day
 * Borderless first saw it, after the board's first read) or null (unknown).
 */
export function postedOn(p: DatedPosting, boardStart?: Day | null): PostedDay {
  if (p.posted_on) return { day: p.posted_on, approx: false, source: 'board' };
  const rel = p.posted_text;
  if (rel) {
    // Counted from the day the text was read, not the day the posting was first seen (#242).
    const read = p.posted_read ?? p.first_seen;
    if (/today/i.test(rel)) return { day: read, approx: true, source: 'relative' };
    if (/yesterday/i.test(rel)) return { day: addDays(read, -1), approx: true, source: 'relative' };
    const m = /posted (\d+) days? ago/i.exec(rel);
    if (m) return { day: addDays(read, -Number(m[1])), approx: true, source: 'relative' };
  }
  // Appeared after the board's first read: it opened within a scan of being seen.
  const later = p.baseline === undefined || p.baseline === null ? !!boardStart && p.first_seen > boardStart : !p.baseline;
  if (later) return { day: p.first_seen, approx: false, source: 'first_seen' };
  return { day: null, approx: false, source: null };
}

/** Whether a posting event is a new opening (see the top of this file). */
export const isOpening = (e: PostingEvent): boolean => !e.truncated && (e.kind === 'reopened' || (e.kind === 'opened' && !e.baseline));

const iso = (t: IsoTime | number | null | undefined): IsoTime | null => (t ? new Date(t).toISOString() : null);
/**
 * How far a company's numbers can be trusted (issue #132), from its boards' last reads:
 * 'unchecked' (never read), 'failed' (never read successfully), 'stale' (the last read failed or
 * looked broken; earlier numbers are kept), 'truncated' (cut short) or 'ok'. `checkedAt` is the
 * oldest last good read.
 */
export function boardCoverage(boards: ReadState[]): Coverage | null {
  if (!boards.length) return null;
  const good = boards.flatMap((b) => (b.last_ok_at ? [new Date(b.last_ok_at).getTime()] : []));
  if (!good.length) return { state: boards.some((b) => b.last_status === 'error') ? 'failed' : 'unchecked', checkedAt: null };
  const checkedAt = iso(Math.min(...good));
  if (good.length < boards.length || boards.some((b) => b.last_status === 'error' || b.last_status === 'suspect_empty' || b.last_status === 'suspect_drop')) return { state: 'stale', checkedAt };
  if (boards.some((b) => b.last_status === 'truncated')) return { state: 'truncated', checkedAt };
  return { state: 'ok', checkedAt };
}
/** The same for a careers page. */
export function pageCoverage(page: ReadState | null | undefined): Coverage | null {
  if (!page) return null;
  if (!page.last_ok_at) return { state: page.last_status === 'error' ? 'failed' : page.last_status === 'gone' ? 'gone' : 'unchecked', checkedAt: null };
  return { state: page.last_status === 'ok' ? 'ok' : page.last_status === 'gone' ? 'gone' : 'stale', checkedAt: iso(page.last_ok_at) };
}

/** The last `n` months ending with the month of `day`, as YYYY-MM. */
export function monthsEnding(day: Day, n = 12): string[] {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)) - 1, out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

function companyFacts(row: CompanyRow): CompanyFacts {
  const s: Partial<SeedCompany> = row.seed ?? {}, w: WorldwideHiring = s.worldwide_hiring ?? {}, e: SeedEvidence = (w.evidence ?? [])[0] ?? {};
  let quote = (e.region_text ?? '').trim();
  if (quote.toLowerCase().replace(/\.$/, '') === 'worldwide') quote = '';
  return {
    id: row.id,
    name: row.name,
    aliases: s.aliases ?? [],
    site: row.website ?? s.website ?? null,
    careers: row.careers_url ?? s.careers?.careers_url ?? null,
    size: s.company_size?.band ?? 'unknown',
    remote: s.remote_model?.value ?? null,
    status: w.status ?? row.worldwide_status ?? null,
    conf: w.confidence ?? null,
    basis: w.basis ?? null,
    updated: w.source_last_updated ?? null,
    ev: e.url ?? null,
    src: e.source_name ?? null,
    quote: quote.length > 180 ? quote.slice(0, 177).trimEnd() + '…' : quote,
    tech: s.tech_stack?.values ?? [],
    flags: s.data_quality_flags ?? [],
    known: s.recognition?.label === 'Well-known',
    atsWarning: !!s.careers?.ats_warning,
    ownerCheck: w.owner_check ? { on: w.owner_check.on, note: w.owner_check.note || null } : null,
    addedByOwner: s.added_by_owner ?? null,
    addedVia: s.added_via ?? null,
    culture: row.links?.culture ?? null,
    hq: row.links?.hq ?? null,
    us: usCitizen(s.us_citizen_research),
    startup: startupFacts(s.startup),
  };
}

/**
 * What the US-citizen research says (scripts/import_research.py), or null. `abroad` is true only
 * for a Verified row that accepts US citizens and lets them live outside the US: the
 * "can apply from abroad" list. Unknown stays unknown, never no.
 */
export function usCitizen(r: UsCitizenResearch | null | undefined): UsCitizen | null {
  if (!r || r.status === 'Rejected') return null;
  return {
    verified: r.status === 'Verified',
    accepted: r.us_citizens_accepted ?? 'Unknown',
    livingAbroad: r.us_citizen_abroad_ok ?? 'Unknown',
    scope: r.remote_scope ?? 'Unconfirmed',
    hiring: r.hiring_now ?? 'unknown',
    score: r.opportunity_score ?? null,
    on: r.checked_on ?? null,
    abroad: r.status === 'Verified' && r.us_citizens_accepted === 'Yes' && r.us_citizen_abroad_ok === 'Yes',
  };
}

/** What the startup research says (scripts/import_startups.py), or null when the company is not in it. */
export function startupFacts(s: StartupResearch | null | undefined): Startup | null {
  if (!s) return null;
  return {
    founded: s.founded ?? null, team: s.team_size ?? null, stage: s.funding_stage ?? null, detail: s.funding_detail ?? null,
    source: s.team_source_url ?? s.source_url ?? null, on: s.checked_on ?? null,
  };
}

// ---------- what the Pulse payload is built from ----------
interface PulseBoardRow extends ReadState { company_id: string; id: number; platform: string; token: string; last_scanned_at: DbTime | null; consecutive_errors: number }
interface PulsePageRow extends ReadState { company_id: string; url: string; changed_on: Day | null; last_fetched_at: DbTime | null; hash: string | null; roles: PageRoleRow[] | null; roles_none: boolean | null }
interface PulsePostingRow extends DatedPosting { id: string; board_id: number; title: string; departments: string[] | null; workplace: Workplace | null; location: string | null; closed_on: Day | null; reopened_count: number }
interface PulseEventRow extends PostingEvent { posting_id: string; day: Day; at?: DbTime | null }
export interface PulseData {
  run?: { day: Day; finished_at: DbTime | null } | null;
  asOf: Day;
  trackingSince: Day | null;
  companies: CompanyRow[];
  links: PulseBoardRow[];
  pages: PulsePageRow[];
  postings: PulsePostingRow[];
  events: PulseEventRow[];
  news?: { company_id: string; day: Day }[];
  counts?: { day: Day; companies: number }[];
  via?: { research: number; added30: number } | null;
  /** Where each open role can be done from (#410). */
  places?: PulsePlaceRow[];
}
interface PulsePlaceRow { board_id: number; location: string | null; workplace: Workplace | null; limit: string | null; label: WorldwideLabel | null }

/**
 * The open remote roles with what says where they can be done from, as the browser reads it (filters.ts): the location
 * line, the limit in the text, and the saved label. Of Claude's labels only "worldwide" counts here: an older one
 * never takes a role away.
 */
async function loadPlaces(db: Queryable): Promise<PulsePlaceRow[]> {
  const { rows } = await db.query<FactRow & { board_id: number; label: WorldwideLabel | null; source: string | null }>(
    `SELECT p.id, p.board_id, p.title, p.location, p.workplace, l.result AS label, l.source, ${FACT_COLS}
       FROM postings p JOIN boards b ON b.id = p.board_id
       LEFT JOIN (SELECT DISTINCT ON (posting_id) posting_id, content_hash, result, source FROM labels l
                   WHERE kind = 'worldwide' AND EXISTS (SELECT 1 FROM postings q WHERE q.id = l.posting_id AND q.content_hash = l.content_hash)
                   ORDER BY posting_id, (source = 'owner') DESC, created_at DESC) l ON l.posting_id = p.id
      WHERE b.active AND p.closed_on IS NULL AND ${NOT_OFFICE}`,
  );
  await readFacts(rows);
  return rows.map((r) => ({ board_id: r.board_id, location: r.location, workplace: r.workplace, limit: r.facts?.limit?.where ?? null,
    label: r.label && r.source && (r.source === 'owner' || r.label.scope === 'worldwide') ? { ...r.label, source: r.source } : null }));
}
const noReach = (): ReachCounts => ({ worldwide: 0, unstated: 0, us: 0, elsewhere: 0, office: 0 });
/** Counts roles by where they can be done from, per board. Many say the same, so each wording is read once. */
function reachByBoard(places: PulsePlaceRow[]): Map<number, ReachCounts> {
  const out = new Map<number, ReachCounts>(), read = new Map<string, keyof ReachCounts>();
  for (const { board_id, ...p } of places) {
    const key = JSON.stringify([p.location, p.workplace, p.limit, p.label?.source, p.label?.scope, p.label?.regions]);
    let k = read.get(key);
    if (!k) { const r = reachKind({ location: p.location, workplace: p.workplace, label: p.label, limit: p.limit ? { where: p.limit } : null }, null); read.set(key, k = r === 'home' ? 'elsewhere' : r); }
    let reach = out.get(board_id);
    if (!reach) out.set(board_id, reach = noReach());
    reach[k]++;
  }
  return out;
}

/** The latest articles of all employers together, two of each at most, so one busy blog does not fill the list (#411). */
export async function latestNews(db: Queryable, limit = 60): Promise<{ articles: Article[] }> {
  const { rows } = await db.query<Article>(
    `SELECT company, title, url, day::text, approx FROM (
       SELECT n.company_id AS company, n.title, n.url, n.id, coalesce(n.published_on, n.first_seen) AS day, n.published_on IS NULL AS approx,
              row_number() OVER (PARTITION BY n.company_id ORDER BY coalesce(n.published_on, n.first_seen) DESC, n.id DESC) AS nth
         FROM company_news n JOIN companies c ON c.id = n.company_id
        WHERE c.removed_at IS NULL AND coalesce(n.published_on, n.first_seen) <= current_date + 1) x
      WHERE nth <= 2 ORDER BY day DESC, id DESC LIMIT $1`, [limit]);
  return { articles: rows };
}

/**
 * Leaves out a posting `p` in an office, on-site or hybrid (#511): Borderless lists remote roles only, so one that is
 * not counts nowhere either. The same rule as workplaceOf in web/jobui.ts. One that says nothing stays.
 */
export const NOT_OFFICE = `NOT (coalesce(p.workplace, '') IN ('hybrid', 'onsite') OR coalesce(p.location, '') ~* '\\y(hybrid|on-?site|in[- ]office|in[- ]person)\\y')`;

/** Loads everything the Pulse payload needs in a handful of queries. */
async function load(db: Queryable): Promise<PulseData> {
  const [{ rows: [run] }, { rows: companies }, { rows: links }, { rows: pages }, { rows: postings }] = await Promise.all([
    db.query<{ id: string; day: Day; finished_at: DbTime | null; stats: unknown }>(`SELECT id, day::text, finished_at, stats FROM scan_runs WHERE status = 'done' ORDER BY (only_companies IS NULL) DESC, id DESC LIMIT 1`),
    db.query<CompanyRow>(`SELECT id, name, website, careers_url, worldwide_status, seed, links FROM companies WHERE removed_at IS NULL ORDER BY lower(name)`),
    db.query<PulseBoardRow>(`SELECT bc.company_id, b.id, b.platform, b.token, b.last_status, b.last_scanned_at, b.last_ok_at, b.consecutive_errors
                FROM board_companies bc JOIN boards b ON b.id = bc.board_id WHERE b.active ORDER BY b.platform, b.token`),
    db.query<PulsePageRow>(`SELECT company_id, url, last_status, changed_on::text, last_fetched_at, last_ok_at, left(current_hash, 16) AS hash, roles, roles_none FROM careers_pages`),
    db.query<PulsePostingRow>(`SELECT p.id, p.board_id, p.title, p.departments, p.workplace, p.location, p.posted_at::date::text AS posted_on,
                     p.raw->>'postedOn' AS posted_text, p.raw->>'postedReadOn' AS posted_read, p.first_seen::text, p.closed_on::text, p.reopened_count, p.baseline
                FROM postings p JOIN boards b ON b.id = p.board_id WHERE b.active AND ${NOT_OFFICE}`),
  ]);
  const asOf = run?.day ?? new Date().toISOString().slice(0, 10);
  for (const p of pages) p.roles = currentRoles(p.roles, asOf);
  const since30 = addDays(asOf, -29);
  const { rows: events } = await db.query<PulseEventRow>(
    `SELECT e.posting_id, e.day::text, e.kind, (e.detail->>'truncated_read') IS NOT NULL AS truncated, p.baseline, r.started_at AS at
       FROM posting_events e JOIN postings p ON p.id = e.posting_id LEFT JOIN scan_runs r ON r.id = e.run_id
      WHERE e.day >= $1 AND e.day <= $2 AND e.kind IN ('opened', 'closed', 'reopened')`,
    [since30, asOf],
  );
  const { rows: [first] } = await db.query<{ day: Day | null }>(`SELECT min(day)::text AS day FROM scan_runs WHERE status = 'done' AND only_companies IS NULL`);
  const { rows: news } = await db.query<{ company_id: string; day: Day }>(`SELECT company_id, max(coalesce(published_on, first_seen))::text AS day FROM company_news GROUP BY company_id`);
  const { rows: counts } = await db.query<{ day: Day; companies: number }>(`SELECT day::text, companies FROM catalog_counts WHERE day > current_date - 120 ORDER BY day`);
  const { rows: [via] } = await db.query<{ research: number; added30: number }>(
    `SELECT count(*) FILTER (WHERE seed->>'added_via' LIKE 'research%')::int AS research,
            count(*) FILTER (WHERE seed->>'added_by_owner' IS NOT NULL AND (seed->>'added_by_owner')::date > current_date - 30)::int AS added30
       FROM companies WHERE removed_at IS NULL`,
  );
  const places = await loadPlaces(db);
  return { run, asOf, trackingSince: first?.day ?? null, companies, links, pages, postings, events, news, counts, via, places };
}

/** Adds to one of a list of counts. */
const add = (counts: number[], i: number, n = 1) => { counts[i] = itemAt(counts, i) + n; };
/** One board's counts, with the ids already counted. */
interface BoardAgg extends Counts { titles: Titles; seen7: Set<string>; seen30: Set<string>; seenDay: Set<string> }

/**
 * Builds the Pulse payload: every company with its facts, how its postings are tracked,
 * open roles, roles posted per month (by department) and new/closed roles per day.
 */
export function buildPulse(data: PulseData): Pulse {
  const { run, asOf, trackingSince, companies, links, pages, postings, events, news = [], counts = [], via = null, places } = data;
  const reachOf = places ? reachByBoard(places) : null;
  const newsBy = new Map(news.map((n) => [n.company_id, n.day]));
  const months = monthsEnding(asOf, 12);
  const monthIdx = new Map(months.map((m, i) => [m, i]));
  const days14 = Array.from({ length: 14 }, (_, i) => addDays(asOf, i - 13));
  const dayIdx = new Map(days14.map((d, i) => [d, i]));

  // Per board: open count, per-month-per-department counts, undated open count, open by department.
  const boardAgg = new Map<number, BoardAgg>();
  const postingBoard = new Map<string, number>();
  const agg = (id: number): BoardAgg => {
    let a = boardAgg.get(id);
    if (!a) boardAgg.set(id, a = { titles: [], open: 0, undated: 0, depts: Array(DEPT_KEYS.length).fill(0), months: months.map(() => Array(DEPT_KEYS.length).fill(0)), daily: days14.map(() => [0, 0]), new7: 0, new30: 0, closed30: 0, newAt: null, seen7: new Set(), seen30: new Set(), seenDay: new Set() });
    return a;
  };
  for (const p of postings) {
    postingBoard.set(String(p.id), p.board_id);
    const a = agg(p.board_id), d = DEPT_KEYS.indexOf(deptOf(p.title, p.departments));
    const { day } = postedOn(p);
    if (!p.closed_on) { a.open++; add(a.depts, d); a.titles.push([p.title, p.departments]); if (!day) a.undated++; }
    const mi = day ? monthIdx.get(day.slice(0, 7)) : undefined;
    if (mi !== undefined) add(itemAt(a.months, mi), d);
  }
  for (const e of events) {
    const b = postingBoard.get(String(e.posting_id));
    if (b === undefined) continue;
    const a = agg(b), id = String(e.posting_id);
    const di = dayIdx.get(e.day), age = daysBetween(e.day, asOf);
    // A role that opened, closed and reopened in the window counts once.
    if (isOpening(e)) {
      // When the newest role was first seen, to the scan's time: the cards and matrix glow (#205).
      const at = iso(e.at);
      if (at && (!a.newAt || at > a.newAt)) a.newAt = at;
      if (!a.seen30.has(id)) { a.seen30.add(id); a.new30++; }
      if (age < 7 && !a.seen7.has(id)) { a.seen7.add(id); a.new7++; }
      if (di !== undefined && !a.seenDay.has(`${e.day}|${id}`)) { a.seenDay.add(`${e.day}|${id}`); itemAt(a.daily, di)[0]++; }
    }
    if (e.kind === 'closed') { a.closed30++; if (di !== undefined) itemAt(a.daily, di)[1]++; }
  }

  const boardsBy = new Map<string, PulseBoardRow[]>();
  for (const l of links) {
    const of = boardsBy.get(l.company_id);
    if (of) of.push(l); else boardsBy.set(l.company_id, [l]);
  }
  const pageBy = new Map(pages.map((p) => [p.company_id, p]));

  const out = companies.map((row): PulseCompany => {
    const c = companyFacts(row), bs = boardsBy.get(row.id) ?? [], page = pageBy.get(row.id);
    const t: Counts = { open: 0, undated: 0, depts: Array(DEPT_KEYS.length).fill(0), months: months.map(() => Array(DEPT_KEYS.length).fill(0)), daily: days14.map(() => [0, 0]), new7: 0, new30: 0, closed30: 0, newAt: null };
    for (const b of bs) {
      const a = boardAgg.get(b.id);
      if (!a) continue;
      for (const k of ['open', 'undated', 'new7', 'new30', 'closed30'] as const) t[k] += a[k];
      if (a.newAt && (!t.newAt || a.newAt > t.newAt)) t.newAt = a.newAt;
      a.depts.forEach((n, i) => add(t.depts, i, n));
      a.months.forEach((row2, mi) => { const sum = itemAt(t.months, mi); row2.forEach((n, i) => add(sum, i, n)); });
      a.daily.forEach(([n, x], i) => { const sum = itemAt(t.daily, i); sum[0] += n; sum[1] += x; });
    }
    const tracked = bs.length ? 'board' : page ? 'page' : 'none';
    // Never read successfully: the counts are unknown, not zero (issue #132).
    const coverage = tracked === 'board' ? boardCoverage(bs) : pageCoverage(page);
    const unread = coverage && (coverage.state === 'unchecked' || coverage.state === 'failed');
    // Open roles per category (issue #62): from the boards, or the roles read off the careers page.
    const reach = tracked === 'board' && !unread && reachOf ? noReach() : null;
    if (reach && reachOf) for (const b of bs) for (const [k, n] of Object.entries(reachOf.get(b.id) ?? {})) reach[k as keyof ReachCounts] += n;
    const titles: Titles = tracked === 'board' ? bs.flatMap((b) => boardAgg.get(b.id)?.titles ?? []) : (page?.roles ?? []).map((r) => [r.title, []]);
    return {
      ...c,
      tracked,
      newsOn: newsBy.get(row.id) ?? null,
      cats: countCats(titles),
      reach,
      coverage,
      boards: bs.map((b) => ({ platform: b.platform, token: b.token, status: b.last_status, errors: b.consecutive_errors, checkedAt: iso(b.last_ok_at) })),
      page: page ? { url: page.url, status: page.last_status, changedOn: page.changed_on, hash: page.hash, roles: page.roles?.length ?? null, none: !!page.roles_none, checkedAt: iso(page.last_ok_at) } : null,
      ...(tracked === 'board' && !unread ? t : { open: tracked === 'page' && page?.roles ? page.roles.length : null, undated: null, depts: null, months: null, daily: null, new7: null, new30: null, closed30: null, newAt: null }),
    };
  });

  return {
    asOf,
    trackingSince,
    lastScan: run ? { day: run.day, finishedAt: run.finished_at } : null,
    months,
    days: days14,
    depts: DEPTS.map(([key, label]) => ({ key, label })),
    categories: CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
    companies: out,
    // The list growing over time (issue #95): companies per day, and how many came from research.
    catalog: { history: counts.map((r) => [r.day, r.companies]), added30: via?.added30 ?? 0, fromResearch: via?.research ?? 0 },
  };
}

interface DetailBoardRow extends ReadState {
  id: number; platform: string; token: string; last_error: string | null; last_scanned_at: DbTime | null; last_job_count: number | null; consecutive_errors: number;
  found_via: string | null; start: Day | null; shared_with: string[] | null;
}
interface DetailPostingRow extends DatedPosting, FactRow { board_id: number; url: string; departments: string[] | null; last_seen: Day; closed_on: Day | null; reopened_count: number }
interface DetailPageRow extends ReadState {
  url: string; final_url: string | null; last_error: string | null; changed_on: Day | null; last_fetched_at: DbTime | null;
  roles: PageRoleRow[] | null; roles_none: boolean | null; roles_method: string | null;
}

/** One company with its open roles and the last 30 days of changes. */
export async function companyDetail(db: Queryable, id: string): Promise<CompanyDetail | null> {
  const { rows: [row] } = await db.query<CompanyRow>('SELECT id, name, website, careers_url, worldwide_status, seed, links FROM companies WHERE id = $1 AND removed_at IS NULL', [id]);
  if (!row) return null;
  const { rows: [run] } = await db.query<{ day: Day }>(`SELECT day::text FROM scan_runs WHERE status = 'done' ORDER BY (only_companies IS NULL) DESC, id DESC LIMIT 1`);
  const asOf = run?.day ?? new Date().toISOString().slice(0, 10);
  const since = addDays(asOf, -29);
  const { rows: boards } = await db.query<DetailBoardRow>(
    `SELECT b.id, b.platform, b.token, b.last_status, b.last_error, b.last_scanned_at, b.last_ok_at, b.last_job_count, b.consecutive_errors,
            bc.found_via, (SELECT min(first_seen)::text FROM postings WHERE board_id = b.id) AS start,
            (SELECT array_agg(company_id ORDER BY company_id) FROM board_companies WHERE board_id = b.id AND company_id <> $1) AS shared_with
       FROM board_companies bc JOIN boards b ON b.id = bc.board_id WHERE bc.company_id = $1 AND b.active ORDER BY b.platform`,
    [id],
  );
  const ids = boards.map((b) => b.id);
  const { rows: postings } = ids.length ? await db.query<DetailPostingRow>(
    `SELECT p.id, p.board_id, p.title, p.url, p.location, p.departments, p.workplace, p.posted_at::date::text AS posted_on,
            p.raw->>'postedOn' AS posted_text, p.raw->>'postedReadOn' AS posted_read, p.first_seen::text, p.last_seen::text, p.closed_on::text, p.reopened_count, p.baseline, ${FACT_COLS}
       FROM postings p WHERE p.board_id = ANY($1::int[]) AND (p.closed_on IS NULL OR p.closed_on >= $2) AND ${NOT_OFFICE}
      ORDER BY p.closed_on NULLS FIRST, p.first_seen DESC, p.posted_at DESC NULLS LAST, p.title`,
    [ids, since],
  ) : { rows: [] };
  await readFacts(postings);
  const platformOf = new Map(boards.map((b) => [b.id, b.platform]));
  const { rows: events } = ids.length ? await db.query<PulseEventRow & { board_id: number }>(
    `SELECT e.posting_id, e.day::text, e.kind, (e.detail->>'truncated_read') IS NOT NULL AS truncated, p.board_id, p.baseline
       FROM posting_events e JOIN postings p ON p.id = e.posting_id
      WHERE p.board_id = ANY($1::int[]) AND e.day >= $2 AND e.day <= $3 AND e.kind IN ('opened', 'closed', 'reopened') AND ${NOT_OFFICE}
      ORDER BY e.id`,
    [ids, since, asOf],
  ) : { rows: [] };
  const { rows: [page] } = await db.query<DetailPageRow>(
    'SELECT url, final_url, last_status, last_error, changed_on::text, last_fetched_at, last_ok_at, roles, roles_none, roles_method FROM careers_pages WHERE company_id = $1', [id],
  );
  if (page) page.roles = currentRoles(page.roles, asOf);
  const { rows: news } = await db.query<NewsItem>(
    `SELECT title, url, coalesce(published_on, first_seen)::text AS day, published_on IS NULL AS approx
       FROM company_news WHERE company_id = $1 ORDER BY coalesce(published_on, first_seen) DESC, id DESC LIMIT 8`, [id],
  );

  const days = Array.from({ length: 30 }, (_, i) => addDays(asOf, i - 29));
  const dayIdx = new Map(days.map((d, i) => [d, i]));
  const daily = days.map((day) => ({ day, opened: 0, closed: 0 }));
  // Each posting's latest opening in the window: 'opened' or 'reopened'.
  const newKind = new Map<string, string>(), newDay = new Map<string, Day>(), counted = new Set<string>();
  for (const e of events) {
    const i = dayIdx.get(e.day);
    if (isOpening(e)) {
      newKind.set(e.posting_id, e.kind);
      newDay.set(e.posting_id, e.day);
      if (i !== undefined && !counted.has(`${e.day}|${e.posting_id}`)) { counted.add(`${e.day}|${e.posting_id}`); itemAt(daily, i).opened++; }
    }
    if (e.kind === 'closed' && i !== undefined) itemAt(daily, i).closed++;
  }
  const shape = (p: DetailPostingRow): DetailPosting => {
    const posted = postedOn(p);
    return {
      id: Number(p.id),
      title: p.title,
      url: p.url,
      location: p.location || null,
      workplace: p.workplace,
      departments: p.departments,
      dept: deptOf(p.title, p.departments),
      cats: catKeys(p.title, p.departments),
      posted: posted.day,
      postedApprox: posted.approx,
      postedSource: posted.source,
      firstSeen: p.first_seen,
      closedOn: p.closed_on,
      platform: platformOf.get(p.board_id) ?? null,
      facts: p.facts ?? null,
      state: p.closed_on ? 'closed' : newKind.get(p.id) === 'reopened' ? 'reopened' : newKind.has(p.id) ? 'new' : 'open',
      openedOn: newDay.get(p.id) ?? null, // the day of its latest opening in these 30 days (Watchlist, #153)
    };
  };
  return {
    asOf,
    company: { ...companyFacts(row), ...evidenceFacts(row) }, // every dated source (#143)
    coverage: boards.length ? boardCoverage(boards) : pageCoverage(page),
    boards: boards.map((b) => ({
      platform: b.platform, token: b.token, status: b.last_status, error: b.last_error, lastScannedAt: b.last_scanned_at, lastOkAt: b.last_ok_at,
      jobCount: b.last_job_count, errors: b.consecutive_errors, foundVia: b.found_via, trackedSince: b.start, sharedWith: b.shared_with ?? [],
    })),
    page: page ? {
      url: page.url, finalUrl: page.final_url, status: page.last_status, error: page.last_error, changedOn: page.changed_on, fetchedAt: page.last_fetched_at, okAt: page.last_ok_at,
      roles: page.roles ? page.roles.map((r) => ({ ...r, cats: catKeys(r.title) })) : null, none: !!page.roles_none, method: page.roles_method ?? null,
    } : null,
    news,
    feeds: row.links?.feeds ?? [],
    open: postings.filter((p) => !p.closed_on).map(shape),
    closed: postings.filter((p) => p.closed_on).map(shape),
    daily,
  };
}

/** Which postings to list. The numbers may be text, as they come in an address. */
export interface PostingQuery { company?: string; since?: Day; state?: string; limit?: number | string; before?: number | string }
/** A posting as /api/postings lists it. */
interface ListedRow {
  id: string; title: string; url: string; location: string | null; departments: string[] | null; workplace: Workplace | null; posted_at: DbTime | null; first_seen: Day; last_seen: Day;
  closed_on: Day | null; content_hash: string; platform: string; token: string; companies: string[] | null;
}
export type ListedPosting = Omit<ListedRow, 'id'> & { id: number };

/** Remote postings, newest first, without descriptions. Cursor paging by id. */
export async function listPostings(db: Queryable, { company, since, state = 'open', limit = 200, before }: PostingQuery = {}): Promise<{ postings: ListedPosting[]; next: number | null }> {
  const where = ['b.active', NOT_OFFICE], args: unknown[] = [];
  const arg = (v: unknown) => { args.push(v); return '$' + args.length; };
  if (company) where.push(`p.board_id IN (SELECT board_id FROM board_companies WHERE company_id = ${arg(company)})`);
  // Opened, changed or reopened on or after `since`: what a browser syncing since then needs to (re)check.
  if (since) where.push(`EXISTS (SELECT 1 FROM posting_events e WHERE e.posting_id = p.id AND e.day >= ${arg(since)} AND e.kind <> 'closed')`);
  if (state === 'open') where.push('p.closed_on IS NULL');
  else if (state === 'closed') where.push('p.closed_on IS NOT NULL');
  if (before) where.push(`p.id < ${arg(before)}`);
  const n = Math.min(Math.max(Math.trunc(Number(limit)) || 200, 1), 1000);
  const { rows } = await db.query<ListedRow>(
    `SELECT p.id, p.title, p.url, p.location, p.departments, p.workplace, p.posted_at, p.first_seen::text, p.last_seen::text,
            p.closed_on::text, p.content_hash, b.platform, b.token,
            (SELECT array_agg(company_id ORDER BY company_id) FROM board_companies WHERE board_id = p.board_id) AS companies
       FROM postings p JOIN boards b ON b.id = p.board_id
      WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT ${n + 1}`,
    args,
  );
  const page = rows.slice(0, n).map((p) => ({ ...p, id: Number(p.id) }));
  return { postings: page, next: rows.length > n ? page.at(-1)?.id ?? null : null };
}

// Events of a scan still running are left out of the "new jobs" mark: they commit board by
// board, so a mark taken mid-scan could pass over one that commits later. (A run "running" for
// hours crashed; health reports it.)
const SETTLED = `(e.run_id IS NULL OR e.run_id NOT IN (SELECT id FROM scan_runs WHERE status = 'running' AND started_at > now() - interval '3 hours'))`;

/** The newest settled event. Found from the end of the primary key, so it needs no index of its own. */
const LATEST = `(SELECT coalesce(max(e.id), 0)::bigint FROM posting_events e WHERE ${SETTLED})`;

// A role can turn up on a board, or come back, long after the employer posted it: a new id for an
// old posting, a board moved to another system. It is not news (issue #265): the employer's own
// date more than this many days before the day it turned up, or "Posted 30+ days ago", keeps it
// out of New jobs. It is still listed under its company like any other open role.
export const NEWS_DAYS = 30;
const IS_NEWS = `(p.posted_at IS NULL OR p.posted_at::date >= ev.day - ${NEWS_DAYS})
        AND coalesce(p.raw->>'postedOn', '') !~* '30\\+ *days'`;

/** Marks are event ids, `after` a posting id; numbers may be text, as they come in an address. */
export interface NewQuery { since?: number | string | null; after?: number | string | null; upto?: number | string | null; limit?: number | string }
type NewRow = Omit<NewPosting, 'id' | 'event'> & FactRow & { event: string; total: string };

/**
 * Roles that opened or reopened after event mark `since` and are still open, for the "new jobs"
 * popup (issues #130, #131), oldest first so a browser can review them a batch at a time:
 * after reviewing a batch it keeps `through` as its new mark, and the rest stay unread.
 * `latest` is the newest settled event; pass it back as `upto` to page a stable snapshot.
 * Roles the employer posted long before they turned up (NEWS_DAYS), and those in an office (NOT_OFFICE), are left out.
 * `total` counts every unread role up to `upto`, loaded or not. Each role counts once, at its
 * latest opening, and says whether it reopened. Initial inventory and cut-short reads are left
 * out (isOpening). Without `since` only `latest` is returned, so a first visit starts from now.
 * `after` is the older mark, a posting id: it is turned into the matching event mark (`since`).
 */
export async function newPostings(db: Queryable, { since, after, upto, limit = 100 }: NewQuery = {}, watch?: DataWatch): Promise<NewPostings> {
  const ask = async () => Number(one(await db.query<{ latest: string }>(`SELECT ${LATEST} AS latest`)).latest);
  let latest = watch ? (await watch(db)).latest : await ask();
  const none = (v: unknown) => v === undefined || v === null || v === '';
  if (none(since) && !none(after)) {
    ({ since } = one(await db.query<{ since: string }>(
      `SELECT coalesce((SELECT max(e.id) FROM posting_events e WHERE e.kind = 'opened'
                         AND e.posting_id = (SELECT max(id) FROM postings WHERE id <= $1)), 0)::bigint AS since`, [after],
    )));
  }
  if (none(since)) return { latest, since: null, through: latest, total: 0, postings: [] };
  // A mark newer than the one kept here came from another process, a moment ahead of this one.
  if (watch && Number(since) > latest) latest = await ask();
  const top = none(upto) ? latest : Math.min(Number(upto), latest);
  // Nothing has happened since: what almost every open tab is told between two scans (#347).
  if (Number(since) >= top) return { latest: top, since: Number(since), through: top, total: 0, postings: [] };
  const n = Math.min(Math.max(Number(limit ?? 100), 0), 200);
  const { rows } = await db.query<NewRow>(
    `WITH ev AS (
       SELECT DISTINCT ON (e.posting_id) e.posting_id, e.id AS event, e.kind, e.day
         FROM posting_events e JOIN postings p ON p.id = e.posting_id
        WHERE e.id > $1 AND e.id <= $2 AND ${SETTLED}
          AND (e.kind = 'reopened' OR (e.kind = 'opened' AND NOT p.baseline)) AND e.detail->>'truncated_read' IS NULL
        ORDER BY e.posting_id, e.id DESC
     )
     SELECT p.id, p.title, p.url, p.location, p.workplace, p.first_seen::text, p.posted_at::date::text AS posted_on, b.platform,
            ev.event, ev.kind = 'reopened' AS reopened, ev.day::text AS opened_on,
            (SELECT array_agg(company_id ORDER BY company_id) FROM board_companies WHERE board_id = p.board_id) AS companies,
            ${FACT_COLS}, count(*) OVER () AS total
       FROM ev JOIN postings p ON p.id = ev.posting_id JOIN boards b ON b.id = p.board_id
      WHERE b.active AND p.closed_on IS NULL AND ${IS_NEWS} AND ${NOT_OFFICE}
      ORDER BY ev.event LIMIT ${Math.max(n, 1)}`,
    [since, top],
  );
  const total = Number(rows[0]?.total ?? 0); // counted over all of them, so no row is none
  const page = n ? rows : [];
  await readFacts(page);
  return {
    latest: top,
    since: Number(since),
    // The mark once this batch is reviewed: the last one sent, or the snapshot top if that was all.
    through: page.length < total ? Number(page.at(-1)?.event ?? since) : top,
    total,
    postings: page.map(({ total: _t, event, ...p }) => ({ ...p, id: Number(p.id), event: Number(event) })),
  };
}

// The employer moved to another hiring system, or left the list: nobody reads this board any more, so its
// open roles cannot be told from closed ones (#487). The last day they were seen, or null while that is not so.
export const TRACKED_UNTIL = `CASE WHEN NOT b.active AND p.closed_on IS NULL THEN p.last_seen::text END`;

/** One posting with its description and history. */
export async function postingDetail(db: Queryable, id: number | string): Promise<PostingDetail | null> {
  const { rows: [p] } = await db.query<Omit<PostingDetail, 'id' | 'dept' | 'events'> & FactRow>(
    `SELECT p.id, p.title, p.url, p.location, p.departments, p.workplace, p.description, p.posted_at, p.first_seen::text,
            p.last_seen::text, p.closed_on::text, ${TRACKED_UNTIL} AS tracked_until, p.reopened_count, p.content_hash, b.platform, b.token, ${FACT_COLS},
            (SELECT array_agg(company_id ORDER BY company_id) FROM board_companies WHERE board_id = p.board_id) AS companies
       FROM postings p JOIN boards b ON b.id = p.board_id WHERE p.id = $1`,
    [id],
  );
  if (!p) return null;
  await readFacts([p]);
  const { rows: events } = await db.query<PostingDetail['events'][number]>('SELECT day::text, kind, detail FROM posting_events WHERE posting_id = $1 ORDER BY id', [id]);
  return { ...p, id: Number(p.id), dept: deptOf(p.title, p.departments), events };
}

/** Where a posting's application form is: its link, its board and its id there (ats/forms.ts, #415). */
export async function postingFormRef(db: Queryable, id: number | string): Promise<FormRef | null> {
  const { rows: [p] } = await db.query<{ id: string; url: string; external_id: string; platform: string; token: string; closed: boolean; tracked_until: Day | null }>(
    `SELECT p.id, p.url, p.external_id, b.platform, b.token, p.closed_on IS NOT NULL AS closed, ${TRACKED_UNTIL} AS tracked_until
       FROM postings p JOIN boards b ON b.id = p.board_id WHERE p.id = $1`, [id]);
  return p ? { id: Number(p.id), url: p.url, externalId: p.external_id, platform: p.platform, token: p.token, closed: p.closed, trackedUntil: p.tracked_until } : null;
}

/** Caches the Pulse payload until a newer scan finishes or a label is saved. */
export const pulseCache = (watch = dataWatch(0)): PayloadCache => perScan(async (db) => buildPulse(await load(db)), watch, (m) => `${m.scan}|${m.labels}`);

/** The employer's own day for the compact list; the first-seen day is in the row already. */
const postedMark = (p: DatedPosting): string | null => { const d = postedOn(p); return d.day && d.source !== 'first_seen' ? (d.approx ? '~' : '') + d.day : null; };

/** The postings of /api/open, of a posting p and its board b. */
const OPEN_ROLES = `b.active AND p.closed_on IS NULL AND ${NOT_OFFICE}`;

/**
 * Every open remote posting in a compact form, for the browser's free code filters (milestone 5) and
 * the Opportunities search (issue #150). Rows: [id, boardId, title, location, workplace,
 * firstSeen, contentHash, the place it is limited to, what it asks (web/asks.ts), the day it was posted]; `boards` maps a board id to the companies that use it, `platforms` a
 * board id to its job system, and `pages` a company to the roles read off its careers page
 * without AI ([title, link or null]). Links and descriptions are fetched on demand.
 */
async function loadOpen(db: Queryable): Promise<OpenList> {
  const { rows } = await db.query<FactRow & DatedPosting & { board_id: number; hash: string; baseline: boolean; skill_keys: string[] | null; skill_text?: string | null }>(
    `SELECT p.id, p.board_id, p.title, p.location, p.workplace, p.first_seen::text, left(p.content_hash, 16) AS hash, p.baseline, p.posted_at::date::text AS posted_on,
            p.raw->>'postedOn' AS posted_text, p.raw->>'postedReadOn' AS posted_read, ${FACT_COLS}, ${SKILL_KEY_COLS}
       FROM postings p JOIN boards b ON b.id = p.board_id WHERE ${OPEN_ROLES} ORDER BY p.id`,
  );
  // The place a role's text limits remote work to (facts.ts), so the Where filter can hide
  // "France only" roles before their details are loaded.
  await readFacts(rows);
  const skills = await readSkillPlaces(rows);
  const { rows: links } = await db.query<{ board_id: number; platform: string; companies: string[] }>(
    `SELECT bc.board_id, b.platform, array_agg(bc.company_id ORDER BY bc.company_id) AS companies
       FROM board_companies bc JOIN boards b ON b.id = bc.board_id WHERE b.active GROUP BY bc.board_id, b.platform`,
  );
  // Careers-page roles only count for companies without a board, as in the Pulse payload.
  const { rows: pages } = await db.query<{ company_id: string; roles: PageRoleRow[] }>(
    `SELECT cp.company_id, cp.roles FROM careers_pages cp JOIN companies c ON c.id = cp.company_id
      WHERE c.removed_at IS NULL AND cp.roles IS NOT NULL AND jsonb_array_length(cp.roles) > 0
        AND NOT EXISTS (SELECT 1 FROM board_companies bc JOIN boards b ON b.id = bc.board_id WHERE bc.company_id = cp.company_id AND b.active)
      ORDER BY cp.company_id`,
  );
  const today = new Date().toISOString().slice(0, 10);
  return {
    fields: ['id', 'board', 'title', 'location', 'workplace', 'firstSeen', 'hash', 'limit', 'asks', 'posted'],
    skills: SKILLS.map(([key]) => key),
    boards: Object.fromEntries(links.map((l) => [l.board_id, l.companies])),
    platforms: Object.fromEntries(links.map((l) => [l.board_id, l.platform])),
    pages: Object.fromEntries(pages.map((p) => [p.company_id, (currentRoles(p.roles, today) ?? []).filter((r) => r?.title).map((r): [string, string | null, Day?] => r.posted ? [String(r.title), r.url || null, r.posted] : [String(r.title), r.url || null])])),
    rows: rows.map((p, i): OpenRow => [Number(p.id), p.board_id, p.title, p.location || null, p.workplace, p.first_seen, p.hash, p.facts?.limit?.where ?? null, packAsks(p.facts, { baseline: p.baseline, skills: skills[i] }), postedMark(p)]),
  };
}

// What a cached payload depends on: the last finished scan and the last catalog change
// (the owner can add, remove or correct companies between scans).
const SCAN_KEY = `(SELECT coalesce(max(id), 0) || '-' || coalesce(floor(extract(epoch FROM max(finished_at)))::bigint, 0) FROM scan_runs WHERE status = 'done')
  || '-' || (SELECT coalesce(floor(extract(epoch FROM max(updated_at)) * 1000)::bigint, 0) FROM companies)
  || '-' || (SELECT coalesce(floor(extract(epoch FROM max(updated_at)) * 1000)::bigint, 0) FROM company_edits)`;
const LABELS_KEY = `(SELECT count(*) || '-' || coalesce(floor(extract(epoch FROM max(created_at)) * 1000)::bigint, 0) FROM labels)`;

/** What the kept answers depend on: the scan and catalog key, the labels, and the newest settled posting event. */
export interface DataMark { scan: string; labels: string; latest: number }
/** `fresh` asks the database again: the owner sees a change they just made, whichever process answers. Only for a session that was looked up, never for a cookie alone (#531). */
export interface ReadOptions { fresh?: boolean }
export interface DataWatch {
  (db: Queryable, opts?: ReadOptions): Promise<DataMark>;
  /** Something was written here just now: whoever asks next is told what the database says then. */
  stale(): void;
}
/** How long an answer may miss a change, in every process (#344, #347). */
export const WATCH_MS = 2000;

/**
 * Asks the database what has changed at most once in `ttlMs`, however many people visit (#344).
 * With 0 it asks every time.
 */
export function dataWatch(ttlMs = WATCH_MS): DataWatch {
  let mark: DataMark | null = null, askedAt = -Infinity, asking: Promise<DataMark> | null = null;
  const ask = async (db: Queryable) => {
    const at = performance.now();
    const k = one(await db.query<{ key: string; labels: string; latest: string }>(`SELECT ${SCAN_KEY} AS key, ${LABELS_KEY} AS labels, ${LATEST} AS latest`));
    const now: DataMark = { scan: k.key, labels: k.labels, latest: Number(k.latest) };
    if (at >= askedAt) { mark = now; askedAt = at; } // an answer that took longer does not undo a newer one
    return now;
  };
  const watch = async (db: Queryable, { fresh = false }: ReadOptions = {}) => {
    if (fresh || !ttlMs) return ask(db);
    if (mark && performance.now() - askedAt < ttlMs) return mark;
    if (!asking) {
      const mine = ask(db).finally(() => { if (asking === mine) asking = null; });
      asking = mine;
    }
    return asking;
  };
  // A question already on its way may have been answered before the write: it no longer counts.
  return Object.assign(watch, { stale: () => { mark = null; asking = null; askedAt = performance.now(); } });
}

/** An answer kept as JSON text (or as the bytes of a file), and the key of the data it was made from. */
export interface Payload<B = string> { key: string; body: B }
export type PayloadCache<B = string> = (db: Queryable, opts?: ReadOptions) => Promise<Payload<B>>;

/** Caches a payload builder until what it depends on changes, like the Pulse payload. */
const perScan = <T>(builder: (db: Queryable) => Promise<T>, watch: DataWatch, keyOf = (m: DataMark) => m.scan): PayloadCache => keptPerScan(async (db) => JSON.stringify(await builder(db)), watch, keyOf);
function keptPerScan<B>(builder: (db: Queryable) => Promise<B>, watch: DataWatch, keyOf = (m: DataMark) => m.scan): PayloadCache<B> {
  let kept: Payload<B> | null = null, building: { key: string; made: Promise<Payload<B>> } | null = null;
  return async (db, opts) => {
    const key = keyOf(await watch(db, opts));
    if (kept?.key === key) return kept;
    // One build for everyone who waits; one begun before the last change is not good enough.
    if (building?.key !== key) {
      const mine = {
        key,
        made: builder(db).then((body) => { const p = { key, body }; if (building === mine) kept = p; return p; })
          .finally(() => { if (building === mine) building = null; }),
      };
      building = mine;
    }
    return building.made;
  };
}
export const openCache = (watch = dataWatch(0)) => perScan(loadOpen, watch);
/** What the same postings are about, for the search by meaning (meaning.ts, #588). */
export const meaningCache = (watch = dataWatch(0)): PayloadCache<Buffer> => keptPerScan((db) => loadMeanings(db, OPEN_ROLES), watch);
/** What employers ask for by kind of role (web/demand.ts), counted from the list of open roles once after each scan. */
export const demandCache = (open: PayloadCache, watch = dataWatch(0)) => perScan(async (db) => demandOf(JSON.parse((await open(db)).body) as OpenList, new Date().toISOString().slice(0, 10)), watch);

/**
 * Worldwide labels saved on the server for open postings (milestone 6): checks the owner's
 * browser made with Claude, and the owner's own corrections, which win. Only labels made from
 * a posting's current text are listed. Rows: [postingId, hash, source, promptVersion, model, result].
 */
async function loadLabels(db: Queryable): Promise<LabelList> {
  const { rows } = await db.query<{ posting_id: string; hash: string; source: string; prompt_version: string | null; model: string | null; result: WorldwideLabel }>(
    `SELECT DISTINCT ON (l.posting_id) l.posting_id, left(p.content_hash, 16) AS hash, l.source, l.prompt_version, l.model, l.result
       FROM labels l JOIN postings p ON p.id = l.posting_id AND p.content_hash = l.content_hash
       JOIN boards b ON b.id = p.board_id
      WHERE l.kind = 'worldwide' AND p.closed_on IS NULL AND b.active
      ORDER BY l.posting_id, (l.source = 'owner') DESC, l.created_at DESC`,
  );
  return {
    fields: ['id', 'hash', 'source', 'promptVersion', 'model', 'result'],
    rows: rows.map((r): LabelRow => [Number(r.posting_id), r.hash, r.source, r.prompt_version, r.model, r.result]),
  };
}
// Labels change whenever the owner's browser saves some, not only after a scan.
export const labelsCache = (watch = dataWatch(0)) => perScan(loadLabels, watch, (m) => `${m.scan}|${m.labels}`);

/** Up to 100 postings by id, with descriptions, for the browser to send to Claude. */
export async function postingsByIds(db: Queryable, ids: (number | string | null)[]): Promise<{ postings: PostingText[] }> {
  const { rows } = await db.query<Omit<PostingText, 'id'> & { id: string }>(
    `SELECT p.id, p.title, p.location, p.workplace, p.departments, p.description, p.url, left(p.content_hash, 16) AS hash,
            (SELECT array_agg(company_id ORDER BY company_id) FROM board_companies WHERE board_id = p.board_id) AS companies
       FROM postings p WHERE p.id = ANY($1::bigint[])`,
    [ids],
  );
  return { postings: rows.map((p) => ({ ...p, id: Number(p.id) })) };
}

/**
 * Up to 100 postings by id without descriptions (issues #152, #168): the official link, the job
 * system, the dates and the facts read from the text, for the rows a list is showing.
 */
export async function postingBriefs(db: Queryable, ids: (number | string | null)[]): Promise<{ postings: PostingBrief[] }> {
  const { rows } = await db.query<DatedPosting & FactRow & { url: string; closed_on: Day | null; platform: string }>(
    `SELECT p.id, p.url, p.posted_at::date::text AS posted_on, p.raw->>'postedOn' AS posted_text, p.raw->>'postedReadOn' AS posted_read, p.first_seen::text, p.baseline,
            p.closed_on::text, b.platform, p.title, p.location, p.workplace, ${FACT_COLS}
       FROM postings p JOIN boards b ON b.id = p.board_id WHERE p.id = ANY($1::bigint[])`,
    [ids],
  );
  await readFacts(rows);
  return {
    postings: rows.map((p): PostingBrief => {
      const posted = postedOn(p);
      return { id: Number(p.id), url: p.url, platform: p.platform, posted: posted.day, postedApprox: posted.approx, postedSource: posted.source, firstSeen: p.first_seen, closedOn: p.closed_on, facts: p.facts ?? null };
    }),
  };
}

/** How long a role stays on the list below after it was last seen. */
const UNTRACKED_DAYS = 365;

/**
 * Every role whose board is not read any more (#487), with the day it was last seen: the same list for everyone, so a
 * browser finds its saved roles on it without saying which they are. One last seen more than a year ago is left out.
 */
export async function untrackedRoles(db: Queryable): Promise<UntrackedRoles> {
  const { rows } = await db.query<{ id: string; seen: Day }>(
    `SELECT p.id, p.last_seen::text AS seen FROM boards b JOIN postings p ON p.board_id = b.id
      WHERE NOT b.active AND p.closed_on IS NULL AND p.last_seen > current_date - $1::int ORDER BY p.id`, [UNTRACKED_DAYS]);
  return { roles: rows.map((r) => [Number(r.id), r.seen]) };
}

/** Careers pages of companies without a readable board, with the hash of their current text. */
export async function careersPages(db: Queryable): Promise<{ pages: CareersPage[] }> {
  const { rows } = await db.query<CareersPage>(
    `SELECT cp.company_id AS company, cp.url, cp.final_url AS "finalUrl", left(cp.current_hash, 16) AS hash, cp.changed_on::text AS "changedOn",
            cp.last_status AS status, length(s.text) AS chars
       FROM careers_pages cp LEFT JOIN page_snapshots s ON s.company_id = cp.company_id AND s.content_hash = cp.current_hash
      ORDER BY cp.company_id`,
  );
  return { pages: rows };
}

/** The current text of one company's careers page. */
export async function careersPageText(db: Queryable, company: string): Promise<CareersPageText | null> {
  const { rows: [r] } = await db.query<CareersPageText>(
    `SELECT cp.company_id AS company, cp.url, cp.final_url AS "finalUrl", left(cp.current_hash, 16) AS hash, s.day::text AS day, s.text
       FROM careers_pages cp JOIN page_snapshots s ON s.company_id = cp.company_id AND s.content_hash = cp.current_hash
      WHERE cp.company_id = $1`,
    [company],
  );
  return r ?? null;
}
