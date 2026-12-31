// The shapes the server and the browser share: the public API's answers (scanner/src/api.ts makes
// them, the app and the MCP server read them) and what a person tells Borderless about themselves.
// Types only: nothing here is built or served (scripts/build-web.mjs).
//
// null means "looked for and not known", as everywhere in Borderless. A field that is optional may
// be missing from an answer or from something saved by an older version.

/** A day, YYYY-MM-DD, and a time, ISO 8601. */
export type Day = string;
export type IsoTime = string;

// ---------- one posting ----------
export type Workplace = 'remote' | 'hybrid' | 'onsite';
export type Seniority = 'intern' | 'junior' | 'mid' | 'senior' | 'staff' | 'principal' | 'lead' | 'manager' | 'director' | 'vp';
export type Employment = 'full_time' | 'part_time' | 'contract' | 'internship';
export interface Salary { min: number; max: number; cur: string; per: 'hour' | 'month' | 'year' }
/** Where a remote role is limited to, and the words that say so. */
export interface RemoteLimit { scope: 'country' | 'region'; where: string; quote: string; from: 'location' | 'description' }
/** What fixed rules read from a posting (facts.ts). */
export interface JobFacts {
  v: number;
  years: number | null;
  seniority: Seniority | null;
  salary: Salary | null;
  type: Employment | null;
  limit: RemoteLimit | null;
}

// ---------- where a role can be done from ----------
export type LabelScope = 'worldwide' | 'regions' | 'regional' | 'single_country' | 'unclear' | 'onsite_or_hybrid';
/** A worldwide label: Claude's, the owner's, or a stand-in read from the location line (src: 'text'). */
export interface WorldwideLabel {
  scope: LabelScope;
  regions?: string[];
  confidence?: string;
  quote?: string | null;
  reason?: string | null;
  source?: string;
  src?: string;
  at?: IsoTime;
}
export type Reach = 'worldwide' | 'unstated' | 'home' | 'us' | 'elsewhere' | 'office';
export type Eligible = 'yes' | 'maybe' | 'no';
/** The parts of a role that say where it can be done from. */
export interface PlacedJob {
  label?: WorldwideLabel | null;
  location?: string | null;
  workplace?: Workplace | string | null;
  limit?: Pick<RemoteLimit, 'where'> & Partial<RemoteLimit> | null;
}

// ---------- the person ----------
export type Level = 'junior' | 'mid' | 'senior' | 'lead';
export type Urgency = 'choosy' | 'open' | 'any';
export interface Where { mode: 'worldwide' | 'anywhere'; us: boolean; home: boolean; unstated: boolean }
export interface Profile {
  about: string;
  stack: string[];
  categories: string[];
  include: string[];
  exclude: string[];
  citizenship: string;
  livesIn: string;
  languages: string[];
  level: Level | '';
  urgency: Urgency | '';
  regions: string[];
  where: Where;
  scoreUnclear: boolean;
}
/** A profile that may lack anything: a new visitor's, or one saved by an older version. */
export type SomeProfile = Partial<Omit<Profile, 'where'>> & { where?: Partial<Where> };

// ---------- a company, as /api/pulse and /api/companies/:id give it ----------
export type Tracked = 'board' | 'page' | 'none';
export type CoverageState = 'unchecked' | 'failed' | 'stale' | 'truncated' | 'gone' | 'ok';
export interface Coverage { state: CoverageState; checkedAt: IsoTime | null }
export interface Headquarters { city?: string | null; country?: string | null; lat?: number; lon?: number; [more: string]: unknown }
export interface UsCitizen {
  verified: boolean;
  accepted: string;
  livingAbroad: string;
  scope: string;
  hiring: string;
  score: number | null;
  on: Day | null;
  abroad: boolean;
}
export interface Startup {
  founded: number | null;
  team: string | null;
  stage: string | null;
  detail: string | null;
  source: string | null;
  on: Day | null;
}
export interface CompanyFacts {
  id: string;
  name: string;
  aliases: string[];
  site: string | null;
  careers: string | null;
  size: string;
  remote: string | null;
  status: string | null;
  conf: string | null;
  basis: string | null;
  updated: string | null;
  ev: string | null;
  src: string | null;
  quote: string;
  tech: string[];
  flags: string[];
  known: boolean;
  atsWarning: boolean;
  ownerCheck: { on: Day; note: string | null } | null;
  addedByOwner: Day | null;
  addedVia: string | null;
  culture: string | null;
  hq: Headquarters | null;
  us: UsCitizen | null;
  startup: Startup | null;
}
/** Counts from a company's boards. All null when they could not be read: unknown, not zero (#132). */
export interface Counts {
  open: number;
  undated: number;
  /** Open roles per department, in the order of Pulse.depts. */
  depts: number[];
  /** Roles posted per month and department, in the order of Pulse.months. */
  months: number[][];
  /** [new, closed] per day, in the order of Pulse.days. */
  daily: [number, number][];
  new7: number;
  new30: number;
  closed30: number;
  newAt: IsoTime | null;
}
export type MaybeCounts = { [K in keyof Counts]: Counts[K] | null };
export interface PulseBoard { platform: string; token: string; status: string | null; errors: number; checkedAt: IsoTime | null }
export interface PulsePage { url: string; status: string | null; changedOn: Day | null; hash: string | null; roles: number | null; none: boolean; checkedAt: IsoTime | null }
export interface PulseCompany extends CompanyFacts, MaybeCounts {
  tracked: Tracked;
  newsOn: Day | null;
  /** Open roles per category key. */
  cats: Record<string, number>;
  coverage: Coverage | null;
  boards: PulseBoard[];
  page: PulsePage | null;
}
export interface KeyLabel { key: string; label: string }
export interface Pulse {
  asOf: Day;
  trackingSince: Day | null;
  lastScan: { day: Day; finishedAt: IsoTime | null } | null;
  /** The last twelve months, YYYY-MM. */
  months: string[];
  days: Day[];
  depts: KeyLabel[];
  categories: KeyLabel[];
  companies: PulseCompany[];
  catalog: { history: [Day, number][]; added30: number; fromResearch: number };
}

export type PostedSource = 'board' | 'relative' | 'first_seen';
export interface DetailPosting {
  id: number;
  title: string;
  url: string;
  location: string | null;
  workplace: Workplace | null;
  departments: string[] | null;
  dept: string;
  cats: string[];
  posted: Day | null;
  postedApprox: boolean;
  postedSource: PostedSource | null;
  firstSeen: Day;
  closedOn: Day | null;
  platform: string | null;
  facts: JobFacts | null;
  state: 'open' | 'new' | 'reopened' | 'closed';
  openedOn: Day | null;
}
export interface DetailBoard {
  platform: string;
  token: string;
  status: string | null;
  error: string | null;
  lastScannedAt: IsoTime | null;
  lastOkAt: IsoTime | null;
  jobCount: number | null;
  errors: number;
  foundVia: string | null;
  trackedSince: Day | null;
  sharedWith: string[];
}
export interface PageRole { title: string; url?: string | null; location?: string | null; cats: string[] }
export interface DetailPage {
  url: string;
  finalUrl: string | null;
  status: string | null;
  error: string | null;
  changedOn: Day | null;
  fetchedAt: IsoTime | null;
  okAt: IsoTime | null;
  roles: PageRole[] | null;
  none: boolean;
  method: string | null;
}
export interface NewsItem { title: string; url: string; day: Day; approx: boolean }
/** One dated source for a company's worldwide status (scanner/src/evidence.ts). */
export interface EvidenceItem { url: string | null; name: string | null; text: string | null; [more: string]: unknown }
export interface EvidenceFacts { [more: string]: unknown }
export interface CompanyDetail {
  asOf: Day;
  company: CompanyFacts & EvidenceFacts;
  coverage: Coverage | null;
  boards: DetailBoard[];
  page: DetailPage | null;
  news: NewsItem[];
  feeds: unknown[];
  open: DetailPosting[];
  closed: DetailPosting[];
  daily: { day: Day; opened: number; closed: number }[];
}

// ---------- lists of postings ----------
/** A row of /api/open: id, board, title, location, workplace, first seen, text hash, limit. */
export type OpenRow = [id: number, board: number, title: string, location: string | null, workplace: Workplace | null, firstSeen: Day, hash: string, limit: string | null];
export interface OpenList {
  fields: string[];
  boards: Record<string, string[]>;
  platforms: Record<string, string>;
  /** Roles read off careers pages: company id to [title, link]. */
  pages: Record<string, [title: string, url: string | null][]>;
  rows: OpenRow[];
}
export type LabelRow = [id: number, hash: string, source: string, promptVersion: string | null, model: string | null, result: WorldwideLabel];
export interface LabelList { fields: string[]; rows: LabelRow[] }
/** A role in the New jobs answer (/api/new). */
export interface NewPosting {
  id: number;
  title: string;
  url: string;
  location: string | null;
  workplace: Workplace | null;
  first_seen: Day;
  posted_on: Day | null;
  platform: string;
  event: number;
  reopened: boolean;
  opened_on: Day;
  companies: string[] | null;
  facts: JobFacts | null;
}
export interface NewPostings { latest: number; since: number | null; through: number; total: number; postings: NewPosting[] }
/** A posting's link, dates and facts, without its description (/api/postings/briefs). */
export interface PostingBrief {
  id: number;
  url: string;
  platform: string;
  posted: Day | null;
  postedApprox: boolean;
  postedSource: PostedSource | null;
  firstSeen: Day;
  closedOn: Day | null;
  facts: JobFacts | null;
}
/** A posting with its description, for the browser to send to an AI service. */
export interface PostingText {
  id: number;
  title: string;
  location: string | null;
  workplace: Workplace | null;
  departments: string[] | null;
  description: string | null;
  url: string;
  hash: string;
  companies: string[] | null;
}
/** One posting with everything known about it (/api/postings/:id). */
export interface PostingDetail {
  id: number;
  title: string;
  url: string;
  location: string | null;
  departments: string[] | null;
  workplace: Workplace | null;
  description: string | null;
  posted_at: IsoTime | null;
  first_seen: Day;
  last_seen: Day;
  closed_on: Day | null;
  reopened_count: number;
  content_hash: string;
  platform: string;
  token: string;
  facts: JobFacts | null;
  companies: string[] | null;
  dept: string;
  events: { day: Day; kind: string; detail: Record<string, unknown> | null }[];
}
/** A company's careers page, for the browser to read roles from. */
export interface CareersPage { company: string; url: string; finalUrl: string | null; hash: string | null; changedOn: Day | null; status: string | null; chars: number | null }
export interface CareersPageText { company: string; url: string; finalUrl: string | null; hash: string; day: Day; text: string }

// ---------- small helpers ----------
/** An error with the HTTP status that came with it. */
export type StatusError = Error & { status?: number };
