// The migration runner: concurrent starts apply each migration once, and migrations after the
// first can be re-run safely. Needs DATABASE_URL (a throwaway database is made and dropped).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_migratetest_${process.pid}`;
let pgAdmin: pg.Client, a: pg.Pool, b: pg.Pool;

before(async () => {
  if (skip) return;
  pgAdmin = new pg.Client({ connectionString: url });
  await pgAdmin.connect();
  await pgAdmin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  a = connect(u.toString());
  b = connect(u.toString());
});

after(async () => {
  if (skip) return;
  await a.end();
  await b.end();
  await pgAdmin.query(`DROP DATABASE ${dbName}`);
  await pgAdmin.end();
});

test('two processes migrating at once apply each migration once', { skip }, async () => {
  const [x, y] = await Promise.all([migrate(a), migrate(b)]);
  assert.ok(x.length + y.length > 0);
  assert.ok(x.length === 0 || y.length === 0, 'one runner did all the work');
  const { rows } = await a.query('SELECT name FROM schema_migrations');
  assert.equal(rows.length, x.length + y.length);
  assert.deepEqual(await migrate(a), []);
});

test('migrations after the first can be applied again over an existing schema', { skip }, async () => {
  await a.query(`DELETE FROM schema_migrations WHERE name >= '002'`);
  const again = await migrate(a);
  assert.ok(again.length >= 5);
  assert.equal((await a.query(`SELECT count(*)::int AS n FROM feature_flags`)).rows[0].n, 2);
});
