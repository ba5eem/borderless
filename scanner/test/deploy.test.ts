// Deploys without a gap (#325): deploy/docker/autodeploy.sh and deploy/update.sh run here against
// stand-ins for docker, systemctl and the rest, which write down what they were told to do.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

/** One deploy from a version to the next. broken: the new app does not get ready. before: the live version had no gateway. */
function deploy(name: string, { broken = false, before = false } = {}) {
  const at = path.join(tmp, name), origin = path.join(at, 'origin'), state = path.join(at, 'state'), bin = path.join(at, 'bin'), calls = path.join(at, 'calls');
  const git = (...a: string[]) => { const r = spawnSync('git', ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const put = (f: string, text: string) => { const p = path.join(origin, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  const commit = (v: string, services: string) => { put('web/version.js', `export const VERSION = '${v}';\n`); put('deploy/docker/services', services); git('add', '-A'); git('commit', '-qm', v); return git('rev-parse', 'HEAD'); };
  fs.mkdirSync(origin, { recursive: true }); fs.mkdirSync(state);
  git('init', '-q', '-b', 'main');
  for (const f of ['job_boards', 'company_links']) put(`data/${f}.json`, '{"companies":{}}');
  const twice = 'db\nweb\napp-a\napp-b\nmigrate\ncron\n', old = commit('1.0.0', before ? 'db\nweb\nmigrate\ncron\n' : twice);
  commit('1.0.1', twice);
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
  *) echo "$live: $*" | sed 's/compose -p borderless //' >> ${calls} ;;
esac`);
  sh(bin, 'curl', `case "$*" in *api.github.com*) echo '{"workflow_runs":[{"path":".github/workflows/test.yml","run_number":1,"status":"completed","conclusion":"success"}]}' ;; *version.js*) cat "$LIVE/web/version.js" ;; esac`);
  sh(bin, 'date', 'if [ "$1" = +%M ]; then echo 30; else exec /usr/bin/date "$@"; fi');
  sh(bin, 'df', 'echo 50');
  const r = spawnSync('bash', [path.join(root, 'deploy/docker/autodeploy.sh')], { encoding: 'utf8', env: { ...process.env, AUTODEPLOY_TEST_PATH: bin, REPO_URL: origin, LIVE: path.join(at, 'live'), ENV_FILE: path.join(at, 'env'), STATE: state, TRIES: '2', PAUSE: '0', SETTLE: '0' } });
  const log = fs.readFileSync(path.join(state, 'log'), 'utf8');
  return { status: r.status, log: log + r.stderr, calls: fs.readFileSync(calls, 'utf8').trim().split('\n'), old, deployed: fs.readFileSync(path.join(state, 'deployed'), 'utf8').trim() };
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

/** deploy/update.sh with its folders moved into a temporary one. refuse: the port that never gets ready. */
function update(name: string, refuse = '') {
  const at = path.join(tmp, name), app = path.join(at, 'app'), bin = path.join(at, 'bin'), calls = path.join(at, 'calls');
  const git = (dir: string, ...a: string[]) => { const r = spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const origin = path.join(at, 'origin');
  for (const d of ['scanner', 'data', 'deploy/systemd']) fs.mkdirSync(path.join(origin, d), { recursive: true });
  for (const f of ['scanner/x', 'data/company_links.json', 'deploy/systemd/a.service', 'deploy/systemd/a.timer']) fs.writeFileSync(path.join(origin, f), '1');
  for (const d of ['etc', 'var', 'units']) fs.mkdirSync(path.join(at, d));
  fs.writeFileSync(path.join(at, 'etc/borderless.env'), '');
  fs.writeFileSync(path.join(origin, 'deploy/update.sh'), read('deploy/update.sh').replaceAll('/opt/borderless', app).replaceAll('/etc/borderless/', `${at}/etc/`).replaceAll('/var/lib/borderless', `${at}/var`).replaceAll('/etc/systemd/system/', `${at}/units/`).replaceAll('/etc/caddy/', `${at}/etc/`).replace('"$(id -u)"', '0'));
  git(origin, 'init', '-q', '-b', 'main'); git(origin, 'add', '-A'); git(origin, 'commit', '-qm', 'one');
  git(at, 'clone', '-q', origin, app);
  const old = git(app, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(origin, 'scanner/x'), '2'); git(origin, 'commit', '-qam', 'two');
  for (const c of ['npm', 'sudo', 'journalctl', 'sleep', 'install']) sh(bin, c, 'exit 0');
  sh(bin, 'systemctl', `case "$1" in restart|stop) echo "$*" >> ${calls} ;; esac`);
  sh(bin, 'curl', `case "$*" in *:${refuse || 'none'}/ready*) exit 7 ;; *) echo ok ;; esac`);
  const r = spawnSync('bash', [path.join(app, 'deploy/update.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TRIES: '2' } });
  return { status: r.status, out: r.stdout + r.stderr, calls: fs.readFileSync(calls, 'utf8').trim().split('\n'), back: git(app, 'rev-parse', 'HEAD') === old };
}
test('update.sh: the new version stands in on 3001 while the web server restarts', { skip }, () => {
  const r = update('sys-good');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.calls, ['restart borderless-web-next.service', 'restart borderless-web.service', 'stop borderless-web-next.service']);
  assert.equal(r.back, false);
});
test('update.sh: a version that does not start leaves the running one alone and the code goes back', { skip }, () => {
  const r = update('sys-bad', '3001');
  assert.equal(r.status, 1);
  assert.deepEqual(r.calls, ['restart borderless-web-next.service', 'stop borderless-web-next.service']);
  assert.ok(r.back, r.out);
  // Ready on 3001 and not on 3000: the one that works goes on answering.
  const s = update('sys-half', '3000');
  assert.equal(s.status, 1);
  assert.deepEqual(s.calls, ['restart borderless-web-next.service', 'restart borderless-web.service']);
});
test('systemd: the stand-in listens on the second address Caddy tries', () => {
  assert.match(read('deploy/Caddyfile'), /reverse_proxy 127\.0\.0\.1:3000 127\.0\.0\.1:3001 \{\s+lb_policy first/);
  assert.match(read('deploy/systemd/borderless-web-next.service'), /ExecStart=\/usr\/bin\/env PORT=3001 /);
});
