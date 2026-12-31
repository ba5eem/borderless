// Seeds the browser-journey fixture (fixture.ts) into an empty database, to look at it by hand:
//
//   createdb bl_fixture
//   DATABASE_URL=postgres://.../bl_fixture node browser/seed.ts
//   DATABASE_URL=postgres://.../bl_fixture node src/server.js
//
// The journeys themselves (npm run test:browser) make and drop their own database.

import { connect, migrate } from '../src/db.ts';
import { seedFixture, BACKLOG } from './fixture.ts';

const db = connect();
try {
  await migrate(db);
  const { markBefore } = await seedFixture(db);
  console.log(`Seeded. A browser whose New jobs mark is ${markBefore} has ${BACKLOG} new roles.`);
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
} finally {
  await db.end();
}
