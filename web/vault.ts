// Secrets kept in this browser (issue #95): your Claude key and any MCP provider tokens.
// They are encrypted with an AES-GCM key that the browser creates and keeps in IndexedDB as a
// non-extractable key: page code can use it to encrypt and decrypt, but cannot read the key
// itself, so a copy of the browser profile's storage files (or a backup file) holds only
// ciphertext. It does not protect against code running on this page; the page's
// Content-Security-Policy is what keeps other code off it.

import * as store from './store.ts';
import type { Sealed } from './types.ts';

const KEY_NAME = 'vaultKey';
let keyp: Promise<CryptoKey> | null = null;
const isKey = (v: unknown): v is CryptoKey => !!v && typeof v === 'object' && (v as CryptoKey).type === 'secret';

async function vaultKey() {
  if (!keyp) {
    keyp = (async () => {
      const cur = await store.get('kv', KEY_NAME).catch(() => null);
      if (isKey(cur)) return cur;
      const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      // Another tab may be making one at the same moment (#122): use whichever was stored first.
      return store.putIfAbsent('kv', KEY_NAME, k, isKey);
    })().catch((err) => { keyp = null; throw err; });
  }
  return keyp;
}

/** Is this a value made by seal()? */
export const isSealed = (v: unknown): v is Sealed => !!v && typeof v === 'object' && (v as Sealed).v === 1 && (v as Sealed).iv instanceof Uint8Array && (v as Sealed).ct instanceof ArrayBuffer;

export async function seal(text: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await vaultKey(), new TextEncoder().encode(String(text)));
  return { v: 1, iv, ct };
}

/** The text, or '' if it can't be opened (made by another browser, or the vault key was cleared). */
export async function unseal(sealed: unknown): Promise<string> {
  if (!isSealed(sealed)) return '';
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, await vaultKey(), sealed.ct));
  } catch { return ''; }
}

/** After Reset everything, a new key is made on next use. */
export function forget() { keyp = null; }
