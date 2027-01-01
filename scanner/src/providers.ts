// MCP job-search providers Borderless knows about (issue #95). Each preset says where the
// server is, which of its tools Borderless turns on by default, what its terms ask for, and who
// may use it. Details and quoted terms: docs/proposals/mcp/providers.md (checked 2026-12-16).
//
// audience:
//   'flag'  follows the research.mcp feature flag (open to everyone since #282, with their own key)
//   'owner' always owner-only, whatever the flags say: terms unclear or restrictive for others
// Only read-only search tools are on by default. Account, payment, write and AI tools never are.
// `reviewed` is every tool of a preset that may be turned on at all: public job and company
// lookups, checked by hand against its tools/list (docs/proposals/mcp/tools/). Anything else a
// preset offers, such as profile, inbox or billing tools, stays off whatever the read-only toggle says.
// cacheHours and retentionDays are Borderless's own conservative defaults, not numbers from the
// providers' terms (only Himalayas says how: remove jobs once they expire; Jobicy sets no limit).
// `compat` is what the probe of 2026-12-16 saw (docs/proposals/mcp/providers.md): the server's
// name, its reply framing, sign-in, how its search pages, and whether its terms could be read.
// Connection tests compare against it (compat.ts); a difference is shown for review, not trusted.
// A new preset needs documented terms, coverage the current set lacks, and someone to maintain
// it (docs/proposals/mcp/providers.md, "Adding a provider"); none is added until the six are reviewed.

export interface Preset {
  id: string;
  name: string;
  url: string;
  audience: 'flag' | 'owner';
  tools: string[];
  reviewed: string[];
  terms: string;
  termsUrl: string;
  attribution: string;
  link: string;
  cacheHours: number;
  retentionDays: number;
  geo: 'good' | 'medium' | 'weak';
  compat: { server: string; transport: 'sse' | 'json'; auth: string; paging: string; terms: string; checked: string };
}

export const PRESETS: Preset[] = [
  {
    id: 'himalayas', name: 'Himalayas', url: 'https://mcp.himalayas.app/mcp', audience: 'flag',
    tools: ['search_jobs', 'get_job_details', 'search_companies', 'get_correct_country_name'],
    reviewed: ['search_jobs', 'get_jobs', 'get_job_details', 'get_related_jobs', 'search_companies', 'get_companies', 'get_company_details', 'get_correct_country_name'],
    terms: 'Terms §30A allow use of the MCP server within its documented rate limits by an agent acting for one person, with no bulk collection or republishing. Credit and link Himalayas.',
    termsUrl: 'https://himalayas.app/terms', attribution: 'via Himalayas', link: 'https://himalayas.app',
    cacheHours: 24, retentionDays: 30, geo: 'good',
    compat: { server: 'Himalayas Remote Jobs MCP Server', transport: 'sse', auth: 'none', paging: 'page number', terms: 'documented', checked: '2026-12-16' },
  },
  {
    id: 'jobicy', name: 'Jobicy', url: 'https://jobicy.com/mcp', audience: 'flag',
    tools: ['search_jobs', 'get_job', 'search_companies'],
    reviewed: ['search_jobs', 'get_jobs', 'get_job', 'get_jobs_by_ids', 'get_similar_jobs', 'get_job_statuses', 'search_companies', 'get_company', 'get_company_jobs', 'resolve_taxonomy', 'list_taxonomies', 'get_taxonomies'],
    terms: 'Commercial use, caching and AI processing are allowed. Credit Jobicy as the source and keep its job links.',
    termsUrl: 'https://jobicy.com/terms-and-conditions', attribution: 'via Jobicy', link: 'https://jobicy.com',
    cacheHours: 24, retentionDays: 90, geo: 'medium',
    compat: { server: 'Jobicy Remote Jobs', transport: 'sse', auth: 'none', paging: 'cursor', terms: 'documented', checked: '2026-12-16' },
  },
  {
    id: 'hiringcafe', name: 'HiringCafe', url: 'https://hiringcafe.com/api/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job_details'],
    reviewed: ['search_jobs', 'get_job_details'],
    terms: 'Terms could not be read (the pages block automated access). Owner-only until they are confirmed.',
    termsUrl: 'https://hiringcafe.com/terms-and-conditions', attribution: 'via HiringCafe', link: 'https://hiringcafe.com',
    cacheHours: 24, retentionDays: 7, geo: 'weak',
    compat: { server: 'hiringcafe', transport: 'json', auth: 'none', paging: 'none (limit up to 25)', terms: 'unclear', checked: '2026-12-16' },
  },
  {
    id: 'jobradar', name: 'JobRadar', url: 'https://jobradar.ai/v1/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job', 'locations_suggest'],
    reviewed: ['search_jobs', 'get_job', 'companies_suggest', 'locations_suggest'],
    terms: 'No terms page exists. Owner-only. A free JobRadar key in the URL (?key=) gives its own limit of 1,000 jobs a month instead of the shared per-IP limit.',
    termsUrl: 'https://jobradar.ai/mcp', attribution: 'via JobRadar', link: 'https://jobradar.ai',
    cacheHours: 24, retentionDays: 7, geo: 'medium',
    compat: { server: 'jobradar', transport: 'json', auth: 'optional key in the address', paging: 'cursor', terms: 'none found', checked: '2026-12-16' },
  },
  {
    id: 'workable', name: 'Workable Jobs', url: 'https://jobs.workable.com/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job'],
    reviewed: ['search_jobs', 'get_job', 'get_company', 'get_job_locations'],
    terms: 'Licence is "only for the purpose of looking for a job and applying". Owner-only, for your own job search. Replies are large (about 256 KB a search), which costs tokens.',
    termsUrl: 'https://jobs.workable.com/terms', attribution: 'via Workable', link: 'https://jobs.workable.com',
    cacheHours: 24, retentionDays: 7, geo: 'weak',
    compat: { server: 'workable-jobs', transport: 'sse', auth: 'none', paging: 'cursor (pageToken)', terms: 'unclear', checked: '2026-12-16' },
  },
  {
    id: 'devglobaljobs', name: 'Dev Global Jobs', url: 'https://devglobaljobs.com/api/v1/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job', 'job_is_open'],
    reviewed: ['search_jobs', 'get_job', 'job_is_open', 'similar_jobs', 'employer_jobs'],
    terms: 'Its API is for internal, research and non-commercial use and asks for "Powered by Dev Global Jobs". MCP is not named. Owner-only.',
    termsUrl: 'https://devglobaljobs.com/terms', attribution: 'Powered by Dev Global Jobs', link: 'https://devglobaljobs.com',
    cacheHours: 24, retentionDays: 7, geo: 'weak',
    compat: { server: 'dev-global-jobs', transport: 'json', auth: 'none', paging: 'offset', terms: 'unclear', checked: '2026-12-16' },
  },
];

/** Tools that are never turned on, even when a server marks them read-only: they touch an
 *  account, money, applications or another AI. */
const NEVER = /(^|_)(my|apply|application|applications|checkout|payment|pay|purchase|subscribe|billing|save|saved|skip|withdraw|update|delete|remove|post|create|send|message|messages|reply|submit|join|waitlist|feedback|generate|ask|prepare|login|auth|add|import|upload|mark|set|edit|use|start|cancel|invite|accept|decline|follow|verification|profile|account|inbox|notifications|conversation|conversations|documents?|headshots?)(_|$)/i;
/** Servers write names their own way: submit_application, submit-application, jobs.apply, applyToJob (#453). */
export const neverAllowed = (tool: string): boolean => NEVER.test(tool
  .replace(/[\p{Ll}\d](?=\p{Lu})|\p{Lu}(?=\p{Lu}\p{Ll})|\p{L}(?=\d)|\d(?=\p{L})/gu, '$&_')
  .replace(/[^\p{L}\d]+/gu, '_'));

export const presetById = (id: string | null | undefined): Preset | null => PRESETS.find((p) => p.id === id) ?? null;
