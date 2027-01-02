// What tests are made of: stand-ins and sample data with the types of the real thing. `as any` in a test hides that the
// real thing has changed; here a name or a type that is no longer right fails `npm run typecheck`. Not a test file.

import type { Auth } from '../src/auth.ts';
import type { Pool } from '../src/types.ts';
import type { Company, JobRecord, OpenRole, RemoteLimit } from '../../web/types.ts';

/** T with only some of its parts, at any depth; what is given must be right. A function is taken whole. */
type Some<T> = T extends (...args: never[]) => unknown ? T : T extends readonly (infer E)[] ? (number extends T['length'] ? readonly Some<E>[] : T) : T extends object ? { [K in keyof T]?: Some<T[K]> } : T;

/** The parts of something large that the code under test uses: `part<Tracker>({ data: … })`. */
export const part = <T>(some: NoInfer<Some<T>>): T => some as T;

/** What the types rule out and may still arrive: saved by an older version, edited by hand, sent by someone else. */
export const wrong = <T>(value: unknown): T => value as T;

// ---------- the server ----------
/** A database that answers each query with what `query` gives for it; no rows when it is left out. */
export function pool(query: (sql: string, values: any[]) => Promise<{ rows: unknown[] }> = async () => ({ rows: [] }), more: Partial<Pool> = {}): Pool {
  return { query: async (sql: string, values: unknown[] = []) => { const r = await query(sql, values); return { rowCount: r.rows.length, ...r }; }, ...more } as unknown as Pool;
}
/** Nobody is signed in, and nobody can. */
export const nobody = (more: Partial<Auth> = {}): Auth => part<Auth>({ session: async () => null, ...more });

// ---------- the app's data, complete, so that a part a test does not name has a plain value ----------
export const company = (more: Partial<Company> = {}): Company => ({
  id: 'acme', name: 'Acme', aliases: [], site: null, careers: null, size: '', remote: null, status: null, conf: null, basis: null, updated: null, ev: null, src: null, quote: '', tech: [], flags: [],
  known: true, atsWarning: false, ownerCheck: null, addedByOwner: null, addedVia: null, culture: null, hq: null, us: null, startup: null,
  open: 0, undated: 0, depts: [], months: [], daily: [], new7: 0, new30: 0, closed30: 0, newAt: null,
  tracked: 'board', newsOn: null, cats: {}, coverage: null, boards: [], page: null, reach: null,
  sizeIdx: 0, overlap: [], fit: null, monthTotals: null, recent3: 0, ats: [], ...more,
});
/** An open role, as the app holds it. */
export const role = (more: Partial<OpenRole> = {}): OpenRole => ({
  id: 1, title: 'Engineer', location: 'Remote', workplace: 'remote', firstSeen: '2026-12-01', hash: 'h', limit: null, companies: ['acme'], platform: null, ...more,
});
/** What you did with one job. */
export const job = (more: Partial<JobRecord> = {}): JobRecord => ({ key: '1', title: 'Engineer', company: 'acme', companyName: 'Acme', ...more });
export const limit = (where: string, scope: RemoteLimit['scope'] = 'country'): RemoteLimit => ({ scope, where, quote: '', from: 'location' });

// ---------- waiting ----------
/** Waits until something is so, instead of sleeping as long as it usually takes. Fails when it never is. */
export async function until(ok: () => unknown, what = 'what the test waits for', ms = 10_000): Promise<void> {
  for (const end = Date.now() + ms; !(await ok());) {
    if (Date.now() > end) throw new Error(`Never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
/** Lets everything that is ready to run do so: promises, and what they start. For "and nothing more happens". */
export async function idle(turns = 20): Promise<void> { for (let i = 0; i < turns; i++) await new Promise((r) => setImmediate(r)); }
