// Facts read from a job posting without AI (issues #82, #83): years of experience asked for,
// seniority, salary, employment type, and whether "remote" is limited to a country or region.
// Rules and word lists only. Shared by the scanner (which stores the result with each posting)
// and the browser (for roles that come from elsewhere, like HiringCafe).

import { EXCLUDE_SPLIT, NAME_TO, openLine, placeOf, placesIn, REGIONS } from './places.ts';
export { PLACE_WORDS } from './places.ts';
import type { Employment, JobFacts, RemoteLimit, Salary, Seniority, Workplace } from './types.ts';

export const FACTS_VERSION = 4;

const WORLDWIDE = /\b(anywhere in the world|work from anywhere|worldwide|globally|global remote|remote[- ]global|any country|any location|fully distributed across the (?:world|globe)|from anywhere)\b/i;

const PLACE = `(?:the )?((?:${NAME_TO.flatMap(([, n]) => n).concat(Object.values(REGIONS).flat()).sort((a, b) => b.length - a.length).join('|')}))`;
// Sentences that tie a remote role to a place. "us" is only trusted in capitals (US, U.S.), so
// "join us in…" is not read as the United States.
const LIMIT_RULES = [
  new RegExp(`\\bremote\\s*(?:\\(|[-–—:,]|\\s)\\s*(?:within|in|from|across|throughout|based in|only in|inside)\\s+${PLACE}\\b`, 'i'),
  new RegExp(`\\b(?:must|should|need to|will need to|required to|are required to)\\s+(?:be\\s+)?(?:located|based|living|reside|residing|live|a resident)\\s+(?:in|within)\\s+${PLACE}\\b`, 'i'),
  new RegExp(`\\b(?:candidates|applicants|employees|you)\\s+(?:must\\s+)?(?:located|based|residing|living)\\s+in\\s+${PLACE}\\b`, 'i'),
  new RegExp(`\\b(?:only|exclusively)\\s+(?:open to|hiring|accepting applications from|considering)\\s+(?:candidates\\s+|applicants\\s+|people\\s+)?(?:located\\s+|based\\s+|residing\\s+)?(?:in|from|within)\\s+${PLACE}\\b`, 'i'),
  new RegExp(`\\b(?:legally\\s+)?(?:authori[sz]ed|eligible|permitted)\\s+to\\s+work\\s+(?:in|for)\\s+${PLACE}\\b`, 'i'),
  new RegExp(`\\b${PLACE}[- ]based\\s+(?:remote|candidates|applicants|role|position|employees)\\b`, 'i'),
  new RegExp(`\\bremote\\s*,?\\s*${PLACE}\\s*(?:only)\\b`, 'i'),
  new RegExp(`\\bthis (?:role|position|job) is (?:only )?(?:open|available) (?:to candidates )?(?:in|within) ${PLACE}\\b`, 'i'),
];
// The rules above that say who can apply, rather than where some people are.
const RULE_FOR_ALL = new Set([1, 3, 4, 6, 7]);
const LOOKS_LIKE_US_PRONOUN = /^us$/;

function sentenceAround(text: string, i: number, len: number) {
  const start = Math.max(text.lastIndexOf('.', i) + 1, text.lastIndexOf('\n', i) + 1, i - 120);
  let end = text.slice(i + len).search(/[.\n]/);
  end = end < 0 ? Math.min(text.length, i + len + 120) : Math.min(i + len + end + 1, i + len + 160);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

/** What a posting says, as far as it is known. */
export interface PostingWords { title?: string | null; location?: string | null; workplace?: Workplace | null; description?: string | null }

/**
 * Whether a remote role is limited to a place, and the words that say so:
 * { scope: 'country' | 'region', where, quote, from: 'location' | 'description' } or null.
 */
export function remoteLimit({ location = '', workplace = null, description = '' }: PostingWords = {}): RemoteLimit | null {
  const loc = String(location || '').trim();
  const desc = String(description || '');
  const open = openLine(loc);
  // The location field first: "Remote - US", "US Remote", "Massachusetts Remote", "Remote (Canada)", or a city.
  if (loc && !open) {
    // "Remote, excluding US" is not limited to the US: only what comes before is a place to be.
    const parts = loc.split(EXCLUDE_SPLIT)[0].split(/[;|/]|\s+or\s+/i).map((s) => s.trim()).filter(Boolean);
    const found = new Map();
    for (const part of parts) {

      for (const p of placesIn(part)) found.set(p.where, p);
    }
    if (found.size === 1) { const [p] = found.values(); return { scope: p.kind, where: p.where, quote: loc, from: 'location' }; }
    if (found.size > 1) return { scope: 'region', where: [...found.keys()].join(', '), quote: loc, from: 'location' };
  }
  if (desc) {
    if (WORLDWIDE.test(desc) && !/\b(?:not|isn't|is not)\s+(?:open\s+)?(?:worldwide|globally)\b/i.test(desc)) {
      // Says worldwide somewhere; still trust an explicit "must be located in" over it.
      if (![0, 1, 3, 4].some((i) => LIMIT_RULES[i].test(desc))) return null;
    }
    for (const [i, re] of LIMIT_RULES.entries()) {
      // A location line that says worldwide is only overruled by words that set a rule, not by
      // "candidates based in the US are paid…" (#370).
      if (open && !RULE_FOR_ALL.has(i)) continue;
      const m = re.exec(desc);
      if (!m) continue;
      const word = m[1];
      if (LOOKS_LIKE_US_PRONOUN.test(word.toLowerCase()) && !/^(US|U\.S\.)$/.test(word)) continue;
      const p = placeOf(word);
      if (!p) continue;
      return { scope: p.kind, where: p.where, quote: sentenceAround(desc, m.index, m[0].length), from: 'description' };
    }
  }
  return null;
}

const NUM_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 };
const N = `(\\d{1,2}|${Object.keys(NUM_WORDS).join('|')})`;
const YEARS_RES = [
  new RegExp(`\\b${N}\\s*(?:\\+|plus)?\\s*(?:[-–—]|to)\\s*${N}\\s*\\+?\\s*years?(?:'|’)?\\s*(?:of\\s+)?(?:[a-z/,-]+\\s+){0,5}?(?:experience|exp\\b)`, 'i'),
  new RegExp(`\\b(?:at least|minimum(?: of)?|min\\.?|over|more than)\\s+${N}\\s*\\+?\\s*years?`, 'i'),
  new RegExp(`\\b${N}\\s*\\+\\s*years?`, 'i'),
  new RegExp(`\\b${N}\\s*(?:or more|plus)\\s+years?`, 'i'),
  new RegExp(`\\b${N}\\s+years?(?:'|’)?\\s+(?:of\\s+)?(?:[a-z/,-]+\\s+){0,5}?(?:experience|exp\\b)`, 'i'),
];
const toNum = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUM_WORDS[s.toLowerCase()] ?? null);

// "18 years of age" is a legal minimum, and "for over 10 years we have…" is the company's history.
const NOT_EXPERIENCE_AFTER = /^\s*(?:of age|old\b|or older|ago\b|(?:we|we['’]ve|our|us)\b)/i;
const NOT_EXPERIENCE_BEFORE = /\b(?:for|in|past|last)\s+(?:the\s+(?:past|last)\s+)?$/i;

/** The fewest years of experience the posting asks for, or null. */
export function yearsAsked(text: string | null | undefined): number | null {
  const t = String(text || '');
  let best: number | null = null;
  for (const re of YEARS_RES) {
    const g = new RegExp(re.source, 'gi');
    let m;
    while ((m = g.exec(t))) {
      const after = t.slice(g.lastIndex, g.lastIndex + 30);
      if (NOT_EXPERIENCE_AFTER.test(after)) continue;
      if (/^(?:over|more than)/i.test(m[0]) && NOT_EXPERIENCE_BEFORE.test(t.slice(Math.max(0, m.index - 20), m.index)) && !/^\s*(?:of\s+)?(?:[a-z/,-]+\s+){0,5}?experience/i.test(after)) continue;
      const n = toNum(m[1]);
      if (n && n <= 20 && (best === null || n < best)) best = n;
    }
    if (best !== null) break;
  }
  return best;
}

const SENIORITY: [Seniority, RegExp][] = [
  ['intern', /\b(intern|internship|co-?op|apprentice)\b/i],
  ['vp', /\b(vp|vice president|svp|evp|chief|cto|ceo|cfo|coo|cmo|cpo)\b/i],
  ['director', /\b(director|head of)\b/i],
  ['principal', /\b(principal|distinguished|fellow)\b/i],
  ['staff', /\bstaff\b/i],
  ['lead', /\b(lead|team lead|tech lead)\b/i],
  ['manager', /\bmanager\b/i],
  ['senior', /\b(senior|sr\.?|snr)\b|\b(iii|iv|3|4)\s*$/i],
  ['junior', /\b(junior|jr\.?|entry[- ]level|graduate|associate)\b|\b(i|1)\s*$/i],
  ['mid', /\b(mid[- ]?level|intermediate)\b|\b(ii|2)\s*$/i],
];
export const SENIORITY_LABEL: Record<Seniority, string> = { intern: 'Intern', junior: 'Junior', mid: 'Mid', senior: 'Senior', staff: 'Staff', principal: 'Principal', lead: 'Lead', manager: 'Manager', director: 'Director', vp: 'Executive' };

export function seniorityOf(title: string | null | undefined): Seniority | null {
  const t = String(title || '');
  for (const [k, re] of SENIORITY) if (re.test(t)) return k;
  return null;
}

const CUR: Record<string, string> = { $: 'USD', '£': 'GBP', '€': 'EUR', '₹': 'INR', '₱': 'PHP', usd: 'USD', gbp: 'GBP', eur: 'EUR', cad: 'CAD', aud: 'AUD', inr: 'INR', php: 'PHP', chf: 'CHF', sgd: 'SGD' };
const AMT = '(\\d{1,3}(?:[,.\\s]\\d{3})+|\\d+(?:\\.\\d+)?)\\s*([kK])?';
const SALARY_RE = new RegExp(`(?:(USD|CAD|AUD|GBP|EUR|CHF|SGD|INR|PHP)\\s*|(CA\\$|A\\$|US\\$|[$£€₹₱]))\\s?${AMT}(?:\\s*(?:USD|CAD|EUR|GBP))?\\s*(?:[-–—]|to)\\s*(?:USD|CAD|AUD|GBP|EUR|CHF|SGD|INR|PHP)?\\s*(?:CA\\$|A\\$|US\\$|[$£€₹₱])?\\s?${AMT}(?:\\s*(USD|CAD|AUD|GBP|EUR|CHF|SGD))?(?:\\s*(?:per|/|an?)\\s*(hour|hr|year|yr|annum|month|mo))?`, 'i');

function amount(s: string, k?: string) {
  let v = s.replace(/\s/g, '');
  // 120,000 or 120.000 are thousands; 12.5 is a decimal.
  if (/^\d{1,3}([,.]\d{3})+$/.test(v)) v = v.replace(/[,.]/g, '');
  let n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (k) n *= 1000;
  return n;
}

/** A pay range from the posting: { min, max, cur, per } or null. */
export function salaryOf(text: string | null | undefined): Salary | null {
  const m = SALARY_RE.exec(String(text || ''));
  if (!m) return null;
  const code = (m[1] || m[7] || '').toLowerCase();
  const sym = (m[2] || '').toLowerCase();
  const cur = CUR[code] || (sym === 'ca$' ? 'CAD' : sym === 'a$' ? 'AUD' : sym === 'us$' ? 'USD' : CUR[sym]) || 'USD';
  let min = amount(m[3], m[4]), max = amount(m[5], m[6]);
  if (min === null || max === null) return null;
  if (m[6] && !m[4] && min < 1000) min *= 1000; // "$120 - 150k"
  if (m[4] && !m[6] && max < 1000) max *= 1000; // "$120k - 150", but not "$120k - $150,000" (#371)
  if (min > max) [min, max] = [max, min];
  const unit = (m[8] || '').toLowerCase();
  const per = /^(hour|hr)$/.test(unit) ? 'hour' : /^(month|mo)$/.test(unit) ? 'month' : max < 500 ? 'hour' : 'year';
  if (per === 'year' && max < 10000) return null; // a stray number, not a salary
  return { min, max, cur, per };
}

export function employmentOf(text: string | null | undefined, title = ''): Employment | null {
  const t = `${title}\n${String(text || '').slice(0, 4000)}`;
  if (/\b(intern|internship)\b/i.test(title)) return 'internship';
  if (/\b(contract(?:or)?|freelance|fixed[- ]term|temporary)\b(?![- ]to[- ]hire)/i.test(title)) return 'contract';
  if (/\bpart[- ]time\b/i.test(title)) return 'part_time';
  if (/\b(employment type|job type|commitment)\s*:?\s*full[- ]time\b|\bfull[- ]time\b/i.test(t)) return 'full_time';
  if (/\bpart[- ]time\b/i.test(t)) return 'part_time';
  if (/\b(1099|independent contractor|contract role|contract position|freelance)\b/i.test(t)) return 'contract';
  return null;
}
export const EMPLOYMENT_LABEL: Record<Employment, string> = { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', internship: 'Internship' };

/** Everything this module reads from one posting. */
export function jobFacts({ title = '', location = '', workplace = null, description = '' }: PostingWords = {}): JobFacts {
  const text = String(description || '');
  return {
    v: FACTS_VERSION,
    years: yearsAsked(text),
    seniority: seniorityOf(title),
    salary: salaryOf(text),
    type: employmentOf(text, title!),
    limit: remoteLimit({ location, workplace, description: text }),
  };
}

const short = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
const CUR_SIGN: Record<string, string> = { USD: '$', GBP: '£', EUR: '€', INR: '₹', PHP: '₱', CAD: 'CA$', AUD: 'A$' };
/** "$120k–150k/yr" */
export function salaryText(s: Salary | null | undefined): string {
  if (!s) return '';
  const sign = CUR_SIGN[s.cur] ?? `${s.cur} `;
  const range = s.min === s.max ? short(s.min) : `${short(s.min)}–${short(s.max)}`;
  return `${sign}${range}/${s.per === 'hour' ? 'hr' : s.per === 'month' ? 'mo' : 'yr'}`;
}
