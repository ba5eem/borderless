import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { assertPublicUrl, sendPinned } from '../src/http.js';

test('assertPublicUrl returns the checked address to pin, and null for IP literals', async () => {
  const lit = await assertPublicUrl('http://1.1.1.1/x');
  assert.equal(lit.address, null);
  await assert.rejects(() => assertPublicUrl('http://[::1]/'));
});

test('sendPinned connects to the pinned address, never a fresh DNS answer, and decodes gzip', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers.host);
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' });
    res.end(zlib.gzipSync(JSON.stringify({ ok: true })));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { port } = server.address();
    // A hostname that does not resolve at all: the request can only succeed through the pin.
    const u = new URL(`http://rebind.invalid:${port}/jobs`);
    u.address = { address: '127.0.0.1', family: 4 };
    const res = await sendPinned(u, { headers: { accept: 'application/json' } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(seen[0], `rebind.invalid:${port}`);
    const empty = await sendPinned(u, { method: 'HEAD' });
    assert.equal(empty.body, null);
  } finally {
    server.close();
  }
});
