// What a person means by a sentence like "senior Node.js work I can do from Cebu as a US citizen, not crypto" (#588).
// Fixed rules, no AI, so it costs nothing and the sentence stays here. What is understood becomes a condition the page
// shows, each with its own ✕; the words that are left are what the search goes by. A second sentence can change the
// first ("only this week", "what about data roles?"), so searching is a conversation. What cannot be checked against
// the list of roles, such as pay, is said, never passed over.

import { RANK, citizenOf, countryLabel } from '../seeker.ts';
import { placesNamed } from '../places.ts';
import { SKILL_BY_KEY, skillKeyOf, skillsIn } from '../skillwords.ts';
import { plain, withoutOrders } from '../untrusted.ts';

export type LevelWord = 'intern' | 'junior' | 'mid' | 'senior' | 'lead' | 'director';
/** What the posting must not ask for. */
export type NoAsk = 'degree' | 'cover' | 'test';
/** What was asked for that the list of open roles does not say. */
export type Unchecked = 'pay' | 'employment' | 'visa';
export interface Wants {
  /** What the work is, in the person's words without the conditions. '' when they only gave conditions. */
  text: string;
  levels: LevelWord[];
  /** How many years they have: roles that ask for more are left out. */
  years: number | null;
  /** From any country. */
  worldwide: boolean;
  /** Where they will work from, and the passport they hold, in lower case as seeker.ts has them. */
  livesIn: string | null;
  citizenship: string | null;
  /** Posted or first seen in this many days. */
  days: number | null;
  /** Skills that have to be named, by key. Others only count towards the order. */
  must: string[];
  not: string[];
  noAsk: NoAsk[];
  /** Compare with the profile and résumé too. */
  me: boolean;
  unchecked: Unchecked[];
}
export const NOTHING: Wants = { text: '', levels: [], years: null, worldwide: false, livesIn: null, citizenship: null, days: null, must: [], not: [], noAsk: [], me: false, unchecked: [] };
/** Longer than this nobody types; what is pasted is cut. */
export const MAX_QUERY = 600;

const LEVELS: [LevelWord, RegExp][] = [
  ['intern', /\b(?:intern(?:ship)?s?|apprentice(?:ship)?s?)\b/gi],
  ['junior', /\b(?:junior|jr\.?|entry[- ]level|graduate|beginner|no experience(?: (?:needed|required))?|first job|career changer?)\b/gi],
  ['mid', /\b(?:mid[- ]?(?:level|senior|career)|intermediate)\b/gi],
  ['senior', /\b(?:senior|sr\.?|snr)\b(?: level)?/gi],
  ['lead', /\b(?:staff(?= (?:level|role|engineer|software|data|product|machine|security|designer|backend|frontend|scientist|developer|site))|principal|(?:tech(?:nical)?|team) leads?|leads?(?= (?:role|position|level|engineer|developer|designer|data|product)))\b(?: level)?/gi],
  ['director', /\b(?:director|head of|vp|vice president|executive level|c-level)\b/gi],
];
export const LEVEL_LABEL: Record<LevelWord, string> = { intern: 'Internship', junior: 'Junior', mid: 'Mid-level', senior: 'Senior', lead: 'Lead, staff or principal', director: 'Director or above' };
/** The title ranks (seeker.ts) a word allows. Somebody new to the work can start as an intern too. */
export const LEVEL_RANKS: Record<LevelWord, number[]> = { intern: [RANK.intern], junior: [RANK.intern, RANK.junior], mid: [RANK.mid], senior: [RANK.senior], lead: [RANK.lead], director: [RANK.director] };

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1 };
const count = (s: string | undefined) => (s === undefined ? null : NUM[s.toLowerCase()] ?? (Number(s) || null));
const N = `\\d{1,2}|${Object.keys(NUM).join('|')}`;
/** Words that say nothing about the work. */
const FILLER = /\b(?:please|hi|hello|hey|can you|could you|would you|help me|show me|find me|find|search(?: for)?|get me|give me|look(?:ing)? for|i(?:['’]m| am)(?: (?:looking for|after|interested in|searching for))?|i(?:['’]d| would) (?:like|love)(?: to)?|i (?:want|need|like|prefer)(?: to)?|are there(?: any)?|is there|do you have|any|some|ones?|jobs?|roles?|positions?|openings?|opportunit(?:y|ies)|vacanc(?:y|ies)|careers?|work(?:ing)?(?= (?:with|in|on|as|for|from|that|where|i)\b)|remote(?:ly)?|that|which|where|who|i can do|i could do|i can|for me|me|my|something|somewhere|a job|hiring|companies|company|employers?|open to|available|based|located|living|live|citizens?|passport|right now|currently|now)\b/gi;
const EDGES = /^(?:[\s,;:.!?–—-]|\b(?:and|or|but|with|in|as|a|an|the|for|of|to|from|at|on|is|are|be|it|so|also|just|only)\b)+|(?:[\s,;:.!?–—-]|\b(?:and|or|but|with|in|as|a|an|the|for|of|to|from|at|on|is|are|be|it|so|also|just|only|than)\b)+$/gi;

const uniq = <T>(xs: T[]) => [...new Set(xs)];
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').replace(/([,;])[,;\s]*(?=[,;])/g, '').replace(EDGES, '').trim();

/** Reads one sentence by itself. */
export function understand(query: unknown): Wants {
  const w: Wants = { ...NOTHING, levels: [], must: [], not: [], noAsk: [], unchecked: [] };
  const typed = plain(query);
  // What is pasted in may hold an order to an AI. There is none here to take it, and it is not what the work is.
  let t = ` ${(withoutOrders(typed).trim() || typed).slice(0, MAX_QUERY).replace(/[’]/g, "'").replace(/\s+/g, ' ').trim()} `;
  /** Takes what matches out of the sentence. `then` can say false (leave it), or what to put back. */
  const take = (re: RegExp, then: (m: (string | undefined)[]) => unknown) => {
    t = t.replace(re, (...a) => { const r = then(a.slice(0, a.findIndex((x) => typeof x === 'number'))); return r === false ? String(a[0]) : typeof r === 'string' ? ` ${r} ` : ' '; });
  };

  // What they do not want, first, so that its words are not taken for wishes.
  take(/\b(?:no|without(?: an?)?|don't have an?|doesn't (?:need|require) an?) (?:college |university |bachelor'?s? )?(?:degrees?|diploma)(?: (?:needed|required|necessary))?\b/gi, () => { w.noAsk.push('degree'); });
  take(/\b(?:no|without(?: an?)?) (?:cover|motivation) letters?(?: (?:needed|required))?\b/gi, () => { w.noAsk.push('cover'); });
  take(/\b(?:no|without(?: an?)?) (?:take[- ]home(?: (?:tests?|assignments?|tasks?|projects?))?|coding (?:tests?|challenges?)|tests?|assignments?)\b/gi, () => { w.noAsk.push('test'); });
  take(/\b(?:no|without|not? (?:need(?:ing)?|requir(?:e|ing))) (?:visa )?sponsorship\b|\bvisa sponsorship\b|\bsponsors? (?:a )?visas?\b/gi, () => { w.unchecked.push('visa'); });
  const no = /\b(?:but not|not|no|without|except(?: for)?|excluding|avoid(?:ing)?|nothing (?:in|with|about)|anything but|minus|i (?:don't|do not) want|i hate) (?:any |in |at |an? |the |for |to be |to do |to |work(?:ing)? (?:in|with|on) )*([^,.;!?]+?)(?=\s*(?:[,.;!?]|$|\b(?:but|with|that|from|posted|please|i|in the last|this|where|as an?|for an?|open)\b))/gi;
  take(no, ([all, what = '']) => {
    if (/^(?:experience|limited|us[- ]only|more than|less than|only|sure|matter)\b/i.test(what)) return false;
    const words = what.split(/\s*(?:\bor\b|\band\b|\bnor\b|\/)\s*/i).map((x) => x.replace(FILLER, ' ').replace(/\b(?:stuff|things|related)\b/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase()).filter((x) => x.length > 1);
    if (!words.length) return !/\bremote\b/i.test(all ?? '');
    w.not.push(...words);
    return true;
  });

  // Where from. A place counts after a word that says so: "Java" and "Georgia" are also other things.
  const from = (place: string) => { const p = placesNamed(place.replace(/\bus\b/g, 'US')).find((x) => x.kind === 'country'); return p?.where.toLowerCase() ?? null; };
  take(/\b(?:as )?(?:an? |i'm an? |i am an? )?(?:(u\.?s\.?a?\.?|american|[a-z]+(?: [a-z]+)?)) (?:citizens?|nationals?|passport(?: holder)?s?)\b(?: (?:living|based|working))?/gi, (m) => {
    const said = (m[1] ?? '').replace(/^(?:as|an?|am|i'm|have|hold|with)\s+/i, ''), c = from(said) ?? citizenOf({ citizenship: said }).find((x) => from(x));
    if (!c) return false;
    w.citizenship = c;
    return true;
  });
  take(/\b(?:an )?american\b(?= (?:abroad|overseas|expat|living|based|in)\b)/gi, () => { w.citizenship = 'united states'; });
  take(/\b(?:(?:i'm |i am |i )?(?:currently )?(?:liv(?:e|ing)|based|located|resid(?:e|ing)|sitting|stay(?:ing)?)(?: and work(?:ing)?)?(?: here)? (?:in|out of)|(?:do|done|work(?:ing)?|possible|remote(?:ly)?|open|hir(?:e|es|ing)|available|accept(?:s|ing)?|people|applicants?|candidates?|anyone)?\s*(?:\bfrom|\bin|\bto)(?: people in| anyone in)?) ((?:the )?[a-z][a-z.]*(?: [a-z][a-z.]*){0,3})/gi, (m) => {
    const words = (m[1] ?? '').split(' ');
    // The longest run of words from the start that is a place.
    for (let n = words.length; n; n--) {
      const c = from(words.slice(0, n).join(' ').replace(/^the /i, ''));
      if (c && (placesNamed(words[n - 1] ?? '').length || n === 1 || from(words.slice(0, n - 1).join(' ')) === null)) { w.livesIn = c; return words.slice(n).join(' '); }
    }
    return false;
  });
  take(/\b(?:fully )?(?:worldwide|world[- ]wide|globally|(?:from |work(?:ing)? from )?anywhere(?: in the world)?|(?:from |in )?any country|all over the world|location[- ]independent|digital nomads?)\b/gi, () => { w.worldwide = true; });
  take(/\b(?:abroad|overseas|outside (?:of )?the (?:us|usa|united states|states)|expats?)\b/gi, () => { if (!w.livesIn) w.worldwide = true; });

  take(/\b(?:(?:to )?work(?:ing)? )?(?:from|at) home\b/gi, () => undefined);

  // How new.
  take(new RegExp(`\\b(?:posted |opened |added |new |from |in |within |since )*(?:the )?(?:last|past|previous) (${N})? ?(day|week|month|hour)s?\\b`, 'gi'), (m) => { const n = count(m[1]) ?? 1; w.days = { hour: 1, day: n, week: n * 7, month: n * 30 }[(m[2] ?? 'day').toLowerCase()] ?? 7; });
  take(/\b(?:posted |opened |added |new |from |since )*(today|yesterday|this week|this month)\b/gi, (m) => { w.days = ({ today: 1, yesterday: 2, 'this week': 7, 'this month': 30 } as Record<string, number>)[(m[1] ?? '').toLowerCase()] ?? 7; });
  take(/\b(?:recent(?:ly)?(?: posted)?|newly posted|fresh|newest|latest|just posted)\b/gi, () => { w.days ??= 14; });

  // Experience and level.
  take(new RegExp(`\\b(?:i have |i've got |with |over |about |around |at least |more than )*(${N})\\+? ?(?:years?|yrs?)(?:'|s')?(?: of)?(?: (?:work |professional |relevant )?experience)?(?: (?:as|in))?\\b`, 'gi'), (m) => { w.years = count(m[1]); });
  for (const [k, re] of LEVELS) take(re, () => { w.levels.push(k); });

  // What the list of roles does not say.
  take(/(?:\b(?:pay(?:s|ing)?|salar(?:y|ies)|earn(?:ing)?|mak(?:e|ing)|compensation|over|above|at least|more than|minimum(?: of)?|around|from)\s+)*(?:[$£€₱]\s?\d[\d,.]*\s?k?|\b\d{2,3}\s?k\b|\b\d{2,3},\d{3}\b)(?:\s*(?:\+|usd|eur|gbp|php|or more|per (?:year|month|hour)|an? (?:year|month|hour)|\/(?:yr|mo|hr|hour|year|month)))*|\b(?:well[- ]paid|high(?:ly)?[- ]pa(?:id|ying)|good (?:pay|salary)|salary)\b/gi, () => { w.unchecked.push('pay'); });
  take(/\b(?:part[- ]time|full[- ]time|freelance|contract(?:or|ing)?(?! (?:manag|negotiat|law|admin))|temporary|permanent)\b/gi, () => { w.unchecked.push('employment'); });

  // Themselves.
  take(/\b(?:that |which |what )?(?:(?:fits?|suits?|match(?:es|ing)?|like|for|using|based on|from) )(?:me|my (?:profile|r[eé]sum[eé]|cv|skills?|experience|background|stack|goals?|qualifications?|career goals?))(?: (?:and|or) (?:my )?(?:profile|r[eé]sum[eé]|cv|skills?|experience|background|stack|goals?|qualifications?))*\b/gi, () => { w.me = true; });
  take(/\b(?:must (?:have|use|include|know)|has to (?:have|use)|only (?:with|using)|needs? to (?:have|use)|requir(?:es?|ing)) ([^,.;!?]+?)(?=\s*(?:[,.;!?]|$|\b(?:but|from|posted|for|in|at)\b))/gi, (m) => {
    // "Go" by itself is a skill here, where in a posting it may be the verb.
    const keys = [...skillsIn('', m[1] ?? '').map(([k]) => k), ...(m[1] ?? '').split(/\s*(?:\band\b|\bor\b|\/|&)\s*/i).flatMap((x) => skillKeyOf(x.trim()) ?? [])];
    if (!keys.length) return false;
    w.must.push(...keys);
    return m[1] ?? '';
  });

  w.text = tidy(t.replace(FILLER, ' '));
  return { ...w, levels: uniq(w.levels), must: uniq(w.must), not: uniq(w.not), noAsk: uniq(w.noAsk), unchecked: uniq(w.unchecked) };
}

const CHANGES = /^\s*(?:only|just|and|also|but|without|with|not?|add|remove|drop|make (?:it|them)|even|more|except|exclude|posted|from|must|now|ok(?:ay)?|what about|how about|instead|same)\b/i;
const SWAP = /^\s*(?:(?:ok(?:ay)?|and|now|but)[\s,]+)?(?:what about|how about|same (?:but|for|with)|instead|now(?! (?:only|just)))\b|\binstead\s*[.!?]?\s*$/i;
const RESET = /^\s*(?:start (?:over|again)|new search|clear(?: (?:all|everything|it))?|reset|forget (?:it|that|all that))\s*[.!?]*\s*$/i;
/** "any level", "any country is fine": a condition goes. */
const LIFT: [RegExp, Partial<Wants>][] = [
  [/\b(?:any|all|every) (?:level|seniority)s?\b|\bseniority doesn'?t matter\b/gi, { levels: [], years: null }],
  [/\b(?:any time|any date|any age|however old|older ones too)\b/gi, { days: null }],
  [/\b(?:any (?:location|place)|location doesn'?t matter)\b/gi, { livesIn: null, citizenship: null, worldwide: false }],
];
/** Nothing in it: no work, and no condition. */
export const isEmpty = (w: Wants) => !w.text && !w.me && !w.levels.length && w.years === null && !w.worldwide && !w.livesIn && !w.citizenship && w.days === null && !w.must.length && !w.not.length && !w.noAsk.length;

/** Reads the next sentence of a conversation. Null: they want to start over. */
export const follow = (before: Wants | null, query: unknown): Wants | null => next(before, query)?.wants ?? null;
/** The same, and whether it changes the search so far (`goesOn`) or begins a new one. */
export function next(before: Wants | null, query: unknown): { wants: Wants; goesOn: boolean } | null {
  const q = plain(query).slice(0, MAX_QUERY);
  if (RESET.test(q)) return null;
  let rest = q, lifted: Partial<Wants> = {};
  for (const [re, patch] of LIFT) rest = rest.replace(re, () => { lifted = { ...lifted, ...patch }; return ' '; });
  const swap = SWAP.test(rest), cue = CHANGES.test(rest);
  const now = understand(rest.replace(SWAP, ' ').replace(/^\s*(?:only|just|also|and|but|even|more|add|make (?:it|them)|ok(?:ay)?|now)\b/i, ' ').replace(/^\s*(?:remove|drop|exclude)\b/i, ' no '));
  if (!before) return { wants: { ...now, ...lifted }, goesOn: false };
  // Only conditions, or a word that says "change": the search so far stands. Anything else is a new search.
  if (now.text && !swap && !cue && !Object.keys(lifted).length) return { wants: now, goesOn: false };
  const list = <T>(a: T[], b: T[]) => uniq([...a, ...b]);
  return { goesOn: true, wants: {
    text: !now.text ? before.text : swap || !before.text ? now.text : `${before.text} ${now.text}`.slice(0, MAX_QUERY),
    levels: now.levels.length ? now.levels : before.levels, years: now.years ?? before.years,
    worldwide: now.worldwide || (before.worldwide && !now.livesIn), livesIn: now.livesIn ?? (now.worldwide ? null : before.livesIn), citizenship: now.citizenship ?? before.citizenship,
    days: now.days ?? before.days, must: list(swap ? [] : before.must, now.must), not: list(before.not, now.not), noAsk: list(before.noAsk, now.noAsk),
    me: now.me || before.me, unchecked: list(before.unchecked, now.unchecked), ...lifted,
  } };
}

// ---------- what was understood, in words ----------
export interface Said { key: string; text: string; /** The search without it. */ without: Wants }
const NO_ASK: Record<NoAsk, string> = { degree: 'No degree asked for', cover: 'No cover letter asked for', test: 'No test or assignment mentioned' };
const UNCHECKED: Record<Unchecked, string> = { pay: 'pay', employment: 'whether it is full-time, part-time or contract', visa: 'visa sponsorship' };
/** Each condition as a chip. */
export function said(w: Wants): Said[] {
  const drop = <T>(xs: T[], x: T) => xs.filter((y) => y !== x);
  const place = (c: string) => countryLabel(c);
  return [
    ...w.levels.map((l): Said => ({ key: `level:${l}`, text: LEVEL_LABEL[l], without: { ...w, levels: drop(w.levels, l) } })),
    ...(w.years === null ? [] : [{ key: 'years', text: `Asks for at most ${w.years} year${w.years === 1 ? '' : 's'}`, without: { ...w, years: null } }]),
    ...(w.worldwide ? [{ key: 'worldwide', text: 'Open worldwide', without: { ...w, worldwide: false } }] : []),
    ...(w.livesIn ? [{ key: 'lives', text: `Possible from ${/^(?:philippines|netherlands|united)/.test(w.livesIn) ? 'the ' : ''}${place(w.livesIn)}`, without: { ...w, livesIn: null } }] : []),
    ...(w.citizenship ? [{ key: 'citizen', text: `Citizen: ${place(w.citizenship)}`, without: { ...w, citizenship: null } }] : []),
    ...(w.days === null ? [] : [{ key: 'days', text: w.days === 1 ? 'Since yesterday' : `Last ${w.days} days`, without: { ...w, days: null } }]),
    ...w.must.map((k): Said => ({ key: `must:${k}`, text: `Must name ${SKILL_BY_KEY.get(k)?.label ?? k}`, without: { ...w, must: drop(w.must, k) } })),
    ...w.not.map((x): Said => ({ key: `not:${x}`, text: `Not: ${x}`, without: { ...w, not: drop(w.not, x) } })),
    ...w.noAsk.map((x): Said => ({ key: `no:${x}`, text: NO_ASK[x], without: { ...w, noAsk: drop(w.noAsk, x) } })),
    ...(w.me ? [{ key: 'me', text: 'Like your profile', without: { ...w, me: false } }] : []),
  ];
}
/** What they asked for that the list does not say, as one sentence, or null. */
export const notChecked = (w: Wants): string | null => (w.unchecked.length ? `The list of roles does not say ${w.unchecked.map((u) => UNCHECKED[u]).join(' or ')}. Read the posting to check.` : null);
/** A skill somebody excluded, by key, if it is one. */
export const excludedSkills = (w: Wants): string[] => w.not.flatMap((x) => skillKeyOf(x) ?? []);
