// Postgres access. Connection string comes from DATABASE_URL.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { Pool, PoolClient, PoolConfig } from 'pg';

// Return DATE columns as 'YYYY-MM-DD' strings instead of local-time Date objects.
pg.types.setTypeParser(1082, (v) => v);

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', 'db', 'migrations');

/**
 * For what visitors ask (#341): a request waits at most 5 seconds for a connection, and a statement may take
 * 20 seconds. So one slow query cannot hold up every page after it. Only the web server uses these: a
 * scan, a migration or a backup may take as long as it needs.
 */
export const FOR_VISITORS: PoolConfig = { connectionTimeoutMillis: 5000, statement_timeout: 20_000, idle_in_transaction_session_timeout: 30_000, keepAlive: true };

export function connect(connectionString: string | undefined = process.env.DATABASE_URL, settings: PoolConfig = {}): Pool {
  if (!connectionString) throw new Error('DATABASE_URL is not set (for example postgres://borderless:pw@localhost/borderless)');
  const pool = new pg.Pool({ connectionString, max: 10, ...settings });
  // PostgreSQL closing a connection (a restart, a failover) emits 'error' on the pool for an idle
  // one and on the client for one in use. With no listener Node ends the process (#245); with one,
  // the query in progress fails and the next query opens a new connection.
  const lost = (err: Error) => console.error(`Database connection lost: ${err.message}`);
  pool.on('error', lost);
  pool.on('connect', (client) => client.on('error', () => {}));
  return pool;
}

export async function tx<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const MIGRATE_LOCK = 4_202_601;

/**
 * Applies db/migrations/*.sql in name order, each once, each in its own transaction. Holds an
 * advisory lock throughout, so two processes starting together apply each migration once.
 */
export async function migrate(pool: Pool): Promise<string[]> {
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock($1)', [MIGRATE_LOCK]);
    try {
      await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
      const done = new Set((await c.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
      const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
      const applied: string[] = [];
      for (const f of files) {
        if (done.has(f)) continue;
        const sql = fs.readFileSync(path.join(migrationsDir, f), 'utf8');
        try {
          await c.query('BEGIN');
          await c.query(sql);
          await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
          await c.query('COMMIT');
        } catch (err) {
          await c.query('ROLLBACK').catch(() => {});
          throw err;
        }
        applied.push(f);
      }
      return applied;
    } finally {
      await c.query('SELECT pg_advisory_unlock($1)', [MIGRATE_LOCK]).catch(() => {});
    }
  } finally {
    c.release();
  }
}
