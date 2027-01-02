// Borderless web server: the public read-only API (milestone 4), the Pulse app in web/, and
// the owner's sign-in and admin (milestone 6). It listens on localhost; Caddy serves it over HTTPS.
//
//   PORT (default 3000), HOST (default 127.0.0.1), DATABASE_URL, WEB_DIR (default ../dist/web, made by npm run build:web)
//   ADMIN_EMAIL, RESEND_API_KEY, MAIL_FROM   the owner's sign-in (codes are emailed through Resend)
//   TRUST_PROXY=1                            the proxy is on another machine or container (deploy/docker). 2 when a
//                                            CDN stands before that proxy, 3 with one more, and so on (clientIp)
//   NODE_ENV=production                      web/ is read once, at the start; without it a changed file is seen at once
//   DRAIN_MS (default 0)                     told to stop: how long /ready says no, before it stops taking requests
//   COOKIE_SECURE=0                          only for trying it over plain http on another host
//   GITHUB_TOKEN, GITHUB_REPO, SITE_URL      bad listings reported from the app become GitHub issues (reports.ts)

import { createResearch, Forbidden } from './research.ts';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { connect, FOR_VISITORS } from './db.ts';
import { dataWatch, pulseCache, openCache, meaningCache, demandCache, labelsCache, listPostings, newPostings, postingDetail, postingFormRef, postingsByIds, postingBriefs, untrackedRoles, latestNews, careersPages, careersPageText } from './api.ts';
import { formAnswers, type FormAnswers } from './ats/forms.ts';
import { answerCache, companyAnswers } from './answers.ts';
import { HISTORY_WINDOWS } from './intel.ts';
import { createAuth, sessionCookie, cookieName, readCookie, rateLimiter, isToken, knownSessions } from './auth.ts';
import { createAdmin, BadInput, NotFound, Conflict } from './admin.ts';
import { ScanBusy } from './scan.ts';
import { CONNECT } from '../../web/llm/providers.ts';
import { isPrivateIp } from './http.ts';
import { TooBusy } from './turns.ts';
import { createMcp, MCP_BODY_LIMIT } from './mcp-server.ts';
import { createReports, Unanswered, Unavailable } from './reports.ts';
import { itemAt } from './sure.ts';
import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import type { Day } from '../../web/types.ts';
import type { Auth, Session } from './auth.ts';
import type { RpcMessage } from './mcp-server.ts';
import type { Reports } from './reports.ts';
import type { ScanStats } from './scan.ts';
import type { JsonBody, Pool, Queryable } from './types.ts';

const WEB_DIR = process.env.WEB_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist', 'web');

// The browser may talk only to this server and to the AI services a visitor can choose (CONNECT; PROJECT.md §15.4). No third-party
// scripts, styles, fonts or frames.
export const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  `connect-src 'self' ${CONNECT.join(' ')}`,
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');
const SECURITY_HEADERS = {
  'content-security-policy': CSP,
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY', // as frame-ancestors above, for browsers that do not know it
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(self), geolocation=(), payment=()',
};
/** Below this many bytes a response goes out as it is: gzip would save less than it costs. */
const GZIP_MIN = 1400;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
};
const COMPANY_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const BODY_LIMIT = 16 * 1024, LABELS_BODY_LIMIT = 1024 * 1024, ISSUE_BODY_LIMIT = 6 * 1024 * 1024; // an issue may hold pictures (#287)
const HANG_UP_MS = 2000;
/** How long a body may take to arrive (#341): a form is there at once, pictures over a slow phone line are not. */
const bodyMs = (limit: number) => (limit > 64 * 1024 ? 90_000 : 15_000);
/** With this many requests waiting for a database connection, more are refused at once (#341). */
const MAX_WAITING = 100;
/** Sign-in requests at work in the database at once. Each holds one of its ten connections (#342). */
const MAX_SIGNING_IN = 3;
/**
 * Visitors whose own address is not known share one limit, this many times one visitor's (#582). With TRUST_PROXY wrong, or a
 * proxy that passes no address on, that is everybody: enough for them, and still an end to what one script can ask.
 */
const UNKNOWN_VISITORS = 20;

class HttpError extends Error {
  declare status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Reads a JSON request body, refusing anything larger than `limit` bytes or slower than `ms`. Always settles, also when the visitor goes away (#311). */
export function readJson(req: IncomingMessage, limit: number, ms = bodyMs(limit)): Promise<JsonBody> {
  let late: ReturnType<typeof setTimeout>;
  return new Promise<JsonBody>((resolve, reject) => {
    late = setTimeout(() => reject(new HttpError(408, 'the request took too long')), ms);
    const cutOff = () => reject(new HttpError(400, 'the request was cut off'));
    req.on('error', cutOff);
    req.on('close', cutOff); // after a full body this comes too late to change anything
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return reject(new HttpError(415, 'send JSON'));
    if (Number(req.headers['content-length'] ?? 0) > limit) return reject(new HttpError(413, 'too large'));
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      if (tooLarge) return;
      size += c.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        reject(new HttpError(413, 'too large'));
      } else {
        chunks.push(c);
      }
    });
    req.on('end', () => {
      if (tooLarge) return;
      const text = Buffer.concat(chunks).toString('utf8');
      let body;
      try { body = text ? JSON.parse(text) : {}; } catch { return reject(new HttpError(400, 'body is not JSON')); }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return reject(new HttpError(400, 'body must be a JSON object'));
      resolve(body);
    });
  }).finally(() => clearTimeout(late));
}

/**
 * Writes must come from this site's own pages. The session cookie is SameSite=Strict already;
 * this also refuses requests whose Origin is another site, wrong protocol, or missing.
 */
function sameOrigin(req: IncomingMessage, secure = true) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    const forwardedHttps = String(req.headers['x-forwarded-proto'] ?? '').toLowerCase() === 'https';
    if ((forwardedHttps || (secure && !isLocal)) && u.protocol !== 'https:') return false;
    return u.host === req.headers.host;
  } catch { return false; }
}

const LOOPBACK = /^(::1$|127\.|::ffff:127\.)/;
/** Asked on this machine itself and by no proxy: a health check, or someone working on the site. A proxy that hides that it is one cannot be told apart. */
const fromHere = (req: IncomingMessage) => LOOPBACK.test(req.socket.remoteAddress ?? '') && req.headers['x-forwarded-for'] === undefined;

/**
 * The visitor's address, which the limits count by. The proxy adds it at the end of
 * X-Forwarded-For. That header is believed only from this machine (Caddy) or, with TRUST_PROXY,
 * from a private address: with Docker Compose the proxy is another container, and without this every
 * visitor would share its address and one limit. Each proxy adds the address it was called from, so behind a CDN
 * the last one is the CDN's: TRUST_PROXY=2 then takes the one before it (#349). Only when nobody can reach
 * the proxy past the CDN, or visitors could write that address themselves.
 */
export function clientIp(req: IncomingMessage, proxies: boolean | number = Number(process.env.TRUST_PROXY) || 0) {
  const peer = req.socket.remoteAddress ?? '';
  if (!LOOPBACK.test(peer) && !(proxies && isPrivateIp(peer))) return peer;
  const list = String(req.headers['x-forwarded-for'] ?? '').split(',').map((a) => a.trim());
  const ip = list.at(-Math.max(1, Number(proxies))) ?? list.at(-1) ?? '';
  return net.isIP(ip) ? ip : peer; // what is not an address is not believed (#342)
}

/** What a limit counts for an address. One line of IPv6 has 2^64 addresses, so its first half counts as one visitor (#342). */
export function limitKey(ip: string) {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (v4 || net.isIP(ip) !== 6) return v4 ?? ip;
  const [head = [], tail] = itemAt(ip.split('%'), 0).split('::').map((x) => x.split(':').filter(Boolean));
  const groups = tail ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
}

/** A short name for the browser, so the owner can tell their sessions apart. Nothing else is kept. */
function agentName(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${b} on ${os}` : b;
}

/** Compresses off the main thread. null when it cannot: the answer then goes out as it is. */
const zip = (body: string | Buffer) => new Promise<Buffer | null>((ok) => zlib.gzip(body, (err, z) => ok(err ? null : z)));

/** `gz`: its gzip form, made the first time it is asked for. */
interface StaticFile { body: Buffer; type: string; mtime: number; gz?: () => Promise<Buffer | null>; etag: string; immutable: boolean; ownerOnly: boolean; lost: boolean }

/**
 * Serves files from the built web/, kept in memory with their gzip form. Paths outside web/ are refused.
 * `once`: everything is read at the start and the disk is not asked again (#346). That is also what keeps the old
 * version whole while an update builds the new one in its place. Without it, a file is read again when it changed.
 */
function staticFiles(dir: string, once: boolean) {
  const cache = new Map<string, StaticFile>();
  // js/owner/ is web/owner/ as the app loads it (scripts/build-web.ts).
  const ownerDirs = [path.join(dir, 'owner') + path.sep, path.join(dir, 'js', 'owner') + path.sep];
  const names = [path.join(dir, 'js') + path.sep, path.join(dir, 'fonts') + path.sep];
  const load = (full: string, mtime: number): StaticFile | null => {
    let body: Buffer;
    try { body = fs.readFileSync(full); } catch { return null; }
    const type = TYPES[path.extname(full)] ?? 'application/octet-stream';
    let gz: Promise<Buffer | null> | undefined;
    const f: StaticFile = {
      body, type, mtime,
      gz: /text|json|svg|xml/.test(type) ? () => (gz ??= zip(body)) : undefined,
      etag: '"' + crypto.createHash('sha1').update(body).digest('base64url').slice(0, 16) + '"',
      immutable: names.some((d) => full.startsWith(d)), // a name in js/ holds a hash of what is in the file
      ownerOnly: ownerDirs.some((d) => full.startsWith(d)),
      lost: full === path.join(dir, '404.html'),
    };
    cache.set(full, f);
    return f;
  };
  const get = (full: string): StaticFile | null => {
    const hit = cache.get(full) ?? null;
    if (once) return hit;
    let stat;
    try { stat = fs.statSync(full); } catch { return null; }
    if (!stat.isFile()) return null;
    return hit?.mtime === stat.mtimeMs ? hit : load(full, stat.mtimeMs);
  };
  if (once) for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) if (e.isFile()) load(path.join(e.parentPath, e.name), 0);
  return (urlPath: string): StaticFile | null => {
    let rel;
    try { rel = urlPath === '/' ? 'index.html' : decodeURIComponent(urlPath).replace(/^\/+/, ''); } catch { return null; }
    const inside = (r: string) => { const full = path.resolve(dir, r); return full.startsWith(dir + path.sep) ? get(full) : null; };
    // Clean page URLs: /about and /about/ serve about.html.
    return inside(rel) ?? (path.extname(rel) ? null : inside(rel.replace(/\/+$/, '') + '.html'));
  };
}

/**
 * One id for the app's code as deployed: a hash of every page, script and stylesheet in web/.
 * A tab left open across a deploy asks for it (/api/build) and reloads onto the new code, so a
 * filter fixed on the server is not left running in yesterday's copy (web/build.ts).
 */
export function webBuild(dir: string) {
  const hash = crypto.createHash('sha1');
  const walk = (d: string) => {
    let names;
    try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(js|css|html)$/.test(e.name)) {
        try { hash.update(path.relative(dir, full)).update('\0').update(fs.readFileSync(full)).update('\0'); } catch { /* gone */ }
      }
    }
  };
  walk(dir);
  return hash.digest('base64url').slice(0, 12);
}

export interface ServerOptions {
  webDir?: string;
  /** Refuse to start when the web app is not built. */
  requireWeb?: boolean;
  /** Read web/ once, at the start (NODE_ENV=production). */
  readOnce?: boolean;
  auth?: Auth;
  admin?: ReturnType<typeof createAdmin>;
  research?: ReturnType<typeof createResearch>;
  reports?: Reports;
  reportLimit?: ReturnType<typeof rateLimiter>;
  secureCookie?: boolean;
  authLimit?: ReturnType<typeof rateLimiter>;
  mcpLimit?: ReturnType<typeof rateLimiter>;
  /** Reading companies, roles and pictures, and the answers that cost the most, per visitor (#340). */
  readLimit?: ReturnType<typeof rateLimiter>;
  heavyLimit?: ReturnType<typeof rateLimiter>;
  /** Cookies looked up in the database, per visitor (#532). A session that is known is not counted. */
  sessionLimit?: ReturnType<typeof rateLimiter>;
  /** Reads an employer's application form (ats/forms.ts); a test gives its own. */
  forms?: FormAnswers;
  /** How long a change may go unseen (WATCH_MS in api.ts); 0 asks the database every time. */
  watchMs?: number;
  /** What must have worked once before /ready says yes: reading the data every page starts from. */
  warm?: (db: Pool) => Promise<unknown>;
  /** The server was told to stop and sends visitors elsewhere. */
  draining?: () => boolean;
}
interface SendOptions { type?: string; cache?: string; etag?: string; gz?: () => Promise<Buffer | null>; setCookie?: string; /** The answer depends on who is signed in: a cache must not give one person's to another. */ perCookie?: boolean }
/** What a review action answers; `done` is its work still going on, which is not sent. */
interface ReviewAnswer { id?: string; key?: string; done?: unknown }
type Send = (code: number, body: unknown, opts?: SendOptions) => Promise<unknown>;

export function createServer(db: Pool, { webDir = WEB_DIR, requireWeb = false, readOnce = process.env.NODE_ENV === 'production', auth = createAuth(db), admin = createAdmin(db), research = createResearch(db, { admin }), reports = createReports(db), reportLimit = rateLimiter({ limit: 40, windowMs: 60 * 60_000 }), secureCookie = process.env.COOKIE_SECURE !== '0', authLimit = rateLimiter({ limit: 10, windowMs: 15 * 60_000 }), mcpLimit = rateLimiter({ limit: 60, windowMs: 60_000 }), readLimit = rateLimiter({ limit: 600, windowMs: 60_000 }), heavyLimit = rateLimiter({ limit: 120, windowMs: 60_000 }), sessionLimit = rateLimiter({ limit: 60, windowMs: 60_000 }), forms = formAnswers(), watchMs, warm, draining = () => false }: ServerOptions = {}) {
  const watch = dataWatch(watchMs);
  const pulse = pulseCache(watch);
  const openList = openCache(watch), meanings = meaningCache(watch), demand = demandCache(openList, watch);
  const labels = labelsCache(watch);
  const company = companyAnswers(watch);
  const lists = answerCache({ watch });
  const mcp = createMcp(db, { pulse, openList, detail: company.detail });
  const cookie = cookieName(secureCookie);
  // Without a build the site would start and answer 404 to everything: say what is missing instead.
  if (requireWeb && !fs.existsSync(path.join(webDir, 'index.html'))) throw new Error(`The web app is not built (${webDir}). Run: npm run build:web`);
  const files = staticFiles(path.resolve(webDir), readOnce && fs.existsSync(webDir));
  const build = webBuild(path.resolve(webDir));
  // One compression for everyone who asks while it goes on (#344).
  const gzCache = new Map<string, { key: string; gz: Promise<Buffer | null> }>();
  const gzFor = (name: string, key: string, body: string | Buffer) => () => {
    let hit = gzCache.get(name);
    if (hit?.key !== key) gzCache.set(name, hit = { key, gz: zip(body) });
    return hit.gz;
  };
  let signingIn = 0, warnedUnknown = false;
  const sessions = knownSessions();

  // Once is enough: a database that is away for a moment later must not take every page down with it.
  let warmed = false, warming: Promise<unknown> | null = null;
  const ready = async () => {
    if (!warmed) await (warming ??= (warm ?? pulse)(db).then(() => { warmed = true; }).finally(() => { warming = null; })).catch((err) => console.error('Not ready:', (err as Error).message));
    return warmed && !draining();
  };

  const server = http.createServer(async (req, res) => {
    // The proxy then opens its next connection to another instance.
    if (draining()) res.setHeader('connection', 'close');
    let url;
    try { url = new URL(req.url ?? '', 'http://localhost'); } catch { res.writeHead(400, SECURITY_HEADERS); res.end(); return; }
    const gzipOk = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const send: Send = async (code, body, { type = 'application/json; charset=utf-8', cache = 'no-store', etag, gz, setCookie, perCookie } = {}) => {
      if (etag && req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...SECURITY_HEADERS, etag, 'cache-control': cache });
        res.end();
        return;
      }
      const raw = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
      // Answers made per request (a company's roles can be megabytes of JSON) are compressed
      // here; the files and the big shared ones keep their gzip form.
      const pays = gz || (gzipOk && /json|text/.test(type) && Buffer.byteLength(raw) > GZIP_MIN);
      const zipped = pays && gzipOk ? await (gz ? gz() : zip(raw)) : null;
      const out = zipped ?? raw;
      const headers: OutgoingHttpHeaders = { ...SECURITY_HEADERS, 'content-type': type, 'cache-control': cache, 'content-length': Buffer.byteLength(out) };
      const vary = [pays && 'accept-encoding', perCookie && 'cookie'].filter(Boolean).join(', ');
      if (vary) headers.vary = vary;
      if (zipped) headers['content-encoding'] = 'gzip';
      if (etag) headers.etag = etag;
      if (setCookie) headers['set-cookie'] = setCookie;
      // A body refused as too large or too slow may still be on its way: give the visitor a moment to read
      // the answer, then hang up instead of receiving the rest.
      if (code === 413 || code === 408) {
        res.once('finish', () => {
          if (req.complete) return;
          const t = setTimeout(() => req.destroy(), HANG_UP_MS);
          t.unref();
          req.once('close', () => clearTimeout(t));
        });
      }
      res.writeHead(code, headers);
      res.end(req.method === 'HEAD' ? undefined : out);
    };
    // A person who followed a dead link gets the 404 page; a missing script, picture or tool's
    // request gets one line of text. Owner-only files answer the same way as files that are not there.
    const notFound = () => {
      const page = /\btext\/html\b/.test(req.headers.accept ?? '') ? files('/404.html') : null;
      return page ? send(404, page.body, { type: page.type, gz: page.gz }) : send(404, 'Not found\n', { type: 'text/plain; charset=utf-8' });
    };
    const p = url.pathname;
    const token = readCookie(req.headers.cookie, cookie);
    // Someone signed in may have just changed the data, through the other instance too: their answers are not kept ones.
    const seen = { fresh: false };
    // So the browser may not keep theirs either, or a correction would seem not to have worked (#485).
    const kept = token ? 'private, no-cache' : 'public, max-age=300';
    let m: RegExpExecArray | null;
    /**
     * Before an answer that is read from the database for this one request: not too many for one visitor (#340), and
     * not when it would only join a long queue (#341). Requests without a visitor's own address (the proxy passes none on, or a
     * private one) are counted together, with a much higher limit (#582). This machine's own are not counted.
     */
    const mayRead = (limit: typeof readLimit) => {
      const ip = clientIp(req);
      if (!fromHere(req)) {
        const known = !isPrivateIp(ip);
        if (!(known ? limit(limitKey(ip)) : limit('unknown', undefined, UNKNOWN_VISITORS))) {
          if (!known && !warnedUnknown) { warnedUnknown = true; console.warn(`Many requests without a visitor's own address (the last: ${ip}), so they share one limit. Check that the proxy passes X-Forwarded-For on, and TRUST_PROXY (deploy/README.md).`); }
          throw new HttpError(429, 'Too many requests. Wait a minute.');
        }
      }
      notBusy();
    };
    const notBusy = () => { if (db.waitingCount >= MAX_WAITING) throw new HttpError(503, 'Too busy right now. Try again in a moment.'); };
    /** Who is signed in, always asked of the database, so a sign-out counts at once. Anyone can make up a cookie, so that is limited first (#532). */
    const who = async (): Promise<Session | null> => {
      if (isToken(token)) { if (sessions.has(token)) notBusy(); else mayRead(sessionLimit); }
      const session = await auth.session(token);
      if (isToken(token)) { if (session) sessions.keep(token); else sessions.drop(token); }
      return session;
    };
    /** Whether to answer with the newest data: for a real session, not for any cookie of that name (#531). One that cannot be looked up now is answered as a visitor. */
    const signedIn = async () => isToken(token) && (sessions.has(token) || !!(await who().catch(() => null)));
    const route = async () => {
      if (p.startsWith('/api/auth/') || p.startsWith('/api/admin/') || (p.startsWith('/api/research/') && p !== '/api/research/public') || p === '/api/reports' || p === '/api/issues') {
        await ownerRoutes(req, p, send, token, who);
        if (req.method === 'POST' && p.startsWith('/api/admin/')) watch.stale(); // everyone here sees the owner's change at once
        return;
      }
      if (p === '/mcp') {
        // MCP for AI apps (#298). They send no Origin; a web page of another site is refused.
        const rpcError = (code: number, message: string) => ({ jsonrpc: '2.0', id: null, error: { code, message } });
        if (req.method !== 'POST') { res.setHeader('allow', 'POST'); return send(405, rpcError(-32000, 'This is an MCP server: send JSON-RPC with POST. See /features#mcp.')); }
        if (req.headers.origin && !sameOrigin(req, secureCookie)) return send(403, rpcError(-32000, 'cross-site request refused'));
        if (!mcpLimit(limitKey(clientIp(req)))) { res.setHeader('retry-after', '60'); return send(429, rpcError(-32000, 'Too many requests. Wait a minute.')); }
        if (db.waitingCount >= MAX_WAITING) { res.setHeader('retry-after', '5'); return send(503, rpcError(-32000, 'Too busy right now. Try again in a moment.')); }
        let msg: RpcMessage;
        try { msg = await readJson(req, MCP_BODY_LIMIT); } catch (e) { if (e instanceof HttpError) return send(e.status, rpcError(-32700, e.message)); throw e; }
        const { status, body } = await mcp(msg, req.headers);
        return send(status, body ?? '');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'method not allowed' });
      if (p === '/ready') { const ok = await ready(); return send(ok ? 200 : 503, { ready: ok }); } // for the proxy (#325); /health is about the scans, the backup and the weekly re-check
      if (p === '/health') {
        mayRead(heavyLimit);
        const h = await health(db);
        // 503 lets an uptime monitor alert on a missed or failed scan. The app reads where
        // pre-filled reports go from here (GITHUB_REPO, validated in reports.ts).
        return send(h.status === 'failing' ? 503 : 200, { ...h, reports: { repo: reports.repo } });
      }
      if (p === '/api/build') return send(200, { build });
      // For someone signed in the database is asked every time, so those are counted here too (#340).
      if (/^\/api\/(?:pulse|open|meaning|labels)$/.test(p) && (seen.fresh = await signedIn())) mayRead(readLimit);
      if (p === '/api/pulse') {
        const { key, body } = await pulse(db, seen);
        // Browsers revalidate with the ETag: the data's key and the app's build, since a release
        // may change the shape of the same data (#248).
        return send(200, body, { etag: `"pulse-${build}-${key}"`, cache: 'public, no-cache', gz: gzFor('pulse', key, body) });
      }
      if (p === '/api/open') {
        const { key, body } = await openList(db, seen);
        return send(200, body, { etag: `"open-${build}-${key}"`, cache: 'public, no-cache', gz: gzFor('open', key, body) });
      }
      if (p === '/api/meaning') {
        // The same file for everyone (#588). The search itself runs in the browser, so what is searched for never comes here.
        const { key, body } = await meanings(db, seen);
        return send(200, body, { type: 'application/octet-stream', etag: `"meaning-${build}-${key}"`, cache: 'public, no-cache', gz: gzFor('meaning', key, body) });
      }
      if (p === '/api/demand') {
        // The same answer for everyone, for all kinds of roles: what a résumé or a posting says is never asked for.
        const { key, body } = await demand(db);
        return send(200, body, { etag: `"demand-${build}-${key}"`, cache: 'public, max-age=300', gz: gzFor('demand', key, body) });
      }
      if (p === '/api/labels') {
        const { key, body } = await labels(db, seen);
        return send(200, body, { etag: `"labels-${build}-${key}"`, cache: 'public, no-cache', gz: gzFor('labels', key, body) });
      }
      if (/^\/api\/companies\/[^/]+\/history$/.test(p)) mayRead(heavyLimit);
      else if (/^\/api\/postings\/\d+\/form$/.test(p)) mayRead(heavyLimit);
      else if (/^\/api\/(?:companies|postings|careers-pages|news|issue-pictures|research)(?:\/|$)/.test(p)) mayRead(readLimit);
      if (/^\/api\/(?:companies\/|postings\/untracked$)/.test(p)) seen.fresh = await signedIn();
      if (p === '/api/news') return send(200, await latestNews(db), { cache: 'public, max-age=300' });
      if (p === '/api/postings/untracked') { const d = await lists(db, 'untracked', () => untrackedRoles(db), seen); return d ? send(200, d.body, { gz: async () => d.gz, cache: 'public, max-age=300' }) : send(404, { error: 'not found' }); }
      if (p === '/api/careers-pages') return send(200, await careersPages(db), { cache: 'public, max-age=300' });
      if ((m = /^\/api\/careers-pages\/([^/]+)$/.exec(p))) {
        if (!COMPANY_ID.test(itemAt(m, 1))) return send(404, { error: 'not found' });
        const d = await careersPageText(db, itemAt(m, 1));
        return d ? send(200, d, { cache: 'public, max-age=300' }) : send(404, { error: 'not found' });
      }
      if ((m = /^\/api\/companies\/([^/]+)\/history$/.exec(p))) {
        // Coverage, monthly activity and the roles behind them (#160, #161).
        const days = Number(url.searchParams.get('days') ?? 180);
        if (!COMPANY_ID.test(itemAt(m, 1)) || !HISTORY_WINDOWS.includes(days)) return send(404, { error: 'not found' });
        const d = await company.history(db, itemAt(m, 1), days, seen);
        return d ? send(200, d.body, { gz: async () => d.gz, cache: kept, perCookie: true }) : send(404, { error: 'not found' });
      }
      if ((m = /^\/api\/companies\/([^/]+)$/.exec(p))) {
        if (!COMPANY_ID.test(itemAt(m, 1))) return send(404, { error: 'not found' });
        const d = await company.detail(db, itemAt(m, 1), seen);
        return d ? send(200, d.body, { gz: async () => d.gz, cache: kept, perCookie: true }) : send(404, { error: 'not found' });
      }
      if (p === '/api/postings/new') {
        const q = Object.fromEntries(url.searchParams);
        for (const k of ['since', 'after', 'upto']) if (q[k] !== undefined && !/^\d{1,18}$/.test(q[k])) return send(400, { error: `${k} is an id` });
        if (q.limit !== undefined && !/^\d{1,3}$/.test(q.limit)) return send(400, { error: 'limit is 0 to 200' });
        return send(200, await newPostings(db, { since: q.since, after: q.after, upto: q.upto, limit: q.limit }, watch), { cache: 'no-store' });
      }
      if (p === '/api/postings' || p === '/api/postings/brief') {
        const q = Object.fromEntries(url.searchParams);
        if (q.ids !== undefined || p === '/api/postings/brief') {
          const ids = (q.ids ?? '').split(',').filter(Boolean);
          if (!ids.length || ids.length > 100 || !ids.every((x) => /^\d{1,18}$/.test(x))) return send(400, { error: 'ids is 1 to 100 posting ids, comma separated' });
          return send(200, await (p === '/api/postings' ? postingsByIds : postingBriefs)(db, ids), { cache: 'public, max-age=300' });
        }
        const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
        if (q.since && !isIsoDate(q.since)) return send(400, { error: 'since must be YYYY-MM-DD' });
        if (q.company && !COMPANY_ID.test(q.company)) return send(400, { error: 'company is a company id' });
        if (q.before && !/^\d{1,18}$/.test(q.before)) return send(400, { error: 'before is a posting id' });
        if (q.limit && !/^\d{1,4}$/.test(q.limit)) return send(400, { error: 'limit is a whole number, 1 to 1000' });
        if (q.state && !['open', 'closed', 'all'].includes(q.state)) return send(400, { error: 'state is open, closed or all' });
        return send(200, await listPostings(db, q), { cache: 'public, max-age=300' });
      }
      if ((m = /^\/api\/postings\/(\d{1,18})\/form$/.exec(p))) {
        // What the employer's application form asks (#415). Read from its hiring system when first asked for, then kept.
        const ref = await postingFormRef(db, itemAt(m, 1));
        return ref ? send(200, await forms(ref), { cache: 'public, max-age=300' }) : send(404, { error: 'not found' });
      }
      if ((m = /^\/api\/postings\/(\d{1,18})$/.exec(p))) {
        const d = await postingDetail(db, itemAt(m, 1));
        return d ? send(200, d, { cache: 'public, max-age=300' }) : send(404, { error: 'not found' });
      }
      if (p === '/api/research/public') {
        if (!research) return send(404, { error: 'not found' });
        try { return send(200, await research.publicList()); } catch (err) { if (err instanceof Forbidden) return send(403, { error: err.message }); throw err; }
      }
      if ((m = /^\/api\/issue-pictures\/([0-9a-f]{32})$/.exec(p))) {
        const pic = await reports.picture(itemAt(m, 1));
        return pic ? send(200, pic.data, { type: pic.type, cache: 'public, max-age=31536000, immutable' }) : send(404, { error: 'not found' });
      }
      if (p.startsWith('/api/')) return send(404, { error: 'not found' });
      const f = files(p);
      // web/owner/ and its built form hold owner-only tools (#94). Decided on the resolved file, so no spelling of
      // the URL gets around it. Without an owner session those files do not exist.
      if (f?.ownerOnly) {
        // A cookie that may not be looked up now gets that answer too, unless it was a session a moment ago.
        const session = await who().catch((err) => { if (err instanceof HttpError && !(isToken(token) && sessions.has(token))) return null; throw err; });
        if (session?.role !== 'owner') return notFound();
        return send(200, f.body, { type: f.type, gz: f.gz, cache: 'private, no-store' });
      }
      if (f && !f.lost) return send(200, f.body, { type: f.type, etag: f.etag, gz: f.gz, cache: f.immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
      return notFound();
    };
    // Whatever fails, sending the answer included, ends here: an error that got out of this
    // function would stop the whole server (#311).
    try {
      await route();
    } catch (err) {
      // No free database connection in time, or a statement over its limit (#341): busy, not broken.
      const busy = (err as { code?: string }).code === '57014' || /^timeout exceeded when trying to connect|due to connection timeout$/.test((err as Error).message);
      const status = busy ? 503 : err instanceof HttpError ? err.status : err instanceof BadInput ? 400 : err instanceof NotFound ? 404
        : err instanceof Conflict || err instanceof ScanBusy ? 409 : err instanceof Unanswered ? 504 : err instanceof Unavailable || err instanceof TooBusy ? 503 : 500;
      if (status === 500 || busy) console.error(busy ? `Too busy for ${p}: ${(err as Error).message}` : err);
      if (res.headersSent) { res.destroy(); return; }
      if (status === 429) res.setHeader('retry-after', '60');
      if (busy || (status === 503 && (err instanceof HttpError || err instanceof TooBusy))) res.setHeader('retry-after', '5');
      try {
        await send(status, { error: busy ? 'Too busy right now. Try again in a moment.' : err instanceof ScanBusy ? 'A scan is already running' : status === 500 ? 'internal error' : (err as Error).message });
      } catch (again) {
        console.error(again);
        res.destroy();
      }
    }
  });

  // Slow visitors (#341): 10 seconds for the headers, 2 minutes for a whole request (an issue with pictures
  // over a phone line). A body has its own, shorter limit (readJson).
  server.headersTimeout = 10_000;
  server.requestTimeout = 120_000;
  server.keepAliveTimeout = 5000; // more than the 4 seconds the proxies use (deploy/)
  return server;

  /** Sign-in work, a few at a time: each holds a database connection, and codes may be tried from many addresses at once (#342). */
  async function signIn<T>(req: IncomingMessage, work: () => Promise<T>): Promise<T> {
    if (!authLimit(limitKey(clientIp(req)))) throw new HttpError(429, 'Too many tries. Wait a few minutes.');
    if (signingIn >= MAX_SIGNING_IN) throw new HttpError(503, 'Too busy right now. Try again in a moment.');
    signingIn++;
    try { return await work(); } finally { signingIn--; }
  }

  // ---------- MCP research (issue #95): signed in + feature flag, checked in research.ts ----------
  async function researchRoutes(req: IncomingMessage, p: string, body: JsonBody, session: Session, send: Send) {
    const write = req.method === 'POST';
    let m: RegExpExecArray | null;
    try {
      if (p === '/api/research/providers' && !write) return send(200, await research.list(session));
      if (p === '/api/research/providers' && write) return send(201, await research.addCustom(session, body));
      if ((m = /^\/api\/research\/providers\/([a-z0-9-]{1,40})\/(update|test|remove)$/.exec(p)) && write) {
        const id = itemAt(m, 1), action = m[2];
        if (action === 'update') return send(200, await research.update(session, id, body));
        if (action === 'test') return send(200, await research.test(session, id));
        return send(200, await research.remove(session, id));
      }
      if (p === '/api/research/runs' && write) return send(200, await research.startRun(session, body.providers));
      if (p === '/api/research/runs' && !write) return send(200, await research.history(session));
      if (p === '/api/research/runs/evaluate' && write) return send(200, await research.evaluateRuns(session, body.runs));
      if ((m = /^\/api\/research\/runs\/(\d{1,18})\/(start|release|finish)$/.exec(p)) && write) {
        if (m[2] === 'start') return send(200, await research.dispatchRun(session, itemAt(m, 1)));
        if (m[2] === 'release') return send(200, await research.releaseRun(session, itemAt(m, 1), body.reason));
        return send(200, await research.finishRun(session, itemAt(m, 1), body));
      }
      if (p === '/api/research/companies' && write) return send(200, await research.addCompanies(session, body.companies));
    } catch (err) {
      if (err instanceof Forbidden) throw new HttpError(403, err.message);
      throw err;
    }
    throw new HttpError(404, 'not found');
  }

  // ---------- owner sign-in and admin (milestone 6) ----------
  async function ownerRoutes(req: IncomingMessage, p: string, send: Send, token: string | null, who: () => Promise<Session | null>) {
    const write = req.method === 'POST';
    if (!write && req.method !== 'GET') throw new HttpError(405, 'method not allowed');
    if (write && !sameOrigin(req, secureCookie)) throw new HttpError(403, 'cross-site request refused');
    // Signing in needs no session, and an old cookie must not stand in its way.
    const session = p === '/api/auth/request' || p === '/api/auth/verify' ? null : await who();
    // Only someone signed in may send more than a form's worth, and only the owner may send labels.
    const body = write ? await readJson(req, p === '/api/admin/labels' && session?.role === 'owner' ? LABELS_BODY_LIMIT : p === '/api/issues' && session ? ISSUE_BODY_LIMIT : BODY_LIMIT) : {}; // read only when writing
    const clear = sessionCookie('', { secure: secureCookie, maxAge: 0 });

    if (p === '/api/auth/me' && !write) {
      if (!session) return send(200, { signedIn: false, available: auth.configured });
      return send(200, { signedIn: true, session, sessions: await auth.listSessions(session.userId) });
    }
    if (p === '/api/auth/request' && write) {
      await signIn(req, async () => {
        if (typeof body.email !== 'string' || body.email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(body.email.trim())) throw new HttpError(400, 'Enter an email address');
        await auth.requestCode(body.email);
      });
      // The same reply for every address, so the form never tells which one is the owner's.
      return send(200, { ok: true, message: 'If that address may sign in, a code is on its way. If no new email comes, the code in the last one still works.' });
    }
    if (p === '/api/auth/verify' && write) {
      const newToken = await signIn(req, () => auth.verifyCode(body.email, body.code, agentName(req.headers['user-agent'])));
      if (!newToken) throw new HttpError(400, 'That code is wrong or has expired.');
      sessions.keep(newToken);
      return send(200, { signedIn: true }, { setCookie: sessionCookie(newToken, { secure: secureCookie }) });
    }
    if (p === '/api/auth/signout' && write) {
      if (session && token) { await auth.signOut(token); sessions.drop(token); }
      return send(200, { signedIn: false }, { setCookie: clear });
    }

    if (!session) throw new HttpError(401, 'Sign in first');
    // A new issue written in the app (#176): any signed-in user; filed with the server's token.
    if (p === '/api/issues') {
      if (!write) throw new HttpError(405, 'method not allowed');
      if (!reportLimit(`f:${session.userId ?? session.id}`)) throw new HttpError(429, 'Too many issues this hour. Try again later.');
      return send(201, await reports.feedback(session, body, { origin: req.headers.origin }));
    }
    if (p.startsWith('/api/research/')) return researchRoutes(req, p, body, session, send);
    if (session.role !== 'owner') throw new HttpError(403, 'Owner only');
    let m: RegExpExecArray | null;
    // A bad listing reported from the app becomes a GitHub issue. Owner only: it is filed with the owner's token.
    if (p === '/api/reports') {
      if (!write) throw new HttpError(405, 'method not allowed');
      if (!reportLimit(`u:${session.userId ?? session.id}`)) throw new HttpError(429, 'Too many reports this hour. Try again later.');
      const r = await reports.report(session, body);
      return send(r.already ? 200 : 201, r);
    }
    if (p === '/api/auth/signout-everywhere' && write) {
      await auth.signOutEverywhere(session.userId);
      sessions.clear();
      return send(200, { signedIn: false }, { setCookie: clear });
    }
    if (p === '/api/admin/overview' && !write) return send(200, await admin.overview());
    // The owner's review queue (#144, #162): research finds waiting for approval, stale evidence, failures, reports.
    if (p === '/api/admin/review' && !write) return send(200, await admin.review.queue());
    if (!write) throw new HttpError(404, 'not found');
    if (p === '/api/admin/review/culture-check') { const { job } = admin.review.checkCultureLinks(); return send(202, { started: job }); }
    if ((m = /^\/api\/admin\/review\/(defer|resolve|reopen|recheck|correct)$/.exec(p))) {
      if (typeof body.key !== 'string' || body.key.length > 300) throw new BadInput('key is a review item');
      const r: ReviewAnswer = await (admin.review[({ defer: 'defer', resolve: 'resolve', reopen: 'reopenItem', recheck: 'recheckItem', correct: 'correct' } as const)[m[1] as 'defer' | 'resolve' | 'reopen' | 'recheck' | 'correct']] as (key: string, input: JsonBody) => Promise<ReviewAnswer>)(body.key, body);
      delete r.done;
      return send(200, r);
    }
    if ((m = /^\/api\/admin\/candidates\/([^/]+)\/(approve|reject|recheck|reopen)$/.exec(p))) {
      const id = itemAt(m, 1), action = m[2];
      if (!COMPANY_ID.test(id)) throw new NotFound('No such employer in the queue');
      const r: ReviewAnswer = await admin.review[({ approve: 'approve', reject: 'reject', recheck: 'recheckCandidate', reopen: 'reopen' } as const)[action as 'approve' | 'reject' | 'recheck' | 'reopen']](id, body);
      delete r.done;
      return send(200, r);
    }
    if (p === '/api/admin/rescan') {
      if (body.company !== undefined && body.company !== null && !COMPANY_ID.test(String(body.company))) throw new BadInput('company is a company id');
      const { job } = await admin.rescan((body.company as string | undefined) ?? null);
      return send(202, { started: job });
    }
    if (p === '/api/admin/companies') {
      const r = await admin.addCompany(body);
      return send(201, { id: r.id, checking: true });
    }
    if (p === '/api/admin/labels') return send(200, await admin.saveLabels(body.labels));
    if ((m = /^\/api\/admin\/companies\/([^/]+)\/(recheck|remove|restore|worldwide|worldwide-clear|confirm-import)$/.exec(p))) {
      const id = itemAt(m, 1), action = m[2];
      if (!COMPANY_ID.test(id)) throw new NotFound('No such company');
      if (action === 'recheck') { await admin.recheck(id); return send(202, { id, checking: true }); }
      if (action === 'remove') return send(200, await admin.removeCompany(id, body.reason));
      if (action === 'restore') return send(200, await admin.restoreCompany(id));
      if (action === 'worldwide') return send(200, await admin.setWorldwide(id, body));
      if (action === 'confirm-import') return send(200, await admin.review.confirmImport(id));
      return send(200, await admin.clearWorldwide(id));
    }
    if ((m = /^\/api\/admin\/postings\/(\d{1,18})\/(label|label-clear)$/.exec(p))) {
      return send(200, m[2] === 'label' ? await admin.labelPosting(itemAt(m, 1), body) : await admin.clearPostingLabel(itemAt(m, 1)));
    }
    throw new HttpError(404, 'not found');
  }
}

// The scan runs hourly; the last full one is late once this many hours have passed since it
// finished (about two missed runs). HEALTH_STALE_HOURS changes it, e.g. 36 for a nightly scan.
const STALE_AFTER_HOURS = Number(process.env.HEALTH_STALE_HOURS) > 0 ? Number(process.env.HEALTH_STALE_HOURS) : 3;
// A scan left in 'running' past TimeoutStartSec (2h) likely crashed (SIGKILL / OOM / reboot).
const STUCK_RUNNING_HOURS = 3;

// The other two jobs (#480): the nightly backup is late after 26 hours, the weekly re-check after 8 days. 0 turns
// a check off, for a server that has no such job.
const hours = (v: string | undefined, usual: number) => (v?.trim() && Number(v) >= 0 ? Number(v) : usual);
const JOBS: Record<string, { name: string; late: number }> = {
  backup: { name: 'backup', late: hours(process.env.HEALTH_BACKUP_HOURS, 26) },
  weekly: { name: 'weekly re-check', late: hours(process.env.HEALTH_WEEKLY_HOURS, 8 * 24) },
};

interface ScanRunRow { id: string; day: Day; status: string; finished_at: Date; stats: (Partial<ScanStats> & { error?: string }) | null }
interface HealthCounts { open_postings: number; boards: number; boards_failing: number; history_since: Day | null }

export async function health(db: Queryable, now = new Date(), { staleAfterHours = STALE_AFTER_HOURS } = {}) {
  const { rows: [last] } = await db.query<ScanRunRow>(
    // A killed run is left out: what matters is whether one has finished since, which age tells.
    `SELECT id, day, status, finished_at, stats FROM scan_runs WHERE status <> 'running' AND only_companies IS NULL
        AND stats->>'error' IS DISTINCT FROM 'interrupted' ORDER BY id DESC LIMIT 1`,
  );
  const { rows: [running] } = await db.query<{ id: string; day: Day; started_at: Date }>(
    // One scan runs at a time, so a run left behind by a later one that ended was killed (#244).
    `SELECT id, day, started_at FROM scan_runs WHERE status = 'running'
        AND id > coalesce((SELECT max(id) FROM scan_runs WHERE status <> 'running'), 0) ORDER BY id DESC LIMIT 1`,
  );
  const { rows: [counts] } = await db.query<HealthCounts>(
    `SELECT (SELECT count(*)::int FROM postings p JOIN boards b ON b.id = p.board_id WHERE p.closed_on IS NULL AND b.active) AS open_postings,
            (SELECT count(*)::int FROM boards WHERE active) AS boards,
            (SELECT count(*)::int FROM boards WHERE active AND consecutive_errors >= 3) AS boards_failing,
            (SELECT min(day)::text FROM scan_runs WHERE status = 'done' AND only_companies IS NULL) AS history_since`,
  );
  let status = 'ok';
  const problems: string[] = [];
  if (!last) {
    status = 'waiting';
    problems.push('no scan has finished yet');
  } else {
    const ageHours = (now.getTime() - new Date(last.finished_at).getTime()) / 3_600_000;
    if (last.status !== 'done') { status = 'failing'; problems.push(`last scan ${last.status}`); }
    if (ageHours > staleAfterHours) { status = 'failing'; problems.push(`last scan finished ${Math.round(ageHours)} hours ago`); }
    const s = last.stats ?? {};
    if (s.boards && s.board_errors && s.board_errors / s.boards > 0.5) { status = 'failing'; problems.push(`${s.board_errors} of ${s.boards} boards failed`); }
  }
  if (running) {
    const runningHours = (now.getTime() - new Date(running.started_at).getTime()) / 3_600_000;
    if (runningHours > STUCK_RUNNING_HOURS) {
      status = 'failing';
      problems.push(`scan stuck in running state for ${Math.round(runningHours)} hours`);
    }
  }
  const { rows: jobs } = await db.query<{ job: string; ok_at: Date | null; watched_since: Date }>('SELECT job, ok_at, watched_since FROM job_runs');
  for (const r of jobs) {
    const j = Object.hasOwn(JOBS, r.job) ? JOBS[r.job] : null, age = (now.getTime() - (r.ok_at ?? r.watched_since).getTime()) / 3_600_000;
    if (!j?.late || age <= j.late) continue;
    status = 'failing';
    const ago = age < 72 ? `${Math.round(age)} hours` : `${Math.round(age / 24)} days`;
    problems.push(r.ok_at ? `last good ${j.name} was ${ago} ago` : `no good ${j.name} in the ${ago} since it is watched`);
  }
  const publicStats = last?.stats ? (({ error: _e, ...rest }) => rest)(last.stats) : null;
  return {
    status,
    problems,
    last_scan: last ? { day: last.day, status: last.status, finished_at: last.finished_at, stats: publicStats } : null,
    jobs: Object.fromEntries(jobs.map((r) => [r.job, r.ok_at])),
    ...counts,
  };
}

/** From the stop to the end, after DRAIN_MS: what must fit in the 30 seconds that systemd and Docker wait. */
const STOP_MS = 20_000, JOBS_MS = 17_000;

/** Starts the web server (server.js runs it). */
export async function main() {
  const db = connect(undefined, FOR_VISITORS);
  // The owner's scans and checks take long and hold connections, so they have their own (#341).
  const jobs = connect();
  const auth = createAuth(db), admin = createAdmin(jobs);
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  let stopping = false;
  const server = createServer(db, { requireWeb: true, auth, admin, draining: () => stopping }).listen(port, host, () => console.log(`Borderless listening on http://${host}:${port}`));
  // Told to stop (#325): first /ready says no, while requests are still answered, so that the proxy
  // turns to another instance; then no new ones are taken, and those under way get 20 seconds. So does work
  // that goes on after its answer (#379): a whole scan does not fit in it, and the next one picks that up.
  const stop = () => {
    if (stopping) return;
    stopping = true;
    const drain = Number(process.env.DRAIN_MS) || 0;
    setTimeout(() => process.exit(1), drain + STOP_MS).unref();
    setTimeout(() => {
      const late = new Promise<'late'>((ok) => { setTimeout(ok, JOBS_MS, 'late'); });
      server.close(async () => {
        if (await Promise.race([Promise.all([admin.idle(), auth.idle()]), late]) === 'late') {
          console.error('Stopped before a scan or a check had ended');
          process.exit(0); // end() would wait for the connections it holds
        }
        await Promise.allSettled([db.end(), jobs.end()]);
        process.exit(0);
      });
    }, drain);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
