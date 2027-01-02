// Small fetch helpers: timeouts, a polite user agent, SSRF checks, and a concurrency pool.

import { itemAt } from './sure.ts';
import type { LookupAddress } from 'node:dns';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { blockedAddress } from './addresses.ts';
import type { FetchOptions } from './types.ts';

/** A checked URL. `address` is the public address to connect to; null for an IP literal. */
export interface PublicUrl extends URL { address: LookupAddress | null }

export const USER_AGENT =
  process.env.SCANNER_USER_AGENT ||
  'BorderlessBot/0.1 (job-board monitor; +https://borderless.cyclebyte.dev)';

const MAX_REDIRECTS = 10;
// Unpacked size. The largest real boards are some tens of megabytes; past this a reply is refused
// rather than held in memory.
const MAX_JSON_BYTES = 64_000_000;

export class HttpError extends Error {
  declare status: number;
  declare url: string;
  constructor(status: number, url: string) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
  }
}

/** True for any address that is not a public one (addresses.ts), with or without [brackets]. */
export const isPrivateIp = (ip: string | null | undefined): boolean => blockedAddress(String(ip ?? '').replace(/^\[|\]$/g, ''));

/** Checks a URL and resolves its host. Returns the URL; `address` is the checked public address to pin (null for IP literals). */
export async function assertPublicUrl(rawUrl: string): Promise<PublicUrl> {
  let u: PublicUrl;
  try { u = new URL(rawUrl) as PublicUrl; } catch { throw new Error(`Invalid URL: ${rawUrl}`); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`Blocked protocol: ${u.protocol}`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) throw new Error(`Blocked private host: ${host}`);
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error(`Blocked private IP: ${host}`);
    u.address = null;
    return u;
  }
  const records = await dns.lookup(host, { all: true });
  const [first] = records;
  if (!first || records.some((r) => isPrivateIp(r.address))) {
    throw new Error(`Blocked non-public address for ${host}`);
  }
  u.address = first;
  return u;
}

const NULL_BODY = new Set([101, 204, 205, 304]);

/**
 * One HTTP(S) exchange over node:http(s), connected to the address assertPublicUrl checked, so a
 * second DNS answer (rebinding) can never redirect the socket. Returns a fetch-style Response.
 * Does no checks of its own: call it only with a URL from assertPublicUrl (exported for tests).
 */
export function sendPinned(u: PublicUrl, { method = 'GET', body, headers = {}, signal }: FetchOptions = {}): Promise<Response> {
  const addr = u.address;
  const lookup: LookupFunction | undefined = addr
    ? (_h, opts, cb) => (opts?.all ? cb(null, [{ address: addr.address, family: addr.family }]) : cb(null, addr.address, addr.family))
    : undefined;
  const mod = u.protocol === 'https:' ? https : http;
  const hdrs: Record<string, string | number> = { 'accept-encoding': 'gzip, deflate, br', ...headers };
  if (body != null) hdrs['content-length'] = Buffer.byteLength(body);
  return new Promise((resolve, reject) => {
    const req = mod.request(u, { method, headers: hdrs, signal, lookup }, (res) => {
      const out = new Headers();
      for (const [k, v] of Object.entries(res.headers)) out.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      if (method === 'HEAD' || NULL_BODY.has(res.statusCode ?? 0)) {
        res.resume();
        return resolve(new Response(null, { status: res.statusCode, headers: out }));
      }
      const enc = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
      let stream: Readable = res;
      if (enc === 'gzip' || enc === 'x-gzip' || enc === 'deflate') stream = res.pipe(zlib.createUnzip());
      else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
      if (stream !== res) {
        res.on('error', (err) => stream.destroy(err));
        // Cancelling the body early must also let go of the socket behind the unpacker.
        stream.on('close', () => res.destroy());
      }
      try {
        resolve(new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: res.statusCode, headers: out }));
      } catch (err) {
        res.destroy();
        reject(err);
      }
    });
    req.on('error', reject);
    req.end(body ?? undefined);
  });
}

// What another site may be told after a redirect. Anything else a caller sends could be a key.
const SAFE_HEADERS = new Set(['accept', 'accept-language', 'content-type', 'user-agent']);
interface Hop { method?: string; headers?: Record<string, string>; body?: string | undefined }
/**
 * The request that follows a redirect (exported for tests). Another origin gets neither the
 * caller's own headers nor its body (#350); http to https on the same host is the same site.
 */
export function afterRedirect({ method = 'GET', headers = {}, body }: Hop, status: number, from: string, to: string): Hop & { method: string } {
  if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) { method = 'GET'; body = undefined; }
  const a = new URL(from), b = new URL(to);
  const upgraded = a.protocol === 'http:' && b.protocol === 'https:' && a.hostname === b.hostname && !a.port && !b.port;
  if (a.origin === b.origin || upgraded) return { method, headers, body };
  if (body != null) throw new Error(`Refused to send the request on to another site: ${b.origin}`);
  return { method, body, headers: Object.fromEntries(Object.entries(headers).filter(([k]) => SAFE_HEADERS.has(k.toLowerCase()))) };
}

async function request(url: string, { timeoutMs = 20000, headers = {}, method = 'GET', body }: FetchOptions = {}): Promise<{ res: Response; finalUrl: string }> {
  let current = url;
  const deadline = Date.now() + timeoutMs;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = await assertPublicUrl(current);
    const remaining = Math.max(1000, deadline - Date.now());
    const res = await sendPinned(u, {
      method,
      body,
      signal: AbortSignal.timeout(remaining),
      headers: { 'user-agent': USER_AGENT, ...headers },
    });
    const to = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && to) {
      await res.body?.cancel().catch(() => {});
      const next = new URL(to, current).href;
      ({ method, headers = {}, body } = afterRedirect({ method, headers, body }, res.status, current, next));
      current = next;
      continue;
    }
    if (!res.ok) {
      // Not read: releases the socket, however long the error page is.
      await res.body?.cancel().catch(() => {});
      throw new HttpError(res.status, current);
    }
    return { res, finalUrl: current };
  }
  throw new Error(`Too many redirects for ${url}`);
}

/** Parses a JSON reply, refusing one larger than `maxBytes` once unpacked (exported for tests). */
export async function readJson(res: Response, url: string, maxBytes = MAX_JSON_BYTES): Promise<any> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) throw new Error(`Reply larger than ${maxBytes} bytes from ${url}`);
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
}

export async function getJson(url: string, opts?: FetchOptions): Promise<any> {
  const { res, finalUrl } = await request(url, { ...opts, headers: { accept: 'application/json', ...opts?.headers } });
  return readJson(res, finalUrl);
}

/**
 * Returns { html, finalUrl, cut }. Streams and cancels at maxBytes so huge pages cannot exhaust memory.
 * `cut`: the page is longer than what was read, so what is missing from it may just be further down (#455).
 */
export async function getHtml(url: string, { maxBytes = 3_000_000, ...opts }: FetchOptions = {}): Promise<{ html: string; finalUrl: string; cut: boolean }> {
  const { res, finalUrl } = await request(url, { ...opts, headers: { accept: 'text/html,*/*;q=0.8', ...opts?.headers } });
  const ctype = (res.headers.get('content-type') ?? '').toLowerCase();
  if (ctype && !/(text\/|html|xml|json)/.test(ctype)) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Unsupported content-type ${ctype} for ${finalUrl}`);
  }
  if (!res.body) return { html: '', finalUrl, cut: false };
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let html = '';
  let received = 0, cut = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = received + value.byteLength > maxBytes ? value.subarray(0, maxBytes - received) : value;
      html += decoder.decode(take, { stream: true });
      received += take.byteLength;
      if (take.byteLength < value.byteLength) {
        cut = true;
        await reader.cancel().catch(() => {});
        break;
      }
    }
    html += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return { html, finalUrl, cut };
}

/** Runs fn over items with at most `limit` in flight. Results keep input order. */
export async function pool<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => R | Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(itemAt(items, i), i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function postJson(url: string, body: unknown, opts?: FetchOptions): Promise<any> {
  const { res, finalUrl } = await request(url, {
    ...opts,
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', ...opts?.headers },
    body: JSON.stringify(body),
  });
  return readJson(res, finalUrl);
}

/** POSTs a form (application/x-www-form-urlencoded) and reads JSON back. */
export async function postFormJson(url: string, fields: Record<string, string>, opts?: FetchOptions): Promise<any> {
  const { res, finalUrl } = await request(url, {
    ...opts,
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', ...opts?.headers },
    body: new URLSearchParams(fields).toString(),
  });
  return readJson(res, finalUrl);
}
