// Backups and getting one back, with the real scripts on real databases: restore.sh with a dump that is older than
// the newest tables (#479), and /health saying when the backup or the weekly re-check stopped (#480).
// Needs DATABASE_URL, and pg_dump of the server's version or newer: the one installed here, or else the one in
// Docker's postgres image, which CI has anyway (its own pg_dump is older than the server it tests with).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';
import { health } from '../src/server.ts';
import type { Pool } from '../src/types.ts';

const url = process.env.DATABASE_URL, skip = url ? false : 'DATABASE_URL not set';
const root = path.join(import.meta.dirname, '..', '..'), migrations = path.join(root, 'scanner/db/migrations');
const made = `borderless_recovery_${process.pid}`, ROLE = `${made}_app`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-recovery-')), tools = path.join(tmp, 'tools'), sudo = path.join(tmp, 'sudo');
const as = (db: string, role?: string) => { const u = new URL(url!); u.pathname = `/${db}`; if (role) { u.username = role; u.password = 'pw'; } return u.toString(); };
const script = (dir: string, name: string, text: string) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${text}\n`, { mode: 0o755 }); };
let admin: pg.Client, missing = '';

/** Puts a pg_dump and pg_restore that know this server on the PATH. */
function findTools(server: number) {
  const major = (bin: string) => Number(/(\d+)/.exec(spawnSync(path.join(bin, 'pg_dump'), ['--version'], { encoding: 'utf8' }).stdout ?? '')?.[1] ?? 0);
  const installed = fs.existsSync('/usr/lib/postgresql') ? fs.readdirSync('/usr/lib/postgresql').map((v) => `/usr/lib/postgresql/${v}/bin`) : [];
  const all = [...(process.env.PATH ?? '').split(':').filter((d) => d && fs.existsSync(path.join(d, 'pg_dump'))), ...installed];
  // The same version first: a newer one writes settings that an older server does not know.
  const bin = all.find((b) => major(b) === server) ?? all.find((b) => major(b) > server);
  if (bin) { for (const t of ['pg_dump', 'pg_restore']) script(tools, t, `exec ${path.join(bin, t)} "$@"`); return ''; }
  if (spawnSync('docker', ['version']).status !== 0) return `no pg_dump ${server} or newer, and no Docker to get it from`;
  for (const t of ['pg_dump', 'pg_restore']) script(tools, t, `exec docker run --rm --network host -u "$(id -u):$(id -g)" -v ${tmp}:${tmp} -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE postgres:${server} ${t} "$@"`);
  return '';
}

before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  missing = findTools(Math.floor(Number((await admin.query('SHOW server_version_num')).rows[0].server_version_num) / 10000));
  await admin.query(`CREATE ROLE ${ROLE} LOGIN PASSWORD 'pw'`);
  // Stands in for `sudo -u postgres psql`: the same command, as the superuser of the tests.
  const u = new URL(url!);
  script(sudo, 'sudo', `shift 2\nPGHOST='${u.hostname}' PGUSER='${u.username}' PGPASSWORD='${u.password}' exec "$@"`);
});
after(async () => {
  if (!skip) {
    const { rows } = await admin.query<{ datname: string }>('SELECT datname FROM pg_database WHERE starts_with(datname, $1)', [made]);
    for (const r of rows) await admin.query(`DROP DATABASE "${r.datname}" WITH (FORCE)`);
    await admin.query(`DROP ROLE ${ROLE}`);
    await admin.end();
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

const names = async (live: string) => (await admin.query<{ datname: string }>('SELECT datname FROM pg_database WHERE starts_with(datname, $1) ORDER BY 1', [live])).rows.map((r) => r.datname);
/** What a script says. Not spawnSync: the server of the weekly test answers from this process. */
const run = (cmd: string, args: string[], env: Record<string, string>, cwd = root) => new Promise<{ status: number | null; out: string }>((done) => {
  const p = spawn(cmd, args, { cwd, env: { ...process.env, PATH: `${tools}:${process.env.PATH}`, ...env } });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
  p.on('close', (status) => done({ status, out }));
});
const sh = (file: string, args: string[], env: Record<string, string>) => run('bash', [path.join(root, 'deploy', file), ...args], env);

/** A database as it was before the migration `until`, with one company in it; dumped, brought up to date and used further. */
async function olderDump(live: string, until: string, role?: string) {
  await admin.query(`CREATE DATABASE ${live}${role ? ` OWNER ${role}` : ''}`);
  const db = connect(as(live, role)), dump = path.join(tmp, `${live}.dump`);
  await db.query('CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const f of fs.readdirSync(migrations).filter((x) => x < until).sort()) { await db.query(fs.readFileSync(path.join(migrations, f), 'utf8')); await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]); }
  await db.query(`INSERT INTO companies (id, name, website, seed) VALUES ('acme', 'Acme', 'https://acme.test', '{}')`);
  await db.query(`INSERT INTO boards (platform, token) VALUES ('lever', 'acme')`);
  await db.query(`INSERT INTO scan_runs (day, status) VALUES ('2026-12-01', 'done')`);
  await db.query(`INSERT INTO postings (board_id, external_id, title, content_hash, first_seen, last_seen) SELECT id, '1', 'Before', 'h', '2026-12-01', '2026-12-01' FROM boards`);
  const d = await run('bash', ['-c', `. "$0" && pg_dump --format=custom --file="$1"`, path.join(root, 'deploy/pg-env.sh'), dump], { DATABASE_URL: as(live, role) });
  assert.equal(d.status, 0, d.out);
  await migrate(db);
  await db.query(`UPDATE postings SET title = 'After'`);
  await db.query(`UPDATE boards SET last_error = 'After'`);
  await db.query(`INSERT INTO scan_runs (day, status) VALUES ('2026-12-20', 'done')`);
  await db.query(`INSERT INTO board_reads (board_id, run_id, day, status, job_count) SELECT b.id, r.id, r.day, 'ok', 1 FROM boards b, scan_runs r`);
  await db.query(`UPDATE job_runs SET ok_at = '2026-12-20T04:00:00Z' WHERE job = 'backup'`);
  return { db, dump };
}
const state = async (db: Pool) => (await db.query(`SELECT (SELECT string_agg(title, ',') FROM postings) AS title, (SELECT max(last_error) FROM boards) AS board, (SELECT count(*)::int FROM scan_runs) AS runs,
  (SELECT count(*)::int FROM board_reads) AS reads, (SELECT count(*)::int FROM schema_migrations) AS migrations`)).rows[0];
const ALL = fs.readdirSync(migrations).filter((f) => f.endsWith('.sql')).length;

for (const [how, role] of [['a role that may make databases (Docker)', undefined], ['the plain role of a systemd server, helped by postgres', ROLE]] as const) {
  test(`restore.sh as ${how}: a dump older than the newest tables gives its own data and nothing else (#479)`, { skip }, async () => {
    assert.equal(missing, '');
    const live = `${made}_${role ? 'sys' : 'dock'}`, { db, dump } = await olderDump(live, '023', role);
    await db.query('SELECT 1'); // someone is still connected
    const r = await sh('restore.sh', [dump], { DATABASE_URL: as(live, role), ...(role ? { PATH: `${sudo}:${tools}:${process.env.PATH}` } : {}) });
    assert.equal(r.status, 0, r.out);
    await db.end();
    const now = connect(as(live, role));
    try {
      assert.deepEqual(await state(now), { title: 'Before', board: null, runs: 1, reads: 0, migrations: ALL });
      const { rows: owners } = await now.query(`SELECT DISTINCT tableowner AS o FROM pg_tables WHERE schemaname = 'public' UNION SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = current_database()`);
      assert.deepEqual(owners.map((x) => x.o), [role ?? decodeURIComponent(new URL(url!).username)]);
      assert.equal((await now.query(`SELECT ok_at FROM job_runs WHERE job = 'backup'`)).rows[0].ok_at.toISOString(), '2026-12-20T04:00:00.000Z', 'when the last backup was is not in the dump');
    } finally { await now.end(); }
    const [, kept, ...more] = await names(live);
    assert.match(kept, /_before_\d{8}_\d{6}$/);
    assert.deepEqual(more, [], 'nothing else is left');
    const was = connect(as(kept, role));
    try { assert.deepEqual(await state(was), { title: 'After', board: 'After', runs: 2, reads: 2, migrations: ALL }, 'the one from before is whole'); } finally { await was.end(); }
  });
}

test('restore.sh: a dump that does not go in whole changes nothing (#479)', { skip }, async () => {
  const live = `${made}_bad`, { db, dump } = await olderDump(live, '023'), env = { DATABASE_URL: as(live) };
  try {
    const half = path.join(tmp, 'half.dump'), other = path.join(tmp, 'other.dump'), text = path.join(tmp, 'text.dump');
    fs.writeFileSync(half, fs.readFileSync(dump).subarray(0, fs.statSync(dump).size - 400));
    fs.writeFileSync(text, 'not a dump');
    await admin.query(`CREATE DATABASE ${live}_other`);
    assert.equal((await run('bash', ['-c', '. "$0" && pg_dump --format=custom --file="$1"', path.join(root, 'deploy/pg-env.sh'), other], { DATABASE_URL: as(`${live}_other`) })).status, 0);
    await admin.query(`DROP DATABASE ${live}_other`);
    for (const f of [half, other, text]) {
      const r = await sh('restore.sh', [f], env);
      assert.notEqual(r.status, 0, f);
      assert.match(r.out, /Not restored\. The live database is as it was\./);
      assert.deepEqual(await names(live), [live]);
    }
    assert.equal((await sh('restore.sh', [path.join(tmp, 'none.dump')], env)).status, 2);
    assert.deepEqual(await state(db), { title: 'After', board: 'After', runs: 2, reads: 2, migrations: ALL });
  } finally { await db.end(); }
});

test('the documents restore with it, and never into the live database (#479)', () => {
  const text = fs.readFileSync(path.join(root, 'deploy/README.md'), 'utf8') + fs.readFileSync(path.join(root, 'deploy/backup.sh'), 'utf8');
  assert.doesNotMatch(text, /pg_restore[^\n]*--clean/);
  assert.match(text, /sudo bash \/opt\/borderless\/deploy\/restore\.sh \/var\/backups\//);
  assert.match(text, /cron \/app\/deploy\/restore\.sh \/backups\//);
  assert.match(text, /borderless-autodeploy pause[\s\S]*borderless-autodeploy resume/);
});

const HOUR = 3_600_000;
test('/health says when backups or the weekly re-check stop, not on a new server, and only for a job that is watched (#480)', { skip }, async () => {
  const live = `${made}_health`;
  await admin.query(`CREATE DATABASE ${live}`);
  const db = connect(as(live)), at = (h: number) => health(db, new Date(Date.now() + h * HOUR), { staleAfterHours: 1e6 });
  try {
    await migrate(db);
    await db.query(`INSERT INTO scan_runs (day, status, finished_at, stats) VALUES (current_date, 'done', now(), '{}')`);
    assert.deepEqual([(await at(0)).status, (await at(25)).status], ['ok', 'ok'], 'nothing has run yet, and nothing should have');
    assert.deepEqual((await at(30)).problems, ['no good backup in the 30 hours since it is watched']);
    assert.deepEqual((await at(9 * 24)).problems, ['no good backup in the 9 days since it is watched', 'no good weekly re-check in the 9 days since it is watched']);

    // A backup that fails leaves no note; a good one does.
    const bin = path.join(tmp, 'bin'), out = path.join(tmp, 'dumps');
    fs.mkdirSync(out);
    await db.query(`UPDATE job_runs SET ok_at = now() - interval '3 days', watched_since = now() - interval '9 days' WHERE job = 'backup'`);
    const backup = (code: number) => { script(bin, 'pg_dump', `for a; do case "$a" in --file=*) echo x > "\${a#--file=}" ;; esac; done; exit ${code}`); return sh('backup.sh', [], { DATABASE_URL: as(live), BACKUP_DIR: out, PATH: `${bin}:${process.env.PATH}` }); };
    assert.equal((await backup(1)).status, 1);
    const late = await at(0);
    assert.deepEqual([late.status, late.problems], ['failing', ['last good backup was 3 days ago']]);
    const good = await backup(0);
    assert.equal(good.status, 0, good.out);
    const ok = await at(0);
    assert.deepEqual([ok.status, ok.problems], ['ok', []]);
    assert.ok(Date.now() - Number(ok.jobs.backup) < HOUR);
    // A server whose tables are not there yet still gets its backup.
    await db.query('ALTER TABLE job_runs RENAME TO not_yet');
    const early = await backup(0);
    assert.equal(early.status, 0);
    assert.match(early.out, /The backup is good, but \/health could not be told/);
  } finally { await db.end(); }
});

test('the weekly re-check notes when it ended well, and not when the network was down (#480)', { skip }, async () => {
  const live = `${made}_weekly`, at = path.join(tmp, 'weekly');
  await admin.query(`CREATE DATABASE ${live}`);
  const db = connect(as(live));
  // Every site is this one. Nothing goes out.
  const site = http.createServer((_req, res) => { res.setHeader('content-type', 'text/html'); res.end('<html><body><h1>Careers at Acme</h1><p>We hire remotely.</p></body></html>'); });
  await new Promise<void>((done) => site.listen(0, '127.0.0.1', done));
  try {
    await migrate(db);
    for (const d of ['scanner/src', 'scanner/package.json', 'web']) fs.cpSync(path.join(root, d), path.join(at, d), { recursive: true });
    fs.symlinkSync(path.join(root, 'scanner/node_modules'), path.join(at, 'scanner/node_modules'));
    fs.mkdirSync(path.join(at, 'data'));
    fs.writeFileSync(path.join(at, 'companies.json'), JSON.stringify({ companies: [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: { careers_url: 'https://acme.test/careers' }, worldwide_hiring: {} }] }));
    fs.writeFileSync(path.join(at, 'net.ts'), `import dns from 'node:dns/promises';\nimport http from 'node:http';\nimport https from 'node:https';
dns.lookup = (async () => { if (process.env.DOWN) throw new Error('ENOTFOUND'); return [{ address: '93.184.216.34', family: 4 }]; }) as unknown as typeof dns.lookup;
https.request = ((u: URL, o: http.RequestOptions, cb: (r: http.IncomingMessage) => void) => http.request(new URL(u.pathname, process.env.SITE), { method: o.method, headers: o.headers }, cb)) as typeof https.request;
globalThis.fetch = async () => { throw new Error('not in this test'); };\n`);
    const weekly = (...a: string[]) => run(process.execPath, ['--import', path.join(at, 'net.ts'), 'src/cli.js', 'weekly', ...a], { DATABASE_URL: as(live), JOB_BOARDS_FILE: '', COMPANY_LINKS_FILE: '', SITE: `http://127.0.0.1:${(site.address() as AddressInfo).port}` }, path.join(at, 'scanner'));
    const noted = async () => (await db.query(`SELECT ok_at FROM job_runs WHERE job = 'weekly'`)).rows[0].ok_at as Date | null;
    process.env.DOWN = '1';
    const down = await weekly();
    assert.equal(down.status, 2, down.out);
    assert.match(down.out, /More than half the companies could not be checked/);
    delete process.env.DOWN;
    assert.equal((await weekly('--only', 'acme')).status, 0);
    assert.equal(await noted(), null, 'neither that nor a run for a few companies counts');
    const good = await weekly();
    assert.equal(good.status, 0, good.out);
    assert.ok(Date.now() - Number(await noted()) < HOUR);
  } finally { delete process.env.DOWN; site.close(); await db.end(); }
});
