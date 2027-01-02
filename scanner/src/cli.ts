#!/usr/bin/env node
// Borderless scanner command line.
//   discover [--only id1,id2] [--concurrency 12]
//       Finds each company's job board and writes data/job_boards.json. No database needed.
//   migrate                      Creates or updates the database tables.
//   sync                         Loads companies.json and data/job_boards.json into the database.
//   scan [--only id1,id2]        Reads every active board and careers page and records changes.
//   daily                        migrate + sync + scan: what the hourly timer runs. Also checks
//                                again research finds waiting for review whose retry is due (#144).
//   enrich [--only id1,id2]      Finds each company's culture page, news feeds and headquarters and
//                                writes data/company_links.json. No database needed.
//   weekly                       discover + enrich + sync: re-checks boards, links and feeds.
//   status                       Prints the latest runs and boards that need attention.
// Database commands read DATABASE_URL. JOB_BOARDS_FILE moves data/job_boards.json elsewhere
// (the server keeps it outside the git checkout so the weekly re-check can rewrite it).

import fs from 'node:fs';
import { discoverCompany, applyOverride, boardEntry, keepLastGood } from './discover.ts';
import { pool } from './http.ts';
import { connect, migrate as runMigrations } from './db.ts';
import { jobBoardsPath, companyLinksPath, readSeed, syncAll, addedCompanies, readOverrides } from './catalog.ts';
import { DamagedLists } from './sync.ts';
import { runScan } from './scan.ts';
import { refreshFacts } from './facts.ts';
import { refreshMeanings } from './meaning.ts';
import { createAdmin } from './admin.ts';
import { enrichSite, headquarters } from './enrich.ts';
import { itemAt, one } from './sure.ts';
import type { CheckedEntry, Discovery } from './discover.ts';
import type { SiteLinks } from './enrich.ts';
import type { ScanStats } from './scan.ts';
import type { CompanyLinks, Pool } from './types.ts';

/** The words after the command, and its --options: their value, or true for one without. */
interface Options { _: string[]; only?: string | true; concurrency?: string | true; [option: string]: string | true | string[] | undefined }

/** Sorts entries by their name, in the order sort() gives names. */
const byKey = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);

function args(argv: string[]) {
  const out: Options = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const word = itemAt(argv, i), next = argv[i + 1];
    if (!word.startsWith('--')) out._.push(word);
    else if (next === undefined || next.startsWith('--')) out[word.slice(2)] = true;
    else { out[word.slice(2)] = next; i++; }
  }
  return out;
}

async function discover(opts: Options) {
  // Companies the owner added in the admin are re-checked too, when the database is reachable.
  const added = process.env.DATABASE_URL ? await withDb(addedCompanies) : [];
  const companies = [...readSeed(), ...added];
  const overrides = readOverrides();
  const outPath = jobBoardsPath();
  const previous: Record<string, CheckedEntry> = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')).companies : {};

  const only = opts.only ? new Set(String(opts.only).split(',')) : null;
  const todo = companies.filter((c) => !only || only.has(c.id));
  const today = new Date().toISOString().slice(0, 10);
  let done = 0;

  const results = await pool(todo, Number(opts.concurrency) || 12, async (c): Promise<[string, CheckedEntry]> => {
    let r: Discovery;
    try {
      r = await discoverCompany(c, overrides[c.id]);
    } catch (err) {
      r = { boards: [], page: null, errors: [`discovery failed: ${(err as Error).message}`] };
    }
    r = await applyOverride(r, overrides[c.id]);
    done++;
    if (process.stderr.isTTY) process.stderr.write(`\r${done}/${todo.length} ${c.id.padEnd(40)}`);
    return [c.id, keepLastGood(c, Object.hasOwn(previous, c.id) ? previous[c.id] : null, boardEntry(c, r, today), overrides[c.id])];
  });
  if (process.stderr.isTTY) process.stderr.write('\n');

  const validIds = new Set(companies.map((c) => c.id));
  const keptPrevious = only
    ? Object.fromEntries(Object.entries(previous).filter(([id]) => validIds.has(id)))
    : {};
  const merged: Record<string, CheckedEntry> = { ...keptPrevious, ...Object.fromEntries(results) };
  const sorted = Object.fromEntries(Object.entries(merged).sort(byKey));
  const all = Object.values(sorted);
  const summary = {
    companies: all.length,
    with_board: all.filter((c) => c.boards.length).length,
    with_open_jobs: all.filter((c) => c.boards.some((b) => (b.open_jobs ?? 0) > 0)).length,
    open_jobs: all.reduce((s, c) => s + c.boards.reduce((t, b) => t + (b.open_jobs ?? 0), 0), 0),
    careers_page_only: all.filter((c) => !c.boards.length && c.careers_page).length,
    unreachable: all.filter((c) => !c.boards.length && !c.careers_page).length,
    kept_from_last_check: all.filter((c) => c.kept_from).length,
    unverified_guesses: all.filter((c) => c.unverified_guesses?.length).length,
    by_platform: {} as Record<string, number>,
    by_method: {} as Record<string, number>,
  };
  for (const c of all) for (const b of c.boards) {
    summary.by_platform[b.platform] = (summary.by_platform[b.platform] ?? 0) + 1;
    const how = b.found_via ?? 'not recorded';
    summary.by_method[how] = (summary.by_method[how] ?? 0) + 1;
  }
  const tmpPath = `${outPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify({
    generated_on: today,
    generated_by: 'scanner/src/cli.js discover',
    note: 'open_jobs is the count seen when the board was checked, not a live number.',
    summary,
    companies: sorted,
  }, null, 2) + '\n');
  fs.renameSync(tmpPath, outPath);
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

async function enrich(opts: Options) {
  const added = process.env.DATABASE_URL ? await withDb(addedCompanies) : [];
  const companies = [...readSeed(), ...added];
  const outPath = companyLinksPath();
  const previous: Record<string, CompanyLinks> = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')).companies ?? {} : {};
  const only = opts.only ? new Set(String(opts.only).split(',')) : null;
  const todo = companies.filter((c) => !only || only.has(c.id));
  let done = 0;
  const sites = await pool(todo, Number(opts.concurrency) || 12, async (c): Promise<[string, SiteLinks]> => {
    const r = await enrichSite(c).catch((err) => ({ culture: null, feeds: [], error: err.message }));
    done++;
    if (process.stderr.isTTY) process.stderr.write(`\r${done}/${todo.length} ${c.id.padEnd(40)}`);
    return [c.id, r];
  });
  if (process.stderr.isTTY) process.stderr.write('\n');
  const hq = await headquarters(todo);
  const merged = { ...previous };
  for (const [id, r] of sites) {
    const old = previous[id] ?? {};
    // A site that could not be read keeps what an earlier run found.
    merged[id] = r.error
      ? { ...old, hq: hq[id] ?? old.hq ?? null }
      : { culture: r.culture ?? null, feeds: r.feeds ?? [], hq: hq[id] ?? old.hq ?? null };
  }
  const valid = new Set(companies.map((c) => c.id));
  const sorted = Object.fromEntries(Object.entries(merged).filter(([id]) => valid.has(id)).sort(byKey));
  const all = Object.values(sorted);
  const summary = {
    companies: all.length,
    culture: all.filter((c) => c.culture).length,
    feeds: all.filter((c) => c.feeds?.length).length,
    hq: all.filter((c) => c.hq).length,
  };
  const tmp = `${outPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({
    generated_on: new Date().toISOString().slice(0, 10),
    generated_by: 'scanner/src/cli.js enrich',
    note: 'culture: the company site\'s culture, values or about page. feeds: its RSS/Atom feeds. hq: headquarters from Wikidata (CC0).',
    summary,
    companies: sorted,
  }, null, 2) + '\n');
  fs.renameSync(tmp, outPath);
  console.log(JSON.stringify(summary, null, 2));
}

const onlyList = (opts: Options) => (opts.only ? String(opts.only).split(',') : null);

async function withDb<T>(fn: (db: Pool) => Promise<T>): Promise<T> {
  const db = connect();
  try { return await fn(db); } finally { await db.end(); }
}

const migrate = () => withDb(async (db) => {
  const applied = await runMigrations(db);
  console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Database is up to date');
  await reread(db);
});
/** After a change to the rules in web/facts.ts, web/skillwords.ts or web/search/meaning.ts, reads stored postings again. */
async function reread(db: Pool) {
  const n = await refreshFacts(db);
  if (n) console.log(`Read the facts of ${n} postings again`);
  const m = await refreshMeanings(db);
  if (m) console.log(`Read what ${m} postings are about`);
}

/** Whether the lists were loaded. */
async function doSync(db: Pool): Promise<boolean> {
  let r: Awaited<ReturnType<typeof syncAll>>;
  try { r = await syncAll(db); } catch (err) {
    if (!(err instanceof DamagedLists)) throw err;
    // The companies loaded before are still there to scan.
    console.error(err.message);
    process.exitCode = 2;
    return false;
  }
  console.log(`Synced ${r.companies} companies, ${r.boards} active boards${r.removed ? `, ${r.removed} hidden (${r.excluded ?? 0} left out by rule or by hand)` : ''}${r.deactivated ? `, ${r.deactivated} boards retired` : ''}`);
  return true;
}
const sync = () => withDb(async (db) => { await doSync(db); });

async function doScan(db: Pool, opts: Options) {
  // Waits for a scan the owner started from the admin, rather than running alongside it.
  const stats = await runScan(db, { only: onlyList(opts), concurrency: Number(opts.concurrency) || 8, wait: true });
  console.log(JSON.stringify(stats, null, 2));
  if (stats.boards && stats.board_errors / stats.boards > 0.5) {
    console.error('More than half the boards failed: check the network before trusting this run.');
    process.exitCode = 2;
  }
}
const scan = (opts: Options) => withDb((db) => doScan(db, opts));

const daily = (opts: Options) => withDb(async (db) => {
  await runMigrations(db);
  await reread(db);
  await doSync(db);
  await doScan(db, opts);
  const r = await createAdmin(db).review.retryDue().catch((err) => { console.error(`Checking research finds: ${err.message}`); return null; });
  if (r?.checked) console.log(`Checked ${r.checked} research finds waiting for review; ${r.confirmed} confirmed`);
});

const weekly = async (opts: Options) => {
  const summary = await discover(opts);
  await enrich(opts);
  await withDb(async (db) => {
    const loaded = await doSync(db);
    if (summary.unreachable + summary.kept_from_last_check > summary.companies / 2) {
      console.error('More than half the companies could not be checked: check the network.');
      process.exitCode = 2;
      return;
    }
    // For /health, which says when this stops (#480).
    if (loaded && !opts.only) await db.query(`INSERT INTO job_runs (job, ok_at) VALUES ('weekly', now()) ON CONFLICT (job) DO UPDATE SET ok_at = now()`);
  });
};

const status = () => withDb(async (db) => {
  const runs = await db.query<{ id: string; day: string; status: string; stats: Partial<ScanStats> | null }>('SELECT id, day, status, started_at, finished_at, stats FROM scan_runs ORDER BY id DESC LIMIT 5');
  for (const r of runs.rows) {
    const s = r.stats ?? {};
    console.log(`run ${r.id} ${r.day} ${r.status}: ${s.seen ?? '?'} jobs seen, +${s.opened ?? 0} opened, ${s.changed ?? 0} changed, ${s.reopened ?? 0} reopened, -${s.closed ?? 0} closed, ${s.board_errors ?? 0} board errors, ${s.pages_changed ?? 0}/${s.pages ?? 0} pages changed (${s.seconds ?? '?'}s)`);
  }
  const open = one(await db.query<{ n: number }>('SELECT count(*)::int AS n FROM postings WHERE closed_on IS NULL'));
  console.log(`open postings: ${open.n}`);
  const attention = await db.query<{ platform: string; token: string; last_status: string | null; consecutive_errors: number; consecutive_empty: number; err: string | null }>(
    `SELECT b.platform, b.token, b.last_status, b.consecutive_errors, b.consecutive_empty, left(b.last_error, 80) AS err
     FROM boards b WHERE b.active AND (b.last_status <> 'ok' OR b.consecutive_errors > 0) ORDER BY b.consecutive_errors DESC, b.platform`,
  );
  if (attention.rows.length) {
    console.log('boards needing attention:');
    for (const b of attention.rows) console.log(`  ${b.platform}/${b.token}: ${b.last_status} (errors ${b.consecutive_errors}, empty nights ${b.consecutive_empty}) ${b.err ?? ''}`);
  }
});

const commands: Record<string, (opts: Options) => Promise<unknown>> = { discover, enrich, migrate, sync, scan, daily, weekly, status };

/** Runs one command (cli.js calls it with the words after its name). */
export async function main(argv: string[]) {
  const opts = args(argv);
  const cmd = commands[opts._[0] ?? ''];
  if (!cmd) {
    console.error(`Usage: node src/cli.js <${Object.keys(commands).join('|')}> [options]`);
    process.exit(1);
  }
  await cmd(opts);
}
