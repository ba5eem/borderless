// Facts read from a job posting without AI (issues #82, #83): years of experience asked for,
// seniority, salary, employment type, and whether "remote" is limited to a country or region.
// Rules and word lists only. Shared by the scanner (which stores the result with each posting)
// and the browser (for roles that come from elsewhere, like HiringCafe).

import { asksOf } from './asks.ts';
import { EXCLUDE_SPLIT, NAME_TO, openLine, placeOf, placesIn, REGIONS } from './places.ts';
import { itemAt } from './sure.ts';
export { PLACE_WORDS } from './places.ts';
import type { Employment, JobFacts, RemoteLimit, Salary, Seniority, Workplace } from './types.ts';

export const FACTS_VERSION = 6;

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
  // "Open only to residents of Ireland" (#502).
  new RegExp(`\\b(?:only\\s+open|open\\s+only|(?:only|exclusively)\\s+available|available\\s+(?:only|exclusively)|(?:restricted|limited)\\s+to|(?:only|exclusively)\\s+(?:hiring|accepting|considering))\\s+(?:to\\s+|for\\s+)?(?:(?:legal\\s+|current\\s+)?(?:residents|citizens|nationals)|(?:candidates|applicants|people|those)\\s+(?:who\\s+(?:are\\s+)?)?(?:living|live|residing|reside|located|based|resident))\\s+(?:of|in)\\s+${PLACE}\\b`, 'i'),
];
// The rules above that say who can apply, rather than where some people are.
const RULE_FOR_ALL = new Set([1, 3, 4, 6, 7, 8]);
/** And those that hold beside a "worldwide" somewhere in the text. */
const OVER_WORLDWIDE = new Set([0, 1, 3, 4, 8]);
const LOOKS_LIKE_US_PRONOUN = /^us$/;

function sentenceAround(text: string, i: number, len: number) {
  const start = Math.max(text.lastIndexOf('.', i) + 1, text.lastIndexOf('\n', i) + 1, i - 120);
  let end = text.slice(i + len).search(/[.\n]/);
  end = end < 0 ? Math.min(text.length, i + len + 120) : Math.min(i + len + end + 1, i + len + 160);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

/** What a posting says, as far as it is known. */
export interface PostingWords { title?: string | null; location?: string | null; workplace?: Workplace | null; description?: string | null }

/** What a title says beside "remote": "Engineer (Remote, Hourly, Ireland)", "Engineer - Remote US" (#502). A place without that word may be a market to sell to. */
const TITLE_REMOTE = /[([]([^()[\]]*\bremote\b[^()[\]]*)[)\]]/i;
const TITLE_END = /(?:\s[-–—|]|,)\s*remote\s*(?:[-–—,:|]|\s)\s*(?:(?:with)?in\s+|from\s+|based in\s+)?(?:the\s+)?([^()[\]]+?)(?:\s+only)?\s*$/i;
/** The part of a title that says where the role is remote, or ''. At its end only a place by itself counts: "Manager, Remote Sales EMEA" names a market. */
function besideRemote(title: string): string {
  const end = TITLE_END.exec(title)?.[1] ?? '';
  return TITLE_REMOTE.exec(title)?.[1] ?? (placeOf(end) ? end : '');
}

/** The one or more places named in a line, as a limit. */
function limitIn(line: string, from: 'location' | 'title', quote: string): RemoteLimit | null {
  // "Remote, excluding US" is not limited to the US: only what comes before is a place to be.
  const parts = itemAt(line.split(EXCLUDE_SPLIT), 0).split(/[;|/]|\s+or\s+/i).map((s) => s.trim()).filter(Boolean);
  const found = new Map<string, 'country' | 'region'>();
  for (const part of parts) for (const p of placesIn(part)) found.set(p.where, p.kind);
  const [kind] = found.values();
  if (!kind) return null;
  return { scope: found.size > 1 ? 'region' : kind, where: [...found.keys()].join(', '), quote, from };
}

/**
 * Whether a remote role is limited to a place, and the words that say so:
 * { scope: 'country' | 'region', where, quote, from: 'location' | 'title' | 'description' } or null.
 */
export function remoteLimit({ title = '', location = '', description = '' }: PostingWords = {}): RemoteLimit | null {
  const loc = String(location || '').trim();
  const desc = String(description || '');
  const open = openLine(loc);
  // The location field first: "Remote - US", "US Remote", "Massachusetts Remote", "Remote (Canada)", or a city.
  if (loc && !open) {
    const limit = limitIn(loc, 'location', loc);
    if (limit) return limit;
  }
  const beside = open ? '' : besideRemote(String(title || ''));
  if (beside && !openLine(beside)) {
    const limit = limitIn(beside, 'title', String(title).trim());
    if (limit) return limit;
  }
  if (desc) {
    if (WORLDWIDE.test(desc) && !/\b(?:not|isn't|is not)\s+(?:open\s+)?(?:worldwide|globally)\b/i.test(desc)) {
      // Says worldwide somewhere; still trust an explicit "must be located in" over it.
      if (!LIMIT_RULES.some((re, i) => OVER_WORLDWIDE.has(i) && re.test(desc))) return null;
    }
    for (const [i, re] of LIMIT_RULES.entries()) {
      // A location line that says worldwide is only overruled by words that set a rule, not by
      // "candidates based in the US are paid…" (#370).
      if (open && !RULE_FOR_ALL.has(i)) continue;
      const m = re.exec(desc);
      const word = m?.[1];
      if (!m || !word) continue;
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
      const n = toNum(m[1] ?? '');
      if (n && n <= 20 && (best === null || n < best)) best = n;
    }
    if (best !== null) break;
  }
  return best;
}

// Words that name a rank in one kind of work and a job in another (#466). These are taken out of the title first.
const NOT_A_LEVEL = [
  // Who they work for: "Executive Assistant to the CEO", "Analyst reporting to the VP Finance".
  /\b(?:to|for)\s+(?:the\s+|our\s+|a\s+)?(?:c[efotimpr]o|chief|[se]?vp|vice president|president|(?:managing\s+)?director|head of|founders?|managers?)\b.*/i,
  /\bchief of staff\b/i,
  /\bleads?\s+(?:gen(?:eration)?|qualification|development|management|nurtur\w*|conversion|capture|sourcing)\b/i,
  /\bstaff\s+(?=(?:\w+\s+)?(?:accountants?|nurses?|auditors?|attorneys?|counsel|lawyers?|writers?|editors?|reporters?|photographers?|pharmacists?|physicians?|psychologists?|psychiatrists?|therapists?|veterinarians?|assistants?|rn)\b)/i,
  /\bassociate\s+(?=(?:\w+\s+)?(?:counsel|professor|dean|partner|principal|director|vice president|vp)\b)/i,
];
// A manager of people stands above a senior. "Product Manager", "Account Manager" and "Assistant Manager" are jobs at any
// level, and most of them lead nobody, so the title alone states no level.
const TEAMS = '(?:engineering|software|(?<!business |sales |corporate |partner |partnerships )development|data(?: science| engineering)?|analytics|design|research|security|infrastructure|devops|sre|reliability|qa|quality assurance|it|support|people|team)';
const LEADS_PEOPLE = new RegExp(`\\b(?:${TEAMS}|general|regional|area|district|group|senior managing)\\s+manager\\b|\\bmanager\\s*(?:,|[-–—(/]|of)\\s*(?:the\\s+)?(?:\\w+\\s+){0,2}${TEAMS}\\b(?!\\s+(?:product|program|project|account|partner))`, 'i');
const SENIORITY: [Seniority, RegExp][] = [
  ['intern', /\b(intern|internship|co-?op|apprentice)\b/i],
  ['vp', /\b(vp|vice president|svp|evp|chief|cto|ceo|cfo|coo|cmo|cpo)\b/i],
  ['director', /\b(director|head of)\b/i],
  ['principal', /\b(principal|distinguished|fellow)\b/i],
  // "Staff Engineer" and "Engineer, Staff" are a rank; "Kitchen Staff" is the people.
  ['staff', /\bstaff\b(?=\W*\w)|[,(/–—-]\s*staff\b/i],
  ['lead', /\b(lead|team lead|tech lead)\b/i],
  ['manager', LEADS_PEOPLE],
  ['senior', /\b(senior|sr\.?|snr)\b|\b(iii|iv|3|4)\s*$/i],
  ['junior', /\b(junior|jr\.?|entry[- ]level|graduate|associate)\b|\b(i|1)\s*$/i],
  ['mid', /\b(mid[- ]?level|intermediate)\b|\b(ii|2)\s*$/i],
];
export const SENIORITY_LABEL: Record<Seniority, string> = { intern: 'Intern', junior: 'Junior', mid: 'Mid', senior: 'Senior', staff: 'Staff', principal: 'Principal', lead: 'Lead', manager: 'Manager', director: 'Director', vp: 'Executive' };

export function seniorityOf(title: string | null | undefined): Seniority | null {
  const t = NOT_A_LEVEL.reduce((x, re) => x.replace(re, ' '), String(title || ''));
  for (const [k, re] of SENIORITY) if (re.test(t)) return k;
  return null;
}

const CUR: Record<string, string> = { $: 'USD', '£': 'GBP', '€': 'EUR', '₹': 'INR', '₱': 'PHP', us$: 'USD', ca$: 'CAD', cad$: 'CAD', c$: 'CAD', a$: 'AUD', au$: 'AUD', aud$: 'AUD', nz$: 'NZD', s$: 'SGD', hk$: 'HKD', r$: 'BRL', mx$: 'MXN' };
const CODE = 'USD|CAD|AUD|GBP|EUR|CHF|SGD|INR|PHP|NZD|HKD|MXN|BRL|PLN|SEK|NOK|DKK|CZK|ILS|ZAR|JPY|AED';
const SIGN = '(?:US|CAD|CA|C|AUD|AU|A|NZ|S|HK|R|MX)?\\$|[£€₹₱]';
const AMT = (n: 1 | 2) => `(?<n${n}>\\d{1,3}(?:[,.\\s]\\d{3})+(?:[.,]\\d{2}(?!\\d))?|\\d+(?:\\.\\d+)?)(?!\\d)\\s*(?<k${n}>[kK](?![a-zA-Z]))?`;
const UNIT = '(?:per|/|an?|each)\\s*(hour|hr|day|week|wk|year|yr|annum|month|mo)\\b|(hourly|daily|weekly|monthly|annually|annual|yearly)\\b';
const SALARY_RE = new RegExp(`(?<![\\w$£€₹₱])(?:(?<c1>${CODE})\\s*(?<s1>${SIGN})?|(?<s2>${SIGN}))\\s?${AMT(1)}(?:\\s*\\(?(?<c2>${CODE})\\b\\)?)?(?:\\s*(?:${UNIT.replaceAll('(h', '(?:h')}))?\\s*(?<sep>[-–—]+|to\\b|and\\b)\\s*(?:(?<c3>${CODE})\\b)?\\s*(?:${SIGN})?\\s?${AMT(2)}(?:\\s*[(,]?\\s*(?<c4>${CODE})\\b(?!\\s*(?:${SIGN}|\\d))\\)?)?(?:\\s*(?:${UNIT}))?`, 'gi');

/** Money the employer makes, raises or hands over, not pay (#465). */
const NOT_PAY = /\b(?:revenues?|turnover|rais(?:ed|ing|e)|fund(?:ed|ing|s)|valu(?:ation|ed)|a\.?r\.?r|g\.?m\.?v|a\.?u\.?m|quotas?|budgets?(?!\s*(?:for (?:this|the) (?:role|position)|range))|deals?|deal size|assets|investments?|portfolios?|contracts? (?:worth|value)|savings|sales of|customers? spend|prices?|plans? (?:from|start))\b/gi;
const PAY = /\b(?:salar(?:y|ies)|pay|paid|compensation|remuneration|wages?|base|ote|on[- ]target earnings|earn(?:ings)?|hourly|rates?|stundenlohn|gehalt)\b/gi;
/** Pay on top of it, which is no salary by itself. */
const EXTRA = /\b(?:bonus(?:es)?|stipend|allowance|equity|stock|rsus?|referral|reimbursement|commission)\b/i;
const last = (re: RegExp, t: string) => [...t.matchAll(re)].at(-1)?.index ?? -1;

function amount(s = '', k?: string) {
  if (!s) return null;
  // 60.000,00 and 60,000.00: the cents go.
  let v = s.replace(/\s/g, '').replace(/^(\d{1,3}(?:[,.]\d{3})+)[.,]\d{2}$/, '$1');
  // 120,000 or 120.000 are thousands; 12.5 is a decimal.
  if (/^\d{1,3}([,.]\d{3})+$/.test(v)) v = v.replace(/[,.]/g, '');
  let n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (k) n *= 1000;
  return n;
}

/** A pay range from the posting: { min, max, cur, per } or null. The first range that is about pay counts, not the first one. */
export function salaryOf(text: string | null | undefined): Salary | null {
  // A long run of spaces after an amount would be tried from each of its places (#489).
  const t = String(text || '').replace(/\s+/g, (x) => (x.includes('\n') ? '\n' : ' '));
  for (const m of t.matchAll(SALARY_RE)) {
    const g = m.groups ?? {}, end = m.index + m[0].length, after = itemAt(t.slice(end, end + 60).split(/\n|[.!?](?:\s|$)/), 0);
    const before = t.slice(Math.max(0, m.index - 120), m.index).split(/\n|[.!?;](?:\s|$)/).at(-1) ?? '';
    if (g.sep?.toLowerCase() === 'and' && !/\bbetween\s*$/i.test(before)) continue;
    // "$10 - $20 million", "$50-100M".
    if (/^\s*\+?\s*(?:millions?|billions?|trillions?|mm?|mn|mio|bn?|crores?|lakhs?)\b/i.test(after)) continue;
    const pay = last(PAY, before), other = last(NOT_PAY, before);
    if (other > pay || /^\s*\+?\s*(?:in|of)\s+(?:\w+\s+){0,2}?(?:revenue|turnover|funding|arr|gmv|sales|assets|budget|savings)\b/i.test(after)) continue;
    if (pay < 0 && EXTRA.test(before)) continue;
    const code = (g.c1 || g.c4 || g.c2 || g.c3 || '').toUpperCase(), cur = code || CUR[(g.s1 || g.s2 || '').toLowerCase()] || 'USD';
    let min = amount(g.n1, g.k1), max = amount(g.n2, g.k2);
    if (min === null || max === null) continue;
    if (g.k2 && !g.k1 && min < 1000) min *= 1000; // "$120 - 150k"
    if (g.k1 && !g.k2 && max < 1000) max *= 1000; // "$120k - 150", but not "$120k - $150,000" (#371)
    if (min > max) [min, max] = [max, min];
    // The last unit named: the one after the range, else the one after its first amount.
    const unit = [...m[0].matchAll(new RegExp(UNIT, 'gi'))].at(-1)?.slice(1).find(Boolean)?.toLowerCase() ?? '';
    if (/^(?:week|wk)/.test(unit)) continue; // no weekly pay is kept, and it is not a year's
    const small = max < 500;
    // Without a unit, a small amount is an hour's only where the words before it, a heading too, are about pay: "plans from $10 - $20" is a price.
    if (!unit && small && (last(PAY, t.slice(Math.max(0, m.index - 160), m.index)) < 0 || /^\s*(?:per|\/|an?)\s/i.test(after))) continue;
    const per = /^h/.test(unit) ? 'hour' : /^da/.test(unit) ? 'day' : /^mo/.test(unit) ? 'month' : small ? 'hour' : 'year';
    if (per === 'year' && max < 10000) continue; // a stray number, not a salary
    return { min, max, cur, per };
  }
  return null;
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
    type: employmentOf(text, title ?? ''),
    limit: remoteLimit({ title, location, workplace, description: text }),
    asks: asksOf(text),
  };
}

const short = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
const CUR_SIGN: Record<string, string> = { USD: '$', GBP: '£', EUR: '€', INR: '₹', PHP: '₱', CAD: 'CA$', AUD: 'A$' };
/** "$120k–150k/yr" */
export function salaryText(s: Salary | null | undefined): string {
  if (!s) return '';
  const sign = CUR_SIGN[s.cur] ?? `${s.cur} `;
  const range = s.min === s.max ? short(s.min) : `${short(s.min)}–${short(s.max)}`;
  return `${sign}${range}/${{ hour: 'hr', day: 'day', month: 'mo', year: 'yr' }[s.per] ?? s.per}`;
}
