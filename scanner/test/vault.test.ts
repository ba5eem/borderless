// Keys kept in this browser (web/vault.ts, #95, #355): only ciphertext is stored, and a key that cannot be sealed is never
// written down. Two tabs and the vault key are in browser-data.test.ts.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { data, settled } from './fake-idb.ts';
import { storage } from './fake-dom.ts';
import { wrong } from './make.ts';
import { NO_HTTPS, forget, isSealed, keepSecret, seal, unseal } from '../../web/vault.ts';
import { tab } from '../../web/browser-safe.ts';
import type { Sealed } from '../../web/types.ts';

const SECRET = 'sk-ant-test-0000', SLOT = 'borderless.test';
const bytes = (x: ArrayBuffer | Uint8Array) => Buffer.from(x as Uint8Array).toString('latin1');
beforeEach(() => { tab.del(SLOT); globalThis.sessionStorage = storage(); });
async function without<T>(part: 'crypto' | 'sessionStorage', value: unknown, fn: () => Promise<T>): Promise<T> {
  const was = Object.getOwnPropertyDescriptor(globalThis, part)!;
  Object.defineProperty(globalThis, part, { configurable: true, get: () => { if (value instanceof Error) throw value; return value; } });
  try { return await fn(); } finally { Object.defineProperty(globalThis, part, was); }
}

test('a secret comes back as it was, and what is stored does not hold it', async () => {
  for (const s of [SECRET, '', 'ключ 🔑']) {
    const sealed = await seal(s);
    assert.ok(isSealed(sealed));
    assert.equal(await unseal(sealed), s);
    if (s) assert.ok(!bytes(sealed.ct).includes(s));
  }
  const [a, b] = [await seal(SECRET), await seal(SECRET)];
  assert.notEqual(bytes(a.iv), bytes(b.iv), 'never the same start twice: with AES-GCM that would give the text away');
  assert.notEqual(bytes(a.ct), bytes(b.ct));
});

test('the key that seals cannot be read out, by this page either', async () => {
  await seal(SECRET);
  const key = data.get('kv')!.get('vaultKey') as CryptoKey;
  assert.equal(key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', key));
});

test('changed, cut or made by another browser: nothing, and no error', async () => {
  const good = await seal(SECRET), ct = good.ct.slice(0);
  new Uint8Array(ct)[0] ^= 1;
  assert.equal(await unseal({ ...good, ct }), '');
  assert.equal(await unseal({ ...good, ct: new ArrayBuffer(2) }), '');
  for (const x of [null, undefined, '', SECRET, {}, { ...good, v: 2 }, { ...good, iv: [1, 2] }, { v: 1, iv: good.iv }]) { assert.equal(isSealed(x), false); assert.equal(await unseal(x), ''); }
  // Everything was reset: the next key is another one, and opens nothing sealed before it.
  await settled();
  data.get('kv')!.delete('vaultKey'); forget();
  assert.equal(await unseal(good), '');
  assert.equal(await unseal(await seal('new')), 'new');
});

test('something damaged in the place of the key is replaced, not used', async () => {
  data.get('kv')!.set('vaultKey', 'not a key'); forget();
  assert.equal(await unseal(await seal(SECRET)), SECRET);
  assert.equal((data.get('kv')!.get('vaultKey') as CryptoKey).type, 'secret');
});

test('for this device: sealed, and nothing is left in the tab', async () => {
  tab.set(SLOT, 'older');
  const r = await keepSecret(SLOT, SECRET, true);
  assert.equal(r.why, '');
  assert.equal(await unseal(r.sealed), SECRET);
  assert.equal(sessionStorage.getItem(SLOT), null);
});

test('for this tab only, when you chose that: nothing to store, and nothing to explain', async () => {
  assert.deepEqual(await keepSecret(SLOT, SECRET, false), { why: '' });
  assert.equal(sessionStorage.getItem(SLOT), SECRET);
});

test('where it cannot be encrypted it stays in the tab, and you are told why', async () => {
  const plain = await without('crypto', { getRandomValues: (x: Uint8Array) => x }, () => keepSecret(SLOT, SECRET, true));
  assert.deepEqual(plain, { why: NO_HTTPS });
  assert.equal(sessionStorage.getItem(SLOT), SECRET);
  const failing = await without('crypto', { getRandomValues: (x: Uint8Array) => x, subtle: { encrypt: async () => { throw new Error('no'); }, generateKey: async () => { throw new Error('no'); } } }, () => keepSecret(SLOT, SECRET, true));
  assert.equal(failing.sealed, undefined);
  assert.match(failing.why, /could not encrypt it.*this tab only/);
  // The browser keeps nothing at all: in this page's memory, until it is reloaded.
  const blocked = await without('sessionStorage', new Error('SecurityError'), async () => ({ r: await keepSecret(SLOT, SECRET, false), still: tab.get(SLOT) }));
  assert.match(blocked.r.why, /only until you reload/);
  assert.deepEqual([blocked.r.sealed, blocked.still, tab.lasts(SLOT)], [undefined, SECRET, false]);
});

test('a key that could not be made is asked for again the next time', async () => {
  await settled();
  data.get('kv')!.delete('vaultKey'); forget();
  const real = crypto.subtle.generateKey;
  crypto.subtle.generateKey = wrong(async () => { throw new Error('busy'); });
  try { await assert.rejects(seal(SECRET), /busy/); } finally { crypto.subtle.generateKey = real; }
  const later: Sealed = await seal(SECRET);
  assert.equal(await unseal(later), SECRET);
});
