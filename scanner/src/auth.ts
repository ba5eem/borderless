// Owner sign-in with an emailed code (PROJECT.md §15.5, milestone 6).
//
// Only the owner signs in. Who that is, ADMIN_EMAIL in the server's config file says. The first sign-in
// also writes the address into the table users, which the sessions belong to (#395). Every address gets the same reply, so the form does not reveal which one is
// the owner's. Codes: 6 digits, 10 minutes, single use, five wrong tries cancel it. Asking again
// sends the code that still works, at most once a minute and twice in all, so nobody who knows the
// address can use up the owner's codes or replace them (#275). A correct code starts a 30-day session in an HttpOnly, Secure,
// SameSite=Strict cookie. Codes and session tokens are stored only as hashes.

import crypto from 'node:crypto';
import { background } from './background.ts';
import type { Pool } from './types.ts';

export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const SENDS_PER_CODE = 2;
/**
 * Minutes from one email to the next, by how many codes wrong tries have used up in the last hour.
 * It grows, so waiting a minute does not buy endless guesses, and stops at 15, so it never keeps
 * the owner out for long.
 */
export const waitMinutes = (burned: number): number => Math.min(15, 2 ** Math.max(0, burned - 1));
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

export type Mailer = (mail: { to: string; code: string }) => Promise<void>;
export interface MailerOptions { apiKey?: string; from?: string; fetchFn?: typeof fetch; log?: (message: string) => void }

/**
 * Sends a sign-in code through Resend (DigitalOcean blocks outgoing mail ports).
 * RESEND_API_KEY and MAIL_FROM come from the server's config file. Until they are set, the code
 * goes to the server's own log instead, which only whoever runs the server can read (#94):
 *   journalctl -u borderless-web --since '10 min ago' | grep 'sign-in code'
 */
export function resendMailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, fetchFn = fetch, log = console.error }: MailerOptions = {}): Mailer {
  return async ({ to, code }) => {
    if (!apiKey || !from) {
      log(`sign-in code (email not set up, so it is logged here): ${code}. Works once, for ${CODE_MINUTES} minutes.`);
      return;
    }
    const r = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from, to: [to],
        subject: `Borderless sign-in code: ${code}`,
        text: `Your Borderless sign-in code is ${code}\n\nIt works once, for ${CODE_MINUTES} minutes. If you did not ask for it, ignore this email.\n`,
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
  const check = (key: string, now = Date.now()): boolean => {
    const list = (full.get(key) ?? hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= limit) return false;
    list.push(now);
    hits.delete(key);
    full.delete(key);
    const into = list.length >= limit ? full : hits;
    into.set(key, list);
    if (now - sweptAt >= 60_000) {
      sweptAt = now;
      for (const keys of [hits, full]) for (const [k, v] of keys) { if (now - v.at(-1)! < windowMs) break; keys.delete(k); }
    }
    if (into.size > maxKeys) into.delete(into.keys().next().value!);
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
  const codeFor = (salt: string) => String(crypto.createHmac('sha256', codeKey).update(salt).digest().readUIntBE(0, 6) % 1_000_000).padStart(6, '0');

  /**
   * Asks for a code. Always resolves the same way whatever the address; the email, when one
   * is sent, goes out after the reply, so its slow delivery does not show in the reply time.
   */
  async function requestCode(email: unknown): Promise<{ sent: boolean; waiting?: boolean; delivery?: Promise<void> }> {
    const client = await db.connect();
    let code: string | null = null;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [AUTH_CODE_LOCK]);
      // Asked for every address, so the owner's request is not the only one that touches the database.
      // Only codes since the last sign-in count: whoever signed in had the owner's inbox.
      const { rows: [past] } = await client.query(
        `SELECT count(*) FILTER (WHERE attempts >= $1 AND created_at > now() - interval '1 hour')::int AS burned,
                (extract(epoch FROM now() - max(sent_at)) / 60)::float AS since
           FROM login_codes WHERE id > coalesce((SELECT max(id) FROM login_codes WHERE used_at IS NOT NULL), 0)`, [CODE_TRIES],
      );
      const { rows: [live] } = await client.query(
        `SELECT id, salt, code_hash, sends FROM login_codes
          WHERE used_at IS NULL AND cancelled_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 1`,
      );
      if (!owner || normalEmail(email) !== owner) {
        await client.query('COMMIT');
        return { sent: false };
      }
      // A code this process cannot work out again was made before a restart: it is replaced below.
      const again = live && sameText(sha256(live.salt + codeFor(live.salt)), live.code_hash);
      if ((past.since !== null && past.since < waitMinutes(past.burned)) || (again && live.sends >= SENDS_PER_CODE)) {
        await client.query('COMMIT');
        return { sent: false, waiting: true };
      }
      if (again) {
        code = codeFor(live.salt);
        await client.query('UPDATE login_codes SET sent_at = now(), sends = sends + 1, expires_at = now() + make_interval(mins => $2) WHERE id = $1', [live.id, CODE_MINUTES]);
      } else {
        const salt = crypto.randomBytes(16).toString('hex');
        code = codeFor(salt);
        await client.query('UPDATE login_codes SET cancelled_at = now() WHERE used_at IS NULL AND cancelled_at IS NULL');
        await client.query(
          `INSERT INTO login_codes (salt, code_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
          [salt, sha256(salt + code), CODE_MINUTES],
        );
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    const delivery = mails.track(Promise.resolve().then(() => mailer({ to: owner, code } as { to: string; code: string })).catch((err) => log(`sign-in code not sent: ${err.message}`)));
    return { sent: true, delivery };
  }

  /** Checks a code. Returns a new session token, or null. */
  async function verifyCode(email: unknown, code: unknown, agent = ''): Promise<string | null> {
    if (!owner || !/^\d{6}$/.test(String(code ?? '').trim())) return null;
    // Another address does the same work in the database, so the time of the answer never tells
    // which one is the owner's (#308). It uses up none of the owner's tries.
    const known = sameText(normalEmail(email), owner);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [row] } = await client.query(
        `SELECT id, salt, code_hash, attempts FROM login_codes
          WHERE used_at IS NULL AND cancelled_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      );
      if (!row) { await client.query('COMMIT'); return null; }
      const right = sameText(sha256(row.salt + String(code).trim()), row.code_hash);
      if (!known || !right) {
        await client.query(
          `UPDATE login_codes SET attempts = attempts + $3::int, cancelled_at = CASE WHEN attempts + $3::int >= $2 THEN now() END WHERE id = $1`,
          [row.id, CODE_TRIES, known ? 1 : 0],
        );
        await client.query('COMMIT');
        return null;
      }
      await client.query('UPDATE login_codes SET used_at = now() WHERE id = $1', [row.id]);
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
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const { rows: [s] } = await db.query(
      `SELECT s.token_hash, s.created_at, s.expires_at, s.last_seen_at, u.id AS user_id, u.role, u.email
         FROM sessions s LEFT JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)],
    );
    if (!s) return null;
    if (Date.now() - (new Date(s.last_seen_at) as unknown as number) > SEEN_EVERY_MS) {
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
