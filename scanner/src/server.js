// Borderless web server: the public read-only API (milestone 4) and the Pulse app in web/.
// It listens on localhost; Caddy serves it over HTTPS.
//
//   PORT (default 3000), HOST (default 127.0.0.1), DATABASE_URL, WEB_DIR (default ../web)

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { connect } from './db.js';
import { pulseCache, openCache, companyDetail, listPostings, postingDetail, postingsByIds, careersPages, careersPageText } from './api.js';

const WEB_DIR = process.env.WEB_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web');

// The browser may talk only to this server and to Claude (PROJECT.md §15.4). No third-party
// scripts, styles, fonts or frames.
export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' https://api.anthropic.com",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};
const COMPANY_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;

/** Serves files from web/, kept in memory with their gzip form until they change. Paths outside web/ are refused. */
function staticFiles(dir) {
  const cache = new Map();
  return (urlPath) => {
    let rel;
    try { rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, ''); } catch { return null; }
    const full = path.resolve(dir, rel);
    if (!full.startsWith(dir + path.sep)) return null;
    let stat;
    try { stat = fs.statSync(full); } catch { return null; }
    if (!stat.isFile()) return null;
    const hit = cache.get(full);
    if (hit && hit.mtime === stat.mtimeMs) return hit;
    let body;
    try { body = fs.readFileSync(full); } catch { return null; }
    const type = TYPES[path.extname(full)] ?? 'application/octet-stream';
    const f = {
      body, type, mtime: stat.mtimeMs,
      gz: /text|json|svg/.test(type) ? zlib.gzipSync(body) : null,
      etag: '"' + crypto.createHash('sha1').update(body).digest('base64url').slice(0, 16) + '"',
      immutable: rel.startsWith('fonts/'),
    };
    cache.set(full, f);
    return f;
  };
}

export function createServer(db, { webDir = WEB_DIR } = {}) {
  const pulse = pulseCache();
  const openList = openCache();
  const files = staticFiles(path.resolve(webDir));
  const gzCache = new Map();
  const gzFor = (name, key, body) => {
    const hit = gzCache.get(name);
    if (hit?.key === key) return hit.gz;
    const gz = zlib.gzipSync(body);
    gzCache.set(name, { key, gz });
    return gz;
  };

  return http.createServer(async (req, res) => {
    const gzipOk = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const send = (code, body, { type = 'application/json; charset=utf-8', cache = 'no-store', etag, gz } = {}) => {
      if (etag && req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...SECURITY_HEADERS, etag, 'cache-control': cache });
        return res.end();
      }
      const raw = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
      const zipped = gz && gzipOk;
      const out = zipped ? gz : raw;
      const headers = { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': cache, 'content-length': Buffer.byteLength(out) };
      if (gz) headers.vary = 'accept-encoding';
      if (zipped) headers['content-encoding'] = 'gzip';
      if (etag) headers.etag = etag;
      res.writeHead(code, headers);
      res.end(req.method === 'HEAD' ? undefined : out);
    };
    let url;
    try { url = new URL(req.url ?? '/', 'http://localhost'); } catch { return send(400, { error: 'bad request' }); }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'method not allowed' });
    const p = url.pathname;
    let m;
    try {
      if (p === '/health') {
        const h = await health(db);
        // 503 lets an uptime monitor alert on a missed or failed night.
        return send(h.status === 'failing' ? 503 : 200, h);
      }
      if (p === '/api/pulse') {
        const { key, body } = await pulse(db);
        // Changes once a night; browsers revalidate with the ETag.
        return send(200, body, { etag: `"pulse-${key}"`, cache: 'public, no-cache', gz: gzFor('pulse', key, body) });
      }
      if (p === '/api/open') {
        const { key, body } = await openList(db);
        return send(200, body, { etag: `"open-${key}"`, cache: 'public, no-cache', gz: gzFor('open', key, body) });
      }
      if (p === '/api/careers-pages') return send(200, await careersPages(db), { cache: 'public, max-age=300' });
      if ((m = /^\/api\/careers-pages\/([^/]+)$/.exec(p))) {
        if (!COMPANY_ID.test(m[1])) return send(404, { error: 'not found' });
        const d = await careersPageText(db, m[1]);
        return d ? send(200, d, { cache: 'public, max-age=300' }) : send(404, { error: 'not found' });
      }
      if ((m = /^\/api\/companies\/([^/]+)$/.exec(p))) {
        if (!COMPANY_ID.test(m[1])) return send(404, { error: 'not found' });
        const d = await companyDetail(db, m[1]);
        return d ? send(200, d, { cache: 'public, max-age=300' }) : send(404, { error: 'not found' });
      }
      if (p === '/api/postings') {
        const q = Object.fromEntries(url.searchParams);
        if (q.ids !== undefined) {
          const ids = q.ids.split(',').filter(Boolean);
          if (!ids.length || ids.length > 100 || !ids.every((x) => /^\d{1,18}$/.test(x))) return send(400, { error: 'ids is 1 to 100 posting ids, comma separated' });
          return send(200, await postingsByIds(db, ids), { cache: 'public, max-age=300' });
        }
        const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
        if (q.since && !isIsoDate(q.since)) return send(400, { error: 'since must be YYYY-MM-DD' });
        if (q.company && !COMPANY_ID.test(q.company)) return send(400, { error: 'company is a company id' });
        if (q.before && !/^\d{1,18}$/.test(q.before)) return send(400, { error: 'before is a posting id' });
        if (q.state && !['open', 'closed', 'all'].includes(q.state)) return send(400, { error: 'state is open, closed or all' });
        return send(200, await listPostings(db, q), { cache: 'public, max-age=300' });
      }
      if ((m = /^\/api\/postings\/(\d{1,18})$/.exec(p))) {
        const d = await postingDetail(db, m[1]);
        return d ? send(200, d, { cache: 'public, max-age=300' }) : send(404, { error: 'not found' });
      }
      if (p.startsWith('/api/')) return send(404, { error: 'not found' });
      const f = files(p);
      if (f) return send(200, f.body, { type: f.type, etag: f.etag, gz: f.gz, cache: f.immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      return send(404, 'Not found\n', { type: 'text/plain; charset=utf-8' });
    } catch (err) {
      console.error(err);
      return send(500, { error: 'internal error' });
    }
  });
}

// The nightly run is late if the last finished one is older than this.
const STALE_AFTER_HOURS = 36;
// A scan left in 'running' past TimeoutStartSec (2h) likely crashed (SIGKILL / OOM / reboot).
const STUCK_RUNNING_HOURS = 3;

export async function health(db, now = new Date()) {
  const { rows: [last] } = await db.query(
    `SELECT id, day, status, finished_at, stats FROM scan_runs WHERE status <> 'running' ORDER BY id DESC LIMIT 1`,
  );
  const { rows: [running] } = await db.query(
    `SELECT id, day, started_at FROM scan_runs WHERE status = 'running' ORDER BY id DESC LIMIT 1`,
  );
  const { rows: [counts] } = await db.query(
    `SELECT (SELECT count(*)::int FROM postings WHERE closed_on IS NULL) AS open_postings,
            (SELECT count(*)::int FROM boards WHERE active) AS boards,
            (SELECT count(*)::int FROM boards WHERE active AND consecutive_errors >= 3) AS boards_failing,
            (SELECT min(day)::text FROM scan_runs WHERE status = 'done') AS history_since`,
  );
  let status = 'ok';
  const problems = [];
  if (!last) {
    status = 'waiting';
    problems.push('no scan has finished yet');
  } else {
    const ageHours = (now - new Date(last.finished_at)) / 3_600_000;
    if (last.status !== 'done') { status = 'failing'; problems.push(`last scan ${last.status}`); }
    if (ageHours > STALE_AFTER_HOURS) { status = 'failing'; problems.push(`last scan finished ${Math.round(ageHours)} hours ago`); }
    const s = last.stats ?? {};
    if (s.boards && s.board_errors / s.boards > 0.5) { status = 'failing'; problems.push(`${s.board_errors} of ${s.boards} boards failed`); }
  }
  if (running) {
    const runningHours = (now - new Date(running.started_at)) / 3_600_000;
    if (runningHours > STUCK_RUNNING_HOURS) {
      status = 'failing';
      problems.push(`scan stuck in running state for ${Math.round(runningHours)} hours`);
    }
  }
  const publicStats = last?.stats ? (({ error: _e, ...rest }) => rest)(last.stats) : null;
  return {
    status,
    problems,
    last_scan: last ? { day: last.day, status: last.status, finished_at: last.finished_at, stats: publicStats } : null,
    ...counts,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = connect();
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const server = createServer(db).listen(port, host, () => console.log(`Borderless listening on http://${host}:${port}`));
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(() => { db.end().finally(() => process.exit(0)); });
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
