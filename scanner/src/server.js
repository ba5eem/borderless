// Borderless web server. For now it only answers a health check; milestone 4 adds the
// public read-only API and the Pulse app. It listens on localhost; Caddy serves it over HTTPS.
//
//   PORT (default 3000), HOST (default 127.0.0.1), DATABASE_URL

import http from 'node:http';
import { connect } from './db.js';

// The nightly run is late if the last finished one is older than this.
const STALE_AFTER_HOURS = 36;

export async function health(db, now = new Date()) {
  const { rows: [last] } = await db.query(
    `SELECT id, day, status, finished_at, stats FROM scan_runs WHERE status <> 'running' ORDER BY id DESC LIMIT 1`,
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
  return {
    status,
    problems,
    last_scan: last ? { day: last.day, status: last.status, finished_at: last.finished_at, stats: last.stats } : null,
    ...counts,
  };
}

export function createServer(db) {
  return http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(typeof body === 'string' ? body : JSON.stringify(body, null, 2));
    };
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'method not allowed' });
    try {
      if (url.pathname === '/health') {
        const h = await health(db);
        // 503 lets an uptime monitor alert on a missed or failed night.
        return send(h.status === 'failing' ? 503 : 200, h);
      }
      if (url.pathname === '/') {
        return send(200, 'Borderless is collecting job history. The app arrives in milestone 4. Status: /health\n', 'text/plain; charset=utf-8');
      }
      return send(404, { error: 'not found' });
    } catch (err) {
      console.error(err);
      return send(500, { error: 'internal error' });
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = connect();
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  createServer(db).listen(port, host, () => console.log(`Borderless listening on http://${host}:${port}`));
  const stop = () => { db.end().finally(() => process.exit(0)); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
