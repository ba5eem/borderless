// The systemd install (deploy/): when setup.sh and update.sh call the web server well (#352), and
// that the hourly scan and the weekly re-check keep out of each other's way (#382).
import test from 'node:test';
import fs from 'node:fs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import assert from 'node:assert/strict';

const deploy = (f: string) => fileURLToPath(new URL(`../../deploy/${f}`, import.meta.url));

/** What health-check.sh says of a server that gives these answers in turn, the last one again and again. */
async function check(...answers: [status: number, body: string][]) {
  let n = 0;
  const server = http.createServer((_req, res) => { const [status, body] = answers[Math.min(n++, answers.length - 1)]; res.writeHead(status).end(body); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    const p = spawn('bash', [deploy('health-check.sh'), `http://127.0.0.1:${(server.address() as AddressInfo).port}/health`], { env: { ...process.env, HEALTH_PAUSE: '0' } });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.stdout.resume();
    const code = await new Promise((done) => p.on('close', done));
    return { code, err, asked: n };
  } finally { server.close(); }
}

test('health check: an error answer is not a working server, a late scan is only a warning (#352)', async () => {
  assert.deepEqual(await check([200, '{"status":"ok","problems":[]}']), { code: 0, err: '', asked: 1 });
  assert.equal((await check([200, '{"status":"waiting"}'])).code, 0, 'a new server has no scan yet');
  const late = await check([503, '{"status":"failing","problems":["last scan finished 9 hours ago"]}']);
  assert.equal(late.code, 0);
  assert.match(late.err, /last scan is late or failed/);
  const down = await check([500, '{"error":"Something went wrong"}']);
  assert.deepEqual([down.code, down.asked], [1, 5]);
  assert.match(down.err, /Something went wrong/);
  assert.equal((await check([502, 'Bad Gateway'], [200, '{"status":"ok"}'])).code, 0, 'it may take a moment');
});

test('setup.sh and update.sh use it', () => {
  for (const f of ['setup.sh', 'update.sh']) assert.match(fs.readFileSync(deploy(f), 'utf8'), /^bash "\$APP_DIR\/deploy\/health-check\.sh"$/m, f);
});

test('the hourly scan and the weekly re-check take the same lock (#382)', () => {
  const start = (f: string) => /^ExecStart=(.*)$/m.exec(fs.readFileSync(deploy(`systemd/borderless-${f}.service`), 'utf8'))![1];
  assert.equal(start('daily'), '/usr/bin/flock -n -E 0 /var/lib/borderless /usr/bin/node src/cli.js daily');
  assert.equal(start('weekly'), '/usr/bin/flock /var/lib/borderless /usr/bin/node src/cli.js weekly');
});
