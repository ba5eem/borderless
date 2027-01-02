// Owner sign-in with an emailed code (PROJECT.md §15.5, milestone 6).
//
// Only the owner signs in. Who that is, ADMIN_EMAIL in the server's config file says. The first sign-in
// also writes the address into the table users, which the sessions belong to (#395). Every address gets the same reply, so the form does not reveal which one is
// the owner's.
//
// Codes: 12 digits, so guessing one is pointless, and wrong tries cost nothing and cancel nothing: whoever
// knows the address can neither guess a code nor take it from the owner (#449). One works once, for 10
// minutes after its last email. Asking again sends the same code, at most once a minute and twice in all
// (#275); near its end a new one is sent, and the old one works until its own end. After three codes in a
// day that nobody used, a code works for two hours, which bounds the emails someone else can cause. In
// every case whoever asks has a code in the inbox with at least KEEP_MINUTES left.
// A correct code starts a 30-day session in an HttpOnly, Secure,
// SameSite=Strict cookie. Codes and session tokens are stored only as hashes.

import crypto from 'node:crypto';
import { background } from './background.ts';
import { one } from './sure.ts';
import type { Pool } from './types.ts';

export const CODE_DIGITS = 12;
export const CODE_MINUTES = 10;
/** How long a code works once QUICK_CODES of them went unused since the last sign-in, within a day (#449). */
export const LONG_CODE_MINUTES = 120;
export const QUICK_CODES = 3;
export const SENDS_PER_CODE = 2;
const SEND_EVERY_MINUTES = 1;
/** Nobody is told to use the code they have when it has less than this left: they get a new one (#449). */
export const KEEP_MINUTES = 5;
export const SESSION_DAYS = 30;
const SEEN_EVERY_MS = 10 * 60_000;

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export const normalEmail = (e: unknown): string => String(e ?? '').trim().toLowerCase();
const sameText = (a: unknown, b: unknown) => {
  const x = Buffer.from(sha256(String(a))), y = Buffer.from(sha256(String(b)));
  return crypto.timingSafeEqual(x, y);
};

/** The cookie name. Browsers only accept a __Host- cookie that is Secure, on path /, with no domain. */
export function cookieName(secure: boolean): string { return secure ? '__Host-borderless' : 'borderless'; }

export function sessionCookie(token: string, { secure = true, maxAge = SESSION_DAYS * 86400 }: { secure?: boolean; maxAge?: number } = {}): string {
  return [`${cookieName(secure)}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`, secure ? 'Secure' : null].filter(Boolean).join('; ');
}

export function readCookie(header: string | null | undefined, name: string): string | null {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** Whether a cookie can be a session at all. Anything else is never looked up. */
export const isToken = (token: string | null | undefined): token is string => !!token && /^[A-Za-z0-9_-]{43}$/.test(token);

/**
 * Cookies that were a session a moment ago, by their hash (#531). Only for what may be a minute behind: who gets the
 * newest data, and whose look-up is not counted. Never for what somebody may see or do: that asks the database.
 */
export function knownSessions(keepMs = 60_000) {
  const seen = new Map<string, number>();
  return {
    has: (token: string, now = Date.now()) => now - (seen.get(sha256(token)) ?? -Infinity) < keepMs,
    keep(token: string, now = Date.now()) {
      for (const [k, at] of seen) if (now - at >= keepMs) seen.delete(k);
      seen.set(sha256(token), now);
    },
    drop: (token: string) => { seen.delete(sha256(token)); },
    clear: () => seen.clear(),
  };
}

/** 123456789012 → 1234 5678 9012, which is easier to read and to type. */
const grouped = (code: string) => code.replace(/\d{4}(?=\d)/g, '$& ');
const lifeText = (minutes: number) => (minutes % 60 ? `${minutes} minutes` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`);
/** What was typed, without the spaces and hyphens of the groups. → the digits, or null */
const typedCode = (v: unknown): string | null => {
  const s = String(v ?? '').replace(/[\s\p{Pd}]+/gu, '');
  return s.length === CODE_DIGITS && /^\d+$/.test(s) ? s : null;
};

export type Mailer = (mail: { to: string; code: string; minutes: number }) => Promise<void>;
export interface MailerOptions { apiKey?: string; from?: string; fetchFn?: typeof fetch; log?: (message: string) => void }

/**
 * Sends a sign-in code through Resend (DigitalOcean blocks outgoing mail ports).
 * RESEND_API_KEY and MAIL_FROM come from the server's config file. Until they are set, the code
 * goes to the server's own log instead, which only whoever runs the server can read (#94):
 *   journalctl -u borderless-web --since '2 hours ago' | grep 'sign-in code' | tail -1
 */
export function resendMailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, fetchFn = fetch, log = console.error }: MailerOptions = {}): Mailer {
  return async ({ to, code, minutes }) => {
    const text = grouped(code);
    if (!apiKey || !from) {
      log(`sign-in code (email not set up, so it is logged here): ${text}. Works once, for ${lifeText(minutes)}.`);
      return;
    }
    const r = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from, to: [to],
        subject: `Borderless sign-in code: ${text}`,
        text: `Your Borderless sign-in code is ${text}\n\nIt works once, for ${lifeText(minutes)}. If you did not ask for it, ignore this email: nobody can sign in without the code.\n`,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new Error(`Resend answered HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  };
}

/**
 * Counts requests per key in a sliding window, in memory. Keeps the auth endpoints from being hammered.
 * It never holds more than `maxKeys` keys: past that the one let through longest ago makes room, so a
 * flood of new addresses costs neither memory nor a pass over every key for each request (#309). Keys
 * at their limit are kept apart with as much room of their own, so that flood cannot make them forgotten (#342).
 */
export function rateLimiter({ limit, windowMs, maxKeys = 10_000 }: { limit: number; windowMs: number; maxKeys?: number }) {
  // The order in both is by the last request let through: each one moves its key to the end.
  const hits = new Map<string, number[]>(), full = new Map<string, number[]>();
  let sweptAt = -Infinity;
  /** times: how many visitors a key stands for, where several cannot be told apart. */
  const check = (key: string, now = Date.now(), times = 1): boolean => {
    const list = (full.get(key) ?? hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= limit * times) return false;
    list.push(now);
    hits.delete(key);
    full.delete(key);
    const into = list.length >= limit * times ? full : hits;
    into.set(key, list);
    if (now - sweptAt >= 60_000) {
      sweptAt = now;
      for (const keys of [hits, full]) for (const [k, v] of keys) { if (now - (v.at(-1) ?? -Infinity) < windowMs) break; keys.delete(k); }
    }
    const [oldest] = into.keys();
    if (into.size > maxKeys && oldest !== undefined) into.delete(oldest);
    return true;
  };
  check.size = () => hits.size + full.size;
  return check;
}

const AUTH_CODE_LOCK = 4_202_603;

export interface AuthOptions { ownerEmail?: string; mailer?: Mailer; log?: (message: string) => void }
export type UserRole = 'owner' | 'member';
/** Who is signed in, as every request sees it. */
export interface Session { id: string; createdAt: Date; expiresAt: Date; userId: number | null; role: UserRole }
/** One of a user's sessions, for the list of them. */
export interface SessionRow { id: string; created_at: Date; last_seen_at: Date; expires_at: Date; agent: string | null }
export type Auth = ReturnType<typeof createAuth>;

export function createAuth(db: Pool, { ownerEmail = process.env.ADMIN_EMAIL, mailer = resendMailer(), log = console.error }: AuthOptions = {}) {
  const owner = normalEmail(ownerEmail);
  const mails = background();
  // Codes are worked out from their salt with a key only this process has, so one can be sent again
  // while the database keeps only its hash.
  const codeKey = crypto.randomBytes(32);
  // 48 bits at a time, thrown away above the last whole 10^12, so every code is as likely as any other.
  const CODES = 10 ** CODE_DIGITS, EVEN = Math.floor(2 ** 48 / CODES) * CODES;
  const codeFor = (salt: string): string => {
    for (let n = 0; ; n++) {
      const x = crypto.createHmac('sha256', codeKey).update(`${salt}:${n}`).digest().readUIntBE(0, 6);
      if (x < EVEN) return String(x % CODES).padStart(CODE_DIGITS, '0');
    }
  };

  /**
   * Asks for a code. Always resolves the same way whatever the address; the email, when one
   * is sent, goes out after the reply, so its slow delivery does not show in the reply time.
   * `waiting`: no email, because the last one holds a code that works for KEEP_MINUTES at least.
   *
   * Only codes of CODE_DIGITS are looked at. During a deploy the version before #449 may still make
   * 6-digit ones and cancel these: then whoever asks gets a new one here.
   */
  async function requestCode(email: unknown): Promise<{ sent: boolean; waiting?: boolean; delivery?: Promise<void> }> {
    const client = await db.connect();
    let code: string, id: string, minutes: number;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [AUTH_CODE_LOCK]);
      // Asked for every address, so the owner's request is not the only one that touches the database.
      // Only codes since the last sign-in count: whoever signed in had the owner's inbox.
      const { unused } = one(await client.query<{ unused: number }>(
        `SELECT count(*)::int AS unused FROM login_codes
          WHERE id > coalesce((SELECT max(id) FROM login_codes WHERE used_at IS NOT NULL), 0) AND digits = $1 AND created_at > now() - interval '1 day'`, [CODE_DIGITS],
      ));
      const { rows: [live] } = await client.query<{ id: string; salt: string; code_hash: string; sends: number; since: number }>(
        `SELECT id, salt, code_hash, sends, (extract(epoch FROM now() - sent_at) / 60)::float AS since FROM login_codes
          WHERE used_at IS NULL AND cancelled_at IS NULL AND digits = $1 AND expires_at >= now() + make_interval(mins => $2) ORDER BY id DESC LIMIT 1`, [CODE_DIGITS, KEEP_MINUTES],
      );
      if (!owner || normalEmail(email) !== owner) {
        await client.query('COMMIT');
        return { sent: false };
      }
      if (live && (live.since < SEND_EVERY_MINUTES || live.sends >= SENDS_PER_CODE)) {
        await client.query('COMMIT');
        return { sent: false, waiting: true };
      }
      minutes = unused >= QUICK_CODES ? LONG_CODE_MINUTES : CODE_MINUTES;
      if (live && sameText(sha256(live.salt + codeFor(live.salt)), live.code_hash)) {
        ({ id } = live);
        code = codeFor(live.salt);
        await client.query('UPDATE login_codes SET sent_at = now(), expires_at = now() + make_interval(mins => $2) WHERE id = $1', [id, minutes]);
      } else {
        // None with enough time left, or one that this process cannot work out again (made before a restart, or
        // by the other server during a deploy): the new one then goes out as that one's second email. The old one keeps
        // working until its own end, because it may be the only one that arrived.
        const salt = crypto.randomBytes(16).toString('hex');
        code = codeFor(salt);
        ({ id } = one(await client.query<{ id: string }>(
          `INSERT INTO login_codes (salt, code_hash, expires_at, sends, digits) VALUES ($1, $2, now() + make_interval(mins => $3), $4, $5) RETURNING id`,
          [salt, sha256(salt + code), minutes, live ? live.sends : 0, CODE_DIGITS],
        )));
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    // Counted only once it is sent: after a failure, or a server that died here, the next request a minute
    // later sends it again, so nobody is left waiting for an email that never went out (#449).
    const delivery = mails.track((async () => {
      try { await mailer({ to: owner, code, minutes }); } catch (err) { return log(`sign-in code not sent: ${(err as Error).message}`); }
      await db.query('UPDATE login_codes SET sends = sends + 1 WHERE id = $1', [id]).catch((err) => log(`sign-in email not counted: ${err.message}`));
    })());
    return { sent: true, delivery };
  }

  /**
   * Checks a code. Returns a new session token, or null. A wrong one changes nothing, whoever's address
   * comes with it: it cancels no code, so no stranger can lock the owner out (#449). What stands between
   * a guess and the session is the length of the code, and the limit per address in server.ts.
   */
  async function verifyCode(email: unknown, code: unknown, agent = ''): Promise<string | null> {
    const typed = typedCode(code);
    if (!owner || !typed) return null;
    // Another address does the same work in the database, so the time of the answer never tells
    // which one is the owner's (#308).
    const known = sameText(normalEmail(email), owner);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ salt: string; code_hash: string }>(
        `SELECT salt, code_hash FROM login_codes
          WHERE used_at IS NULL AND cancelled_at IS NULL AND digits = $1 AND expires_at > now() ORDER BY id FOR UPDATE`, [CODE_DIGITS],
      );
      const right = rows.filter((row) => sameText(sha256(row.salt + typed), row.code_hash)).length > 0;
      if (!known || !right) { await client.query('COMMIT'); return null; }
      // Every code still out goes with it: an older or newer one is not a second way in.
      await client.query('UPDATE login_codes SET used_at = now() WHERE used_at IS NULL AND cancelled_at IS NULL');
      const token = crypto.randomBytes(32).toString('base64url');
      // The owner is a user with the owner role (issue #95), so features can check roles and flags.
      const { rows: [u] } = await client.query(
        `INSERT INTO users (email, role) VALUES ($1, 'owner') ON CONFLICT (email) DO UPDATE SET role = 'owner' RETURNING id`, [owner],
      );
      await client.query(
        `INSERT INTO sessions (token_hash, expires_at, agent, user_id) VALUES ($1, now() + make_interval(days => $2), $3, $4)`,
        [sha256(token), SESSION_DAYS, String(agent).slice(0, 200), u.id],
      );
      await client.query('DELETE FROM sessions WHERE expires_at < now()');
      await client.query(`DELETE FROM login_codes WHERE created_at < now() - interval '7 days'`);
      await client.query('COMMIT');
      return token;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /** The session for a cookie token, or null. */
  async function session(token: string | null | undefined): Promise<Session | null> {
    if (!isToken(token)) return null;
    const { rows: [s] } = await db.query(
      `SELECT s.token_hash, s.created_at, s.expires_at, s.last_seen_at, u.id AS user_id, u.role, u.email
         FROM sessions s LEFT JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)],
    );
    if (!s) return null;
    if (Date.now() - new Date(s.last_seen_at).getTime() > SEEN_EVERY_MS) {
      await db.query('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [s.token_hash]);
    }
    // A session from before accounts existed belongs to the owner: only the owner could sign in.
    let userId = s.user_id, role = s.role;
    if (!userId && owner) {
      const { rows: [u] } = await db.query(
        `INSERT INTO users (email, role) VALUES ($1, 'owner') ON CONFLICT (email) DO UPDATE SET role = 'owner' RETURNING id`, [owner],
      );
      await db.query('UPDATE sessions SET user_id = $1 WHERE token_hash = $2', [u.id, s.token_hash]);
      userId = u.id; role = 'owner';
    }
    // Only the address in ADMIN_EMAIL is the owner, even if the config changed after sign-in.
    if (role === 'owner' && s.email && s.email !== owner) role = 'member';
    return { id: s.token_hash.slice(0, 12), createdAt: s.created_at, expiresAt: s.expires_at, userId, role: role ?? 'member' };
  }

  const signOut = (token: string | null | undefined) => db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(String(token))]);
  /** Ends all of one user's sessions, and no one else's (#343). Those from before accounts existed are the owner's. */
  const signOutEverywhere = (userId: number | null) => db.query(
    `DELETE FROM sessions WHERE user_id = $1 OR (user_id IS NULL AND EXISTS (SELECT 1 FROM users WHERE id = $1 AND role = 'owner'))`, [userId]);
  /** One user's own sessions, never anyone else's (#308). */
  async function listSessions(userId: number | null): Promise<SessionRow[]> {
    const { rows } = await db.query<SessionRow>('SELECT left(token_hash, 12) AS id, created_at, last_seen_at, expires_at, agent FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC', [userId]);
    return rows;
  }

  return { configured: !!owner, requestCode, verifyCode, session, signOut, signOutEverywhere, listSessions, /** Resolves when no code is on its way (#379). */ idle: mails.idle };
}
