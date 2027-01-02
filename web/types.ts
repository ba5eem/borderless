// The shapes the server and the browser share: the public API's answers (scanner/src/api.ts makes
// them, the app and the MCP server read them) and what a person tells Borderless about themselves.
// Types only: nothing here is built or served (scripts/build-web.ts).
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
export interface Salary { min: number; max: number; cur: string; per: 'hour' | 'day' | 'month' | 'year' }
/** Where a remote role is limited to, and the words that say so. */
export interface RemoteLimit { scope: 'country' | 'region'; where: string; quote: string; from: 'location' | 'title' | 'description' }
/** What fixed rules read from a posting (facts.ts). */
export interface JobFacts {
  v: number;
  years: number | null;
  seniority: Seniority | null;
  salary: Salary | null;
  type: Employment | null;
  limit: RemoteLimit | null;
  /** What it says about applying (asks.ts, #501). Null without a text; missing in facts read by older rules. */
  asks?: PostingAsks | null;
}
export interface AskedDegree { level: 'none' | 'bachelor' | 'master' | 'phd'; need: 'required' | 'equivalent' | 'preferred' }
export type ExtraAsk = 'video' | 'questions' | 'portfolio';
/** What the text of a posting says about applying, each with the words that say so. Null: it does not mention it. */
export interface PostingAsks {
  degree: AskedDegree & { quote: string } | null;
  cover: { need: 'asked' | 'optional' | 'no'; quote: string } | null;
  test: { kind: 'takehome' | 'test'; quote: string } | null;
  stages: { n: number; quote: string } | null;
  extra: { kind: ExtraAsk; quote: string }[];
  /** Who reads applications, as the employer says: a person, AI tools, or someone at an e-mail address. */
  reader: { who: 'person' | 'ai' | 'email'; quote: string } | null;
}
/** The same for a row of the list of open roles: no quotes, and the years and skills with it. */
export interface RoleAsks {
  years: number | null;
  degree: AskedDegree | null;
  cover: 'asked' | 'optional' | 'no' | null;
  test: 'takehome' | 'test' | null;
  stages: number | null;
  extra: ExtraAsk[];
  reader: 'person' | 'ai' | 'email' | null;
  /** It was open when its board was first read, so how long it has been open is not known. */
  baseline: boolean;
  /** There was no text to read, so nothing but the two beside this is known, and silence is no answer. The skills are the title's. */
  unread?: boolean;
  /** Keys of skillwords.ts. */
  skills: string[];
}

// ---------- where a role can be done from ----------
export type LabelScope = 'worldwide' | 'regions' | 'regional' | 'single_country' | 'unclear' | 'onsite_or_hybrid';
/** A worldwide label: Claude's, the owner's, or a stand-in read from the location line (src: 'text'). */
export interface WorldwideLabel {
  scope: LabelScope;
  regions?: string[];
  confidence?: string;
  evidence?: string;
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
export interface Headquarters { city?: string | null; country?: string | null; lat?: number | null; lon?: number | null; wikidata?: string }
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
  /** Open roles on its boards by where they can be done from, whoever asks (#410). Null when not known. */
  reach: ReachCounts | null;
}
/** As reachKind (filters.ts) sorts them for someone who says nothing about themselves, so there is no 'home'. */
export type ReachCounts = Record<Exclude<Reach, 'home'>, number>;
/** GET /api/postings/untracked: every role whose board is not read any more, as [id, day last seen] (#487). */
export interface UntrackedRoles { roles: [number, Day][] }
/** GET /api/news: the latest article titles from the employers' own feeds, newest first (#411). */
export interface Article extends NewsItem { company: string }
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
export interface PageRole { title: string; url?: string | null; posted?: Day | null; location?: string | null; cats: string[] }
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
export interface EvidenceItem {
  /** The source Pulse shows. */
  main: boolean;
  url: string | null;
  source: string | null;
  type: string | null;
  text: string | null;
  updated: Day | null;
}
/** Every source, newest first, and the dates around them. */
export interface EvidenceFacts {
  evidence: EvidenceItem[];
  region: string | null;
  restrictions: string[];
  checkedOn: Day | null;
  verifiedOn: Day | null;
}
export interface CompanyDetail {
  asOf: Day;
  company: CompanyFacts & EvidenceFacts;
  coverage: Coverage | null;
  boards: DetailBoard[];
  page: DetailPage | null;
  news: NewsItem[];
  feeds: string[];
  open: DetailPosting[];
  closed: DetailPosting[];
  daily: { day: Day; opened: number; closed: number }[];
}

/** What the app has loaded of each company's detail; null while it loads. */
export type Details = Map<string, CompanyDetail | null>;

// ---------- lists of postings ----------
/** A row of /api/open: id, board, title, location, workplace, first seen, text hash, limit, what it asks (asks.ts packAsks), and the day it was posted where the employer gives one (~ counted back from "3 days ago"). */
export type OpenRow = [id: number, board: number, title: string, location: string | null, workplace: Workplace | null, firstSeen: Day, hash: string, limit: string | null, asks: string | null, posted: string | null];
export interface OpenList {
  fields: string[];
  boards: Record<string, string[]>;
  platforms: Record<string, string>;
  /** Roles read off careers pages: company id to [title, link, the day it was posted where the page says so]. */
  pages: Record<string, [title: string, url: string | null, posted?: Day | null][]>;
  /** The skill keys that the numbers in `asks` stand for. */
  skills?: string[];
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
  /** As in PostingBrief. */
  tracked_until: Day | null;
  reopened_count: number;
  content_hash: string;
  platform: string;
  token: string;
  facts: JobFacts | null;
  companies: string[] | null;
  dept: string;
  events: { day: Day; kind: string; detail: Record<string, unknown> | null }[];
}
// ---------- an employer's application form (/api/postings/:id/form, scanner/src/ats/forms.ts) ----------
/** One thing a form asks. `name` is the form's own name for it, which is what fills it in on the employer's page. */
export interface FormField {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'file' | 'select' | 'multiselect';
  required: boolean;
  /** The choices of a select, as the form words them. */
  options?: string[];
  /** What the form says under the question. */
  help?: string;
  /** voluntary: questions about who you are that an employer may ask and you may leave (equal opportunity surveys, pronouns). */
  group: 'main' | 'voluntary';
}
/** feed: the hiring system's public job feed says it. page: read off its public application page. */
export interface ApplyForm {
  platform: string; applyUrl: string; from: 'feed' | 'page'; fields: FormField[]; readAt: IsoTime;
  /** The employer's board and the job on it, as the hiring system names them: how the extension knows a form is this one. */
  board?: string; job?: string;
}
/** unsupported: this hiring system shows its questions only on its own page. closed: the role is closed. failed: it did not answer just now. */
export type NoForm = 'unsupported' | 'closed' | 'failed';
/** What is known of one posting's application form. No form: `form` is null and `why` says which case. */
export interface PostingForm { id: number; platform: string; url: string; closed: boolean; /** As tracked_until in PostingDetail, when there is one. */ trackedUntil?: Day; form: ApplyForm | null; why: NoForm | null }

/** A company's careers page, for the browser to read roles from. */
export interface CareersPage { company: string; url: string; finalUrl: string | null; hash: string | null; changedOn: Day | null; status: string | null; chars: number | null }
export interface CareersPageText { company: string; url: string; finalUrl: string | null; hash: string; day: Day; text: string }

// ---------- a company's last twelve months (/api/companies/:id/history, scanner/src/intel.ts) ----------
export interface MonthTally { opened: number; reopened: number; closed: number }
export interface HistoryMonth extends MonthTally {
  /** YYYY-MM */
  month: string;
  state: 'before' | 'first' | 'missing' | 'partial' | 'full';
  inProgress: boolean;
  /** Roles already open at a board's first read. */
  inventory: number;
  byCat?: Record<string, MonthTally>;
  days: number;
  tracked: number;
  observed: number;
  read: number;
  partial: number;
  failed: number;
  assumed: number;
  none: number;
  before: number;
}
export interface HistoryRole {
  id: number;
  title: string;
  url: string | null;
  location: string | null;
  workplace: Workplace | null;
  cats: string[];
  posted: Day | null;
  firstSeen: Day;
  closedOn: Day | null;
  inventory: boolean;
  events: [day: Day, kind: string][];
  years: number | null;
  seniority: Seniority | null;
  skills: [key: string, quote: string][];
}
export interface CompanyHistory {
  asOf: Day;
  id: string;
  months: string[];
  window: { from: Day; to: Day; days: number };
  minSeasonalMonths: number;
  seasonality: null;
  tracked: boolean;
  start: Day | null;
  boards?: { platform: string; token: string; since: Day | null }[];
  days: [day: Day, state: string][];
  monthly: HistoryMonth[];
  last30: { from: Day; to: Day; opened: number; reopened: number; closed: number } | null;
  roles: HistoryRole[];
}

// ---------- small helpers ----------
/** An error with the HTTP status that came with it. */
export type StatusError = Error & { status?: number };

// ---------- a role, as the app's lists and buttons pass it around ----------
/** One job for the tracker and the job buttons (jobui.ts jobFrom makes them). Only what is known is set. */
export interface Job {
  id?: number | null;
  /** The tracker's own key, when the job comes from a record. */
  key?: string;
  title?: string | null;
  /** The company's id, or null when Borderless does not follow it. */
  company?: string | null;
  companyName?: string | null;
  url?: string | null;
  /** The link is the careers page's own, shared with its other roles (#141). */
  sharedUrl?: boolean;
  cats?: string[];
  platform?: string | null;
  location?: string | null;
  workplace?: string | null;
  source?: string | null;
  sourceName?: string | null;
  sourceLabel?: string | null;
  expiresAt?: IsoTime | null;
  /** The posting's words, when the caller has them. */
  jd?: string | null;
}
/** An open role in the browser: a row of /api/open with its companies and job system (run.ts loadOpen). */
export interface OpenRole {
  id: number;
  title: string;
  location: string | null;
  workplace: Workplace | null;
  firstSeen: Day;
  /** The employer's own day, or one counted back from "Posted 3 days ago" (postedApprox). Not there when neither is given. */
  posted?: Day | null;
  postedApprox?: boolean;
  hash: string;
  limit: { where: string } | null;
  companies: string[];
  platform: string | null;
  /** What it asks of you (`unread`: it has no text); null when the server does not say. */
  asks?: RoleAsks | null;
}
export type OpenRoles = OpenRole[] & { pages: OpenList['pages'] };

// ---------- what this browser keeps (store.ts) ----------
// Saved data may come from an older version or a backup file, so what is optional here may be missing.

/** Labels, scores and pages an AI service read for you, one per posting version. */
export interface AiLabel extends WorldwideLabel {
  regions: string[];
  timezone?: string;
  evidence?: string;
  note?: string | null;
  model?: string | null;
  server?: boolean;
  v?: string | null;
}
export interface Fit { score: number; summary: string; verdict: string; strengths: string[]; gaps: string[]; model?: string; at?: IsoTime }
/** A role an AI read off a careers page, with where it can be done from. */
export interface PageReadRole extends WorldwideLabel { title: string; regions: string[]; location?: string | null; team?: string | null; evidence?: string; url?: string | null }
export interface PageRead { roles: PageReadRole[]; note?: string; url: string; day: Day; model?: string; at: IsoTime }

/** 'withdrawn' is yours: you took the application back (#416). It is not an answer from the employer. */
export type Outcome = 'no_reply' | 'rejected' | 'interview' | 'offer' | 'withdrawn';
/** Why an employer said no, when they said (#407). The outcome is 'rejected' all the same. */
export type RejectWhy = 'region' | 'permit' | 'filled' | 'salary' | 'experience';
/** What the menu of outcomes holds: an outcome, or a no with its reason. */
export type OutcomePick = Outcome | '' | `rejected:${RejectWhy}`;
export type JobEventType = 'submitted' | 'follow_up' | Outcome;
/** Something that happened to an application; `at` is null when the time is not known. */
export interface JobEvent { type: JobEventType; at: IsoTime | null; /** Only on a rejection. */ why?: RejectWhy; /** Only on an interview: which round, in your words (#416). */ stage?: string }
/** More about an application, as you typed it or a file of yours gave it (#416). Nothing here is worked out or guessed. */
export interface AppAbout {
  seniority?: Seniority;
  /** What the employer told you, in their words or yours. */
  feedback?: string;
  /** The screening questions of the form, and what you answered. */
  screening?: string;
  /** Where you found or sent it: a job site, a referral. */
  via?: string;
  /** It came from a file you imported, then. */
  imported?: IsoTime;
}
export interface Reported { reason: string; at: IsoTime; issue?: string | null; number?: number | null; manual?: boolean; [more: string]: unknown }
/** Where an employer that is not on Borderless is found, as you gave it (#408). */
export interface CompanyLinks { website?: string; careers?: string }
/** What you did with one posting (tracker.ts). */
export interface JobRecord extends Omit<Job, 'jd'> {
  key: string;
  opened?: IsoTime;
  /** When an application made somewhere else was typed in: its appliedAt is only a day (#337). */
  addedAt?: IsoTime;
  /** When the running prep timer started, in ms; null while it is stopped. */
  prepAt?: number | null;
  prepMs?: number;
  prepStartedAt?: IsoTime;
  /** 'unknown' for a mark with no date. */
  appliedAt?: IsoTime | 'unknown';
  autoAppliedAt?: IsoTime;
  outcome?: Outcome;
  outcomeAt?: IsoTime;
  events?: JobEvent[];
  savedAt?: IsoTime;
  note?: string;
  followUp?: { due: Day };
  docs?: { resume?: string; cover?: string };
  companyLinks?: CompanyLinks;
  about?: AppAbout;
  askAt?: IsoTime;
  decision?: { reason: string; at: IsoTime };
  reported?: Reported;
  hiddenAt?: IsoTime;
}
export type OpenKind = 'apply' | 'read' | 'resume' | 'link' | (string & {});
/** How the app was used, for Analytics (#212). */
export interface Usage {
  hours: Record<string, number>;
  sessions: { s: number; e: number }[];
  feat: Record<string, number>;
  cos: Record<string, { n: number; at: IsoTime | null }>;
  search: { n: number; toView: number; at: number; counted?: boolean; days?: Record<Day, number> };
}
export interface ApplyFix { at?: IsoTime; keys?: string[]; done?: boolean; ordered?: boolean }
export interface TrackerData {
  jobs: Record<string, JobRecord>;
  opens: { at: IsoTime; key: string; kind: OpenKind }[];
  /** Seconds in use per day. */
  browse: Record<Day, number>;
  applyFix?: ApplyFix;
  usage?: Usage;
  /** Employers you hid, and how often one lets you apply (avoid.ts). */
  away: Record<string, { at: IsoTime }>;
  limits: Record<string, ApplyLimit>;
  rev?: number;
  by?: string;
}
export interface ApplyLimit { max: number; days: number }

/** Your marks on companies and roles. */
export interface Mine {
  watch: Record<string, boolean>;
  notes: Record<string, string>;
  hidden: Record<string, boolean>;
}
/** What `mine` held as well before #553, and older backups still do: your applications are in the tracker and your skills in the profile. Read once, and moved there. */
export interface LegacyMine { applied?: Record<string, boolean>; stack?: string[] }
export type DocKind = 'resume' | 'cover';
/** A résumé or letter (documents.ts); the file itself is under `docfile:<id>`. */
export interface Doc {
  id: string;
  name: string;
  kind: DocKind;
  type?: string;
  size: number;
  text: string;
  textFrom?: string | null;
  addedAt: IsoTime;
  updatedAt: IsoTime;
  forJob?: string | null;
  score?: number | null;
  /** Its parts, for the PDF, when it was made here. */
  resume?: ResumeParts;
  /** The most pages you wanted it to take, how many it does, and how close together it is set for that (#505). */
  pages?: number;
  took?: number;
  tight?: 0 | 1 | 2;
  /** The same for a cover letter written here (#335). */
  letter?: LetterParts;
  /** You changed it by hand since it was made. */
  edited?: boolean;
  general?: boolean;
  off?: boolean;
  noText?: string;
  /** The page header and footer of a Word file were read too (#469). */
  headers?: boolean;
  /** The web addresses behind words in the file, which its text does not show (#566). Not there: not looked for yet. */
  links?: DocLink[];
  missing?: string[];
  [more: string]: unknown;
}
/** A résumé in parts (resume-file.ts), as Customize résumé writes one. */
export interface ResumeParts {
  name: string;
  headline: string;
  contact: string[];
  summary: string;
  experience: { role: string; company: string; location: string; dates: string; bullets: string[] }[];
  skills: { group: string; items: string[] }[];
  education: string[];
  other: { title: string; items: string[] }[];
  /** Where the projects in `other` are (project-links.ts): the words that are the link, and its address (#566). */
  links?: ResumeLink[];
}
export interface ResumeLink { text: string; url: string }
/** An address behind words in an uploaded file: the words that are the link ('' when the file does not say which), and the line they are in. */
export interface DocLink { text: string; url: string; line: string }
/** A cover letter in parts (#335). `to`: the lines of the address, often only the company. */
export interface LetterParts { name: string; contact: string[]; date: string; to: string[]; greeting: string; body: string[]; closing: string }
export interface DraftPart { base: string | null; text: string }
/** Unsaved edits to one application's documents (workspace.ts). */
export interface Draft { resume: DraftPart; cover: DraftPart; posting?: string; at: IsoTime }

/** A Claude key sealed with this browser's own key (vault.ts). */
export interface Sealed { v: number; iv: Uint8Array<ArrayBuffer>; ct: ArrayBuffer }
export interface Settings { keyMode?: 'device' | 'session'; apiKey?: string; apiKeySealed?: Sealed; /** Small runs may start as the page opens (#376). */ autoRun?: boolean; [more: string]: unknown }

// ---------- the app's own state (companies.ts) ----------
/** The filters over the company list; a saved search keeps these (searches.ts). */
export interface Filters {
  q: string;
  fStatus: string;
  fCat: string;
  fTech: string;
  fSize: string;
  fRemote: string;
  fAts: string;
  fWatch: boolean;
  fHiring: boolean;
  /** Leaves out employers with no role listed for you: the grey rows (#421). */
  fListed: boolean;
  fAbroad: boolean;
  fStartup: boolean;
  /** Roles by what applying to them asks (effort.ts, #501): an employer shows when one of its roles passes all that are on. */
  fDiff: string;
  fDegree: string;
  fYears: string;
  fLetter: string;
  fTest: string;
  fTime: string;
  fMatch: string;
  fPlace: string;
  /** The most days ago it was posted (age.ts, #512). */
  fAge: string;
  /** Applications go to the employer's own board or careers page. */
  fDirect: boolean;
  sort: string;
}
/** What the page shows right now. */
export interface AppState extends Filters {
  view: string;
  /** The company in the panel. */
  sel: string | null;
  lim: number;
  dem: 'shown' | 'watch';
  hideApplied: boolean;
  showClosed: boolean;
  roleCat: string;
  /** The posting age picked in the company panel; null follows the one in the header. */
  roleAge: string | null;
  showReported: boolean;
  newsAll?: boolean;
  roleLim?: number;
}
/** A Pulse company with what the app works out once for its lists. */
export interface Company extends PulseCompany {
  sizeIdx: number;
  /** Your skills it uses, and a rough match from them. */
  overlap: string[];
  fit: number | null;
  monthTotals: number[] | null;
  recent3: number;
  /** The job systems applications go through. */
  ats: string[];
}
