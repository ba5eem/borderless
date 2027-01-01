// Deploys without a gap (#325): deploy/docker/autodeploy.sh and deploy/update.sh run here against
// stand-ins for docker, systemctl and the rest, which write down what they were told to do.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { mergeList } from '../../scripts/merge-list.ts';

const root = path.join(import.meta.dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-deploy-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const has = (c: string) => spawnSync('which', [c]).status === 0;
const skip = ['bash', 'git', 'jq', 'flock', 'python3'].filter((c) => !has(c)).map((c) => `${c} is not installed`)[0] ?? false;

test('the gateway: keeps the name and port the app had, and sends nobody to an instance that is not ready', () => {
  const yml = read('deploy/docker/docker-compose.yml'), part = (s: string) => yml.slice(yml.indexOf(`\n  ${s}:`)).split(/\n {2}(?=[a-z])/)[1];
  const web = part('web'), app = part('app-a');
  assert.match(web, /image: caddy:\d/);
  assert.match(web, /127\.0\.0\.1:\$\{WEB_PORT:-3100\}:3000/);
  assert.match(web, /networks: \[internal, edge\]/);
  assert.match(web, /app-a: \{ condition: service_healthy \}[\s\S]*app-b: \{ condition: service_healthy \}/);
  assert.match(app, /networks: \[internal\]/);
  assert.match(app, /\/ready/);
  assert.match(yml, /\n {2}app-b: \*app\n/);
  // The time Docker gives it is more than it takes: the pause, and 20 seconds for what it began (server.ts).
  const drain = Number(/DRAIN_MS: "(\d+)"/.exec(app)![1]), grace = Number(/stop_grace_period: (\d+)s/.exec(app)![1]) * 1000;
  assert.ok(drain >= 2000 && grace > drain + 20_000);
  const gate = read('deploy/docker/gateway/Caddyfile');
  for (const s of ['reverse_proxy app-a:3000 app-b:3000', 'lb_policy first', 'health_uri /ready', 'health_interval 1s', 'header_up X-Forwarded-For {http.request.header.X-Forwarded-For}']) assert.ok(gate.includes(s), s);
});

const sh = (dir: string, name: string, text: string) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${text}`, { mode: 0o755 }); };

// A list as the repository has it before and after an update, and as the server's weekly re-check left it.
const LISTS = {
  base: { on: 'r1', companies: { same: { n: 1 }, edited: { n: 1 }, dropped: { n: 1 }, 'dropped-everywhere': {} } },
  next: { on: 'r2', companies: { same: { n: 1 }, edited: { n: 2 }, added: { n: 1, name: 'Ünï' } } },
  server: { on: 's', companies: { same: { n: 9 }, edited: { n: 8 }, dropped: { n: 7 }, own: { n: 6 } } },
};
const MERGED = { on: 's', companies: { same: { n: 9 }, edited: { n: 2 }, own: { n: 6 }, added: { n: 1, name: 'Ünï' } } };

/**
 * One deploy from a version to the next. broken: the new app does not get ready. before: the live version had no gateway.
 * lists, table: the new version changes the company lists, or the database. clock: weekday and time in Manila. refuse: GitHub
 * answers with an error. also: a file the new version changes and nothing else. disk: free GB at home and in Docker's folder.
 */
function deploy(name: string, { broken = false, before = false, lists = false, table = false, clock = '3 1030', refuse = false, also = '', disk = [50, 50] } = {}) {
  const at = path.join(tmp, name), origin = path.join(at, 'origin'), state = path.join(at, 'state'), bin = path.join(at, 'bin'), calls = path.join(at, 'calls');
  const git = (...a: string[]) => { const r = spawnSync('git', ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const put = (f: string, text: string) => { const p = path.join(origin, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  const commit = (v: string, services: string) => { put('web/version.js', `export const VERSION = '${v}';\n`); put('deploy/docker/services', services); git('add', '-A'); git('commit', '-qm', v); return git('rev-parse', 'HEAD'); };
  fs.mkdirSync(origin, { recursive: true }); fs.mkdirSync(state);
  git('init', '-q', '-b', 'main');
  for (const f of ['job_boards', 'company_links']) put(`data/${f}.json`, JSON.stringify(LISTS.base));
  const data = path.join(at, 'data'), list = path.join(data, 'job_boards.json');
  fs.mkdirSync(data); fs.writeFileSync(list, JSON.stringify(LISTS.server)); fs.writeFileSync(`${list}.new`, 'left over');
  const inode = fs.statSync(list).ino;
  const twice = 'db\nweb\napp-a\napp-b\nmigrate\ncron\n', old = commit('1.0.0', before ? 'db\nweb\nmigrate\ncron\n' : twice);
  if (lists) put('data/job_boards.json', JSON.stringify(LISTS.next));
  if (table) put('scanner/db/migrations/2.sql', 'x');
  if (also) { put(also, 'x'); git('add', '-A'); git('commit', '-qm', 'also'); } else commit('1.0.1', twice);
  fs.writeFileSync(path.join(state, 'deployed'), `${old}\n`);
  fs.writeFileSync(path.join(at, 'env'), '');
  sh(bin, 'docker', `
live=$(grep -o "'.*'" "$LIVE/web/version.js" 2>/dev/null | tr -d "'")
case "$*" in
  *'config --services') cat services ;;
  *State.Health*) case "$live" in 1.0.1) echo ${broken ? 'starting' : 'healthy'} ;; *) echo healthy ;; esac ;;
  'inspect borderless-app-a-1') ${before ? 'exit 1' : 'exit 0'} ;;
  *inspect*) echo sha256:same ;;
  'logs borderless-cron-1') echo 'Synced 3 companies' ;;
  'exec borderless-cron-1 ps') ;;
  'logs '*) ;;
  'info '*) echo /docker ;;
  'exec borderless-cron-1 cat /data/'*) cat "${data}/\${4#/data/}" ;;
  # What is written to the lists: done here, in the test's folder.
  'exec -i -u node borderless-cron-1 sh -c '*) s=\${8}; sh -c "\${s//\/data\//${data}/}" ;;
  *backup.sh*) echo "$live: $1 $2 $3" >> ${calls}; echo "Backed up to /backups/borderless-2027-01-01-\${!#}.dump (1.0M)" ;;
  *) echo "$live: $*" | sed 's/compose -p borderless //' >> ${calls} ;;
esac`);
  sh(bin, 'curl', `case "$*" in *api.github.com*) ${refuse ? 'exit 22' : ':'}; echo '{"workflow_runs":[{"path":".github/workflows/test.yml","run_number":1,"status":"completed","conclusion":"success"}]}' ;; *version.js*) cat "$LIVE/web/version.js" ;; esac`);
  sh(bin, 'date', `if [ "$1" = '+%u %H%M' ]; then echo '${clock}'; else exec /usr/bin/date "$@"; fi`);
  sh(bin, 'df', `echo Avail; for a; do case "$a" in /docker) echo ${disk[1]} ;; /*) echo ${disk[0]} ;; esac; done`);
  const r = spawnSync('bash', [path.join(root, 'deploy/docker/autodeploy.sh')], { encoding: 'utf8', env: { ...process.env, AUTODEPLOY_TEST_PATH: bin, REPO_URL: origin, LIVE: path.join(at, 'live'), ENV_FILE: path.join(at, 'env'), STATE: state, TRIES: '2', PAUSE: '0', SETTLE: '0' } });
  const log = fs.readFileSync(path.join(state, 'log'), 'utf8');
  return { status: r.status, log: log + r.stderr, calls: fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : [], old,
    list: JSON.parse(fs.readFileSync(list, 'utf8')) as unknown, moved: fs.statSync(list).ino !== inode, left: fs.readdirSync(data), deployed: fs.readFileSync(path.join(state, 'deployed'), 'utf8').trim() };
}
const ROLL = (v: string) => ['up -d --no-build app-b', 'up -d --no-build --no-deps app-a', 'up -d --no-build --no-deps web', 'up -d --no-build --remove-orphans', 'exec borderless-web-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile'].map((c) => `${v}: ${c}`);

test('a deploy replaces the spare instance first, and the one that answers only then', { skip }, () => {
  const r = deploy('good');
  assert.equal(r.status, 0, r.log);
  assert.match(r.log, /deployed \w+, v1\.0\.1/);
  assert.deepEqual(r.calls.slice(-5), ROLL('1.0.1'));
  assert.ok(r.calls.indexOf('1.0.1: pull -q --policy missing web') < r.calls.indexOf(ROLL('1.0.1')[0]), 'the gateway is fetched first');
});

test('a version that does not get ready never replaces the one that answers, and the old one is put back', { skip }, () => {
  const r = deploy('bad', { broken: true });
  assert.equal(r.status, 1);
  assert.match(r.log, /FAILED \w+: the site did not come up, so \w+ is live again/);
  assert.ok(!r.calls.some((c) => /^1\.0\.1: up .*(app-a|web|orphans)/.test(c)), r.calls.join('\n'));
  assert.ok(r.calls.includes('1.0.0: tag borderless-app:previous borderless-app:latest') || r.calls.includes('1.0.1: tag borderless-app:previous borderless-app:latest'));
  assert.deepEqual(r.calls.slice(-5), ROLL('1.0.0'));
  assert.equal(r.deployed, r.old);
});

test('from a version without the gateway: both instances are ready before it takes the name; and back again', { skip }, () => {
  const r = deploy('first', { before: true });
  assert.equal(r.status, 0, r.log);
  assert.deepEqual(r.calls.slice(-5), ROLL('1.0.1'));
  const b = deploy('first-bad', { before: true, broken: true });
  assert.equal(b.status, 1);
  assert.equal(b.calls.at(-1), '1.0.0: up -d --no-build --remove-orphans');
});

test('company lists: what changed in the repository goes in, what was taken out goes, the rest stays; moved into place (#351, #364)', { skip }, () => {
  const r = deploy('lists', { lists: true });
  assert.equal(r.status, 0, r.log);
  assert.match(r.log, /job_boards: 3 companies updated/);
  assert.deepEqual(r.list, MERGED);
  assert.ok(r.moved, 'a new file in its place, never one being written');
  assert.ok(!r.left.includes('job_boards.json.new'));
  assert.deepEqual(deploy('lists-bad', { lists: true, broken: true }).list, LISTS.server, 'and back again with the version');
  // The other install does the same, in TypeScript.
  assert.deepEqual(mergeList(LISTS.base, LISTS.next, LISTS.server), { list: MERGED, changed: 3 });
});

test('a database change: a copy first, as node and under its own name, and the log says where it is when the version fails (#351)', { skip }, () => {
  const r = deploy('table', { table: true, broken: true });
  assert.equal(r.status, 1);
  assert.ok(r.calls.includes('1.0.1: exec -u node'), r.calls.join('\n'));
  assert.match(r.log, /database backed up to \/backups\/borderless-2027-01-01-before-\w{7}-\d{4}\.dump/);
  assert.match(r.log, /FAILED .* is live again\. The database was not put back.* \/backups\/borderless-2027-01-01-before-\w{7}-\d{4}\.dump in borderless-cron-1/);
});

test('nothing is replaced while a scan is about to start, the weekly one too (#351)', { skip }, () => {
  for (const clock of ['3 1003', '7 0113']) {
    const r = deploy(`clock-${clock.replace(' ', '-')}`, { clock });
    assert.match(r.log, /waiting: a scan is about to start/, clock);
    assert.ok(!r.calls.some((c) => c.includes(' up ')));
  }
  assert.match(deploy('clock-monday', { clock: '1 0113' }).log, /deployed/);
});

test('waiting: says that GitHub refuses, and counts the disk Docker uses; files the server does not run are not deployed (#382)', { skip }, () => {
  assert.match(deploy('refused', { refuse: true }).log, /waiting: GitHub refuses/);
  assert.match(deploy('full', { disk: [50, 3] }).log, /waiting: less than 5 GB/);
  assert.match(deploy('full-home', { disk: [3, 50] }).log, /waiting: less than 5 GB/);
  for (const also of ['deploy/docker/autodeploy.sh', 'scripts/quality.ts']) assert.match(deploy(path.basename(also), { also }).log, /nothing to deploy/);
  assert.match(deploy('build-web', { also: 'scripts/build-web.ts' }).log, /deployed/);
});

test('backup.sh: an extra copy does not replace the one of the day (#351)', { skip }, () => {
  const at = path.join(tmp, 'backup'), bin = path.join(at, 'bin'), out = path.join(at, 'out');
  fs.mkdirSync(out, { recursive: true });
  sh(bin, 'pg_dump', 'for a; do case "$a" in --file=*) echo "$SAY" > "${a#--file=}" ;; esac; done');
  const run = (SAY: string, ...a: string[]) => spawnSync('bash', [path.join(root, 'deploy/backup.sh'), ...a], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, BACKUP_DIR: out, DATABASE_URL: 'postgres://u@localhost/x', SAY } });
  assert.equal(run('night').status, 0);
  const r = run('extra', 'before-1a2b3c4-0130');
  assert.match(r.stdout, /^Backed up to \S+-before-1a2b3c4-0130\.dump \(/);
  assert.deepEqual(fs.readdirSync(out).sort().map((f) => [f.replace(/\d{4}-\d\d-\d\d/, 'DAY'), fs.readFileSync(path.join(out, f), 'utf8').trim()]), [['borderless-DAY-before-1a2b3c4-0130.dump', 'extra'], ['borderless-DAY.dump', 'night']]);
  assert.equal(run('x', '../x').status, 2);
});

test('docker: a database password with any character in it works (#382)', () => {
  const yml = read('deploy/docker/docker-compose.yml'), url = 'postgres://borderless@db:5432/borderless', PGPASSWORD = `p@ss:/w?o#r%d '"`;
  const uses = [...yml.matchAll(/DATABASE_URL: (.*)\n\s+PGPASSWORD: (.*)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(uses, Array(3).fill([url, '${POSTGRES_PASSWORD}']));
  assert.equal(yml.match(/DATABASE_URL:/g)!.length, 3);
  // Jobs get only the settings named in this file.
  assert.match(read('deploy/docker/entrypoint-cron.sh'), /\(DATABASE_URL\|PGPASSWORD\|/);
  const was = process.env.PGPASSWORD;
  try {
    process.env.PGPASSWORD = PGPASSWORD;
    assert.equal(new pg.Client({ connectionString: url }).password, PGPASSWORD);
  } finally { if (was === undefined) delete process.env.PGPASSWORD; else process.env.PGPASSWORD = was; }
  const r = spawnSync('bash', ['-c', '. "$1" && printf %s "$PGHOST $PGUSER $PGDATABASE $PGPASSWORD"', 'bash', path.join(root, 'deploy/pg-env.sh')], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: url, PGPASSWORD } });
  assert.equal(r.stdout, `db borderless borderless ${PGPASSWORD}`);
});

/** What in a migration would stop the version before it from working (docs/RELEASE.md, Migrations). */
function breaksOld(sql: string) {
  if (/^-- old version: \S/m.test(sql)) return null; // someone thought about it, and says why it is fine
  const s = sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return /\bDROP\s+(?:TABLE|COLUMN|VIEW)\b|\bRENAME\b|\bSET\s+NOT\s+NULL\b|\bALTER\s+COLUMN\s+\w+\s+(?:SET\s+DATA\s+)?TYPE\b/i.exec(s)?.[0]
    ?? [...s.matchAll(/\bADD\s+COLUMN\b[^,;]*/gi)].map((m) => m[0]).find((c) => /NOT\s+NULL/i.test(c) && !/\bDEFAULT\b/i.test(c)) ?? null;
}
test('migrations leave the version before them working: it runs beside the new one, and it is what a failed deploy goes back to (#351)', () => {
  for (const bad of ['ALTER TABLE a DROP COLUMN b;', 'ALTER TABLE a RENAME b TO c;', 'ALTER TABLE a ALTER COLUMN b TYPE int;', 'ALTER TABLE a ALTER COLUMN b SET NOT NULL', 'ALTER TABLE a ADD COLUMN b int NOT NULL;']) assert.ok(breaksOld(bad), bad);
  for (const ok of ['-- DROP TABLE a', 'ALTER TABLE a ADD COLUMN b int NOT NULL DEFAULT 1, ADD COLUMN c text;', 'CREATE TABLE a (b int NOT NULL)', '-- old version: reads none of it since 1.9.0\nDROP TABLE a;']) assert.equal(breaksOld(ok), null, ok);
  const dir = 'scanner/db/migrations';
  for (const f of fs.readdirSync(path.join(root, dir)).filter((x) => x > '028')) assert.equal(breaksOld(read(`${dir}/${f}`)), null, `${f}: add first, and remove in a later release. If the version before does not use it, say so in a line that starts with "-- old version: "`);
});

/**
 * deploy/update.sh with its folders moved into a temporary one. refuse: the port that never gets ready; migrate: how that step
 * ends. again: the part of setup.sh that brings a server it set up before to the newest code, run first (#496).
 */
function update(name: string, refuse = '', migrate = 0, again = false) {
  const at = path.join(tmp, name), app = path.join(at, 'app'), bin = path.join(at, 'bin'), calls = path.join(at, 'calls');
  const git = (dir: string, ...a: string[]) => { const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const origin = path.join(at, 'origin');
  for (const d of ['scanner', 'data', 'deploy/systemd', 'scripts']) fs.mkdirSync(path.join(origin, d), { recursive: true });
  for (const f of ['scanner/x', 'data/company_links.json', 'deploy/systemd/a.service', 'deploy/systemd/a.timer']) fs.writeFileSync(path.join(origin, f), '1');
  for (const d of ['etc', 'var', 'units']) fs.mkdirSync(path.join(at, d));
  fs.writeFileSync(path.join(at, 'etc/borderless.env'), '');
  fs.writeFileSync(path.join(origin, 'deploy/update.sh'), read('deploy/update.sh').replaceAll('/opt/borderless', app).replaceAll('/etc/borderless/', `${at}/etc/`).replaceAll('/var/lib/borderless', `${at}/var`).replaceAll('/etc/systemd/system/', `${at}/units/`).replaceAll('/etc/caddy/', `${at}/etc/`).replace('"$(id -u)"', '0'));
  for (const f of ['scripts/merge-list.ts', 'deploy/merge-lists.sh']) fs.writeFileSync(path.join(origin, f), read(f));
  fs.writeFileSync(path.join(origin, 'data/job_boards.json'), JSON.stringify(LISTS.base));
  const list = path.join(at, 'var/job_boards.json');
  fs.writeFileSync(list, JSON.stringify(LISTS.server), { mode: 0o640 });
  git(origin, 'init', '-q', '-b', 'main'); git(origin, 'add', '-A'); git(origin, 'commit', '-qm', 'one');
  git(at, 'clone', '-q', origin, app);
  const old = git(app, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(origin, 'scanner/x'), '2'); fs.writeFileSync(path.join(origin, 'data/job_boards.json'), JSON.stringify(LISTS.next)); git(origin, 'commit', '-qam', 'two');
  for (const c of ['npm', 'journalctl', 'sleep', 'install']) sh(bin, c, 'exit 0');
  sh(bin, 'sudo', `exit ${migrate}`);
  fs.writeFileSync(calls, '');
  sh(bin, 'systemctl', `case "$1" in restart|stop) echo "$*" >> ${calls} ;; esac`);
  sh(bin, 'curl', `case "$*" in *:${refuse || 'none'}/ready*) exit 7 ;; *) echo ok ;; esac`);
  if (again) {
    const code = /^step "Code"\n([\s\S]*?^fi)$/m.exec(read('deploy/setup.sh'))![1];
    const s = spawnSync('bash', ['-c', `set -euo pipefail\nBRANCH= REPO=none APP_DIR=${app} DATA_DIR=${at}/var\n${code}`], { encoding: 'utf8' });
    assert.equal(s.status, 0, s.stderr);
    assert.notEqual(git(app, 'rev-parse', 'HEAD'), old);
  }
  const r = spawnSync('bash', [path.join(app, 'deploy/update.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TRIES: '2' } });
  return { status: r.status, out: r.stdout + r.stderr, calls: fs.readFileSync(calls, 'utf8').trim().split('\n'), back: git(app, 'rev-parse', 'HEAD') === old, list: JSON.parse(fs.readFileSync(list, 'utf8')) as unknown, mode: fs.statSync(list).mode & 0o777, left: fs.readdirSync(path.join(at, 'var')) };
}
test('update.sh: the new version stands in on 3001 while the web server restarts', { skip }, () => {
  const r = update('sys-good');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.calls, ['restart borderless-web-next.service', 'restart borderless-web.service', 'stop borderless-web-next.service']);
  assert.equal(r.back, false);
  assert.match(r.out, /job_boards: 3 companies updated/); // (#364)
  assert.deepEqual([r.list, r.mode, r.left.filter((f) => f.includes('.new'))], [MERGED, 0o640, []]);
});
test('setup.sh run again takes over what changed in the lists, which the update after it no longer sees (#496)', { skip }, () => {
  const r = update('sys-again', '', 0, true);
  assert.equal(r.status, 0, r.out);
  assert.deepEqual([r.list, r.mode, r.left.filter((f) => f.includes('.new'))], [MERGED, 0o640, []]);
});
test('update.sh: a version that does not start leaves the running one alone and the code goes back', { skip }, () => {
  const r = update('sys-bad', '3001');
  assert.equal(r.status, 1);
  assert.deepEqual(r.calls, ['restart borderless-web-next.service', 'stop borderless-web-next.service']);
  assert.ok(r.back, r.out);
  assert.deepEqual(r.list, LISTS.server, 'and so do the lists');
  // Ready on 3001 and not on 3000: the one that works goes on answering.
  const s = update('sys-half', '3000');
  assert.equal(s.status, 1);
  assert.deepEqual(s.calls, ['restart borderless-web-next.service', 'restart borderless-web.service']);
});
test('update.sh: a database that cannot be brought up to date leaves the old version, its code and its lists', { skip }, () => {
  const r = update('sys-db', '', 1);
  assert.equal(r.status, 1, r.out);
  assert.deepEqual(r.calls, [''], 'nothing was restarted');
  assert.ok(r.back, r.out);
  assert.deepEqual(r.list, LISTS.server);
});
test('systemd: the stand-in listens on the second address Caddy tries', () => {
  assert.match(read('deploy/Caddyfile'), /reverse_proxy 127\.0\.0\.1:3000 127\.0\.0\.1:3001 \{\s+lb_policy first/);
  assert.match(read('deploy/systemd/borderless-web-next.service'), /ExecStart=\/usr\/bin\/env PORT=3001 /);
});
