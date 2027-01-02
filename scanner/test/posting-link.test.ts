// Where a posting has to be pasted: what the link beside the box opens (#567).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postingAt } from '../../web/posting-link.ts';

test('the posting’s own page first, then the employer’s list of roles, and nothing when neither is known', () => {
  const own = 'https://jobs.example/1', careers = 'https://example.com/careers';
  assert.deepEqual(postingAt({ url: own }, careers), { href: own, own: true });
  assert.deepEqual(postingAt({ url: null }, careers), { href: careers, own: false });
  assert.deepEqual(postingAt({ url: careers, sharedUrl: true }), { href: careers, own: false }, 'an address several roles share is a list, not this posting');
  assert.equal(postingAt({ url: null }, null), null);
  assert.equal(postingAt({ url: 'javascript:alert(1)' }, 'ftp://example.com'), null, 'web pages only');
});
