// Startups: the imported list, what the API and the pages say about them, and careers links the
// board check falls back on.
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readSeed, readJobBoards, readManualExclusions } from '../src/catalog.ts';
import { exclusions } from '../src/curate.ts';
import { startupFacts } from '../src/api.ts';
import { careersPages } from '../src/discover.ts';
import { startupText } from '../../web/startup.ts';
import type { SeedCompany } from '../src/types.ts';

test('every startup on the list is in the seed once, with where it was read', () => {
  const seed = readSeed(), startups = seed.filter((c) => c.startup);
  assert.equal(new Set(seed.map((c) => c.id)).size, seed.length, 'ids are unique');
  assert.equal(startups.length, 167);
  assert.equal(new Set(startups.map((c) => c.startup!.csv_line)).size, 167, 'one company per row');
  const added = startups.filter((c) => c.added_via === 'startup_research');
  assert.equal(added.length, 53);
  for (const c of startups) assert.match(c.startup!.source_url!, /^https?:/, c.id);
  for (const c of added) assert.ok(c.worldwide_hiring!.evidence![0].url && c.worldwide_hiring!.evidence![0].region_text, `${c.id} quotes its hiring rule`);
  // A newer row decides the worldwide status, with its quote as the evidence.
  const statuses = startups.filter((c) => (c.before_startups as any)?.worldwide_hiring);
  assert.equal(statuses.length, 29);
  for (const c of statuses) {
    assert.notEqual(c.worldwide_hiring!.status, (c.before_startups as any).worldwide_hiring.status, c.id);
    assert.equal(c.worldwide_hiring!.evidence![0].source_name, 'Borderless startup research', c.id);
    assert.ok(c.worldwide_hiring!.evidence![0].region_text, c.id);
  }
  const out = exclusions(seed, readJobBoards(), readManualExclusions());
  assert.deepEqual(startups.filter((c) => out[c.id]).map((c) => c.id), ['evaboot', 'iterative'], 'only the two with nothing to follow are left out');
});

test('the import: only a checked row that says where it hires sets a status (#321)', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-startups-'));
  // The real list, with four rows changed: two of companies already listed, two of new ones.
  const py = `
import csv, json, shutil, sys
root, dir = sys.argv[1:3]
sys.path.insert(0, root + "scripts")
rows = list(csv.DictReader(open(root + "data/startups.csv", encoding="utf-8-sig", newline="")))
listed, new = json.loads(sys.argv[3]), json.loads(sys.argv[4])
rows[listed[0]]["Status"] = "Unconfirmed"; rows[listed[1]]["Remote scope"] = "Not remote"
rows[new[0]]["Remote scope"] = ""; rows[new[1]]["Status"] = "Rejected"
with open(dir + "/s.csv", "w", encoding="utf-8", newline="") as f:
    w = csv.DictWriter(f, rows[0].keys()); w.writeheader(); w.writerows(rows)
shutil.copy(root + "companies.json", dir + "/c.json")
sys.argv = ["x", dir + "/s.csv"]
import import_startups as s
s.ir.SEED = dir + "/c.json"
s.main()
`;
  try {
    const before = readSeed(), changed = before.filter((c) => (c.before_startups as any)?.worldwide_hiring), added = before.filter((c) => c.added_via === 'startup_research');
    const [a, b] = changed, [n, gone] = added, row = (c: SeedCompany) => (c.startup!.csv_line as number) - 2;
    execFileSync('python3', ['-I', '-B', '-c', py, root, dir, JSON.stringify([row(a), row(b)]), JSON.stringify([row(n), row(gone)])], { stdio: 'pipe', cwd: root });
    const after = new Map<string, any>(JSON.parse(fs.readFileSync(path.join(dir, 'c.json'), 'utf8')).companies.map((c: any) => [c.id, c]));
    assert.deepEqual(after.get(a.id).worldwide_hiring, (a.before_startups as any).worldwide_hiring, 'not checked: the older status stays');
    assert.ok(after.get(a.id).startup, 'and it is still a startup');
    assert.deepEqual([after.get(b.id).worldwide_hiring, after.get(b.id).startup], [(b.before_startups as any).worldwide_hiring, undefined], 'not remote: left out');
    assert.deepEqual([after.get(n.id).worldwide_hiring.status, after.get(n.id).worldwide_hiring.evidence], ['requires_verification', []], 'nothing settled, nothing claimed');
    assert.equal(after.has(gone.id), false, 'a rejected row adds no company');
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the database address for psql and pg_dump: every part decoded, nothing said when it is wrong (#314)', () => {
  const env = (DATABASE_URL: string) => spawnSync('sh', ['-c', '. "$0"; env | grep ^PG | sort', fileURLToPath(new URL('../../deploy/pg-env.sh', import.meta.url))], { env: { PATH: process.env.PATH, DATABASE_URL }, encoding: 'utf8' });
  assert.deepEqual(env("postgresql://u%40x:p'%3A%2F%25$HOME@[::1]:5433/d%20b?sslmode=no-verify").stdout.trim().split('\n'), ['PGDATABASE=d b', 'PGHOST=::1', "PGPASSWORD=p':/%$HOME", 'PGPORT=5433', 'PGSSLMODE=require', 'PGUSER=u@x']);
  for (const bad of ['postgres://u:hunter2@', 'postgres://u:hunter2%zz@h/d', 'mysql://u:hunter2@h/d']) {
    const r = env(bad);
    assert.notEqual(r.status, 0, bad);
    assert.doesNotMatch(r.stdout + r.stderr, /hunter2/);
  }
});

test('unknown facts stay out of the words, and no research means no claim', () => {
  assert.equal(startupFacts(undefined), null);
  assert.equal(startupText({ startup: null }), '');
  assert.equal(startupText({ startup: startupFacts({}) }), 'Startup');
  assert.equal(startupText({ startup: startupFacts({ founded: 2020, team_size: '110 (YC directory); 230 (Built In)', funding_stage: 'Seed' }) }), 'Startup · founded 2020 · Seed · team of 110');
});

test('a dead careers link falls back on the others on the company’s own site, never on someone else’s', () => {
  const c = { website: 'https://www.acme.com', careers: { careers_url: 'https://acme.com/careers', other_jobs_urls: ['https://careers.acme.com/', 'https://www.linkedin.com/company/acme', 'https://notacme.com/jobs', 'nonsense'] } };
  assert.deepEqual(careersPages(c as SeedCompany), ['https://acme.com/careers', 'https://careers.acme.com/', 'https://www.acme.com']);
  assert.deepEqual(careersPages({ website: 'https://a.com' } as SeedCompany), ['https://a.com']);
});

test('the cron container writes the line that autodeploy.sh waits for, once migrate has ended well', () => {
  const read = (f: string) => fs.readFileSync(new URL(`../../deploy/docker/${f}`, import.meta.url), 'utf8');
  const wanted = read('autodeploy.sh').match(/docker logs "\$CRON" 2>&1 \| grep '\^([^']+)'/)?.[1];
  assert.ok(wanted, 'autodeploy.sh looks for a line in the log of cron');
  const cron = read('entrypoint-cron.sh').split('\n');
  assert.ok(cron.findIndex((l) => l.startsWith(`echo "${wanted}`)) > 0, `no line starting with "${wanted}": every deploy would be undone`);
  assert.match(read('docker-compose.yml').split(/^ {2}cron:/m)[1], /^\s+migrate: \{ condition: service_completed_successfully \}/m);
});
