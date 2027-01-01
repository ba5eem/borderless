// Which saved roles are on a board nobody reads any more (#487): one list, the same for everyone, looked through in the browser.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadUntracked, resetBriefs, untrackedSince } from '../../web/links.ts';

beforeEach(resetBriefs);

test('the whole list is fetched, once an hour, and no role is named in the request (#487)', async () => {
  const asked: string[] = [];
  const fetcher = async (u: string) => { asked.push(u); return Response.json({ roles: [[7, '2026-12-20']] }); };
  assert.equal(untrackedSince(7), null);
  assert.equal(await loadUntracked({ fetcher, now: 1000 }), true);
  assert.deepEqual([untrackedSince(7), untrackedSince(8), untrackedSince(null)], ['2026-12-20', null, null]);
  assert.equal(await loadUntracked({ fetcher, now: 3_600_000 }), false);
  assert.equal(await loadUntracked({ fetcher, now: 3_601_000 }), true);
  assert.deepEqual(asked, ['/api/postings/untracked', '/api/postings/untracked']);
});

test('a list that does not come says nothing, and is asked for again a minute later (#487)', async () => {
  let n = 0;
  const down = async () => { n++; return new Response('', { status: 503 }); }, off = async () => { n++; throw new Error('offline'); };
  assert.equal(await loadUntracked({ fetcher: down, now: 1000 }), false);
  assert.equal(await loadUntracked({ fetcher: down, now: 2000 }), false);
  assert.equal(await loadUntracked({ fetcher: off, now: 61_000 }), false);
  assert.deepEqual([n, untrackedSince(7)], [2, null]);
});
