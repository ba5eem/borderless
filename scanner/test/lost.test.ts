// The 404 page: who gets it, and that the island it hides is findable and never on land.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from '../src/server.ts';
import { encloses } from '../../web/globe.ts';
import { SPOTS, FOUND, apart, islandAt, strength } from '../../web/lost.ts';

const read = (f) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8');

test('a dead link gets the 404 page; missing files, tools and the API get a short answer', async () => {
  // None of these paths reaches the database.
  const stub = { publicList() {} };
  const server = createServer({ query: async () => ({ rows: [] }) }, { auth: { session: async () => null }, admin: stub, research: stub, reports: stub });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const get = async (p, accept = 'text/html,*/*;q=0.8') => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`, { headers: { accept } });
    return { status: r.status, type: r.headers.get('content-type'), body: await r.text() };
  };
  try {
    const lost = await get('/jobs/no/such-page');
    assert.equal(lost.status, 404);
    assert.match(lost.type, /^text\/html/);
    assert.equal(lost.body, read('404.html'));
    for (const p of ['/404', '/404.html', '/missing.png']) assert.deepEqual(await get(p), lost, p);
    assert.deepEqual(await get('/owner/review.js'), lost, 'an owner-only file looks like one that is not there');
    assert.deepEqual(await get('/missing.js', '*/*'), { status: 404, type: 'text/plain; charset=utf-8', body: 'Not found\n' });
    assert.match((await get('/api/nope')).type, /json/);
    assert.equal((await get('/about')).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});

test('every address on the 404 page works from any depth', () => {
  for (const [, to] of read('404.html').matchAll(/(?:href|src)="([^"]+)"/g)) assert.match(to, /^(\/|https:\/\/)/, to);
});

test('the island is in open water at every spot, and the pulse leads to it', () => {
  const { rings } = JSON.parse(read('data/land.json'));
  const onLand = (lon, lat) => rings.some((r) => encloses(r, lon, lat));
  for (const [lon, lat, land] of [[-100, 40, true], [80, 60, true], [-175, 66, true], [0, -89, true], [-78, 75, false], [102, 89, false], [-30, 67, false]]) assert.equal(onLand(lon, lat), land, `${lon}, ${lat}`);
  for (const s of SPOTS) for (const [lon, lat] of islandAt(s).flat()) assert.ok(!onLand(lon, lat), `${s.sea}: ${lon}, ${lat}`);
  assert.equal(Math.round(apart({ lon: 170, lat: 0 }, { lon: -170, lat: 0 })), 20);
  assert.equal(strength(FOUND), 1);
  assert.equal(strength(180), 0);
  assert.ok(strength(30) > strength(60));
});
