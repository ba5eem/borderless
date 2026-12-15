#!/usr/bin/env node
// Borderless scanner command line.
//   node src/cli.js discover [--only id1,id2] [--concurrency 12]
//     Finds each company's job board and writes data/job_boards.json.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverCompany, applyOverride } from './discover.js';
import { pool } from './http.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = (...p) => path.join(root, ...p);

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
  const outPath = file('data', 'job_boards.json');
  const previous = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')).companies : {};

  const only = opts.only ? new Set(String(opts.only).split(',')) : null;
  const todo = companies.filter((c) => !only || only.has(c.id));
  const today = new Date().toISOString().slice(0, 10);
  let done = 0;

  const results = await pool(todo, Number(opts.concurrency) || 12, async (c) => {
    let r;
    try {
      r = await discoverCompany(c);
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

  const merged = { ...previous, ...Object.fromEntries(results) };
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
  fs.writeFileSync(outPath, JSON.stringify({
    generated_on: today,
    generated_by: 'scanner/src/cli.js discover',
    note: 'open_jobs is the count seen when the board was checked, not a live number.',
    summary,
    companies: sorted,
  }, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
}

const opts = args(process.argv.slice(2));
const commands = { discover };
const cmd = commands[opts._[0]];
if (!cmd) {
  console.error(`Usage: node src/cli.js <${Object.keys(commands).join('|')}> [options]`);
  process.exit(1);
}
await cmd(opts);
