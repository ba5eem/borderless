// How much the MCP server can take (#597): npm run load:mcp. On a PostgreSQL of this computer, with a database the size
// of the live one (seed.ts) and the real server in a process of its own. Never against the live site.
//
//   --seconds 8     how long each step lasts
//   --steps 1,5,23  how many callers at once, each asking again as soon as it has its answer
//   --fresh         make the database anew
//   --no-counts     without the counting, to see what it costs
//   --incident slow|failing   stage one while the calls run, and show the owner's numbers before and during it
//   --drill         stage one without saying which, and keep it until you have removed it

import { fork } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { AddressInfo } from 'node:net';
import { connect, FOR_VISITORS } from '../src/db.ts';
import { incident } from './incident.ts';
import { mcpCounts } from '../src/mcp-counts.ts';
import { createServer } from '../src/server.ts';
import { rateLimiter } from '../src/auth.ts';
import { loadUrl, seed, OPEN } from './seed.ts';

const { values: opt } = parseArgs({ options: { serve: { type: 'boolean' }, fresh: { type: 'boolean' }, seconds: { type: 'string', default: '8' }, steps: { type: 'string', default: '1,5,23,40' }, 'no-counts': { type: 'boolean' }, incident: { type: 'string' }, drill: { type: 'boolean' } } });

const LOG = path.join(os.tmpdir(), 'borderless-load-server.log');

if (opt.serve) {
  const db = connect(loadUrl(), FOR_VISITORS);
  const many = () => rateLimiter({ limit: 1e9, windowMs: 60_000 }); // all callers have one address here
  const counts = opt['no-counts'] ? { count: () => {}, flush: async () => {} } : mcpCounts(db);
  const server = createServer(db, { counts, mcpLimit: many() }).listen(0, '127.0.0.1', () => process.send!({ port: (server.address() as AddressInfo).port }));
  process.on('message', async () => { await counts.flush(); process.send!({ rss: process.memoryUsage().rss, cpu: process.cpuUsage() }); });
} else await main();

interface Said { port?: number; rss?: number; cpu?: NodeJS.CpuUsage }
interface Call { tool: string; ms: number; how: 'ok' | 'busy' | 'failed'; bytes: number }

async function main() {
  const db = await seed({ fresh: opt.fresh ?? false });
  await db.query('ALTER TABLE IF EXISTS company_news_away RENAME TO company_news'); // left by an incident that was cut off
  await db.query('DELETE FROM mcp_counts'); // of this database only, which nobody uses
  const ids = (await db.query<{ id: string }>('SELECT id FROM companies WHERE removed_at IS NULL AND excluded IS NULL ORDER BY id')).rows.map((r) => r.id);
  const child = fork(import.meta.filename, ['--serve', ...(opt['no-counts'] ? ['--no-counts'] : [])], { stdio: ['ignore', 'inherit', opt.incident || opt.drill ? fs.openSync(LOG, 'w') : 'inherit', 'ipc'] });
  const next = () => new Promise<Said>((ok) => child.once('message', (m) => ok(m as Said)));
  const ask = () => { const a = next(); child.send('?'); return a; };
  try {
    const { port } = await next(), at = `http://127.0.0.1:${port}/mcp`;
    let n = 0;
    const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;
    /** What AI apps would ask, as far as it can be guessed: nobody's real questions are known. */
    const questions: (() => [string, object])[] = [
      () => ['search_companies', { query: pick(['', 'cloud', 'data', 'health']), worldwide_status: 'verified', limit: 20 }],
      () => ['get_company_intelligence', { company_id: pick(ids) }],
      () => ['search_open_roles', { title: pick(['engineer', 'designer', 'support', 'data']), limit: 20 }],
      () => ['search_open_roles', { categories: ['swe'], stack: pick([['React'], ['Kafka', 'Python'], ['Terraform']]), limit: 20 }],
      () => ['compare_companies', { company_ids: [pick(ids.slice(0, 400)), pick(ids.slice(400))] }],
    ];
    const one = async (): Promise<Call> => {
      const [name, args] = pick(questions)(), t = performance.now();
      const r = await fetch(at, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', 'mcp-protocol-version': '2025-06-18' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }) });
      const text = await r.text(), ms = performance.now() - t, bad = r.status !== 200 || text.includes('"isError":true');
      if (bad && !opt.drill && !/too many questions|Too busy/.test(text) && !seen.has(name)) { seen.add(name); console.log(`  ${name}: ${r.status} ${text.slice(0, 200)}`); }
      return { tool: 'stack' in args ? `${name} (stack)` : name, ms, how: !bad ? 'ok' : /too many questions|Too busy/.test(text) ? 'busy' : 'failed', bytes: text.length };
    };
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) await one(); // the lists are read and parsed once
    console.log(`${os.cpus()[0]?.model ?? 'unknown processor'}, ${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB, Node ${process.version}, PostgreSQL ${(await db.query('SHOW server_version')).rows[0].server_version}. ${ids.length} companies, ${OPEN} open postings. Callers, server and database on this one computer.\n`);
    if (opt.incident || opt.drill) { await incident(db, opt.incident ?? (Math.random() < 0.5 ? 'slow' : 'failing'), one, ask, opt.drill ? LOG : null); return; }
    console.log('| Callers at once | Tool | Answers a second | Median ms | 95th percentile ms | Busy | Failed | Answer KB |\n|---|---|---|---|---|---|---|---|');
    for (const callers of opt.steps.split(',').map(Number)) {
      const calls: Call[] = [], from = performance.now(), end = from + Number(opt.seconds) * 1000, before = await ask();
      await Promise.all(Array.from({ length: callers }, async () => { while (performance.now() < end) calls.push(await one()); }));
      const secs = (performance.now() - from) / 1000, after = await ask();
      const line = (name: string, c: Call[]) => {
        const ok = c.filter((x) => x.how === 'ok').map((x) => x.ms).sort((a, b) => a - b), q = (p: number) => (ok.length ? ok[Math.min(ok.length - 1, Math.floor(ok.length * p))]!.toFixed(0) : '–');
        console.log(`| ${callers} | ${name} | ${(ok.length / secs).toFixed(0)} | ${q(0.5)} | ${q(0.95)} | ${(c.filter((x) => x.how === 'busy').length / c.length * 100).toFixed(1)}% | ${c.filter((x) => x.how === 'failed').length} | ${(c.reduce((s, x) => s + x.bytes, 0) / c.length / 1024).toFixed(0)} |`);
      };
      line('all', calls);
      for (const t of [...new Set(calls.map((c) => c.tool))].sort()) line(t, calls.filter((c) => c.tool === t));
      const cpu = (after.cpu!.user + after.cpu!.system - before.cpu!.user - before.cpu!.system) / 1e6 / secs;
      console.log(`| ${callers} | *server process* | | | | | | *${(after.rss! / 2 ** 20).toFixed(0)} MB, ${(cpu * 100).toFixed(0)}% of a core* |`);
    }
  } finally { child.kill(); await db.end(); }
}
