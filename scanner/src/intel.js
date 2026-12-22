// Company intelligence beyond the Pulse payload (issues #143, #160, #161), all public job data:
//
//   evidenceFacts   (evidence.js) every piece of worldwide-hiring evidence for a company, with its dates, so
//                   the browser can show the excerpt, source, date and confidence and keep older
//                   or conflicting sources within reach (#143).
//   companyHistory  one company's last 12 months: which days its job board was read, failed or
//                   not scanned; openings, reopenings and closures by role family; the first
//                   inventory kept apart; and the roles behind them with the skills, experience
//                   and certifications each one names (#160, #161).
//
// Openings follow the same policy as api.js (isOpening): a board's first read is inventory, a
// reopened role counts once as a reopening, cut-short reads are left out.

import { isOpening, monthsEnding, postedOn } from './api.js';
import { CATEGORIES, categoriesOf } from '../../web/categories.js';
import { yearsAsked, seniorityOf } from '../../web/facts.js';
import { skillsIn } from '../../web/skillwords.js';

export { evidenceFacts } from './evidence.js';

const DAY = 86_400_000;
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const catKeys = (title, departments) => categoriesOf(title, departments).map((i) => CATEGORIES[i].key);

/** Windows the history endpoint accepts, in days. */
export const HISTORY_WINDOWS = [30, 90, 180, 365];
/**
 * Months of history before seasonality or a forecast could even be considered (#160): two full
 * years, so each calendar month is seen twice. Nothing of the kind is shown before then, and
 * nothing is shown after either until it has been validated.
 */
export const MIN_SEASONAL_MONTHS = 24;

/** Days from `a` to `b`, both included, as YYYY-MM-DD. */
function daysFrom(a, b) {
  const out = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * How each day went for a company's boards: 'read' (every board read), 'partial' (some read),
 * 'failed' (read attempted, none good), 'assumed' (a finished scan covered it before reads were
 * recorded one by one), 'none' (no scan that night) or 'before' (before tracking began).
 */
export function dayStates({ days, start, boards, reads, runs }) {
  const byDay = new Map();
  for (const r of reads) {
    if (!byDay.has(r.day)) byDay.set(r.day, new Map());
    const m = byDay.get(r.day), ok = r.status === 'ok' || r.status === 'truncated';
    m.set(r.board_id, (m.get(r.board_id) ?? false) || ok);
  }
  const runDays = new Set(runs.map((r) => r.day));
  const firstRead = reads.length ? reads.map((r) => r.day).sort()[0] : null;
  return days.map((d) => {
    if (!start || d < start) return 'before';
    const m = byDay.get(d);
    if (m) {
      const good = [...m.values()].filter(Boolean).length;
      return good === 0 ? 'failed' : good < boards ? 'partial' : 'read';
    }
    if (runDays.has(d)) return firstRead && d >= firstRead ? 'failed' : 'assumed';
    return 'none';
  });
}

/**
 * Folds events into months: distinct postings opened (after the first read), reopened and
 * closed, by role family, and the first inventory. Pure, so a fixture can check it against Pulse.
 */
export function monthCounts({ months, events, catsOf }) {
  const idx = new Map(months.map((m, i) => [m, i]));
  const blank = () => ({ opened: 0, reopened: 0, closed: 0, inventory: 0, byCat: {} });
  const out = months.map(blank);
  const seen = new Set();
  for (const e of events) {
    const i = idx.get(e.day.slice(0, 7));
    if (i === undefined) continue;
    let kind = null;
    if (e.kind === 'opened' && e.baseline && !e.truncated) kind = 'inventory';
    else if (isOpening(e)) kind = e.kind === 'reopened' ? 'reopened' : 'opened';
    else if (e.kind === 'closed') kind = 'closed';
    if (!kind) continue;
    // One posting counts once per month for each kind, however many scans saw it that day.
    const k = `${i}|${kind}|${e.posting_id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out[i][kind]++;
    if (kind === 'inventory') continue;
    for (const c of catsOf(e.posting_id)) {
      const b = (out[i].byCat[c] ??= { opened: 0, reopened: 0, closed: 0 });
      b[kind]++;
    }
  }
  return out;
}

/** The last 30 days counted exactly as Pulse counts new30 and closed30. */
export function last30({ asOf, events }) {
  const from = addDays(asOf, -29);
  const opened = new Set(), reopened = new Set();
  let closed = 0;
  for (const e of events) {
    if (e.day < from || e.day > asOf) continue;
    if (isOpening(e)) { opened.add(String(e.posting_id)); if (e.kind === 'reopened') reopened.add(String(e.posting_id)); }
    if (e.kind === 'closed') closed++;
  }
  return { from, to: asOf, opened: opened.size, reopened: reopened.size, closed };
}

/** One company's coverage, monthly activity and supporting roles. `days` is the roles window. */
export async function companyHistory(db, id, { days = 180 } = {}) {
  const { rows: [row] } = await db.query('SELECT id, name FROM companies WHERE id = $1 AND removed_at IS NULL', [id]);
  if (!row) return null;
  const { rows: [run] } = await db.query(`SELECT day::text FROM scan_runs WHERE status = 'done' ORDER BY (only_companies IS NULL) DESC, id DESC LIMIT 1`);
  const asOf = run?.day ?? new Date().toISOString().slice(0, 10);
  const months = monthsEnding(asOf, 12);
  const monthFrom = months[0] + '-01';
  const from = addDays(asOf, -(days - 1));
  const { rows: boards } = await db.query(
    `SELECT b.id, b.platform, b.token, b.baselined_at::date::text AS baselined_on,
            (SELECT min(first_seen)::text FROM postings WHERE board_id = b.id) AS start
       FROM board_companies bc JOIN boards b ON b.id = bc.board_id WHERE bc.company_id = $1 AND b.active ORDER BY b.platform`, [id],
  );
  const ids = boards.map((b) => b.id);
  const base = { asOf, id: row.id, months, window: { from, to: asOf, days }, minSeasonalMonths: MIN_SEASONAL_MONTHS, seasonality: null };
  if (!ids.length) return { ...base, tracked: false, start: null, days: [], monthly: [], last30: null, roles: [] };

  const starts = boards.flatMap((b) => [b.baselined_on, b.start]).filter(Boolean).sort();
  const start = starts[0] ?? null;
  const [{ rows: runs }, { rows: reads }, { rows: events }] = await Promise.all([
    db.query(`SELECT day::text FROM scan_runs WHERE status = 'done' AND day >= $1 AND day <= $2 AND (only_companies IS NULL OR $3 = ANY(only_companies))`, [monthFrom, asOf, id]),
    db.query('SELECT board_id, day::text, status FROM board_reads WHERE board_id = ANY($1::int[]) AND day >= $2 AND day <= $3', [ids, monthFrom, asOf]),
    db.query(
      `SELECT e.posting_id, e.day::text, e.kind, (e.detail->>'truncated_read') IS NOT NULL AS truncated, p.baseline
         FROM posting_events e JOIN postings p ON p.id = e.posting_id
        WHERE p.board_id = ANY($1::int[]) AND e.day >= $2 AND e.day <= $3 AND e.kind IN ('opened', 'closed', 'reopened')
        ORDER BY e.id`, [ids, monthFrom, asOf],
    ),
  ]);
  // Roles behind the numbers: anything that opened, reopened or closed in the window, or is open now.
  const { rows: postings } = await db.query(
    `SELECT p.id, p.title, p.url, p.location, p.workplace, p.departments, p.first_seen::text, p.closed_on::text, p.baseline,
            p.posted_at::date::text AS posted_on, p.raw->>'postedOn' AS posted_text, p.raw->>'postedReadOn' AS posted_read, p.description
       FROM postings p
      WHERE p.board_id = ANY($1::int[])
        AND (p.closed_on IS NULL OR p.closed_on >= $2 OR EXISTS (SELECT 1 FROM posting_events e WHERE e.posting_id = p.id AND e.day >= $2))
      ORDER BY p.first_seen DESC, p.id DESC LIMIT 800`, [ids, from],
  );
  const cats = new Map(postings.map((p) => [String(p.id), catKeys(p.title, p.departments)]));
  const missing = [...new Set(events.map((e) => String(e.posting_id)).filter((k) => !cats.has(k)))];
  if (missing.length) {
    const { rows } = await db.query('SELECT id, title, departments FROM postings WHERE id = ANY($1::bigint[])', [missing]);
    for (const r of rows) cats.set(String(r.id), catKeys(r.title, r.departments));
  }

  const allDays = daysFrom(monthFrom, asOf);
  const states = dayStates({ days: allDays, start, boards: boards.length, reads, runs });
  const counts = monthCounts({ months, events, catsOf: (pid) => cats.get(String(pid)) ?? [] });
  const monthly = months.map((m, i) => {
    const tally = { read: 0, partial: 0, failed: 0, assumed: 0, none: 0, before: 0 };
    allDays.forEach((d, k) => { if (d.startsWith(m)) tally[states[k]]++; });
    const total = Object.values(tally).reduce((a, b) => a + b, 0);
    const tracked = total - tally.before;
    const observed = tally.read + tally.partial + tally.assumed;
    const inProgress = m === asOf.slice(0, 7);
    const first = !!start && start.slice(0, 7) === m;
    const state = !tracked ? 'before' : first ? 'first' : observed === 0 ? 'missing' : observed < tracked || inProgress ? 'partial' : 'full';
    return { month: m, state, inProgress, days: total, tracked, observed, ...tally, ...counts[i] };
  });

  const evBy = new Map();
  for (const e of events) {
    const k = String(e.posting_id);
    if (!evBy.has(k)) evBy.set(k, []);
    evBy.get(k).push([e.day, e.kind]);
  }
  const roles = postings.map((p) => {
    const text = p.description ?? '';
    return {
      id: Number(p.id),
      title: p.title,
      url: p.url,
      location: p.location || null,
      workplace: p.workplace,
      cats: cats.get(String(p.id)) ?? [],
      posted: postedOn(p).day,
      firstSeen: p.first_seen,
      closedOn: p.closed_on,
      inventory: !!p.baseline,
      events: evBy.get(String(p.id)) ?? [],
      years: yearsAsked(text),
      seniority: seniorityOf(p.title),
      skills: skillsIn(p.title, text),
    };
  });
  return {
    ...base,
    tracked: true,
    start,
    boards: boards.map((b) => ({ platform: b.platform, token: b.token, since: [b.baselined_on, b.start].filter(Boolean).sort()[0] ?? null })),
    days: allDays.slice(-90).map((d, i, a) => [d, states[states.length - a.length + i]]),
    monthly,
    last30: last30({ asOf, events }),
    roles,
  };
}
