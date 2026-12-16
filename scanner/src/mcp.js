// Talking to MCP servers from the Borderless server, for connection tests and tool discovery
// (issue #95). No AI is involved and nothing is billed. Research itself runs in the user's
// browser, through Anthropic's MCP connector; this file only checks a server and lists its tools.
//
// A user can type any URL here, so every request is guarded against server-side request forgery:
//   - https only, port 443, a hostname (not an IP literal), no user:password, at most 2048 chars;
//   - DNS is resolved once and every address must be public (no loopback, private, link-local,
//     CGNAT, multicast, reserved, metadata or IPv4-mapped ranges);
//   - the connection is pinned to the checked address, so a second lookup can't swap it;
//   - no redirects, short timeouts, a response size cap, and a JSON-RPC shape check.

import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';

export class UnsafeUrl extends Error {}
export class McpError extends Error {
  constructor(message, { status = null, kind = 'error' } = {}) { super(message); this.status = status; this.kind = kind; }
}

const MAX_URL = 2048;
const MAX_BYTES = 1_000_000;
const CONNECT_MS = 5_000;
const TOTAL_MS = 15_000;
export const PROTOCOL_VERSION = '2025-06-18';
export const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

// ---------- address checks ----------

const v4 = (ip) => ip.split('.').map(Number);
function blockedV4(ip) {
  const [a, b, c] = v4(ip);
  return a === 0 || a === 10 || a === 127 || a >= 224 // this network, private, loopback, multicast + reserved
    || (a === 100 && b >= 64 && b <= 127)              // CGNAT
    || (a === 169 && b === 254)                        // link-local, cloud metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2))  // IETF, TEST-NET-1
    || (a === 192 && b === 88 && c === 99)             // 6to4 relay
    || (a === 198 && (b === 18 || b === 19))           // benchmarking
    || (a === 198 && b === 51 && c === 100)            // TEST-NET-2
    || (a === 203 && b === 0 && c === 113);            // TEST-NET-3
}
function expandV6(ip) {
  let s = ip.toLowerCase().split('%')[0];
  if (s.includes('.')) { // trailing dotted IPv4
    const i = s.lastIndexOf(':');
    const [a, b, c, d] = v4(s.slice(i + 1));
    s = `${s.slice(0, i)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = tail !== undefined ? Array(8 - h.length - t.length).fill('0') : [];
  return [...h, ...fill, ...t].map((x) => parseInt(x || '0', 16));
}
function blockedV6(ip) {
  const w = expandV6(ip);
  if (w.length !== 8 || w.some((x) => Number.isNaN(x))) return true;
  if (w.every((x) => x === 0)) return true;                                   // ::
  if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return true;         // ::1
  if (w.slice(0, 5).every((x) => x === 0) && w[5] === 0xffff) {               // ::ffff:a.b.c.d
    return blockedV4(`${w[6] >> 8}.${w[6] & 255}.${w[7] >> 8}.${w[7] & 255}`);
  }
  if (w.slice(0, 6).every((x) => x === 0)) return true;                       // IPv4-compatible (deprecated)
  if ((w[0] & 0xfe00) === 0xfc00) return true;                                // fc00::/7 unique local
  if ((w[0] & 0xffc0) === 0xfe80) return true;                                // fe80::/10 link-local
  if ((w[0] & 0xff00) === 0xff00) return true;                                // multicast
  if (w[0] === 0x2001 && w[1] === 0x0db8) return true;                        // documentation
  if (w[0] === 0x0064 && w[1] === 0xff9b) return true;                        // NAT64
  if (w[0] === 0x2002) return true;                                           // 6to4 (embeds IPv4)
  if (w[0] === 0x2001 && w[1] === 0) return true;                             // Teredo
  return false;
}
/** True if an address must not be reached from the server. */
export function blockedAddress(ip) {
  const fam = net.isIP(ip);
  if (fam === 4) return blockedV4(ip);
  if (fam === 6) return blockedV6(ip);
  return true;
}

/** Checks the shape of an MCP server URL. Returns the parsed URL or throws UnsafeUrl. */
export function checkUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_URL) throw new UnsafeUrl('Enter the server URL');
  let u;
  try { u = new URL(raw.trim()); } catch { throw new UnsafeUrl('That is not a URL'); }
  if (u.protocol !== 'https:') throw new UnsafeUrl('Use an https:// URL');
  if (u.username || u.password) throw new UnsafeUrl('Leave the user name and password out of the URL');
  if (u.port && u.port !== '443') throw new UnsafeUrl('Use the standard https port');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw new UnsafeUrl('Use a hostname, not an IP address');
  if (!host.includes('.') || /\.(local|localhost|internal|lan|home|corp|intranet)$/i.test(host) || /^localhost$/i.test(host)) {
    throw new UnsafeUrl('Use a public hostname');
  }
  u.hash = '';
  return u;
}

/** Resolves a hostname and returns one public address, or throws UnsafeUrl if any is not public. */
export async function publicAddress(host, { lookup = (h) => dns.lookup(h, { all: true, verbatim: true }) } = {}) {
  let addrs;
  try { addrs = await lookup(host); } catch { throw new UnsafeUrl('That hostname does not resolve'); }
  if (!addrs?.length) throw new UnsafeUrl('That hostname does not resolve');
  // Every address must be public: a mix could be used to reach an internal one.
  if (addrs.some((a) => blockedAddress(a.address))) throw new UnsafeUrl('That hostname points to a private or reserved address');
  return addrs[0];
}

// ---------- one guarded HTTPS POST ----------

function post(url, addr, body, headers, { signal }) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: url.hostname, servername: url.hostname, port: 443, path: url.pathname + url.search, method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'Borderless-MCP-check/1', ...headers, 'content-length': Buffer.byteLength(body) },
      // Pinned: connect only to the address that was checked.
      lookup: (_h, opts, cb) => (opts?.all ? cb(null, [{ address: addr.address, family: addr.family }]) : cb(null, addr.address, addr.family)),
      timeout: CONNECT_MS, signal,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) { res.resume(); return reject(new McpError(`The server redirected (HTTP ${res.statusCode}); redirects are not followed`, { status: res.statusCode })); }
      const chunks = []; let n = 0;
      res.on('data', (c) => {
        n += c.length;
        if (n > MAX_BYTES) { req.destroy(new McpError('The reply was larger than 1 MB')); return; }
        chunks.push(c);
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new McpError('The server did not answer in time')));
    req.on('error', (err) => reject(err instanceof McpError ? err : new McpError(`Could not connect: ${err.code ?? err.message}`)));
    req.end(body);
  });
}

/** Reads a JSON-RPC reply sent as plain JSON or as server-sent events. */
export function parseRpc(text, contentType = '') {
  const pick = (msg) => (Array.isArray(msg) ? msg.find((m) => m && ('result' in m || 'error' in m)) : msg);
  if (/text\/event-stream/i.test(contentType) || /^\s*(event|data):/m.test(text)) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n');
      if (!data) continue;
      try { const m = pick(JSON.parse(data)); if (m && ('result' in m || 'error' in m)) return m; } catch { /* next event */ }
    }
    throw new McpError('The reply was not valid MCP');
  }
  try { return pick(JSON.parse(text)); } catch { throw new McpError('The reply was not valid MCP'); }
}

// ---------- discovery ----------

/**
 * Connects to an MCP server and lists its tools: initialize, notifications/initialized, tools/list
 * (following up to 5 pages). Returns { status: 'ok' | 'auth_required', serverInfo, tools, ms }.
 * `lookup` replaces DNS (for tests).
 */
export async function discover(rawUrl, { lookup, timeoutMs = TOTAL_MS } = {}) {
  const url = checkUrl(rawUrl);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addr = await publicAddress(host, lookup ? { lookup } : undefined);
  const started = Date.now();
  const signal = AbortSignal.timeout(timeoutMs);
  let sessionId = null, version = PROTOCOL_VERSION, id = 0;

  const call = async (method, params, { notify = false } = {}) => {
    const msg = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params };
    const headers = { 'mcp-protocol-version': version };
    if (sessionId) headers['mcp-session-id'] = sessionId;
    const r = await post(url, addr, JSON.stringify(msg), headers, { signal });
    if (r.status === 401 || r.status === 403) throw new McpError('The server needs a token', { status: r.status, kind: 'auth_required' });
    if (notify) return null;
    if (r.status !== 200) throw new McpError(`HTTP ${r.status} from ${method}`, { status: r.status });
    const sid = r.headers['mcp-session-id'];
    if (typeof sid === 'string' && /^[\x21-\x7e]{1,256}$/.test(sid)) sessionId = sid;
    const reply = parseRpc(r.text, r.headers['content-type']);
    if (!reply || reply.jsonrpc !== '2.0') throw new McpError(`${method}: not a JSON-RPC 2.0 reply`);
    if (reply.error) throw new McpError(`${method}: ${String(reply.error.message ?? 'error').slice(0, 200)}`);
    return reply.result;
  };

  try {
    const init = await call('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'borderless', version: '1' } });
    if (typeof init?.protocolVersion === 'string') version = init.protocolVersion.slice(0, 20);
    await call('notifications/initialized', {}, { notify: true });
    const tools = [];
    let cursor;
    for (let page = 0; page < 5; page++) {
      const res = await call('tools/list', cursor ? { cursor } : {});
      for (const t of Array.isArray(res?.tools) ? res.tools : []) {
        if (!t || typeof t.name !== 'string' || !TOOL_NAME.test(t.name)) continue;
        tools.push({
          name: t.name,
          description: typeof t.description === 'string' ? t.description.replace(/\s+/g, ' ').slice(0, 300) : '',
          readOnly: t.annotations?.readOnlyHint === true,
        });
      }
      cursor = typeof res?.nextCursor === 'string' && res.nextCursor ? res.nextCursor : null;
      if (!cursor || tools.length > 500) break;
    }
    const info = init?.serverInfo ?? {};
    return {
      status: 'ok', ms: Date.now() - started,
      serverInfo: { name: String(info.name ?? '').slice(0, 100), version: String(info.version ?? '').slice(0, 40), protocol: version },
      tools: tools.slice(0, 500),
    };
  } catch (err) {
    if (err instanceof McpError && err.kind === 'auth_required') return { status: 'auth_required', ms: Date.now() - started, serverInfo: null, tools: [] };
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new McpError('The server did not answer in time');
    throw err;
  }
}
