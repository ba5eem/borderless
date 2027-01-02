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

/** The worldwide status a company had before the list of startups changed it. */
const earlier = (c: SeedCompany) => (c.before_startups as Pick<SeedCompany, 'worldwide_hiring'> | undefined)?.worldwide_hiring;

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
  const statuses = startups.filter((c) => earlier(c));
  assert.equal(statuses.length, 29);
  for (const c of statuses) {
    assert.notEqual(c.worldwide_hiring!.status, earlier(c)!.status, c.id);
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
    const before = readSeed(), changed = before.filter((c) => earlier(c)), added = before.filter((c) => c.added_via === 'startup_research');
    const [a, b] = changed, [n, gone] = added, row = (c: SeedCompany) => (c.startup!.csv_line as number) - 2;
    execFileSync('python3', ['-I', '-B', '-c', py, root, dir, JSON.stringify([row(a), row(b)]), JSON.stringify([row(n), row(gone)])], { stdio: 'pipe', cwd: root });
    const after = new Map<string, any>(JSON.parse(fs.readFileSync(path.join(dir, 'c.json'), 'utf8')).companies.map((c: any) => [c.id, c]));
    assert.deepEqual(after.get(a.id).worldwide_hiring, earlier(a), 'not checked: the older status stays');
    assert.ok(after.get(a.id).startup, 'and it is still a startup');
    assert.deepEqual([after.get(b.id).worldwide_hiring, after.get(b.id).startup], [earlier(b), undefined], 'not remote: left out');
    assert.deepEqual([after.get(n.id).worldwide_hiring.status, after.get(n.id).worldwide_hiring.evidence], ['requires_verification', []], 'nothing settled, nothing claimed');
    assert.equal(after.has(gone.id), false, 'a rejected row adds no company');
  } finally { fs.rmSync(dir, { recursive: true }); }
});

const python = (code: string, ...args: string[]) => execFileSync('python3', ['-I', '-B', '-c', code, fileURLToPath(new URL('../../', import.meta.url)), ...args], { encoding: 'utf8', stdio: 'pipe' });

test('the counts in companies.json are those of the list (#393)', () => {
  const { meta, companies } = JSON.parse(fs.readFileSync(new URL('../../companies.json', import.meta.url), 'utf8')) as { meta: any; companies: SeedCompany[] };
  const count = (key: 'status' | 'confidence') => companies.reduce<Record<string, number>>((n, c) => { const k = c.worldwide_hiring![key]!; n[k] = (n[k] ?? 0) + 1; return n; }, {});
  assert.deepEqual([meta.counts.unique_companies, meta.counts.worldwide_status, meta.counts.confidence], [companies.length, count('status'), count('confidence')], 'run scripts/import_startups.py again: it counts anew');
});

test('a shared ending is not one employer’s site, and an old check is not high (#393)', () => {
  const out = JSON.parse(python(`
import json, sys
sys.path.insert(0, sys.argv[1] + "scripts")
import import_research as ir, seed_common as s
pairs = [("https://a.co.uk/jobs", "https://b.co.uk"), ("https://careers.a.co.uk/", "https://www.a.co.uk"), ("https://a.com.au", "https://b.com.au"),
         ("https://jobs.a.com/x", "https://a.com:443"), ("https://a.github.io", "https://b.github.io"), ("https://a.com", "https://b.com"), ("", "")]
ir.AS_OF = "2026-12-31"
def confidence(on):
    c, r = {}, {"Status": "Verified", "Remote scope": "Worldwide remote", "Checked on": on}
    ir.apply_status(c, r, {"remote_scope": r["Remote scope"], "us_citizen_abroad_ok": "Yes", "careers_url": None, "website": None})
    return c["worldwide_hiring"]["confidence"]
print(json.dumps([[s.same_site(*p) for p in pairs], ir.detect_ats("https://b.co.uk/jobs", "https://a.co.uk")["kind"],
                  [confidence(d) for d in ("2026-12-31", "2026-10-02", "2026-10-01", "soon")]]))`));
  assert.deepEqual(out, [[false, true, false, true, false, false, false], 'unknown_not_yet_detected', ['high', 'high', 'medium', 'medium']]);
});

test('importing both files again changes nothing, and no row is thrown away between them (#393)', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-import-')), csv = path.join(dir, 'data/us_citizen_research.csv');
  // As docs/RELEASE.md says, in a copy of the files.
  const run = () => {
    for (const [script, file] of [['import_research.py', 'data/us_citizen_research.csv'], ['import_startups.py', 'data/startups.csv']]) execFileSync('python3', ['-I', '-B', `scripts/${script}`, file], { cwd: dir, stdio: 'pipe' });
    return fs.readFileSync(path.join(dir, 'companies.json'), 'utf8');
  };
  try {
    for (const f of ['scripts', 'data', 'companies.json']) fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
    const once = run();
    assert.ok(run() === once, 'a second time changes nothing');
    // A newer research file knows one of the companies that only the startup list had.
    const s = readSeed().find((c) => c.added_via === 'startup_research' && c.website)!;
    const row: Record<string, string> = { Company: s.name, Website: s.website!, Status: 'Verified', 'Remote scope': 'Worldwide remote', 'US citizens accepted': 'Yes', 'US citizen living abroad OK': 'Yes', 'Checked on': '2026-12-31' };
    const text = fs.readFileSync(csv, 'utf8'), fields = text.split(/\r?\n/, 1)[0].split(',');
    fs.writeFileSync(csv, `${text.trimEnd()}\n${fields.map((f) => `"${row[f] ?? ''}"`).join(',')}\n`);
    const after = (JSON.parse(run()).companies as SeedCompany[]).filter((c) => c.website === s.website);
    assert.deepEqual(after.map((c) => [!!c.startup, c.us_citizen_research?.us_citizen_abroad_ok]), [[true, 'Yes']]);
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('the import takes the day of a check from its row, never from the day it runs (#481)', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-dates-')), csv = path.join(dir, 'data/us_citizen_research.csv');
  const list = () => fs.readFileSync(path.join(dir, 'companies.json'), 'utf8');
  const run = (script: string, ...a: string[]) => spawnSync('python3', ['-I', '-B', `scripts/${script}`, ...a], { cwd: dir, encoding: 'utf8' });
  try {
    for (const f of ['scripts', 'data', 'companies.json']) fs.cpSync(path.join(root, f), path.join(dir, f), { recursive: true });
    const before = list(), text = fs.readFileSync(csv, 'utf8');
    for (const [script, file] of [['import_research.py', 'data/us_citizen_research.csv'], ['import_startups.py', 'data/startups.csv']]) assert.equal(run(script, file).status, 0, script);
    assert.ok(list() === before, 'companies.json is what its two files say');
    assert.notEqual(run('import_research.py', 'data/us_citizen_research.csv', '2026-12-31').status, 0, 'no date for the whole file');
    for (const day of ['', '31.12.2026']) {
      fs.writeFileSync(csv, text.replace(/2026-12-17(\r?\n)/, `${day}$1`));
      const r = run('import_research.py', 'data/us_citizen_research.csv');
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /1 of \d+ rows have no date in Checked on .*line 2 \(Metabase\)/);
    }
    // The startup list: a new company needs the date its jobs were checked.
    const startups = path.join(dir, 'data/startups.csv');
    const c = readSeed().find((x) => x.added_via === 'startup_research')!, lines = fs.readFileSync(startups, 'utf8').split(/(?<=\n)/), at = (c.startup!.csv_line as number) - 1;
    assert.match(lines[at], /,2026-\d\d-\d\d,/);
    lines[at] = lines[at].replace(/,2026-\d\d-\d\d,(?=[^,]*$|"[^"]*"\s*$)/, ',,');
    fs.writeFileSync(startups, lines.join(''));
    const r = run('import_startups.py', 'data/startups.csv');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /has no date it was checked on/);
    assert.ok(list() === before, 'and nothing was changed');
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
