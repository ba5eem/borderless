// Versioned ATS provider profiles. Only facts verified against public vendor
// documentation are recorded as provider behavior. Everything else is "unverified".
// Detecting a provider never reveals an employer's screening configuration.
import type { Provider } from '../types.ts';

export const PROVIDER_PROFILES_VERSION = '2026-12-15';
const V = '2026-12-15';

export const PROVIDERS: Record<string, Provider> = {
  generic: { id: 'generic', name: 'Unknown / generic ATS', verified: false, facts: [], notes: ['No provider-specific behavior is assumed. Checks use general extraction evidence only.'] },
  greenhouse: {
    id: 'greenhouse', name: 'Greenhouse', hosts: [/(^|\.)greenhouse\.io$/i], verified: true,
    facts: [
      { key: 'parse_size_limit', value: 2.5 * 1024 * 1024, text: 'Greenhouse Recruiting can\'t parse resumes larger than 2.5MB.', source: 'https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse', verifiedAt: V, kind: 'parsing_limit' },
      { key: 'parse_failures', text: 'Documented causes of unsuccessful parses include graphics/photos/word art; complex resumes with tables, headers and footers; name and contact information in the header, footer or a text box; columned layouts; spaces between letters; company names without identifiers such as Inc., Co., LTD or LLC; incomplete job titles; resumes uploaded as an image.', source: 'https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse', verifiedAt: V, kind: 'parsing_limitations' },
      { key: 'boolean', text: 'Full Text Search supports AND, OR, NOT, quoted phrases, parentheses and the * wildcard. Smart quotes are not compatible with Boolean search.', source: 'https://support.greenhouse.io/hc/en-us/articles/202360199-Search-candidates-using-Boolean-queries', verifiedAt: V, kind: 'search', operators: ['AND', 'OR', 'NOT', '"phrase"', '( )', '*'] },
      { key: 'application_rules', text: 'Application rules (Auto-Tag; Auto-Advance and Auto-Reject on Plus/Pro tiers) act on responses to custom application questions; up to five custom questions can be joined with AND conditions.', source: 'https://support.greenhouse.io/hc/en-us/articles/203105595-Application-rules-overview', verifiedAt: V, kind: 'screening' },
    ],
    acceptedFormats: { text: 'Documentation mentions .docx and .pdf as examples; no complete list was found.', formats: null },
  },
  workable: {
    id: 'workable', name: 'Workable', hosts: [/(^|\.)workable\.com$/i], verified: true,
    facts: [
      { key: 'boolean', text: 'Advanced search: AND is the default operator; OR; NOT as a prefix; quotes for exact match; trailing * for prefix queries; parentheses for precedence. Fuzzy matching is applied by default. Search covers the resume file, work experience, skills, application form questions and keywords (not comments or custom fields).', source: 'https://help.workable.com/hc/en-us/articles/6058530293015-How-do-I-run-an-advanced-boolean-search-for-candidates', verifiedAt: V, kind: 'search', operators: ['AND (default)', 'OR', 'NOT', '"phrase"', '( )', 'prefix*'] },
      { key: 'knockout', text: 'Knock-out (auto-disqualify) questions are supported only for Yes/No questions; a "No" answer to any of them disqualifies. Disqualified candidates still receive a confirmation email.', source: 'https://help.workable.com/hc/en-us/articles/115012238688-Auto-disqualify-candidates-using-application-form-questions', verifiedAt: V, kind: 'screening' },
    ],
  },
  lever: { id: 'lever', name: 'Lever', hosts: [/(^|\.)lever\.co$/i], verified: false, facts: [], notes: ['Lever help-center articles on resume parsing and candidate search could not be retrieved for verification (JavaScript-rendered pages). No Lever-specific rules are applied.'], sourcesTried: ['https://help.lever.co/s/article/Understanding-Resume-Parsing', 'https://help.lever.co/s/article/Searching-the-Database-for-Candidates'] },
  ashby: { id: 'ashby', name: 'Ashby', hosts: [/(^|\.)ashbyhq\.com$/i], verified: false, facts: [] },
  workday: { id: 'workday', name: 'Workday', hosts: [/myworkdayjobs\.com$/i, /(^|\.)workday\.com$/i], verified: false, facts: [] },
  taleo: { id: 'taleo', name: 'Oracle Taleo', hosts: [/(^|\.)taleo\.net$/i], verified: false, facts: [] },
  icims: { id: 'icims', name: 'iCIMS', hosts: [/(^|\.)icims\.com$/i], verified: false, facts: [] },
  successfactors: { id: 'successfactors', name: 'SAP SuccessFactors', hosts: [/successfactors\.(com|eu)$/i, /(^|\.)jobs\.sap\.com$/i], verified: false, facts: [] },
  smartrecruiters: { id: 'smartrecruiters', name: 'SmartRecruiters', hosts: [/(^|\.)smartrecruiters\.com$/i], verified: false, facts: [] },
  jobvite: { id: 'jobvite', name: 'Jobvite', hosts: [/(^|\.)jobvite\.com$/i], verified: false, facts: [] },
  bamboohr: { id: 'bamboohr', name: 'BambooHR', hosts: [/(^|\.)bamboohr\.com$/i], verified: false, facts: [] },
  jazzhr: { id: 'jazzhr', name: 'JazzHR', hosts: [/(^|\.)applytojob\.com$/i, /(^|\.)jazzhr\.com$/i], verified: false, facts: [] },
  breezy: { id: 'breezy', name: 'Breezy HR', hosts: [/(^|\.)breezy\.hr$/i], verified: false, facts: [] },
  recruitee: { id: 'recruitee', name: 'Recruitee', hosts: [/(^|\.)recruitee\.com$/i], verified: false, facts: [] },
  teamtailor: { id: 'teamtailor', name: 'Teamtailor', hosts: [/(^|\.)teamtailor\.com$/i], verified: false, facts: [] },
  bullhorn: { id: 'bullhorn', name: 'Bullhorn', hosts: [/(^|\.)bullhornstaffing\.com$/i, /(^|\.)bullhorn\.com$/i], verified: false, facts: [] },
  ukg: { id: 'ukg', name: 'UKG (UltiPro)', hosts: [/(^|\.)ultipro\.com$/i, /(^|\.)ukg\.net$/i], verified: false, facts: [] },
  adp: { id: 'adp', name: 'ADP Recruiting', hosts: [/workforcenow\.adp\.com$/i, /recruiting\.adp\.com$/i], verified: false, facts: [] },
  zoho: { id: 'zoho', name: 'Zoho Recruit', hosts: [/zohorecruit\.(com|eu|in)$/i], verified: false, facts: [] },
  rippling: { id: 'rippling', name: 'Rippling', hosts: [/ats\.rippling\.com$/i], verified: false, facts: [] },
};

export function detectProvider(url: string | null | undefined) {
  if (!url) return { provider: PROVIDERS.generic, confidence: 0, evidence: 'No application URL provided.' };
  let host: string;
  try { host = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).hostname.toLowerCase(); } catch { return { provider: PROVIDERS.generic, confidence: 0, evidence: 'Unparseable URL.' }; }
  for (const p of Object.values(PROVIDERS)) for (const re of p.hosts || []) if (re.test(host)) return { provider: p, confidence: 0.95, evidence: `Host ${host} matches ${p.name}.` };
  return { provider: PROVIDERS.generic, confidence: 0, evidence: `Host ${host} is not a recognized ATS domain. Company career sites may embed an ATS that cannot be identified from the URL.` };
}

export function providerFact(provider: Provider | null, key: string) { return provider?.facts?.find((f) => f.key === key) || null; }
