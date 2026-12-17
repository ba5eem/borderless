// Talking to MCP servers from the Borderless server, for connection tests and tool discovery
// (issue #95). No AI is involved and nothing is billed. Research itself runs in the user's
// browser, through Anthropic's MCP connector; this file only checks a server and lists its tools.
//
// A user can type any URL here, so every request is guarded against server-side request forgery:
//   - https only, port 443, a hostname (not an IP literal), no user:password, no key or token in the
//     query string, at most 2048 chars;
//   - DNS is resolved once and every address must be public (no loopback, private, link-local,
//     CGNAT, multicast, reserved, metadata or IPv4-mapped ranges);
//   - the connection is pinned to the checked address, so a second lookup can't swap it;
//   - no redirects, short timeouts, a response size cap, and a JSON-RPC shape check.

import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import { StringDecoder } from 'node:string_decoder';

export class UnsafeUrl extends Error {}
// kind: 'error' (the server answered wrongly), 'auth_required', or 'unreachable' (no answer at all:
// DNS, a refused connection, a timeout). Unreachable may be this network, not the provider (#163).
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

/** Query parameters that carry a key or token. Such a URL would be stored and shown in plain text,
 *  so it is refused: a token goes in the browser's encrypted token field instead. */
export const SECRET_PARAM = /^(x-?)?(api[-_]?)?(key|apikey|token|access[-_]?token|auth|authorization|secret|client[-_]?secret|password|passwd|pwd|pass|sig|signature|session|sessionid|jwt|bearer|credentials?|code)$|[-_](key|token|secret|password)$/i;

/** Checks the shape of an MCP server URL. Returns the parsed URL or throws UnsafeUrl. */
export function checkUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_URL) throw new UnsafeUrl('Enter the server URL');
  let u;
  try { u = new URL(raw.trim()); } catch { throw new UnsafeUrl('That is not a URL'); }
  if (u.protocol !== 'https:') throw new UnsafeUrl('Use an https:// URL');
  if (u.username || u.password) throw new UnsafeUrl('Leave the user name and password out of the URL');
  if ([...u.searchParams.keys()].some((k) => SECRET_PARAM.test(k))) throw new UnsafeUrl('Leave keys and tokens out of the URL; save a token in the server’s settings instead');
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
  // Not resolving may be this network's DNS, not the server: such a check stays unverified (#163).
  const unresolved = () => Object.assign(new UnsafeUrl('That hostname does not resolve'), { kind: 'unreachable' });
  try { addrs = await lookup(host); } catch { throw unresolved(); }
  if (!addrs?.length) throw unresolved();
  // Every address must be public: a mix could be used to reach an internal one.
  if (addrs.some((a) => blockedAddress(a.address))) throw new UnsafeUrl('That hostname points to a private or reserved address');
  return addrs[0];
}

// ---------- one guarded HTTPS POST ----------

/**
 * Posts one JSON-RPC message. For a request (`id` set), resolves with { status, headers, reply }
 * as soon as the reply with that id arrives: a server may keep an event stream open after it, so
 * server-sent events are read as they come, and the stream is released once the reply is in.
 * For a notification (`id` null) only the status matters, so it resolves on the response headers.
 */
function post(url, addr, body, headers, { signal, id = null, request = https.request }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (fn, v) => { if (!settled) { settled = true; fn(v); } };
    const fail = (err) => settle(reject, err instanceof McpError ? err
      : err?.name === 'AbortError' || err?.name === 'TimeoutError' ? new McpError('The server did not answer in time', { kind: 'unreachable' })
        : new McpError(`Could not connect: ${err?.code ?? err?.message ?? err}`, { kind: 'unreachable' }));
    const req = request({
      host: url.hostname, servername: url.hostname, port: 443, path: url.pathname + url.search, method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'user-agent': 'Borderless-MCP-check/1', ...headers, 'content-length': Buffer.byteLength(body) },
      // Pinned: connect only to the address that was checked.
      lookup: (_h, opts, cb) => (opts?.all ? cb(null, [{ address: addr.address, family: addr.family }]) : cb(null, addr.address, addr.family)),
      timeout: CONNECT_MS, signal,
    }, (res) => {
      const status = res.statusCode;
      res.on('error', fail);
      if (status >= 300 && status < 400) { res.resume(); return fail(new McpError(`The server redirected (HTTP ${status}); redirects are not followed`, { status })); }
      const done = (out) => { settle(resolve, { status, headers: res.headers, sse: /text\/event-stream/i.test(res.headers['content-type'] ?? ''), ...out }); res.resume(); req.destroy(); };
      if (id === null || status !== 200) {
        // Nothing to read: a notification's reply, or an HTTP error the caller reports by status.
        return done({ reply: null });
      }
      const sse = /text\/event-stream/i.test(res.headers['content-type'] ?? '');
      const decoder = new StringDecoder('utf8');
      const events = sse ? sseReader() : null;
      let text = '', n = 0;
      res.on('data', (c) => {
        if (settled) return;
        n += c.length;
        if (n > MAX_BYTES) { fail(new McpError('The reply was larger than 1 MB')); req.destroy(); return; }
        const chunk = decoder.write(c);
        if (!events) { text += chunk; return; }
        for (const msg of events.feed(chunk)) {
          const m = pickReply(msg, id);
          if (m) return done({ reply: m });
        }
      });
      res.on('end', () => {
        if (settled) return;
        if (events) {
          for (const msg of events.feed(decoder.end() + '\n\n')) { const m = pickReply(msg, id); if (m) return done({ reply: m }); }
          return fail(new McpError('The reply was not valid MCP'));
        }
        try { done({ reply: parseRpc(text + decoder.end(), res.headers['content-type'], id) }); } catch (err) { fail(err); }
      });
      res.on('aborted', () => fail(new McpError('The server closed the connection')));
    });
    req.on('timeout', () => { fail(new McpError('The server did not answer in time', { kind: 'unreachable' })); req.destroy(); });
    req.on('error', fail);
    req.end(body);
  });
}

/** Splits server-sent events as text arrives; feed() returns the JSON messages completed so far. */
export function sseReader() {
  let buf = '';
  return {
    feed(chunk) {
      buf += chunk;
      const out = [];
      let m;
      while ((m = /\r?\n\r?\n/.exec(buf))) {
        const block = buf.slice(0, m.index);
        buf = buf.slice(m.index + m[0].length);
        const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
        if (!data.trim()) continue;
        try { out.push(JSON.parse(data)); } catch { /* not JSON: skip the event */ }
      }
      return out;
    },
  };
}

/** The reply to request `id` in a message or batch: a result or an error with that id. Any id if `id` is undefined. */
function pickReply(msg, id) {
  for (const m of Array.isArray(msg) ? msg : [msg]) {
    if (m && typeof m === 'object' && ('result' in m || 'error' in m) && (id === undefined || m.id === id)) return m;
  }
  return null;
}

/** Reads a JSON-RPC reply sent as plain JSON or as server-sent events; with `id`, only the reply to that request. */
export function parseRpc(text, contentType = '', id) {
  if (/text\/event-stream/i.test(contentType) || /^\s*(event|data):/m.test(text)) {
    for (const msg of sseReader().feed(text + '\n\n')) { const m = pickReply(msg, id); if (m) return m; }
    throw new McpError('The reply was not valid MCP');
  }
  let msg;
  try { msg = JSON.parse(text); } catch { throw new McpError('The reply was not valid MCP'); }
  const m = pickReply(msg, id);
  if (!m) throw new McpError(id === undefined ? 'The reply was not valid MCP' : 'The reply did not answer the request');
  return m;
}

// ---------- discovery ----------

/**
 * Connects to an MCP server and lists its tools: initialize, notifications/initialized, tools/list
 * (following up to 5 pages). Returns { status: 'ok' | 'auth_required', serverInfo, tools, ms,
 * transport: 'json' | 'sse', pages, challenge }. Each tool has its required argument names.
 * `lookup` replaces DNS and `request` replaces https.request (for tests).
 */
export async function discover(rawUrl, { lookup, request, timeoutMs = TOTAL_MS } = {}) {
  const url = checkUrl(rawUrl);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addr = await publicAddress(host, lookup ? { lookup } : undefined);
  const started = Date.now();
  const signal = AbortSignal.timeout(timeoutMs);
  let sessionId = null, version = PROTOCOL_VERSION, id = 0, transport = null, challenge = null;

  const call = async (method, params, { notify = false } = {}) => {
    const msg = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params };
    const headers = { 'mcp-protocol-version': version };
    if (sessionId) headers['mcp-session-id'] = sessionId;
    const r = await post(url, addr, JSON.stringify(msg), headers, { signal, id: notify ? null : msg.id, ...(request ? { request } : {}) });
    if (r.status === 401 || r.status === 403) {
      // Only the scheme is kept (Bearer, or OAuth metadata), never the challenge's text.
      const wa = String(r.headers['www-authenticate'] ?? '');
      challenge = /resource_metadata/i.test(wa) ? 'oauth' : /^\s*bearer/i.test(wa) ? 'bearer' : null;
      throw new McpError('The server needs a token', { status: r.status, kind: 'auth_required' });
    }
    if (notify) {
      if (r.status < 200 || r.status > 299) throw new McpError(`HTTP ${r.status} from ${method}`, { status: r.status });
      return null;
    }
    if (r.status !== 200) throw new McpError(`HTTP ${r.status} from ${method}`, { status: r.status });
    transport ??= r.sse ? 'sse' : 'json';
    const sid = r.headers['mcp-session-id'];
    if (typeof sid === 'string' && /^[\x21-\x7e]{1,256}$/.test(sid)) sessionId = sid;
    const reply = r.reply;
    if (!reply || reply.jsonrpc !== '2.0') throw new McpError(`${method}: not a JSON-RPC 2.0 reply`);
    if (reply.id !== msg.id) throw new McpError(`${method}: the reply did not answer the request`);
    if (reply.error) throw new McpError(`${method}: ${String(reply.error.message ?? 'error').slice(0, 200)}`);
    if (!reply.result || typeof reply.result !== 'object' || Array.isArray(reply.result)) throw new McpError(`${method}: the reply has no result`);
    return reply.result;
  };

  try {
    const init = await call('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'borderless', version: '1' } });
    if (typeof init.protocolVersion !== 'string' || !init.protocolVersion) throw new McpError('initialize: the reply has no protocol version');
    version = init.protocolVersion.slice(0, 20);
    await call('notifications/initialized', {}, { notify: true });
    const tools = [];
    let cursor, pages = 0;
    for (let page = 0; page < 5; page++) {
      pages++;
      const res = await call('tools/list', cursor ? { cursor } : {});
      // A missing list is a broken reply, not an empty server: keep the tools known from before.
      if (!Array.isArray(res.tools)) throw new McpError('tools/list: the reply has no tools list');
      for (const t of res.tools) {
        if (!t || typeof t.name !== 'string' || !TOOL_NAME.test(t.name)) continue;
        tools.push({
          name: t.name,
          description: typeof t.description === 'string' ? t.description.replace(/\s+/g, ' ').slice(0, 300) : '',
          readOnly: t.annotations?.readOnlyHint === true,
          required: Array.isArray(t.inputSchema?.required) ? t.inputSchema.required.filter((a) => typeof a === 'string' && TOOL_NAME.test(a)).slice(0, 10) : [],
        });
      }
      cursor = typeof res?.nextCursor === 'string' && res.nextCursor ? res.nextCursor : null;
      if (!cursor || tools.length > 500) break;
    }
    const info = init?.serverInfo ?? {};
    return {
      status: 'ok', ms: Date.now() - started, transport, pages, challenge: null,
      serverInfo: { name: String(info.name ?? '').slice(0, 100), version: String(info.version ?? '').slice(0, 40), protocol: version },
      tools: tools.slice(0, 500),
    };
  } catch (err) {
    if (err instanceof McpError && err.kind === 'auth_required') return { status: 'auth_required', ms: Date.now() - started, serverInfo: null, tools: [], transport, pages: 0, challenge };
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new McpError('The server did not answer in time', { kind: 'unreachable' });
    throw err;
  }
}
