// Owner sign-in with an emailed code (PROJECT.md §15.5, milestone 6).
//
// Only the owner signs in. Their address is ADMIN_EMAIL in the server's config file, never in
// the database. Every address gets the same reply, so the form does not reveal which one is
// the owner's. Codes: 6 digits, 10 minutes, single use, five wrong tries cancel it; at most
// a few are sent per hour. A correct code starts a 30-day session in an HttpOnly, Secure,
// SameSite=Strict cookie. Codes and session tokens are stored only as hashes.

import crypto from 'node:crypto';

export const CODE_MINUTES = 10;
export const CODE_TRIES = 5;
export const CODES_PER_HOUR = 5;
export const SESSION_DAYS = 30;
const SEEN_EVERY_MS = 10 * 60_000;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const normalEmail = (e) => String(e ?? '').trim().toLowerCase();
const sameText = (a, b) => {
  const x = Buffer.from(sha256(String(a))), y = Buffer.from(sha256(String(b)));
  return crypto.timingSafeEqual(x, y);
};

/** The cookie name. Browsers only accept a __Host- cookie that is Secure, on path /, with no domain. */
export function cookieName(secure) { return secure ? '__Host-borderless' : 'borderless'; }

export function sessionCookie(token, { secure = true, maxAge = SESSION_DAYS * 86400 } = {}) {
  return [`${cookieName(secure)}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAge}`, secure ? 'Secure' : null].filter(Boolean).join('; ');
}

export function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/**
 * Sends a sign-in code through Resend (DigitalOcean blocks outgoing mail ports).
 * RESEND_API_KEY and MAIL_FROM come from the server's config file. Until they are set, the code
 * goes to the server's own log instead, which only whoever runs the server can read (#94):
 *   journalctl -u borderless-web --since '10 min ago' | grep 'sign-in code'
 */
export function resendMailer({ apiKey = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, fetchFn = fetch, log = console.error } = {}) {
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

/** Counts requests per key in a sliding window, in memory. Keeps the auth endpoints from being hammered. */
export function rateLimiter({ limit, windowMs }) {
  const hits = new Map();
  return (key, now = Date.now()) => {
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= limit) { hits.set(key, list); return false; }
    list.push(now);
    hits.set(key, list);
    if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
    return true;
  };
}

const AUTH_CODE_LOCK = 4_202_603;

export function createAuth(db, { ownerEmail = process.env.ADMIN_EMAIL, mailer = resendMailer(), log = console.error } = {}) {
  const owner = normalEmail(ownerEmail);

  /**
   * Asks for a code. Always resolves the same way whatever the address; the email, when one
   * is sent, goes out after the reply, so its slow delivery does not show in the reply time.
   */
  async function requestCode(email) {
    const client = await db.connect();
    let code = null;
    let capped = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [AUTH_CODE_LOCK]);
      // Asked for every address, so the owner's request is not the only one that touches the database.
      const { rows: [{ n }] } = await client.query(`SELECT count(*)::int AS n FROM login_codes WHERE created_at > now() - interval '1 hour'`);
      if (!owner || normalEmail(email) !== owner) {
        await client.query('COMMIT');
        return { sent: false };
      }
      if (n >= CODES_PER_HOUR) {
        capped = true;
        await client.query('COMMIT');
        return { sent: false, capped };
      }
      code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      const salt = crypto.randomBytes(16).toString('hex');
      // A new code replaces any earlier one.
      await client.query('UPDATE login_codes SET cancelled_at = now() WHERE used_at IS NULL AND cancelled_at IS NULL');
      await client.query(
        `INSERT INTO login_codes (salt, code_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
        [salt, sha256(salt + code), CODE_MINUTES],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    const delivery = Promise.resolve().then(() => mailer({ to: owner, code })).catch((err) => log(`sign-in code not sent: ${err.message}`));
    return { sent: true, delivery };
  }

  /** Checks a code. Returns a new session token, or null. */
  async function verifyCode(email, code, agent = '') {
    if (!owner || normalEmail(email) !== owner || !/^\d{6}$/.test(String(code ?? '').trim())) return null;
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [row] } = await client.query(
        `SELECT id, salt, code_hash, attempts FROM login_codes
          WHERE used_at IS NULL AND cancelled_at IS NULL AND expires_at > now() ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      );
      if (!row) { await client.query('COMMIT'); return null; }
      if (!sameText(sha256(row.salt + String(code).trim()), row.code_hash)) {
        await client.query(
          `UPDATE login_codes SET attempts = attempts + 1, cancelled_at = CASE WHEN attempts + 1 >= $2 THEN now() END WHERE id = $1`,
          [row.id, CODE_TRIES],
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
  async function session(token) {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const { rows: [s] } = await db.query(
      `SELECT s.token_hash, s.created_at, s.expires_at, s.last_seen_at, u.id AS user_id, u.role, u.email
         FROM sessions s LEFT JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)],
    );
    if (!s) return null;
    if (Date.now() - new Date(s.last_seen_at) > SEEN_EVERY_MS) {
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

  const signOut = (token) => db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(String(token))]);
  const signOutEverywhere = () => db.query('DELETE FROM sessions');
  async function listSessions() {
    const { rows } = await db.query('SELECT left(token_hash, 12) AS id, created_at, last_seen_at, expires_at, agent FROM sessions WHERE expires_at > now() ORDER BY last_seen_at DESC');
    return rows;
  }

  return { configured: !!owner, requestCode, verifyCode, session, signOut, signOutEverywhere, listSessions };
}
