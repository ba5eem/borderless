// The shapes the scanner and the server work with. What the browser sees too is in web/types.ts.
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import type { Day, IsoTime, Workplace } from '../../web/types.ts';

/** The pool or a client in a transaction: all most functions need of the database. */
export interface Queryable {
  // Rows come back as whatever the SQL says: give R where they are more than passed on.
  query<R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<QueryResult<R>>;
}
export type { Pool, PoolClient };

/** A request's JSON body: an object, with nothing in it checked yet. */
export type JsonBody = Record<string, unknown>;

export interface FetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

// ---------- job boards ----------
/** One job as every platform's adapter returns it (ats/index.ts). */
export interface BoardPosting {
  externalId: string;
  title: string;
  url?: string | null;
  location?: string | null;
  departments?: string[];
  workplace?: Workplace | null;
  description?: string;
  postedAt?: IsoTime | null;
  /** What else the platform sent, kept as it came. */
  raw?: Record<string, unknown> | null;
}
/** A board's jobs. `total` is what the platform says it has; truncated when fewer were read. */
export type BoardJobs = BoardPosting[] & { total?: number; truncated?: boolean };
/** What an adapter hands over: a posting may still lack its title; ats/index.ts drops those. */
export type AdapterJobs = (Omit<BoardPosting, 'title'> & { title?: string | null })[] & { total?: number; truncated?: boolean };
/** `preview` reads only the first page; `post` and `pause` (ms between pages) are for tests. */
export interface ReadOptions {
  preview?: boolean;
  post?: (url: string, body: unknown) => Promise<unknown>;
  pause?: number;
}
export interface Platform {
  label: string;
  patterns: RegExp[];
  fetchJobs(token: string, opts?: ReadOptions): Promise<AdapterJobs>;
}
export interface BoardRef { platform: string; token: string }
export interface FoundBoard extends BoardRef {
  found_via?: string;
  evidence?: string | null;
  open_jobs?: number | null;
  error?: string;
  /** Times in a row it answered "not found" (discover.ts keepLastGood). */
  misses?: number;
}
/** A company's entry in data/job_boards.json. */
export interface BoardEntry {
  name?: string;
  checked_on?: Day;
  boards?: FoundBoard[];
  unverified_guesses?: FoundBoard[];
  careers_page?: { url: string; final_url?: string | null; error?: string } | null;
  errors?: string[];
  /** A re-check that could not read anything, so this older entry was kept (admin.ts). */
  failed_check?: { on: Day; errors: string[] };
  /** The day of the older check that some of this was kept from. */
  kept_from?: Day;
}
export type JobBoards = Record<string, BoardEntry>;
/** A hand-checked correction in data/job_board_overrides.json. */
export interface BoardOverride {
  add?: (BoardRef & { note?: string | null })[];
  /** Both lists hold "platform:token". */
  remove?: string[];
  reject?: string[];
}

// ---------- the catalog (companies.json) ----------
export interface SeedEvidence {
  url?: string | null;
  source_name?: string | null;
  source_type?: string | null;
  region_text?: string | null;
  source_updated_at?: Day | null;
}
export interface WorldwideHiring {
  status?: string | null;
  confidence?: string | null;
  basis?: string | null;
  source_region?: string | null;
  location_restriction_notes?: (string | { text?: string })[];
  source_last_updated?: Day | null;
  evidence_checked_on?: Day | null;
  borderless_verified_on?: Day | null;
  owner_check?: { on: Day; note?: string; previous_status?: string | null; previous_confidence?: string | null };
  evidence?: SeedEvidence[];
}
export interface UsCitizenResearch {
  checked_on?: Day;
  status?: string;
  remote_scope?: string;
  us_citizens_accepted?: string;
  us_citizen_abroad_ok?: string;
  hiring_now?: string;
  opportunity_score?: number | null;
  [more: string]: unknown;
}
export interface StartupResearch {
  checked_on?: Day | null;
  founded?: number | null;
  team_size?: string | null;
  funding_stage?: string | null;
  funding_detail?: string | null;
  source_url?: string | null;
  team_source_url?: string | null;
  [more: string]: unknown;
}
export interface SeedCompany {
  id: string;
  name: string;
  aliases?: string[];
  website?: string | null;
  additional_websites?: string[];
  industry?: string | null;
  company_size?: { band?: string; raw?: string | null; [more: string]: unknown };
  recognition?: { label?: string | null; [more: string]: unknown } | null;
  remote_model?: { value?: string | null; source?: string | null };
  worldwide_hiring?: WorldwideHiring;
  hires_us_citizens?: { value?: string; source?: string | null; verified?: boolean; note?: string } | null;
  careers?: {
    careers_url?: string | null;
    other_jobs_urls?: string[];
    ats?: { platform?: string | null; kind?: string; detected_from?: string | null };
    ats_warning?: boolean;
  };
  tech_stack?: { values?: string[]; [more: string]: unknown };
  data_quality_flags?: string[];
  added_via?: string;
  added_by_owner?: Day;
  /** The owner's decision on a company research found (review.ts). */
  research_review?: { on: Day; decision: string };
  us_citizen_research?: UsCitizenResearch;
  startup?: StartupResearch;
  [more: string]: unknown;
}
/** A company's entry in data/company_links.json. */
export interface CompanyLinks {
  culture?: string | null;
  feeds?: string[];
  hq?: { city?: string | null; country?: string | null; lat?: number | null; lon?: number | null; wikidata?: string } | null;
  [more: string]: unknown;
}

// ---------- rows ----------
export interface CompanyRow {
  id: string;
  name: string;
  website: string | null;
  careers_url: string | null;
  worldwide_status: string | null;
  seed: SeedCompany | null;
  links: CompanyLinks | null;
}
/** posted: the day the page or the role's own page gives; null when that page gives none. */
export interface PageRoleRow { title: string; url?: string | null; posted?: Day | null }
