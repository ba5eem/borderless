#!/usr/bin/env node
// Borderless scanner command line.
//   discover [--only id1,id2] [--concurrency 12]
//       Finds each company's job board and writes data/job_boards.json. No database needed.
//   migrate                      Creates or updates the database tables.
//   sync                         Loads companies.json and data/job_boards.json into the database.
//   scan [--only id1,id2]        Reads every active board and careers page and records changes.
//   daily                        migrate + sync + scan: what the nightly timer runs.
//   weekly                       discover + sync: re-checks which board each company uses.
//   status                       Prints the latest runs and boards that need attention.
// Database commands read DATABASE_URL. JOB_BOARDS_FILE moves data/job_boards.json elsewhere
// (the server keeps it outside the git checkout so the weekly re-check can rewrite it).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverCompany, applyOverride } from './discover.js';
import { pool } from './http.js';
import { connect, migrate as runMigrations } from './db.js';
import { syncCatalog } from './sync.js';
import { runScan } from './scan.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = (...p) => path.join(root, ...p);
const jobBoardsPath = () => process.env.JOB_BOARDS_FILE || file('data', 'job_boards.json');

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i];
    else out._.push(argv[i]);
  }
  return out;
}

async function discover(opts) {
  const { companies } = JSON.parse(fs.readFileSync(file('companies.json'), 'utf8'));
  const overridesPath = file('data', 'job_board_overrides.json');
  const overrides = fs.existsSync(overridesPath) ? JSON.parse(fs.readFileSync(overridesPath, 'utf8')).companies ?? {} : {};
  const outPath = jobBoardsPath();
  const previous = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')).companies : {};

  const only = opts.only ? new Set(String(opts.only).split(',')) : null;
  const todo = companies.filter((c) => !only || only.has(c.id));
  const today = new Date().toISOString().slice(0, 10);
  let done = 0;

  const results = await pool(todo, Number(opts.concurrency) || 12, async (c) => {
    let r;
    try {
      r = await discoverCompany(c, overrides[c.id]);
    } catch (err) {
      r = { boards: [], page: null, errors: [`discovery failed: ${err.message}`] };
    }
    r = await applyOverride(r, overrides[c.id]);
    done++;
    if (process.stderr.isTTY) process.stderr.write(`\r${done}/${todo.length} ${c.id.padEnd(40)}`);
    return [c.id, {
      name: c.name,
      checked_on: today,
      boards: r.boards.map((b) => ({ platform: b.platform, token: b.token, found_via: b.foundVia, evidence: b.evidence ?? null, open_jobs: b.jobs })),
      unverified_guesses: r.guesses ?? [],
      careers_page: r.page ? { url: r.page.url, final_url: r.page.finalUrl } : null,
      errors: r.errors,
    }];
  });
  if (process.stderr.isTTY) process.stderr.write('\n');

  const validIds = new Set(companies.map((c) => c.id));
  const keptPrevious = only
    ? Object.fromEntries(Object.entries(previous).filter(([id]) => validIds.has(id)))
    : {};
  const merged = { ...keptPrevious, ...Object.fromEntries(results) };
  const sorted = Object.fromEntries(Object.keys(merged).sort().map((k) => [k, merged[k]]));
  const all = Object.values(sorted);
  const summary = {
    companies: all.length,
    with_board: all.filter((c) => c.boards.length).length,
    with_open_jobs: all.filter((c) => c.boards.some((b) => b.open_jobs > 0)).length,
    open_jobs: all.reduce((s, c) => s + c.boards.reduce((t, b) => t + (b.open_jobs ?? 0), 0), 0),
    careers_page_only: all.filter((c) => !c.boards.length && c.careers_page).length,
    unreachable: all.filter((c) => !c.boards.length && !c.careers_page).length,
    unverified_guesses: all.filter((c) => c.unverified_guesses?.length).length,
    by_platform: {},
    by_method: {},
  };
  for (const c of all) for (const b of c.boards) {
    summary.by_platform[b.platform] = (summary.by_platform[b.platform] ?? 0) + 1;
    summary.by_method[b.found_via] = (summary.by_method[b.found_via] ?? 0) + 1;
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
}

const readJson = (...p) => JSON.parse(fs.readFileSync(file(...p), 'utf8'));
const onlyList = (opts) => (opts.only ? String(opts.only).split(',') : null);

async function withDb(fn) {
  const db = connect();
  try { return await fn(db); } finally { await db.end(); }
}

const migrate = () => withDb(async (db) => {
  const applied = await runMigrations(db);
  console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Database is up to date');
});

async function doSync(db) {
  const r = await syncCatalog(db, readJson('companies.json').companies, JSON.parse(fs.readFileSync(jobBoardsPath(), 'utf8')).companies);
  console.log(`Synced ${r.companies} companies, ${r.boards} active boards${r.deactivated ? `, ${r.deactivated} boards retired` : ''}`);
}
const sync = () => withDb(doSync);

async function doScan(db, opts) {
  const stats = await runScan(db, { only: onlyList(opts), concurrency: Number(opts.concurrency) || 8 });
  console.log(JSON.stringify(stats, null, 2));
  if (stats.boards && stats.board_errors / stats.boards > 0.5) {
    console.error('More than half the boards failed: check the network before trusting this run.');
    process.exitCode = 2;
  }
}
const scan = (opts) => withDb((db) => doScan(db, opts));

const daily = (opts) => withDb(async (db) => {
  await runMigrations(db);
  await doSync(db);
  await doScan(db, opts);
});

const weekly = async (opts) => {
  await discover(opts);
  await withDb(doSync);
};

const status = () => withDb(async (db) => {
  const runs = await db.query('SELECT id, day, status, started_at, finished_at, stats FROM scan_runs ORDER BY id DESC LIMIT 5');
  for (const r of runs.rows) {
    const s = r.stats ?? {};
    console.log(`run ${r.id} ${r.day} ${r.status}: ${s.seen ?? '?'} jobs seen, +${s.opened ?? 0} opened, ${s.changed ?? 0} changed, ${s.reopened ?? 0} reopened, -${s.closed ?? 0} closed, ${s.board_errors ?? 0} board errors, ${s.pages_changed ?? 0}/${s.pages ?? 0} pages changed (${s.seconds ?? '?'}s)`);
  }
  const open = await db.query('SELECT count(*)::int AS n FROM postings WHERE closed_on IS NULL');
  console.log(`open postings: ${open.rows[0].n}`);
  const attention = await db.query(
    `SELECT b.platform, b.token, b.last_status, b.consecutive_errors, b.consecutive_empty, left(b.last_error, 80) AS err
     FROM boards b WHERE b.active AND (b.last_status <> 'ok' OR b.consecutive_errors > 0) ORDER BY b.consecutive_errors DESC, b.platform`,
  );
  if (attention.rows.length) {
    console.log('boards needing attention:');
    for (const b of attention.rows) console.log(`  ${b.platform}/${b.token}: ${b.last_status} (errors ${b.consecutive_errors}, empty nights ${b.consecutive_empty}) ${b.err ?? ''}`);
  }
});

const opts = args(process.argv.slice(2));
const commands = { discover, migrate, sync, scan, daily, weekly, status };
const cmd = commands[opts._[0]];
if (!cmd) {
  console.error(`Usage: node src/cli.js <${Object.keys(commands).join('|')}> [options]`);
  process.exit(1);
}
await cmd(opts);
