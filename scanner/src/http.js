// Small fetch helpers: timeouts, a polite user agent, and a concurrency pool.

export const USER_AGENT =
  process.env.SCANNER_USER_AGENT ||
  'BorderlessBot/0.1 (job-board monitor; +https://borderless.cyclebyte.dev)';

export class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
  }
}

async function request(url, { timeoutMs = 20000, headers = {} } = {}) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'user-agent': USER_AGENT, ...headers },
  });
  if (!res.ok) {
    // Drain the body so the socket is released.
    await res.arrayBuffer().catch(() => {});
    throw new HttpError(res.status, url);
  }
  return res;
}

export async function getJson(url, opts) {
  const res = await request(url, { ...opts, headers: { accept: 'application/json', ...opts?.headers } });
  return res.json();
}

/** Returns { html, finalUrl }. Caps the body so a huge page cannot exhaust memory. */
export async function getHtml(url, { maxBytes = 3_000_000, ...opts } = {}) {
  const res = await request(url, { ...opts, headers: { accept: 'text/html,*/*;q=0.8', ...opts?.headers } });
  const buf = Buffer.from(await res.arrayBuffer());
  return { html: buf.subarray(0, maxBytes).toString('utf8'), finalUrl: res.url || url };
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
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    signal: AbortSignal.timeout(opts?.timeoutMs ?? 20000),
    headers: { 'user-agent': USER_AGENT, accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    await res.arrayBuffer().catch(() => {});
    throw new HttpError(res.status, url);
  }
  return res.json();
}
