// The two starters stay JavaScript: cron, systemd, Docker and autodeploy.sh name src/server.js and
// src/cli.js. This starts them the way those do.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { buildWeb } from '../../scripts/build-web.mjs';

const scanner = path.join(import.meta.dirname, '..');

test('src/cli.js runs cli.ts: an unknown command shows the usage and fails', () => {
  const r = spawnSync(process.execPath, ['src/cli.js', 'nonsense'], { cwd: scanner, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Usage: node src\/cli\.js <discover\|/);
});

test('src/server.js starts the web server, and stops cleanly when asked', { skip: process.env.DATABASE_URL ? false : 'DATABASE_URL not set' }, async () => {
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL }), name = `bl_start_${process.pid}`, url = new URL(process.env.DATABASE_URL!);
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  url.pathname = `/${name}`;
  const env = { ...process.env, DATABASE_URL: url.toString() };
  const migrated = spawnSync(process.execPath, ['src/cli.js', 'migrate'], { cwd: scanner, env, encoding: 'utf8' });
  assert.equal(migrated.status, 0, migrated.stderr);
  const web = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-start-'));
  await buildWeb({ to: web });
  const port = await new Promise<number>((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });
  const child = spawn(process.execPath, ['src/server.js'], { cwd: scanner, env: { ...env, PORT: String(port), HOST: '127.0.0.1', WEB_DIR: web }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const ended = new Promise<number | null>((ok) => child.on('exit', ok));
  try {
    let status = 0;
    for (let i = 0; i < 100 && !status && child.exitCode === null; i++) {
      status = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.status, () => 0);
      if (!status) await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(status, 200, out);
    child.kill('SIGTERM');
    assert.equal(await ended, 0, out);
  } finally {
    child.kill('SIGKILL');
    await ended;
    fs.rmSync(web, { recursive: true, force: true });
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  }
});
