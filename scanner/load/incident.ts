// Two things that go wrong, staged on the load database, and what the owner's numbers show of each (#597). Both are
// real faults of the database, not a switch in the server: the code under test does not know.

import { setTimeout as pause } from 'node:timers/promises';
import { loadUrl } from './seed.ts';
import { mcpOverview } from '../src/mcp-counts.ts';
import type { Pool } from '../src/types.ts';

const SECONDS = 12;
const STAGED: Record<string, { is: string; begin(db: Pool, over: () => boolean): Promise<void>; end(db: Pool): Promise<unknown> }> = {
  slow: {
    is: 'Something else holds a lock on the postings for 1.5 seconds, again and again, as a long migration would.',
    async begin(db, over) {
      while (!over()) {
        const c = await db.connect();
        c.on('error', () => {}); // ended by whoever solves it
        try { await c.query("SET application_name = 'nightly-report'"); await c.query('BEGIN'); await c.query('LOCK TABLE postings IN ACCESS EXCLUSIVE MODE'); await c.query('SELECT pg_sleep(1.5)'); } catch { c.release(true); return; }
        await c.query('ROLLBACK'); c.release();
        await pause(200);
      }
    },
    end: async () => {},
  },
  failing: {
    is: 'The table with the company news is gone, as after a migration that went wrong.',
    async begin(db) { await db.query('ALTER TABLE company_news RENAME TO company_news_away'); },
    end: (db) => db.query('ALTER TABLE IF EXISTS company_news_away RENAME TO company_news'),
  },
};

/** What the admin page shows, as text. */
async function show(db: Pool, title: string) {
  const o = await mcpOverview(db);
  console.log(`\n${title}\n| Tool | Calls | Ended | Median ms | 95th percentile ms |\n|---|---|---|---|---|`);
  for (const t of o.day) console.log(`| ${t.tool} | ${t.calls} | ${Object.entries(t.outcomes).map(([k, n]) => `${k} ${n}`).join(', ')} | ${t.medianMs ?? '–'} | ${t.over ? '>' : ''}${t.p95Ms ?? '–'} |`);
  console.log(o.degraded.length ? `Degraded: ${o.degraded.join(', and ')}.` : 'Not marked as degraded.');
}

/** Waits until the fault is gone by somebody's hand: 30 calls in a row that are answered in time. */
async function recovered(one: () => Promise<{ how: string; ms: number }>, log: string) {
  console.log(`\nThe fault stays until you remove it. The server’s log: ${log}\nThe database: psql ${loadUrl()}\nThis stops by itself once 30 calls in a row are answered within a second (Ctrl-C gives up).`);
  const from = Date.now();
  for (let good = 0; good < 30;) { const c = await one(); good = c.how === 'ok' && c.ms < 1000 ? good + 1 : 0; await pause(200); }
  console.log(`Recovered after ${Math.round((Date.now() - from) / 1000)} seconds.`);
}

export async function incident(db: Pool, name: string, one: () => Promise<{ how: string; ms: number }>, flush: () => Promise<unknown>, log: string | null) {
  const s = STAGED[name];
  if (!s) throw new Error(`--incident is one of ${Object.keys(STAGED).join(', ')}`);
  // Three hours in one go: what was counted is moved back an hour after each part, as the mark looks at three.
  const callers = async (seconds: number) => { const end = Date.now() + seconds * 1000; await Promise.all(Array.from({ length: 5 }, async () => { while (Date.now() < end) { await one(); await pause(50); } })); await flush(); };
  // In two steps: one hour back at once would land on the hour before, which is a row too.
  const older = async () => { await db.query(`UPDATE mcp_counts SET hour = hour - interval '1000 hours'`); await db.query(`UPDATE mcp_counts SET hour = hour + interval '999 hours'`); };
  await db.query('DELETE FROM mcp_counts'); // the warm-up
  for (let i = 0; i < 3; i++) { await callers(2); await older(); }
  await show(db, 'Before');
  await db.query('DELETE FROM mcp_counts');
  let over = false;
  const going = s.begin(db, () => over);
  try {
    for (let i = 0; i < 3; i++) { await callers(SECONDS / 3); if (i < 2) await older(); }
    await show(db, 'During the incident');
    if (log) await recovered(one, log);
  } finally { over = true; await going; await s.end(db); }
  console.log(`\nWhat is wrong, and how would you find out more? The answer, in base64: ${btoa(s.is)}`);
}
