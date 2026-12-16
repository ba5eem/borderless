// Small fetch helpers: timeouts, a polite user agent, SSRF checks, and a concurrency pool.

import dns from 'node:dns/promises';
import net from 'node:net';

export const USER_AGENT =
  process.env.SCANNER_USER_AGENT ||
  'BorderlessBot/0.1 (job-board monitor; +https://borderless.cyclebyte.dev)';

const MAX_REDIRECTS = 10;

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
  }
}

/** True for loopback, private, link-local, or unspecified IPv4/IPv6 addresses. */
export function isPrivateIp(ip) {
  const addr = String(ip ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  if (addr.startsWith('::ffff:')) return isPrivateIp(addr.slice(7));
  if (net.isIPv4(addr)) {
    const [a, b] = addr.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (net.isIPv6(addr)) {
    return addr === '::' || addr === '::1' || addr.startsWith('fc') || addr.startsWith('fd') || /^fe[89ab]/.test(addr);
  }
  return true;
}

export async function assertPublicUrl(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { throw new Error(`Invalid URL: ${rawUrl}`); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error(`Blocked protocol: ${u.protocol}`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) throw new Error(`Blocked private host: ${host}`);
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error(`Blocked private IP: ${host}`);
    return u;
  }
  const records = await dns.lookup(host, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error(`Blocked non-public address for ${host}`);
  }
  return u;
}

async function request(url, { timeoutMs = 20000, headers = {}, method = 'GET', body } = {}) {
  let current = url;
  const deadline = Date.now() + timeoutMs;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertPublicUrl(current);
    const remaining = Math.max(1000, deadline - Date.now());
    const res = await fetch(current, {
      method,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(remaining),
      headers: { 'user-agent': USER_AGENT, ...headers },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.arrayBuffer().catch(() => {});
      current = new URL(res.headers.get('location'), current).href;
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
      }
      continue;
    }
    if (!res.ok) {
      // Drain the body so the socket is released.
      await res.arrayBuffer().catch(() => {});
      throw new HttpError(res.status, current);
    }
    return { res, finalUrl: current };
  }
  throw new Error(`Too many redirects for ${url}`);
}

export async function getJson(url, opts) {
  const { res } = await request(url, { ...opts, headers: { accept: 'application/json', ...opts?.headers } });
  return res.json();
}

/** Returns { html, finalUrl }. Streams and cancels at maxBytes so huge pages cannot exhaust memory. */
export async function getHtml(url, { maxBytes = 3_000_000, ...opts } = {}) {
  const { res, finalUrl } = await request(url, { ...opts, headers: { accept: 'text/html,*/*;q=0.8', ...opts?.headers } });
  const ctype = (res.headers.get('content-type') ?? '').toLowerCase();
  if (ctype && !/(text\/|html|xml|json)/.test(ctype)) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`Unsupported content-type ${ctype} for ${finalUrl}`);
  }
  if (!res.body) return { html: '', finalUrl };
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let html = '';
  let received = 0;
  try {
    while (received < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const take = received + value.byteLength > maxBytes ? value.subarray(0, maxBytes - received) : value;
      html += decoder.decode(take, { stream: true });
      received += take.byteLength;
      if (received >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    html += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  return { html, finalUrl };
}

/** Runs fn over items with at most `limit` in flight. Results keep input order. */
export async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function postJson(url, body, opts) {
  const { res } = await request(url, {
    ...opts,
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', ...opts?.headers },
    body: JSON.stringify(body),
  });
  return res.json();
}

/** POSTs a form (application/x-www-form-urlencoded) and reads JSON back. */
export async function postFormJson(url, fields, opts) {
  const { res } = await request(url, {
    ...opts,
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', ...opts?.headers },
    body: new URLSearchParams(fields).toString(),
  });
  return res.json();
}
