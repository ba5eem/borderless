// GET /ready and how the web server stops (#325): the proxy sends visitors to an instance only
// while it says it is ready, and one that is told to stop finishes what it has begun.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { createServer } from '../src/server.ts';
import type { ServerOptions } from '../src/server.ts';
import { buildWeb } from '../../scripts/build-web.ts';
import { nobody, pool, until } from './make.ts';

const scanner = path.join(import.meta.dirname, '..');

async function serve(query: () => Promise<{ rows: unknown[] }>, opts: ServerOptions = {}) {
  const server = createServer(pool(query), { auth: nobody(), ...opts });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const get = () => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/ready`);
  return { get, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
}

test('/ready: no before the data can be read, yes after, and a database away for a moment changes nothing', async () => {
  let up = false;
  const s = await serve(async () => { if (!up) throw new Error('down'); return { rows: [{}] }; }, { warm: async (db) => { await db.query('SELECT 1'); } });
  try {
    let r = await s.get();
    assert.equal(r.status, 503); assert.deepEqual(await r.json(), { ready: false });
    up = true;
    r = await s.get();
    assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ready: true });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    up = false; // the pages that need no database still work, so the site is not taken down whole
    assert.equal((await s.get()).status, 200);
  } finally { await s.close(); }
});

test('/ready: no while stopping, and connections are not kept open', async () => {
  let stopping = false;
  const s = await serve(async () => ({ rows: [{}] }), { warm: async () => {}, draining: () => stopping });
  try {
    assert.equal((await s.get()).status, 200);
    stopping = true;
    const r = await s.get();
    assert.equal(r.status, 503);
    assert.equal(r.headers.get('connection'), 'close');
  } finally { await s.close(); }
});

test('told to stop, the server says it is not ready, still answers, finishes what it began, then ends', { skip: process.env.DATABASE_URL ? false : 'DATABASE_URL not set' }, async () => {
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL }), name = `bl_ready_${process.pid}`, url = new URL(process.env.DATABASE_URL!);
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  url.pathname = `/${name}`;
  const env = { ...process.env, DATABASE_URL: url.toString() };
  assert.equal(spawnSync(process.execPath, ['src/cli.js', 'migrate'], { cwd: scanner, env }).status, 0);
  const web = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-ready-'));
  await buildWeb({ to: web });
  const port = await new Promise<number>((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => ok(p)); }); });
  const child = spawn(process.execPath, ['src/server.js'], { cwd: scanner, env: { ...env, PORT: String(port), HOST: '127.0.0.1', WEB_DIR: web, DRAIN_MS: '1500' }, stdio: 'ignore' });
  const ended = new Promise<number | null>((ok) => child.on('exit', ok));
  const get = (p: string) => fetch(`http://127.0.0.1:${port}${p}`).then(async (r) => { await r.arrayBuffer(); return r.status; }, () => 0);
  try {
    await until(async () => await get('/ready') === 200, 'the server starts', 30_000);
    // A request whose body is still on its way when the server is told to stop.
    const slow = new Promise<number>((ok, bad) => {
      const q = http.request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', bad);
      q.write('{"jsonrpc":"2.0","id":1,');
      setTimeout(() => q.end('"method":"ping"}'), 2200);
    });
    await new Promise((r) => setTimeout(r, 200)); // the server has the first half by now: it does not say so
    child.kill('SIGTERM');
    await until(async () => await get('/ready') === 503, 'it says it is stopping');
    assert.equal(await get('/version.js'), 200);
    assert.equal(await slow, 200);
    assert.equal(await ended, 0);
    assert.equal(await get('/version.js'), 0);
  } finally {
    child.kill('SIGKILL');
    await ended;
    fs.rmSync(web, { recursive: true, force: true });
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  }
});
