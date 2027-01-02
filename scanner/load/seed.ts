// A database the size of the live one, for load tests: the real list of companies and boards (public, in this repository)
// and made-up postings. /health said 68,275 open postings on 1,357 boards on 2027-01-02.

import { createHash } from 'node:crypto';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';
import { syncAll } from '../src/catalog.ts';
import { storedFacts } from '../src/facts.ts';
import type { Pool } from '../src/types.ts';

export const OPEN = 68_275;
const NAME = 'borderless_load';
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '']);

/** The address of the load database, on a PostgreSQL of this computer only: never on a server someone uses. */
export function loadUrl(url = process.env.DATABASE_URL): string {
  if (!url) throw new Error('DATABASE_URL is not set: a PostgreSQL on this computer, whose user can create databases');
  const u = new URL(url);
  if (!LOCAL.has(u.hostname) || (u.searchParams.has('host') && !u.searchParams.get('host')!.startsWith('/'))) throw new Error(`The load test runs on this computer only, not on ${u.hostname}`);
  u.pathname = `/${NAME}`;
  return u.toString();
}

const TITLES = ['Backend Engineer', 'Frontend Engineer', 'Full Stack Engineer', 'Product Designer', 'Support Specialist', 'Account Executive', 'Data Engineer', 'Platform Engineer', 'Product Manager', 'Machine Learning Engineer', 'Recruiter', 'Marketing Manager', 'Security Engineer', 'Engineering Manager', 'Finance Analyst', 'Technical Writer'];
const LEVELS = ['', 'Senior ', 'Staff ', 'Lead ', 'Junior '];
const PLACES = ['Remote - Worldwide', 'Remote', 'Remote - United States', 'Remote - Europe', 'Berlin, Germany', 'New York, NY', 'London, United Kingdom', 'Remote - Canada'];
const WORDS = ['You will build with TypeScript, React and PostgreSQL.', 'We use Python, Kafka and Kubernetes on AWS.', 'You know Go, gRPC and Terraform.', 'Experience with Ruby on Rails and Redis helps.', 'You write clearly and help customers by email.', 'Figma and design systems are your daily tools.'];
const FILL = 'We are a remote company and work in small teams that decide for themselves. You plan your day, write things down and ask early. We offer paid leave, equipment and time to learn. ';

/** Makes the database when it is not there, and fills it when it is not full. `fresh` starts again. */
export async function seed({ fresh = false, log = console.log } = {}): Promise<Pool> {
  const url = loadUrl(), admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  try {
    if (fresh) await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [NAME])).rows.length) await admin.query(`CREATE DATABASE ${NAME}`);
  } finally { await admin.end(); }
  const db = connect(url);
  await migrate(db);
  const open = Number((await db.query('SELECT count(*) AS n FROM postings WHERE closed_on IS NULL')).rows[0].n);
  if (open === OPEN) return db;
  if (open) throw new Error(`The load database has ${open} open postings, not ${OPEN}. Run it with --fresh.`);
  log('Filling the load database, once …');
  await syncAll(db);
  const { rows: boards } = await db.query<{ id: number }>('SELECT id FROM boards WHERE active ORDER BY id');
  const day = new Date().toISOString().slice(0, 10);
  // 960 different postings of about 3,000 characters, dealt out: the first boards get most, as in life.
  const made = Array.from({ length: 960 }, (_, i) => {
    const title = LEVELS[i % 5]! + TITLES[i % 16]!, location = PLACES[Math.floor(i / 16) % 8]!, description = `${WORDS[i % 6]} ${WORDS[(i + 1 + i % 5) % 6]} ${FILL.repeat(16)}`;
    const hash = createHash('sha256').update(`${title}${location}${description}`).digest('hex'), [facts, skills, key] = storedFacts({ title, location, workplace: 'remote', description }, hash);
    return [title, location, description, hash, facts, skills, key];
  });
  await db.query(`CREATE TABLE IF NOT EXISTS load_templates (n int PRIMARY KEY, title text, location text, description text, hash text, facts jsonb, skills jsonb, skills_key text)`);
  for (const [n, t] of made.entries()) await db.query('INSERT INTO load_templates VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING', [n, ...t]);
  await db.query(
    `INSERT INTO postings (board_id, external_id, title, url, location, departments, workplace, description, content_hash, first_seen, last_seen, facts, skills, skills_key, baseline)
     SELECT ($1::int[])[1 + floor(power(random(), 2.5) * $2)::int], 'load-' || g, t.title, 'https://jobs.test/' || g, t.location, '{}', 'remote', t.description, t.hash,
            $3::date - (random() * 300)::int, $3::date, t.facts, t.skills, t.skills_key, false
       FROM generate_series(1, ${OPEN}) g JOIN load_templates t ON t.n = g % 960`, [boards.map((b) => b.id), boards.length, day]);
  await db.query(`INSERT INTO posting_events (posting_id, day, kind) SELECT id, first_seen, 'opened' FROM postings`);
  await db.query(`INSERT INTO scan_runs (day, status, finished_at, stats) VALUES ($1, 'done', now(), '{}')`, [day]);
  await db.query('DROP TABLE load_templates');
  await db.query('VACUUM ANALYZE');
  return db;
}
