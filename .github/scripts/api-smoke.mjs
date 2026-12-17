// Reads the public API of the database in DATABASE_URL through this checkout's server, in
// process (#145): after an upgrade, the main pages' queries must still run on the old data.
//
//   DATABASE_URL=... node .github/scripts/api-smoke.mjs [min companies]

import { connect } from '../../scanner/src/db.js';
import { createServer } from '../../scanner/src/server.js';

const min = Number(process.argv[2] ?? 0);
const db = connect();
const server = createServer(db);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
let bad = 0;
try {
  for (const p of ['/api/pulse', '/api/open', '/api/postings/new', '/api/postings/new?since=0&limit=5', '/api/careers-pages']) {
    const r = await fetch(base + p);
    const body = await r.json().catch(() => null);
    const n = p === '/api/pulse' ? body?.companies?.length ?? 0 : null;
    const ok = r.status === 200 && body && (n === null || n >= min);
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} ${r.status} ${p}${n !== null ? ` (${n} companies)` : ''}`);
  }
  const { rows: [first] } = await db.query('SELECT id FROM companies ORDER BY id LIMIT 1');
  if (first) {
    for (const p of [`/api/companies/${first.id}`, `/api/companies/${first.id}/history?days=90`]) {
      const r = await fetch(base + p);
      if (r.status !== 200) bad++;
      console.log(`${r.status === 200 ? 'ok ' : 'BAD'} ${r.status} ${p}`);
    }
  }
} finally {
  server.closeAllConnections?.();
  await new Promise((r) => server.close(r));
  await db.end();
}
if (bad) process.exitCode = 1;
