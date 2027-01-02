// A synthetic database for the browser journeys (#145): made-up employers on made-up boards,
// read on two nights. Nothing here touches the network; the "scans" are written straight
// through applyBoardScan, the same code the nightly scan uses.
//
//   night 1 (2026-12-01)  every board's first read: initial inventory, never "new"
//   night 2 (2026-12-16)  292 roles open across three employers and two close
//
// A browser that last looked after night 1 (markBefore) has a 292-role New jobs backlog.

import { tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan } from '../src/scan.ts';
import type { BoardPosting, JobBoards, Pool, SeedCompany } from '../src/types.ts';

export const NIGHT1 = '2026-12-01';
export const NIGHT2 = '2026-12-16';
/** What the browser's clock reads during the journeys: the morning after night 2. */
export const NOW = '2026-12-17T10:00:00Z';
export const BACKLOG = 292;

const co = (id: string, name: string, extra: Partial<SeedCompany> = {}): SeedCompany => ({
  id, name, website: `https://${id}.example`, careers: { careers_url: `https://${id}.example/careers` },
  worldwide_hiring: { status: 'source_verified_worldwide', confidence: 'medium' }, remote_model: { value: 'fully_remote' },
  company_size: { band: '51-250' }, tech_stack: { values: ['javascript'] }, ...extra,
});

export const COMPANIES = [
  co('northwind', 'Northwind Remote', { company_size: { band: '251-1000' } }),
  co('globex', 'Globex Anywhere', { startup: { founded: 2021, team_size: 'about 120 (Nov 2026)', funding_stage: 'Series B', funding_detail: '$33M Series B, April 2026', source_url: 'https://globex.example/about', checked_on: '2026-12-15' } }),
  co('initrode', 'Initrode Labs', { worldwide_hiring: { status: 'requires_verification', confidence: 'unverified' } }),
  co('quietco', 'Quiet Company'), // a board with no openings: stays listed
  co('pagehouse', 'Pagehouse', { worldwide_hiring: { status: 'likely_region_restricted', confidence: 'low' } }),
  ...['alder', 'birch', 'cedar', 'dogwood', 'elm', 'fir'].map((t, i) => co(`${t}works`, `${t[0].toUpperCase()}${t.slice(1)} Works`, { company_size: { band: ['11-50', '51-250', '1001-5000'][i % 3] } })),
];
const BOARDS: Record<string, { platform: string; token: string }[]> = {
  northwind: [{ platform: 'greenhouse', token: 'northwind' }],
  globex: [{ platform: 'lever', token: 'globex' }],
  initrode: [{ platform: 'ashby', token: 'initrode' }],
  quietco: [{ platform: 'greenhouse', token: 'quietco' }],
  ...Object.fromEntries(['alder', 'birch', 'cedar', 'dogwood', 'elm', 'fir'].map((t) => [`${t}works`, [{ platform: 'lever', token: `${t}works` }]])),
};

const TITLES = ['Backend Engineer', 'Frontend Engineer', 'Customer Support Specialist', 'Account Executive', 'Product Designer', 'Data Analyst', 'Technical Writer', 'Recruiter', 'Product Manager', 'Site Reliability Engineer', 'Solutions Engineer', 'Customer Success Manager'];
const PLACES = ['Remote - Worldwide', 'Remote', 'Remote (United States only)', 'Remote - Germany', 'Remote - EMEA', 'Anywhere'];

function job(board: string, n: number, extra: Partial<BoardPosting> = {}): BoardPosting {
  const title = `${TITLES[n % TITLES.length]}${n >= TITLES.length ? ` ${Math.floor(n / TITLES.length) + 1}` : ''}`;
  return {
    externalId: `${board}-${n}`, title, url: `https://jobs.example/${board}/${n}`, location: PLACES[n % PLACES.length],
    departments: [], workplace: 'remote', description: `${title} at a made-up company. Synthetic posting for browser tests.`, postedAt: null, raw: {}, ...extra,
  };
}
/** What Cedar Works asks for in each of its roles: the estimates about applying (#501) are checked on these. */
const ASKS = [
  'We are a small team that makes planting guides. Requirements: 10+ years of experience with PostgreSQL. A master’s degree is required. Please include a cover letter. You will do a take-home assignment, and there are 6 interview stages.',
  'We are a small team that makes planting guides. Requirements: 2+ years of experience with React. No degree required. No cover letter needed. A real person reads every application.',
  'We are a small team that makes planting guides. Requirements: 1+ years of experience. No degree required. No cover letter needed.',
  'We are a small team that makes planting guides. Requirements: 5+ years of experience. Please include a cover letter.',
];
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);

/** Each board's roles on each night. Night 2 adds 292 roles: 150 + 100 + 42. */
export function boardJobs(night: number): Record<string, BoardPosting[]> {
  const one = {
    northwind: range(0, 12), globex: range(0, 8), initrode: range(0, 6), quietco: [],
    alderworks: range(0, 3), birchworks: range(0, 2), cedarworks: range(0, 4), dogwoodworks: range(0, 1), elmworks: range(0, 2), firworks: range(0, 3),
  };
  const two = { ...one, northwind: range(0, 162), globex: range(1, 108), initrode: range(0, 48).filter((n) => n !== 2) };
  const plan = night === 1 ? one : two;
  return Object.fromEntries(Object.entries(plan).map(([token, ns]) => [token, ns.map((n) => job(token, n, token === 'cedarworks' ? { description: ASKS[n] } : {}))]));
}

/** Writes the fixture into an empty, migrated database. Returns { markBefore }: the New jobs mark after night 1. */
export async function seedFixture(db: Pool): Promise<{ markBefore: number }> {
  const { rows: [{ n }] } = await db.query('SELECT count(*)::int AS n FROM companies');
  if (n) throw new Error('The database already has companies: the fixture goes into an empty one');
  const jobBoards: JobBoards = Object.fromEntries(Object.entries(BOARDS).map(([id, boards]) => [id, { boards }]));
  // Pagehouse has no board, only a careers page.
  jobBoards.pagehouse = { boards: [], careers_page: { url: 'https://pagehouse.example/careers' } };
  await syncCatalog(db, COMPANIES, jobBoards);
  const boards = new Map<string, number>((await db.query('SELECT id, token FROM boards')).rows.map((r) => [r.token, r.id]));
  let markBefore = 0;
  for (const [night, day] of [[1, NIGHT1], [2, NIGHT2]] as const) {
    const { rows: [run] } = await db.query(`INSERT INTO scan_runs (day, status, started_at) VALUES ($1, 'running', $2::date + time '02:00') RETURNING id`, [day, day]);
    for (const [token, jobs] of Object.entries(boardJobs(night))) {
      await tx(db, (c) => applyBoardScan(c, { boardId: boards.get(token)!, jobs, day, runId: run.id }));
    }
    // The last run finished just now, as far as the server's health check (real time) is concerned.
    await db.query(`UPDATE scan_runs SET status = 'done', finished_at = CASE WHEN $3 THEN now() ELSE $2::date + time '02:30' END WHERE id = $1`, [run.id, day, night === 2]);
    if (night === 1) markBefore = Number((await db.query('SELECT coalesce(max(id), 0) AS m FROM posting_events')).rows[0].m);
  }
  return { markBefore };
}
