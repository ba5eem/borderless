// Job-title normalization, seniority, and occupational family detection.
import type { OnetData } from '../types.ts';

export const TITLE_ABBREV: [RegExp, string][] = [
  [/\bsr\.?(?=\s|$)/gi, 'senior'], [/\bjr\.?(?=\s|$)/gi, 'junior'], [/\bmgr\.?(?=\s|$)/gi, 'manager'], [/\bdir\.?(?=\s|$)/gi, 'director'],
  [/\beng\.?(?=\s|$)/gi, 'engineer'], [/\bengr\.?(?=\s|$)/gi, 'engineer'], [/\bdev\.?(?=\s|$)/gi, 'developer'], [/\bswe\b/gi, 'software engineer'], [/\bsde\b/gi, 'software development engineer'],
  [/\bsre\b/gi, 'site reliability engineer'], [/\bqa\b/gi, 'quality assurance'], [/\bvp\b/gi, 'vice president'], [/\bsvp\b/gi, 'senior vice president'], [/\bevp\b/gi, 'executive vice president'],
  [/\bcto\b/gi, 'chief technology officer'], [/\bceo\b/gi, 'chief executive officer'], [/\bcfo\b/gi, 'chief financial officer'], [/\bcoo\b/gi, 'chief operating officer'], [/\bcio\b/gi, 'chief information officer'], [/\bciso\b/gi, 'chief information security officer'], [/\bcmo\b/gi, 'chief marketing officer'],
  [/\bpm\b/gi, 'product manager'], [/\btpm\b/gi, 'technical program manager'], [/\bba\b/gi, 'business analyst'], [/\bux\b/gi, 'user experience'], [/\bui\b/gi, 'user interface'], [/\bhr\b/gi, 'human resources'], [/\bit\b/g, 'information technology'],
  [/\badmin\b/gi, 'administrator'], [/\basst\.?(?=\s|$)/gi, 'assistant'], [/\bassoc\.?(?=\s|$)/gi, 'associate'], [/\bcoord\.?(?=\s|$)/gi, 'coordinator'], [/\bspec\.?(?=\s|$)/gi, 'specialist'], [/\btech\b/gi, 'technician'],
  [/\brn\b/gi, 'registered nurse'], [/\blpn\b/gi, 'licensed practical nurse'], [/\bsdr\b/gi, 'sales development representative'], [/\bbdr\b/gi, 'business development representative'], [/\bae\b/gi, 'account executive'], [/\bcsm\b/gi, 'customer success manager'],
  [/\bml\b/gi, 'machine learning'], [/\bai\b/gi, 'artificial intelligence'], [/\bfe\b/gi, 'frontend'], [/\bbe\b/g, 'backend'], [/\bfull[- ]stack\b/gi, 'fullstack'], [/\bfront[- ]end\b/gi, 'frontend'], [/\bback[- ]end\b/gi, 'backend'], [/\bdevops\b/gi, 'devops'],
];

export const SENIORITY = [
  { level: 'intern', rank: 0, re: /\b(intern|internship|trainee|apprentice|co-?op|working student|werkstudent|praktikant)\b/i },
  { level: 'entry', rank: 1, re: /\b(junior|jr|entry[- ]level|graduate|associate(?! (director|vice|professor|dean|partner))|level i\b|\bi$|new grad|assistant(?! (manager|director|professor)))\b/i },
  { level: 'mid', rank: 2, re: /\b(mid[- ]level|intermediate|level ii\b|\bii$)\b/i },
  { level: 'senior', rank: 3, re: /\b(senior|sr|level iii\b|\biii$|experienced)\b/i },
  { level: 'staff', rank: 4, re: /\b(staff|principal|distinguished|fellow|architect|level iv\b|\biv$)\b/i },
  { level: 'lead', rank: 4, re: /\b(lead|team lead|tech lead|technical lead|head of|supervisor|foreman|charge nurse)\b/i },
  { level: 'manager', rank: 5, re: /\b(manager|management|engineering manager)\b/i },
  { level: 'director', rank: 6, re: /\b(director|head|senior manager)\b/i },
  { level: 'executive', rank: 7, re: /\b(vp|vice president|chief|cxo|cto|ceo|cfo|coo|cio|ciso|cmo|president|founder|co-founder|owner|partner|managing director|general manager|executive director)\b/i },
];

export const MANAGEMENT_RE = /\b(manager|director|head of|vp|vice president|chief|supervisor|team lead|people lead|managing|superintendent|foreman|principal investigator)\b/i;

export const TITLE_WORDS = /\b(engineer|developer|programmer|architect|analyst|scientist|manager|director|lead|head|designer|consultant|specialist|administrator|coordinator|associate|assistant|officer|executive|representative|technician|intern|nurse|teacher|instructor|professor|lecturer|researcher|accountant|auditor|controller|recruiter|writer|editor|strategist|planner|supervisor|operator|mechanic|electrician|welder|carpenter|plumber|driver|clerk|cashier|agent|advisor|adviser|counselor|therapist|physician|pharmacist|attorney|lawyer|paralegal|economist|statistician|marketer|producer|artist|photographer|tutor|fellow|founder|co-founder|owner|president|partner|vp|cto|ceo|cfo|coo|cio|swe|sre|sde|devops|tester|qa|support|trainee|apprentice|chef|cook|server|bartender|receptionist|secretary|buyer|merchandiser|estimator|inspector|surveyor|draftsman|drafter|machinist|assembler|technologist|hygienist|paramedic|emt|caregiver|aide|librarian|curator|translator|interpreter|stylist|bookkeeper|underwriter|actuary|broker|banker|trader|teller|investigator|guard|firefighter|soldier|sergeant|lieutenant|captain|commander|volunteer|ambassador|mentor|coach|trainer|facilitator|scrum master|product owner|evangelist|advocate|steward)s?\b/i;

export const COMPANY_SUFFIX = /\b(inc|inc\.|incorporated|llc|l\.l\.c\.|ltd|ltd\.|limited|corp|corp\.|corporation|co\.|company|gmbh|ag|s\.a\.|sa|s\.a\.s|sas|s\.l\.|srl|s\.r\.l\.|bv|b\.v\.|nv|plc|pty|pty ltd|oy|ab|as|a\/s|kk|k\.k\.|pte|pte\. ltd\.|group|holdings|technologies|technology|labs|systems|solutions|software|consulting|partners|associates|agency|studio|studios|university|college|institute|hospital|clinic|bank|foundation|ventures|capital|media|networks|services|enterprises|industries|international|global)\b/i;

export function normalizeTitle(t: string) {
  let s = ' ' + t.replace(/[()]/g, ' ').replace(/[,/|]+/g, ' ') + ' ';
  for (const [re, rep] of TITLE_ABBREV) s = s.replace(re, rep);
  return s.toLowerCase().replace(/[^a-z0-9+# ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Remove seniority/level words to get the "core" functional title.
export function coreTitle(t: string) {
  return normalizeTitle(t)
    .replace(/\b(senior|junior|staff|principal|lead|head of|chief|associate|assistant|entry level|mid level|intermediate|intern|trainee|level|graduate|new grad|distinguished|fellow|i{1,3}|iv|v|1|2|3|4|5)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function seniorityOf(title: string | null | undefined): { level: string; rank: number | null } | null {
  if (!title) return null;
  const t = normalizeTitle(title);
  let best: (typeof SENIORITY)[number] | null = null;
  for (const s of SENIORITY) if (s.re.test(t) && (!best || s.rank > best.rank)) best = s;
  return best ? { level: best.level, rank: best.rank } : { level: 'unspecified', rank: null };
}

// Equivalent title families (functional equivalence, not seniority).
export const TITLE_FAMILIES = [
  ['software engineer', 'software developer', 'software development engineer', 'programmer', 'application developer', 'applications developer', 'developer', 'coder', 'software engineer ii', 'member of technical staff', 'web developer', 'fullstack developer', 'fullstack engineer', 'backend engineer', 'backend developer', 'frontend engineer', 'frontend developer', 'mobile developer', 'mobile engineer', 'ios developer', 'android developer', 'javascript developer', 'node js developer', 'react developer', 'python developer', 'java developer', 'net developer', 'ruby developer', 'php developer', 'golang developer', 'systems engineer'],
  ['data scientist', 'machine learning engineer', 'applied scientist', 'research scientist', 'data science'],
  ['data analyst', 'business intelligence analyst', 'bi analyst', 'analytics analyst', 'reporting analyst', 'business analyst', 'insights analyst'],
  ['data engineer', 'analytics engineer', 'etl developer', 'big data engineer', 'data platform engineer'],
  ['devops engineer', 'site reliability engineer', 'platform engineer', 'infrastructure engineer', 'cloud engineer', 'systems administrator', 'build engineer', 'release engineer'],
  ['security engineer', 'security analyst', 'information security analyst', 'cybersecurity analyst', 'cybersecurity engineer', 'soc analyst', 'penetration tester', 'security consultant'],
  ['product manager', 'product owner', 'technical product manager', 'product lead'],
  ['project manager', 'program manager', 'project coordinator', 'delivery manager', 'technical program manager', 'scrum master'],
  ['engineering manager', 'software engineering manager', 'development manager', 'head of engineering', 'director of engineering'],
  ['ux designer', 'ui designer', 'product designer', 'user experience designer', 'user interface designer', 'interaction designer', 'ux ui designer', 'visual designer', 'web designer'],
  ['quality assurance engineer', 'qa engineer', 'test engineer', 'software tester', 'sdet', 'software development engineer in test', 'quality assurance analyst', 'automation engineer'],
  ['registered nurse', 'staff nurse', 'clinical nurse', 'nurse'],
  ['teacher', 'educator', 'instructor', 'classroom teacher', 'lecturer'],
  ['account executive', 'sales representative', 'sales executive', 'account manager', 'business development manager', 'sales manager'],
  ['marketing manager', 'digital marketing manager', 'growth marketing manager', 'marketing specialist', 'marketing coordinator'],
  ['accountant', 'staff accountant', 'senior accountant', 'financial accountant', 'cost accountant'],
  ['financial analyst', 'fp a analyst', 'finance analyst', 'investment analyst'],
  ['customer success manager', 'customer success specialist', 'client success manager', 'account manager'],
  ['customer support specialist', 'customer service representative', 'support specialist', 'technical support specialist', 'customer support representative', 'help desk technician', 'it support specialist'],
  ['recruiter', 'talent acquisition specialist', 'talent partner', 'technical recruiter', 'sourcer'],
  ['operations manager', 'operations director', 'general manager', 'business operations manager'],
];

const FAMILY_INDEX = new Map<string, number[]>();
TITLE_FAMILIES.forEach((fam, i) => fam.forEach((t) => { if (!FAMILY_INDEX.has(t)) FAMILY_INDEX.set(t, []); FAMILY_INDEX.get(t)!.push(i); }));

export function titleFamilies(t: string) {
  const core = coreTitle(t);
  const hits = new Set(FAMILY_INDEX.get(core) || []);
  if (!hits.size) {
    // longest family member contained in title
    for (const [k, v] of FAMILY_INDEX) if (k.split(' ').length >= 2 && (' ' + core + ' ').includes(' ' + k + ' ')) v.forEach((x) => hits.add(x));
  }
  return [...hits];
}

// O*NET occupation lookup (index from src/data/onet.json). Returns codes.
export function onetCodes(onet: OnetData | null, title: string | null): string[] {
  if (!onet || !title) return [];
  const n = normalizeTitle(title);
  const plain = title.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
  for (const key of [plain, n, coreTitle(title)]) if (onet.titles[key]) return onet.titles[key];
  return [];
}
