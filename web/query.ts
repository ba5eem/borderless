// The questions Borderless answers about its public data, in one place: the MCP server
// (scanner/src/mcp-server.ts, #298) asks them on the server, and the copilot (copilot.ts, #304)
// asks them in the browser. Pure: no DOM, no network, nothing personal.

import { CATEGORIES, categoriesOf } from './categories.ts';
import { reachKind } from './filters.ts';
import { itemAt } from './sure.ts';
import type { Day, PlacedJob, PulseCompany } from './types.ts';

// ---------- title search (Opportunities uses the same) ----------
export const fold = (s: unknown) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s: unknown) => fold(s).replace(/[^a-z0-9+#]+/g, ' ').trim();

/**
 * A title matcher for a query, or null for an empty one. Every word must start a word of the
 * title ("eng" finds Engineer, "ai" does not find Maintain); "frontend", "front end" and
 * "front-end" find each other.
 */
export function titleMatcher(q: unknown): ((title: string | null | undefined) => boolean) | null {
  const t = words(q);
  if (!t) return null;
  const tokens = t.split(' '), compact = tokens.join('');
  return (title: string | null | undefined) => {
    const w = ' ' + words(title);
    if (tokens.every((x) => w.includes(' ' + x))) return true;
    return compact.length > 3 && w.replace(/ /g, '').includes(compact);
  };
}

// ---------- words for the values ----------
export type StatusWord = 'verified' | 'unverified' | 'regional';
export const STATUS: Record<string, StatusWord> = { source_verified_worldwide: 'verified', requires_verification: 'unverified', likely_region_restricted: 'regional' };
export const STATUS_MEANS: Record<StatusWord, string> = {
  verified: 'A dated source says the company hires worldwide.',
  unverified: 'A list says it hires worldwide; no source has been checked.',
  regional: 'Evidence suggests it hires only in some regions.',
};
export type RoleScope = 'worldwide' | 'us' | 'regional' | 'unstated' | 'office';
export const SCOPES: RoleScope[] = ['worldwide', 'us', 'regional', 'unstated', 'office'];
export const PLATFORMS = ['ashby', 'bamboohr', 'breezy', 'gem', 'greenhouse', 'homerun', 'lever', 'pinpoint', 'recruitee', 'rippling', 'smartrecruiters', 'teamtailor', 'workable', 'workday'];
const CATS = CATEGORIES.map((c) => c.key);
const CAT_HELP = `Role category: ${CATEGORIES.map((c) => `${c.key} = ${c.label}`).join('; ')}`;
export const MAX_RESULTS = 50;

/** Where a role can be done from, with nobody's country assumed. job: { label, location, workplace, limit } */
export function scopeOf(job: PlacedJob): RoleScope {
  const k = reachKind(job, {});
  return k === 'elsewhere' || k === 'home' ? 'regional' : k;
}

// ---------- companies ----------
/** The part of JSON Schema these arguments use. */
export interface ArgSchema {
  type: 'object' | 'array' | 'string' | 'boolean' | 'integer';
  description?: string;
  properties?: Record<string, ArgSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: ArgSchema;
  minItems?: number;
  maxItems?: number;
  enum?: string[];
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
}
const limitProp: ArgSchema = { type: 'integer', minimum: 1, maximum: MAX_RESULTS, description: `How many to return, at most ${MAX_RESULTS}. Default 20.` };
export interface CompanyQuery {
  query?: string;
  worldwide_status?: StatusWord;
  us_citizens_abroad?: boolean;
  remote_model?: string;
  stack?: string[];
  startup?: boolean;
  hiring_now?: boolean;
  role_category?: string;
  sort?: 'open_roles' | 'new_roles' | 'evidence' | 'name';
  limit?: number;
}
export const COMPANY_ARGS: ArgSchema = {
  type: 'object',
  properties: {
    query: { type: 'string', maxLength: 100, description: 'Words in the company name or an alias.' },
    worldwide_status: { type: 'string', enum: Object.values(STATUS), description: Object.entries(STATUS_MEANS).map(([k, v]) => `${k}: ${v}`).join(' ') },
    us_citizens_abroad: { type: 'boolean', description: 'true: only companies found to accept US citizens living outside the US.' },
    remote_model: { type: 'string', enum: ['fully_remote', 'remote_first', 'remote_friendly'], description: 'How the company says it works.' },
    stack: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 10, description: 'Technologies the company is listed as using; all must match. Many companies have none listed.' },
    startup: { type: 'boolean', description: 'true: only companies marked as startups.' },
    hiring_now: { type: 'boolean', description: 'true: only companies with open roles right now.' },
    role_category: { type: 'string', enum: CATS, description: `Has an open role of this kind. ${CAT_HELP}` },
    sort: { type: 'string', enum: ['open_roles', 'new_roles', 'evidence', 'name'], description: 'open_roles (default), new_roles in 30 days, evidence: most recently dated, or name.' },
    limit: limitProp,
  },
  additionalProperties: false,
};

/** What these questions need of a company: part of a Pulse row. */
export type QueryCompany = Pick<PulseCompany, 'id' | 'name'> & Partial<PulseCompany>;
const site = (c: QueryCompany) => c.site ?? null;
/** A company as an answer: what is known, null where it is not. */
export function companyCard(c: QueryCompany) {
  return {
    id: c.id, name: c.name, website: site(c), careers: c.careers ?? null,
    worldwide_status: STATUS[c.status ?? ''] ?? 'unverified', confidence: c.conf ?? null, evidence_date: c.updated ?? null, evidence_url: c.ev ?? null,
    remote_model: c.remote ?? null, size: c.size ?? null, stack: c.tech ?? [], startup: !!c.startup, us_citizens_abroad: c.us?.abroad ?? null,
    headquarters: c.hq ? [c.hq.city, c.hq.country].filter(Boolean).join(', ') || null : null,
    open_roles: c.open ?? null, new_roles_30_days: c.new30 ?? null, closed_roles_30_days: c.closed30 ?? null,
    roles_by_category: c.cats ?? {},
  };
}
export type CompanyCard = ReturnType<typeof companyCard>;
/** → { total, companies: [card] } */
export function queryCompanies(companies: QueryCompany[], a: CompanyQuery = {}): { total: number; companies: CompanyCard[] } {
  const q = fold(a.query).trim(), stack = (a.stack ?? []).map((s) => fold(s).trim()).filter(Boolean);
  const list = companies.filter((c) => (!q || fold(c.name).includes(q) || (c.aliases ?? []).some((x) => fold(x).includes(q)))
    && (!a.worldwide_status || (STATUS[c.status ?? ''] ?? 'unverified') === a.worldwide_status)
    && (!a.us_citizens_abroad || c.us?.abroad === true) && (!a.remote_model || c.remote === a.remote_model)
    && stack.every((s) => (c.tech ?? []).some((t) => fold(t) === s))
    && (!a.startup || !!c.startup) && (!a.hiring_now || (c.open ?? 0) > 0) && (!a.role_category || (c.cats?.[a.role_category] ?? 0) > 0));
  type By = (x: QueryCompany, y: QueryCompany) => number;
  const n = (v: number | null | undefined) => v ?? -1, by: By = ({
    open_roles: (x, y) => (a.role_category ? n(y.cats?.[a.role_category]) - n(x.cats?.[a.role_category]) : 0) || n(y.open) - n(x.open),
    new_roles: (x, y) => n(y.new30) - n(x.new30), evidence: (x, y) => String(y.updated ?? '').localeCompare(String(x.updated ?? '')), name: () => 0,
  } satisfies Record<NonNullable<CompanyQuery['sort']>, By>)[a.sort ?? 'open_roles'];
  list.sort((x, y) => by(x, y) || x.name.localeCompare(y.name));
  return { total: list.length, companies: list.slice(0, a.limit ?? 20).map(companyCard) };
}

// ---------- open roles ----------
export interface RoleQuery {
  title?: string;
  company_id?: string;
  categories?: string[];
  scope?: RoleScope | 'any';
  platform?: string;
  posted_within_days?: number;
  limit?: number;
}
/** An open role as these questions see it: a row of /api/open with its companies. */
export interface QueryRole extends PlacedJob { id: number | null; title: string; firstSeen?: Day | null; platform?: string | null; companies: string[] }
export interface RoleReader<R extends QueryRole> { scope(r: R): RoleScope; cats(r: R): number[] }
export const ROLE_ARGS: ArgSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', maxLength: 100, description: 'Words in the job title. Each must start a word of the title.' },
    company_id: { type: 'string', maxLength: 120, pattern: '^[a-z0-9][a-z0-9._-]*$', description: 'Only this company, by its id.' },
    categories: { type: 'array', items: { type: 'string', enum: CATS }, maxItems: 10, description: `Any of these. ${CAT_HELP}` },
    scope: { type: 'string', enum: [...SCOPES, 'any'], description: 'Where it can be done from. worldwide (default): any country. us: the United States. regional: other named places. unstated: the posting does not say. office: on site or hybrid, which Borderless does not list. any: all.' },
    platform: { type: 'string', enum: PLATFORMS, description: 'The job system the posting is on.' },
    posted_within_days: { type: 'integer', minimum: 1, maximum: 365, description: 'First seen by Borderless in this many days.' },
    limit: limitProp,
  },
  additionalProperties: false,
};
/**
 * roles: [{ id, title, location, workplace, limit, label, firstSeen, platform, companies: [id] }].
 * → every match, newest first; cut and dress them with roleCard. `read` tells a role's place and kinds: for a whole
 * list that takes most of a second, so the server works them out once (#597).
 */
export function queryRoles<R extends QueryRole>(roles: R[], a: RoleQuery = {}, today = new Date().toISOString().slice(0, 10), read: RoleReader<R> = { scope: scopeOf, cats: (r) => categoriesOf(r.title) }): R[] {
  const match = titleMatcher(a.title), scope = a.scope ?? 'worldwide', cats = new Set<string | undefined>(a.categories ?? []);
  const since = a.posted_within_days ? new Date(Date.parse(today) - a.posted_within_days * 86_400_000).toISOString().slice(0, 10) : '';
  return roles.filter((r) => (!a.company_id || r.companies.includes(a.company_id)) && (!a.platform || r.platform === a.platform) && (!since || (r.firstSeen ?? '') >= since)
    && (!match || match(r.title)) && (!cats.size || read.cats(r).some((i) => cats.has(CATS[i]))) && (scope === 'any' || read.scope(r) === scope))
    .sort((x, y) => String(y.firstSeen ?? '').localeCompare(String(x.firstSeen ?? '')) || (y.id ?? 0) - (x.id ?? 0));
}
export function roleCard(r: QueryRole, nameOf: (id: string) => string = (id) => id) {
  return {
    id: r.id, title: r.title, companies: r.companies.map((id) => ({ id, name: nameOf(id) })), location: r.location ?? null, scope: scopeOf(r),
    scope_from: r.label ? 'the posting, checked' : r.limit ? 'the posting’s text, read by fixed rules' : 'the location line', limited_to: r.limit?.where ?? null,
    categories: categoriesOf(r.title).map((i) => itemAt(CATEGORIES, i).label), first_seen: r.firstSeen ?? null, platform: r.platform ?? null,
  };
}

// ---------- arguments ----------
/** Checks arguments against one of the schemas here. → a list of what is wrong, empty when fine. */
export function badArgs(schema: ArgSchema, v: unknown, at = ''): string[] {
  const name = at || 'arguments', out: string[] = [];
  if (schema.type === 'object') {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return [`${name} must be an object`];
    for (const k of schema.required ?? []) if ((v as Record<string, unknown>)[k] === undefined) out.push(`${at ? `${at}.` : ''}${k} is required`);
    const props = schema.properties ?? {};
    for (const [k, x] of Object.entries(v)) {
      const asked = Object.hasOwn(props, k) ? props[k] : undefined;
      if (!asked) out.push(`${at ? `${at}.` : ''}${k} is not an argument; use ${Object.keys(props).join(', ') || 'none'}`);
      else out.push(...badArgs(asked, x, at ? `${at}.${k}` : k));
    }
    return out;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(v)) return [`${name} must be a list`];
    if (v.length > (schema.maxItems ?? Infinity) || v.length < (schema.minItems ?? 0)) return [`${name} takes ${schema.minItems ?? 0} to ${schema.maxItems} items`];
    const { items } = schema;
    return !items ? [] : v.flatMap((x, i) => badArgs(items, x, `${name}[${i}]`));
  }
  const ok = { string: () => typeof v === 'string', boolean: () => typeof v === 'boolean', integer: () => Number.isInteger(v) }[schema.type];
  if (!ok()) return [`${name} must be ${schema.type === 'integer' ? 'a whole number' : schema.type === 'boolean' ? 'true or false' : 'text'}`];
  if (schema.enum && !schema.enum.includes(v as string)) return [`${name} must be one of ${schema.enum.join(', ')}`];
  if (schema.maxLength && (v as string).length > schema.maxLength) return [`${name} is longer than ${schema.maxLength} characters`];
  if (schema.pattern && !new RegExp(schema.pattern).test(v as string)) return [`${name} is not in the right form`];
  if (v as number < (schema.minimum ?? -Infinity) || v as number > (schema.maximum ?? Infinity)) return [`${name} must be ${schema.minimum} to ${schema.maximum}`];
  return [];
}
