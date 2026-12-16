// MCP job-search providers Borderless knows about (issue #95). Each preset says where the
// server is, which of its tools Borderless turns on by default, what its terms ask for, and who
// may use it. Details and quoted terms: docs/proposals/mcp/providers.md (checked 2026-12-16).
//
// audience:
//   'flag'  follows the research.mcp feature flag (owner only today; can open to members later)
//   'owner' always owner-only, whatever the flags say: terms unclear or restrictive for others
// Only read-only search tools are on by default. Account, payment, write and AI tools never are.
// cacheHours and retentionDays are Borderless's own conservative defaults, not numbers from the
// providers' terms (only Himalayas says how: remove jobs once they expire; Jobicy sets no limit).

export const PRESETS = [
  {
    id: 'himalayas', name: 'Himalayas', url: 'https://mcp.himalayas.app/mcp', audience: 'flag',
    tools: ['search_jobs', 'get_job_details', 'search_companies', 'get_correct_country_name'],
    terms: 'Terms §30A allow use of the MCP server within its documented rate limits by an agent acting for one person, with no bulk collection or republishing. Credit and link Himalayas.',
    termsUrl: 'https://himalayas.app/terms', attribution: 'via Himalayas', link: 'https://himalayas.app',
    cacheHours: 24, retentionDays: 30, geo: 'good',
  },
  {
    id: 'jobicy', name: 'Jobicy', url: 'https://jobicy.com/mcp', audience: 'flag',
    tools: ['search_jobs', 'get_job', 'search_companies'],
    terms: 'Commercial use, caching and AI processing are allowed. Credit Jobicy as the source and keep its job links.',
    termsUrl: 'https://jobicy.com/terms-and-conditions', attribution: 'via Jobicy', link: 'https://jobicy.com',
    cacheHours: 24, retentionDays: 90, geo: 'medium',
  },
  {
    id: 'hiringcafe', name: 'HiringCafe', url: 'https://hiringcafe.com/api/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job_details'],
    terms: 'Terms could not be read (the pages block automated access). Owner-only until they are confirmed.',
    termsUrl: 'https://hiringcafe.com/terms-and-conditions', attribution: 'via HiringCafe', link: 'https://hiringcafe.com',
    cacheHours: 24, retentionDays: 7, geo: 'weak',
  },
  {
    id: 'jobradar', name: 'JobRadar', url: 'https://jobradar.ai/v1/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job', 'locations_suggest'],
    terms: 'No terms page exists. Owner-only. A free JobRadar key in the URL (?key=) gives its own limit of 1,000 jobs a month instead of the shared per-IP limit.',
    termsUrl: 'https://jobradar.ai/mcp', attribution: 'via JobRadar', link: 'https://jobradar.ai',
    cacheHours: 24, retentionDays: 7, geo: 'medium',
  },
  {
    id: 'workable', name: 'Workable Jobs', url: 'https://jobs.workable.com/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job'],
    terms: 'Licence is "only for the purpose of looking for a job and applying". Owner-only, for your own job search. Replies are large (about 256 KB a search), which costs tokens.',
    termsUrl: 'https://jobs.workable.com/terms', attribution: 'via Workable', link: 'https://jobs.workable.com',
    cacheHours: 24, retentionDays: 7, geo: 'weak',
  },
  {
    id: 'devglobaljobs', name: 'Dev Global Jobs', url: 'https://devglobaljobs.com/api/v1/mcp', audience: 'owner',
    tools: ['search_jobs', 'get_job', 'job_is_open'],
    terms: 'Its API is for internal, research and non-commercial use and asks for "Powered by Dev Global Jobs". MCP is not named. Owner-only.',
    termsUrl: 'https://devglobaljobs.com/terms', attribution: 'Powered by Dev Global Jobs', link: 'https://devglobaljobs.com',
    cacheHours: 24, retentionDays: 7, geo: 'weak',
  },
];

/** Tools that are never turned on, even when a server marks them read-only: they touch an
 *  account, money, applications or another AI. */
export const NEVER = /(^|_)(my|apply|application|applications|checkout|payment|pay|purchase|subscribe|save|skip|withdraw|update|delete|remove|post|create|send|message|submit|join|waitlist|feedback|generate|ask|prepare|login|auth)(_|$)/i;

export const presetById = (id) => PRESETS.find((p) => p.id === id) ?? null;
