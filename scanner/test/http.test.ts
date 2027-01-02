import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterRedirect, assertPublicUrl, sendPinned, readJson, isPrivateIp, type PublicUrl } from '../src/http.ts';

test('assertPublicUrl returns the checked address to pin, and null for IP literals', async () => {
  const lit = await assertPublicUrl('http://1.1.1.1/x');
  assert.equal(lit.address, null);
  await assert.rejects(() => assertPublicUrl('http://[::1]/'));
});

test('sendPinned connects to the pinned address, never a fresh DNS answer, and decodes gzip', async () => {
  const seen: (string | undefined)[] = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers.host);
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' });
    res.end(zlib.gzipSync(JSON.stringify({ ok: true })));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const { port } = server.address() as AddressInfo;
    // A hostname that does not resolve at all: the request can only succeed through the pin.
    const u = new URL(`http://rebind.invalid:${port}/jobs`) as PublicUrl;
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

test('every address that is not public is refused, however it is written', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '100.64.0.1', '169.254.169.254', '192.0.0.8', '198.18.0.1', '224.0.0.1', '0.0.0.0',
    '::1', '[::1]', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '::ffff:0:10.0.0.1', '::ffff:0:808:808', 'fec0::1', '100::1', '2002:7f00:1::', '2001::1', 'not-an-ip', '', null]) {
    assert.equal(isPrivateIp(ip), true, String(ip));
  }
  for (const ip of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111', '[2606:4700:4700::1111]', '::ffff:8.8.8.8']) assert.equal(isPrivateIp(ip), false, ip);
});

test('a JSON reply is refused past the size limit, counted unpacked', async () => {
  const body = zlib.gzipSync(JSON.stringify({ pad: 'x'.repeat(200_000) }));
  const server = http.createServer((_req, res) => { res.writeHead(200, { 'content-encoding': 'gzip' }); res.end(body); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const u = new URL(`http://big.invalid:${(server.address() as AddressInfo).port}/`) as PublicUrl;
    u.address = { address: '127.0.0.1', family: 4 };
    assert.ok(body.length < 10_000, 'small on the wire');
    await assert.rejects(async () => readJson(await sendPinned(u, {}), u.href, 100_000), /larger than 100000 bytes/);
    assert.equal((await readJson(await sendPinned(u, {}), u.href, 300_000)).pad.length, 200_000);
  } finally { server.close(); }
});

test('a reply that is not read lets go of its connection', async () => {
  let closed: (value?: unknown) => void;
  const gone = new Promise((r) => { closed = r; });
  const server = http.createServer((_req, res) => {
    res.writeHead(500, { 'content-encoding': 'gzip' });
    const gz = zlib.createGzip();
    gz.pipe(res);
    const t = setInterval(() => gz.write(crypto.randomBytes(65_536)), 2);
    res.on('close', () => { clearInterval(t); closed(); });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const u = new URL(`http://endless.invalid:${(server.address() as AddressInfo).port}/`) as PublicUrl;
    u.address = { address: '127.0.0.1', family: 4 };
    const res = await sendPinned(u, {});
    await res.body!.cancel();
    await gone;
  } finally { server.close(); }
});

test('a redirect to another site gets no keys and no body (#350)', () => {
  const headers = { Authorization: 'Bearer k', cookie: 'a=b', 'x-api-key': 'k', accept: 'application/json', 'user-agent': 'B' };
  assert.deepEqual(afterRedirect({ headers }, 302, 'https://a.test/x', 'https://a.test/y').headers, headers, 'the same site keeps them');
  assert.deepEqual(afterRedirect({ headers }, 302, 'http://a.test/x', 'https://a.test/x').headers, headers, 'so does its https address');
  assert.deepEqual(afterRedirect({ headers }, 302, 'https://a.test/x', 'https://b.test/x').headers, { accept: 'application/json', 'user-agent': 'B' });
  assert.deepEqual(afterRedirect({ headers }, 302, 'https://a.test/x', 'http://a.test/x').headers, { accept: 'application/json', 'user-agent': 'B' }, 'https to http is another site');
  const post = { method: 'POST', body: '{}', headers: {} };
  assert.equal(afterRedirect(post, 307, 'https://a.test/x', 'https://a.test/y').body, '{}');
  assert.throws(() => afterRedirect(post, 307, 'https://a.test/x', 'https://b.test/x'), /another site/);
  assert.deepEqual(afterRedirect(post, 302, 'https://a.test/x', 'https://b.test/x'), { method: 'GET', body: undefined, headers: {} });
});
