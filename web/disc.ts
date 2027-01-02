// How your professional texts may come across (#398): a DISC reading of a résumé or a LinkedIn profile.
// One engine for both: it takes lines sorted into sections, whatever they came from. Pure, no AI and no
// network, and the same text with the same rules always gives the same result. An AI can look for the
// evidence instead (claude.ts readBehavior); the counting after it is the same code.
//
// What it is not: a personality test. It counts what the words of a text point to. So:
// - A share (D 40%) is the part of the evidence found that points there, never a guess to fill a gap.
// - With too little evidence there are no shares at all, and each trait says how many lines are behind it.
// - Every piece of evidence is a line of the text, as it stands there.
// - No mix is better than another, and nothing here is about how well someone would do a job.

import { skillsIn, SKILL_BY_KEY } from './skillwords.ts';
import { itemAt } from './sure.ts';

/** Goes up whenever the rules or the counting change: results of two versions are not compared blindly. */
export const RULES = 'rules-1';

export const DIMS = { D: 'Dominance', I: 'Influence', S: 'Steadiness', C: 'Conscientiousness' } as const;
export type Dim = keyof typeof DIMS;
export const DIM_KEYS = Object.keys(DIMS) as Dim[];
/** What each one stands for, in a few words. */
export const DIM_ABOUT: Record<Dim, string> = { D: 'results, initiative, taking the lead', I: 'persuading, presenting, building contacts', S: 'working with others, helping, staying power', C: 'analysis, quality, order' };

export const TRAITS = {
  results: ['D', 'Drive for results'], initiative: ['D', 'Initiative'], leadership: ['D', 'Leadership'], decisions: ['D', 'Decision-making'],
  influence: ['I', 'Persuasion'], communication: ['I', 'Communication'], relationships: ['I', 'Building relationships'],
  collaboration: ['S', 'Collaboration'], support: ['S', 'Helping others'], steadiness: ['S', 'Dependability'],
  analysis: ['C', 'Analytical thinking'], quality: ['C', 'Care for quality'], structure: ['C', 'Planning and structure'],
} as const satisfies Record<string, readonly [Dim, string]>;
export type Trait = keyof typeof TRAITS;
export const TRAIT_KEYS = Object.keys(TRAITS) as Trait[];
export const isTrait = (x: unknown): x is Trait => typeof x === 'string' && Object.hasOwn(TRAITS, x);

export type Section = 'headline' | 'summary' | 'experience' | 'projects' | 'skills' | 'education' | 'recommendations' | 'other';
/** One line of a text. bullet: it was one in a list. */
export interface Statement { section: Section; text: string; bullet?: boolean }
export type Source = 'resume' | 'linkedin';
/** What the engine reads, wherever it came from. */
export interface ProfileInput { source: Source; statements: Statement[] }
/** shown: something they did. said: a word about themselves. others: what someone else wrote about them. */
export type EvidenceKind = 'shown' | 'said' | 'others';
export interface Evidence { trait: Trait; kind: EvidenceKind; quote: string; section: Section; /** The words that count; used so that one word does not count in full each time. */ cue: string }
export type Confidence = 'high' | 'medium' | 'low' | 'none';
/** Counted from the text itself. Nothing in here is an interpretation. */
export interface Observed { words: number; lines: number; signals: number; work: number; numbers: number; sections: Section[]; skills: string[]; titles: string[]; vague: string[];
  /** How many texts were put together, when more than one. */
  texts?: number }
export interface Scored { lines: number; confidence: Confidence }
export interface DiscResult {
  source: Source | 'both';
  /** Null when there is too little to go on. They add up to 100. */
  shares: Record<Dim, number> | null;
  /** 'D', 'SC', or 'even' when none stands out. */
  style: string | null;
  confidence: Confidence;
  dims: Record<Dim, Scored>;
  /** score: 0 to 100, how much of the text speaks of it. */
  traits: Record<Trait, Scored & { score: number }>;
  evidence: Evidence[];
  observed: Observed;
  /** What is not there, or limits the reading. */
  limits: string[];
}

// ---------- from a text to lines ----------

const HEADINGS: [Section | 'skip', RegExp][] = [
  ['headline', /^headline$/],
  ['summary', /^(?:(?:professional|career|executive) )?(?:summary|profile|objective)$|^about(?: me)?$/],
  ['experience', /^(?:(?:work|professional|relevant|other) )?experience$|^employment(?: history)?$|^(?:work|career) history$/],
  ['skills', /^(?:(?:technical|core|key|top|soft|other) )?(?:skills|competenc(?:y|ies))(?: (?:&|and) \w+)?$|^(?:tools|technologies|languages|tech stack)$/],
  ['education', /^education(?: (?:&|and) \w+)?$|^(?:qualifications|certifications?|certificates|courses|training|licenses (?:&|and) certifications)$/],
  ['projects', /^(?:(?:personal|side|selected|open source) )?projects$|^(?:portfolio|volunteering|volunteer(?: work| experience)?|accomplishments|achievements|awards|honou?rs(?: (?:&|and|-) ?awards)?|publications)$/],
  ['recommendations', /^recommendations(?: received)?$/],
  ['skip', /^(?:contact(?: details| info(?:rmation)?)?|interests|references)$/],
];
const MARK = /^\s*(?:[-–—*•▪●◦‣·]|o(?=\s)|\d+[.)](?=\s))\s*(?=\S)/;
const CONTACT = /@[\w-]+\.|https?:|www\.|linkedin\.com|github\.com|(?:\+|\b)\d[\d\s().-]{7,}\d\b/i;
const count = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’.+#-]*/gu) ?? []).length;
const headingOf = (line: string) => { const t = line.replace(/^[\s#*•_-]+|[\s:*_-]+$/g, '').toLowerCase(); return t.length <= 40 ? HEADINGS.find(([, re]) => re.test(t))?.[0] : undefined; };

/**
 * The lines of a résumé or a pasted profile, each under its heading. Left out: the name on top and
 * lines with contact details, which say nothing here and need not go anywhere. Pure.
 */
export function statementsOf(text: string): Statement[] {
  const out: Statement[] = [];
  let section: Section | 'skip' = 'other', open = false, first = true;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) { open = false; continue; }
    const head = headingOf(line);
    if (head) { section = head; open = false; first = false; continue; }
    if (first) { first = false; if (count(line) <= 5 && !/[.:]$/.test(line)) continue; }
    if (section === 'skip' || CONTACT.test(line) || /^page \d+ of \d+$/i.test(line)) { open = false; continue; }
    const bullet = MARK.test(raw), t = raw.replace(MARK, '').trim();
    const last = out.at(-1);
    // A line that starts in lower case goes on with the one before it: PDFs break lines anywhere.
    if (open && !bullet && last && /^[\p{Ll}(]/u.test(t)) last.text = `${last.text} ${t}`.slice(0, 700);
    else if (section === 'skills') out.push({ section, text: t, ...(bullet ? { bullet } : {}) });
    else for (const s of t.split(/(?<=[.!?])\s+(?=\p{Lu})/u)) out.push({ section, text: s.trim().slice(0, 700), ...(bullet ? { bullet } : {}) });
    open = true;
  }
  return out.filter((s) => /\p{L}/u.test(s.text)).slice(0, 800);
}
export const inputOf = (source: Source, text: string): ProfileInput => ({ source, statements: statementsOf(text) });
/** What makes two inputs the same one, for shortHash(). Pure. */
export const inputKey = (x: ProfileInput) => JSON.stringify([x.source, x.statements.map((s) => [s.section, s.text])]);

// ---------- the rules ----------

const w = (s: string) => new RegExp(String.raw`\b(?:${s})\b`, 'i');
/** What people did: verbs and the thing they were done to. */
const DID: [Trait, RegExp][] = [
  ['results', w(String.raw`(?:increas|boost|rais|reduc|sav|doubl|tripl|halv|exceed|surpass|achiev|accelerat)(?:e?s|ed|led|ing)|generat(?:ed|ing) (?:[\w$€£.,-]+ ){0,3}?(?:revenue|sales|leads|income)|grew|cut|won|beat|outperformed|delivered|hit (?:\w+ ){0,3}(?:targets?|goals?|quotas?)|(?:by|to) \d[\d.,]*(?=\s?%)`)],
  ['initiative', w(String.raw`initiated|founded|co-?founded|pioneered|launched|kick(?:ed)? ?-?off|spearheaded|took over|proposed|volunteered to|(?:built|created|started|set up|designed|wrote) (?:[\w-]+ ){0,8}?(?:from scratch|from the ground up)|introduced|first (?:hire|engineer|employee)|self-taught`)],
  ['leadership', w(String.raw`led|lead(?:ing)? (?:a|an|the|our|cross|\d+|teams?)|managed (?:[\w-]+ ){0,4}?(?:team|people|engineers|developers|designers|staff|agents|reports|employees)|directed|headed|supervised|oversaw|hired|built (?:a|the) team|direct reports|delegated`)],
  ['decisions', w(String.raw`decided|chose|selected|prioriti[sz](?:ed|ing)|negotiated|approved|owned|ownership of|responsible for (?:the )?(?:budget|strategy|roadmap|p&l)|set (?:the )?(?:direction|strategy|priorities|roadmap)|budget of`)],
  ['influence', w(String.raw`persuaded|convinced|pitched|sold|closed (?:\w+ ){0,3}(?:deals?|accounts?|sales)|promoted (?!to\b)|advocated|championed|inspired|motivated|evangeli[sz]ed|won over|buy-in|marketed`)],
  ['communication', w(String.raw`present(?:ed|ing) (?:to|at|on|the|our|findings|results)|spoke|speaker|public speaking|wrote (?:[\w-]+ ){0,3}?(?:articles?|guides?|posts?|documentation|docs|newsletters?)|blogged|published|facilitated|hosted|interviewed|workshops?|webinars?|demo(?:ed|nstrated)|explained|storytelling`)],
  ['relationships', w(String.raw`partnerships?|partnered|stakeholders?|client relationships?|customer relationships?|networked|community|communities|liaised|liaison|outreach|engaged with|account management`)],
  ['collaboration', w(String.raw`collaborat(?:ed|ing|ion)|worked (?:closely |together )?with|cross-functional|pair(?:ed)? ?-?program(?:med|ming)|together with|alongside|co-?ordinated with|as part of (?:a|the) team|joint(?:ly)?`)],
  ['support', w(String.raw`supported|support(?:ing)? (?:customers?|users?|clients?|teams?|colleagues)|helped|helping|assisted|mentor(?:ed|ing)|coached|coaching|trained|taught|tutored|onboard(?:ed|ing)|cared for|guided|resolved (?:\w+ ){0,3}(?:tickets?|issues?|complaints?)|on-call`)],
  ['steadiness', w(String.raw`maintain(?:ed|ing)|kept|sustained|ensured|continu(?:ed|ously)|long-term|for (?:over |more than )?(?:\d+|five|six|seven|eight|nine|ten) years|uptime|reliability|operated|administered|consistently`)],
  ['analysis', w(String.raw`analy[sz](?:ed|ing)|analysis|analytics|research(?:ed|ing)|investigated|diagnosed|debugg(?:ed|ing)|measured|modell?ed|forecast(?:ed|ing)?|evaluated|assessed|benchmark(?:ed|s|ing)?|root causes?|profiled|a/b test(?:s|ed|ing)?|experiments?|data-driven`)],
  ['quality', w(String.raw`audit(?:ed|s|ing)?|test(?:ed|ing| coverage| suites?)|unit tests?|code reviews?|reviewed|verified|validated|accura(?:cy|te)|compliance|complied|standards?|quality assurance|qa|error rates?|refactor(?:ed|ing)|accessibility`)],
  ['structure', w(String.raw`plan(?:ned|ning)|organi[sz](?:ed|ing)|scheduled|documented|architected|standardi[sz](?:ed|ing)|streamlined|automat(?:ed|ing|ion)|(?:improved|redesigned|mapped|defined) (?:[\w-]+ ){0,4}?process(?:es)?|procedures?|specifications?|systemati[sz]ed|designed|migrat(?:ed|ion)|defined`)],
];
/** Words people use about themselves. They count half: anyone can write them. Not looked for under a job, where they are about things (“structured data”). */
const SAID: [Trait, RegExp][] = [
  ['results', w('results?[- ](?:driven|oriented|focused)|goal[- ]oriented|ambitious|(?<!-)driven|competitive|high[- ]achieving|impact[- ]driven')],
  ['initiative', w('self[- ]starter|proactive|entrepreneurial|self[- ]motivated|takes? initiative|hands[- ]on|resourceful|self[- ]directed')],
  ['leadership', w('leadership|(?:natural|strong|experienced) leader|people management|team management')],
  ['decisions', w('decisive|decision[- ]making|strategic(?: think(?:er|ing))?|assertive')],
  ['influence', w('persuasive|charismatic|enthusiastic|passionate|energetic|negotiation|inspiring|outgoing')],
  ['communication', w('(?:excellent|strong|great|good|clear|effective) (?:\\w+ (?:and|&) )?(?:\\w+ )?communicat(?:or|ion)(?: skills)?|communication(?: skills)?|presentation skills|public speaking|articulate')],
  ['relationships', w('people person|relationship[- ]build(?:er|ing)|interpersonal(?: skills)?|networker|networking skills|sociable|friendly')],
  ['collaboration', w('team[- ]player|teamwork|collaborative|cooperative|team[- ]oriented|works? well (?:in|with) (?:a )?(?:teams?|others)')],
  ['support', w('patience|patient(?=,| and | with |\\.|$)|empath(?:y|etic)|supportive|caring|helpful|good listener|active listening|customer[- ]focused|service[- ]minded')],
  ['steadiness', w('reliable|dependable|loyal|calm|steady|consistent|adaptable|hard[- ]?working|dedicated|committed')],
  ['analysis', w('analytical(?: think(?:er|ing)| skills| mindset)?|problem[- ]solv(?:er|ing)(?: skills)?|critical think(?:er|ing)|logical|inquisitive|curious')],
  ['quality', w('detail[- ]oriented|attention to detail|meticulous|thorough|precise|perfectionist|conscientious|high standards|careful')],
  ['structure', w('organi[sz]ed|organi[sz]ational skills|methodical|structured(?! data)|systematic|time management|disciplined')],
];
/** A title that says they led people. Not product, project or account managers: those titles do not say so. */
const LEADS = /(?<!\b(?:product|project|program|programme|account|community|content|success|office|release|case) )\b(?:manager|director|head of|vp|vice president|chief|cto|ceo|coo|team lead|tech lead|lead (?:engineer|developer|designer|analyst)|supervisor|founder|co-founder)\b/i;
const VAGUE = /^(?:responsible for|duties (?:included|include)|tasked with|worked on|helped (?:with|to)?|assisted (?:with|in)?|involved in|participated in)\b/i;

/** What the rules find in each line: a trait once a line, a deed before a claim. Pure. */
export function findEvidence(x: ProfileInput): Evidence[] {
  const out: Evidence[] = [];
  for (const { section, text, bullet } of x.statements) {
    const by = new Map<Trait, Evidence>(), others = section === 'recommendations';
    const put = (trait: Trait, kind: EvidenceKind, m: string) => { if (!by.has(trait)) by.set(trait, { trait, kind: others ? 'others' : kind, quote: text, section, cue: m.toLowerCase().replace(/\d[\d.,]*/g, '#').replace(/\s+/g, ' ') }); };
    // A list of skills names things; it does not tell of anything done.
    if (section !== 'skills') {
      for (const [t, re] of DID) { const m = re.exec(text.replace(/\bLED\b/g, '')); if (m) put(t, 'shown', m[0]); }
      if (!bullet && !others && section !== 'summary' && count(text) <= 14) { const m = LEADS.exec(text); if (m) put('leadership', 'shown', m[0]); }
    }
    if (!['experience', 'projects', 'education'].includes(section)) for (const [t, re] of SAID) { const m = re.exec(text); if (m) put(t, 'said', m[0]); }
    out.push(...by.values());
  }
  return out;
}

// ---------- the counting ----------

const perLang = (text: string, re: RegExp) => (text.match(re) ?? []).length;
/** Whether the rules can read it: they know English words only. Pure. */
export function looksEnglish(x: ProfileInput): boolean {
  const t = x.statements.map((s) => s.text).join(' ');
  return perLang(t, /\b(?:the|and|of|to|in|for|with|on|by|at|from|an|is|as)\b/gi) >= perLang(t, /(?<![\p{L}])(?:de|la|el|los|las|que|en|con|para|por|del|und|der|das|mit|für|von|et|les|des|du|dans|pour|avec|sur|ng|sa|mga|ang|il|di|em|een|het|van|voor|och|för|av|som|na)(?![\p{L}])/giu);
}
/** Yours to read in the list of lines; counted, not interpreted. Pure. */
function observe(x: ProfileInput, evidence: Evidence[]): Observed {
  const text = x.statements.map((s) => s.text).join('\n'), work = x.statements.filter((s) => (s.section === 'experience' || s.section === 'projects') && s.bullet || (s.section === 'experience' && count(s.text) >= 8));
  return {
    words: count(text), lines: x.statements.length, signals: new Set(evidence.map((e) => e.quote)).size, work: work.length, numbers: work.filter((s) => /\d/.test(s.text.replace(/\b(?:19|20)\d\d\b/g, ''))).length,
    sections: [...new Set(x.statements.map((s) => s.section))].filter((s) => s !== 'other'),
    skills: skillsIn('', text).map(([k]) => SKILL_BY_KEY.get(k)?.label ?? k),
    titles: x.statements.flatMap((s) => (s.section === 'experience' && !s.bullet ? /^(.{2,80}?) at .{2,80} \([^()]*\d{4}[^()]*\)$/.exec(s.text)?.[1] ?? [] : [])).slice(0, 12),
    vague: x.statements.filter((s) => s.section !== 'recommendations' && VAGUE.test(s.text)).map((s) => s.text).slice(0, 8),
  };
}

const WEIGHT: Record<EvidenceKind, number> = { shown: 1, others: 1, said: 0.5 };
/** The least that is scored at all: this many lines with evidence, and this many words. */
export const LEAST = { lines: 4, words: 40 };
const sureness = (n: number, cues: number, firm: number): Confidence => (!n ? 'none' : n >= 6 && cues >= 4 && firm * 2 >= n ? 'high' : n >= 3 && cues >= 2 ? 'medium' : 'low');

/** From evidence to numbers: the same for rules, AI and several texts put together. Pure. */
export function score(source: DiscResult['source'], evidence: Evidence[], observed: Observed, limits: string[] = []): DiscResult {
  const seen = new Map<string, number>(), pts = Object.fromEntries(TRAIT_KEYS.map((t) => [t, 0])) as Record<Trait, number>;
  for (const e of evidence) {
    // The same word again counts half, then a third: twelve times “supported” is not twelve signs.
    const k = `${e.trait}|${e.cue}`, n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n); pts[e.trait] += WEIGHT[e.kind] / n;
  }
  const sure = (list: Evidence[]): Scored => ({ lines: list.length, confidence: sureness(list.length, new Set(list.map((e) => e.cue)).size, list.filter((e) => e.kind !== 'said').length) });
  const traits = Object.fromEntries(TRAIT_KEYS.map((t) => [t, { ...sure(evidence.filter((e) => e.trait === t)), score: Math.round(100 * (1 - Math.exp(-pts[t] / 2.5))) }])) as DiscResult['traits'];
  const dims = Object.fromEntries(DIM_KEYS.map((d) => [d, sure(evidence.filter((e) => TRAITS[e.trait][0] === d))])) as DiscResult['dims'];
  const lines = new Set(evidence.map((e) => e.quote)).size, enough = lines >= LEAST.lines && observed.words >= LEAST.words;
  const raw = DIM_KEYS.map((d) => TRAIT_KEYS.reduce((n, t) => n + (TRAITS[t][0] === d ? pts[t] : 0), 0)), shares = enough ? toShares(raw) : null;
  return {
    source, shares, style: shares && styleOf(shares), traits, dims, evidence, observed, limits,
    confidence: !enough ? 'none' : lines >= 14 && observed.words >= 250 ? 'high' : lines >= 7 && observed.words >= 120 ? 'medium' : 'low',
  };
}
/** Whole numbers that add up to 100. Pure. */
export function toShares(raw: number[]): Record<Dim, number> {
  const all = raw.reduce((a, b) => a + b, 0), exact = raw.map((x) => x / all * 100), out = exact.map(Math.floor);
  // What rounding down left over goes to those it took the most from.
  const order = exact.map((x, i) => ({ i, lost: x - Math.floor(x) })).sort((a, b) => b.lost - a.lost || a.i - b.i);
  const more = new Set(order.slice(0, 100 - out.reduce((a, b) => a + b, 0)).map((x) => x.i));
  return Object.fromEntries(DIM_KEYS.map((d, i) => [d, itemAt(out, i) + (more.has(i) ? 1 : 0)])) as Record<Dim, number>;
}
/** The letters that stand out: one that is well ahead, else the first two; 'even' when all four are close. Pure. */
export function styleOf(s: Record<Dim, number>): string {
  const by = [...DIM_KEYS].sort((a, b) => s[b] - s[a]), first = itemAt(by, 0), second = itemAt(by, 1);
  return s[first] - s[itemAt(by, 3)] <= 12 ? 'even' : s[first] - s[second] >= 15 ? first : first + second;
}
export const styleName = (style: string | null) => (style === null ? 'Not enough to say' : style === 'even' ? 'No one style stands out' : [...style].map((d) => DIMS[d as Dim]).join(' and '));

const LIMIT = {
  little: 'There is too little in it that speaks of behavior to give percentages. They appear from 4 such lines and 40 words on.',
  language: 'The fixed rules only know English words, and most of this seems to be in another language.',
  work: 'No list of what you did in each job was found. That is where most evidence comes from.',
  about: 'No summary or About section was found.',
  recs: 'No recommendations are in it, so nothing here is in someone else’s words.',
};
function limitsOf(x: ProfileInput, o: Observed): string[] {
  const has = (s: Section) => o.sections.includes(s);
  return [!o.work && LIMIT.work, !has('summary') && LIMIT.about, x.source === 'linkedin' && !has('recommendations') && LIMIT.recs].filter((s): s is string => !!s);
}
/** The whole reading. found: evidence from elsewhere (an AI), checked with checkQuotes first; else the rules look for it. Pure. */
export function analyze(x: ProfileInput, found?: Evidence[]): DiscResult {
  const foreign = !found && !looksEnglish(x), evidence = found ?? (foreign ? [] : findEvidence(x)), o = observe(x, evidence), r = score(x.source, evidence, o, limitsOf(x, o));
  return { ...r, limits: [...(foreign ? [LIMIT.language] : r.shares ? [] : [LIMIT.little]), ...r.limits] };
}

const flat = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').replace(/^[\s"'•*-]+|[\s"'.,;]+$/g, '');
/** What an AI pointed out, kept only where the line really says it. n: the line's number, from 1. Pure. */
export function checkQuotes(x: ProfileInput, found: { n: number; trait: string; kind: string; quote: string }[]): Evidence[] {
  const out = new Map<string, Evidence>();
  for (const f of found) {
    const s = x.statements[f.n - 1], q = flat(f.quote);
    if (!s || !isTrait(f.trait) || q.length < 4 || !flat(s.text).includes(q)) continue;
    const k = `${f.n}|${f.trait}`;
    if (!out.has(k)) out.set(k, { trait: f.trait, kind: s.section === 'recommendations' ? 'others' : f.kind === 'said' || s.section === 'skills' ? 'said' : 'shown', quote: s.text, section: s.section, cue: q });
  }
  return [...out.values()];
}

/** Several texts as one: a line that is in two of them counts once. Pure. */
export function combine(list: DiscResult[]): DiscResult | null {
  if (!list.length) return null;
  const evidence = new Map<string, Evidence>(), o = list.map((r) => r.observed), uniq = <T>(xs: T[]) => [...new Set(xs)];
  for (const r of list) for (const e of r.evidence) { const k = `${e.trait}|${flat(e.quote)}`; if (!evidence.has(k)) evidence.set(k, e); }
  const sources = uniq(list.map((r) => r.source)), top = (xs: Observed[], f: (x: Observed) => number) => xs.reduce((a, b) => (f(b) > f(a) ? b : a));
  // Résumés of one person repeat each other, so only the longest of them counts, and LinkedIn beside it.
  const longest = sources.map((s) => top(list.filter((r) => r.source === s).map((r) => r.observed), (x) => x.words)), sum = (f: (x: Observed) => number) => longest.reduce((n, x) => n + f(x), 0), work = top(o, (x) => x.work);
  const r = score((sources.length === 1 && sources[0]) || 'both', [...evidence.values()], { words: sum((x) => x.words), lines: sum((x) => x.lines), signals: 0, work: work.work, numbers: work.numbers, sections: uniq(o.flatMap((x) => x.sections)), skills: uniq(o.flatMap((x) => x.skills)), titles: o.find((x) => x.titles.length)?.titles ?? [], vague: uniq(o.flatMap((x) => x.vague)), ...(list.length > 1 ? { texts: list.length } : {}) });
  r.observed.signals = new Set(r.evidence.map((e) => e.quote)).size;
  if (!r.shares) r.limits = [LIMIT.little];
  return r;
}

// ---------- what it may suggest (interpretation, always worded as such) ----------

const TALK: Record<Dim, string> = {
  D: 'Direct: what was decided and what came of it.', I: 'Lively: people, stories and winning others over.',
  S: 'Calm and considerate: who was helped, and working together.', C: 'Precise: methods, facts and how things were checked.',
};
const STRONG = (x: Scored & { score: number }) => x.confidence === 'high' || x.confidence === 'medium';
export interface Reading { strengths: Trait[]; talk: string; lead: string; think: string; blind: string[] }
/** Each line of it rests on traits with evidence; where there is none it says so. Null without shares. Pure. */
export function readingOf(r: DiscResult): Reading | null {
  if (!r.shares) return null;
  const s = r.shares, T = r.traits, top = itemAt([...DIM_KEYS].sort((a, b) => s[b] - s[a]), 0);
  const pair = (a: Trait, b: Trait, both: string, one: string, two: string) => {
    const x = T[a], y = T[b];
    return !x.lines && !y.lines ? 'The text says nothing about this.' : x.lines && y.lines && Math.abs(x.score - y.score) < 20 ? both : x.score > y.score ? one : two;
  };
  const few = DIM_KEYS.filter((d) => s[d] <= 12).sort((a, b) => s[a] - s[b]);
  return {
    strengths: TRAIT_KEYS.filter((t) => STRONG(T[t]) && r.evidence.some((e) => e.trait === t && e.kind !== 'said')).sort((a, b) => T[b].score - T[a].score).slice(0, 4),
    talk: TALK[top],
    lead: pair('leadership', 'collaboration', 'Both taking the lead and working alongside others show.', 'Taking the lead shows more than working alongside others.', 'Working alongside others shows more than taking the lead.'),
    think: pair('analysis', 'decisions', 'Both studying a problem and deciding show.', 'Studying a problem shows more than making the call.', 'Making the call shows more than studying a problem.'),
    blind: few.map((d) => `${r.dims[d].lines ? 'Little' : 'Nothing'} in the text speaks of ${DIM_ABOUT[d]}. A reader may miss it, whether or not it is true of you.`),
  };
}

/** How many lines about work have a number. Of several texts, the one that says the most about work. Pure. */
export const numbersLine = (o: Observed) => `${o.numbers} of ${o.work} lines about your work have a number in them${o.texts ? ', in the text that says the most about it' : ''}.`;

export interface Tip { text: string; quote?: string }
/** How to show more clearly what is already true. Never towards a “better” mix: there is none. Pure. */
export function tipsFor(r: DiscResult): Tip[] {
  const out: Tip[] = [], o = r.observed, shown = new Set(r.evidence.filter((e) => e.kind !== 'said').map((e) => e.trait));
  for (const e of r.evidence.filter((x) => x.kind === 'said' && !shown.has(x.trait) && x.section !== 'skills').slice(0, 3)) out.push({ text: `This claims ${TRAITS[e.trait][1].toLowerCase()}, and no other line shows it. If you have an example, a line with what you did says more.`, quote: e.quote });
  for (const q of o.vague.slice(0, 2)) out.push({ text: 'This tells of a task, not of your part in it. Start with what you did, if it was more than helping.', quote: q });
  if (o.work >= 4 && o.numbers * 3 < o.work) out.push({ text: `${numbersLine(o)} Where you know one and can explain it, add it.` });
  const none = DIM_KEYS.filter((d) => !r.dims[d].lines);
  if (r.shares && none.length) out.push({ text: `No line speaks of ${none.map((d) => DIM_ABOUT[d]).join('; or of ')}. If that was part of your work and matters for the role, say so. If not, leave it: no mix of the four is the right one.` });
  return out;
}

// ---------- two readings side by side ----------

export interface Difference { dims: { d: Dim; a: number; b: number; diff: number }[] | null; traits: { t: Trait; a: number; b: number; diff: number }[]; onlyA: string[]; onlyB: string[]; notes: string[] }
/** What one says and the other does not. Differences under 10 points are not worth a word. Pure. */
export function compare(a: DiscResult, b: DiscResult): Difference {
  const p = a.shares, q = b.shares, dims = p && q ? DIM_KEYS.map((d) => ({ d, a: p[d], b: q[d], diff: q[d] - p[d] })) : null;
  const traits = TRAIT_KEYS.map((t) => ({ t, a: a.traits[t].score, b: b.traits[t].score, diff: b.traits[t].score - a.traits[t].score }));
  const name = (t: Trait) => TRAITS[t][1].toLowerCase(), gone = (x: DiscResult, y: DiscResult) => TRAIT_KEYS.filter((t) => STRONG(x.traits[t]) && !y.traits[t].lines).map(name);
  const notes: string[] = [], onlyInA = gone(a, b), onlyInB = gone(b, a);
  for (const x of dims ?? []) if (Math.abs(x.diff) >= 15) notes.push(`${DIMS[x.d]} is ${Math.abs(x.diff)} points ${x.diff > 0 ? 'higher' : 'lower'} in the second.`);
  if (onlyInA.length) notes.push(`Only the first shows ${onlyInA.join(', ')}.`);
  if (onlyInB.length) notes.push(`Only the second shows ${onlyInB.join(', ')}.`);
  return { dims, traits, notes, onlyA: a.observed.skills.filter((s) => !b.observed.skills.includes(s)), onlyB: b.observed.skills.filter((s) => !a.observed.skills.includes(s)) };
}

// ---------- a résumé beside a posting (#568) ----------

/** What a posting asks of the person, in the words postings use: the same traits, told forward instead of back. */
const ASKS: [Trait, RegExp][] = [
  ['results', w(String.raw`results?[- ](?:driven|oriented|focused)|goal[- ]oriented|deliver (?:[\w-]+ ){0,3}?results|(?:meet|hit|exceed|achieve|reach)(?:ing)? (?:[\w-]+ ){0,3}?(?:targets?|goals?|quotas?|objectives)|driv(?:e|ing) (?:[\w-]+ ){0,3}?(?:growth|results|revenue|sales)|ambitious`)],
  ['initiative', w(String.raw`self[- ](?:starter|motivated|directed|driven)|proactive(?:ly)?|(?:tak(?:e|es|ing) )(?:the )?initiative|entrepreneurial|from scratch|(?:work|working|operate) (?:independently|autonomously)|autonomous(?:ly)?|resourceful`)],
  ['leadership', w(String.raw`lead(?:ing)? (?:a|an|the|our|cross|projects?|\d+|teams?)|(?:manag|supervis)(?:e|ing) (?:[\w-]+ ){0,3}?(?:team|people|engineers|developers|designers|staff|agents|reports|employees)|leadership (?:skills|experience|qualities|abilit(?:y|ies))|people management|direct reports|delegat(?:e|ing)`)],
  ['decisions', w(String.raw`decision[- ]making|mak(?:e|ing) (?:[\w-]+ ){0,3}?decisions|prioriti[sz](?:e|ing|ation)|negotiat(?:e|ing|ion)|tak(?:e|ing) (?:full )?ownership|ownership of|own (?:the|our)|good judge?ment|set(?:ting)? (?:the )?(?:direction|strategy|priorities|roadmap)|strategic think(?:er|ing)|decisive`)],
  ['influence', w(String.raw`persua(?:de|ding|sive|sion)|influenc(?:e|ing)|pitch(?:ing)?|clos(?:e|ing) (?:[\w-]+ ){0,2}?(?:deals?|accounts?|sales)|sell(?:ing)?|evangeli[sz](?:e|ing)|inspir(?:e|ing)|motivat(?:e|ing) (?:others|people|teams?)|energetic|outgoing|charismatic`)],
  ['communication', w(String.raw`communicat(?:e|es|ion|or|ing)|present(?:ing)? (?:to|your|our|findings|ideas|results)|presentations?|presentation skills|public speaking|explain(?:ing)?|articulate|storytelling|facilitat(?:e|ing)|(?:run|host)(?:ning|ing)? (?:[\w-]+ ){0,2}?(?:workshops?|webinars?|demos?)`)],
  ['relationships', w(String.raw`relationships?|stakeholders?|partner(?:ing)? with|partnerships|(?:client|customer)[- ]facing|interpersonal|outreach|liais(?:e|ing|on)|rapport`)],
  ['collaboration', w(String.raw`collaborat(?:e|es|ion|ive|ively|ing)|team[- ]?player|teamwork|work(?:ing)? (?:closely|together|effectively|well) with|cross-functional(?:ly)?|alongside|co-?ordinat(?:e|ing) with|part of (?:a|the|our) team`)],
  ['support', w(String.raw`(?:support|help|assist)(?:ing)? (?:[\w-]+ ){0,2}?(?:customers?|users?|clients?|teams?|teammates|colleagues|others|people|students)|mentor(?:ing)?|coach(?:ing)?|train(?:ing)? (?:new|staff|users|customers|colleagues|team)|empath(?:y|etic)|patience|customer service|on-call|resolv(?:e|ing) (?:[\w-]+ ){0,3}?(?:tickets?|issues?|complaints?)`)],
  ['steadiness', w(String.raw`reliab(?:le|ility|ly)|dependab(?:le|ility)|maintain(?:ing)?|consisten(?:t|tly|cy)|adaptab(?:le|ility)|under pressure|uptime|calm|long-term`)],
  ['analysis', w(String.raw`analy[sz](?:e|ing)|analysis|analytical|research(?:ing)?|investigat(?:e|ing)|diagnos(?:e|ing)|debug(?:ging)?|troubleshoot(?:ing)?|problem[- ]solv(?:ing|er)|solv(?:e|ing) (?:[\w-]+ ){0,3}?problems|critical think(?:er|ing)|evaluat(?:e|ing)|assess(?:ing)?|data-driven|root causes?|curio(?:us|sity)|inquisitive`)],
  ['quality', w(String.raw`(?:attention|eye) (?:to|for) detail|detail[- ]oriented|high[- ]quality|quality (?:assurance|control|standards)|test(?:ing| coverage)|(?:unit|automated|integration) tests?|writ(?:e|ing) tests|(?:code|peer) reviews?|review(?:ing)? (?:code|work|documents?)|accura(?:cy|te|tely)|complian(?:ce|t)|standards|thorough(?:ly|ness)?|meticulous|precis(?:e|ion)|best practices|audit(?:s|ing)?|accessibility|qa`)],
  ['structure', w(String.raw`planning|plan(?= (?:and|the|your|our|projects?|work|sprints?|events?|campaigns?|releases?)\b)|organi[sz](?:e|ing|ed)|organi[sz]ational (?:skills|abilit(?:y|ies))|schedul(?:e|es|ing)|document(?:ing|ation)|document (?:the|your|our|and)|(?:defin|improv|design|build|develop|creat)(?:e|ing)? (?:[\w-]+ ){0,4}?process(?:es)?|streamlin(?:e|ing)|standardi[sz](?:e|ing)|automat(?:e|ing|ion)|(?:project|time) management|deadlines?|methodical|systematic|structured (?:way|approach|manner)|specifications?|procedures?`)],
];
// Of the employer and not of the person: what a posting says under these, or about itself, asks nothing of you.
const THEIRS = /^(?:about (?:us|the company|our|[\w&. ]+ inc)|who we are|our (?:story|mission|values|culture|company|benefits|offer|perks)|(?:the )?(?:company|employee )?(?:benefits|perks)|benefits|perks|(?:what|why) (?:we offer|you(?:['’]ll| will) (?:get|love)|join|us)|why .{0,40}\?|what(?:['’]s| is) in it for you|compensation|salary|pay|equal opportunit|diversity|how to apply|(?:our )?(?:hiring|interview|application) process|privacy|legal)/i;
const YOUR_PART = /^(?:(?:about|who) you|about the (?:role|job|position|team)|(?:the |your |key |job |main )?(?:role|job|position|mission|impact|tasks|duties|responsibilit|requirement|qualification|skills|profile)|(?:what|who|how) (?:you|we(?:['’]re| are) looking)|you(?: have|(?:['’]ll| will)(?: do| be doing| bring| need| have)?| bring| are| might have)?:?$|(?:basic|minimum|preferred|required|desired|additional|technical) |(?:nice|good|great|must)[- ](?:to[- ])?have|bonus|in this role|day[- ]to[- ]day)/i;
const YOURS = /\b(?:you|your|candidate|applicant|looking for|seeking|someone|must|required?|responsib\w+|requirements?|qualifications?|skills|experience|role)\b/i;
const OURS = /^(?:we|we['’]re|our|us|at \p{Lu}[\w&. ]{1,40},? we|join us)\b/iu, LAW = /equal opportunit|regardless of|discriminat|accommodation|protected (?:status|class)|401\(?k|paid time off|health insurance/i;
/** The lines of a posting that are about the person they want. Pure. */
export function asksOf(posting: string): Statement[] {
  const out: Statement[] = [];
  let theirs = false;
  for (const raw of posting.split('\n')) {
    const bullet = MARK.test(raw), line = raw.replace(MARK, '').replace(/^[#*_\s]+|[*_\s]+$/g, '');
    if (!line) continue;
    // A heading says whose part it is, until the next one. A short line that is none (lists lose their dots) belongs to the part it is in.
    const their = THEIRS.test(line);
    if (!bullet && count(line) <= 8 && !/[.!;,]$/.test(line) && (their || (count(line) <= 5 && YOUR_PART.test(line)) || /[:?]$/.test(line))) { theirs = their; continue; }
    if (theirs) continue;
    for (const s of line.split(/(?<=[.!?;])\s+(?=\p{Lu})/u)) if (!LAW.test(s) && !(OURS.test(s) && !YOURS.test(s))) out.push({ section: 'other', text: s.trim().slice(0, 400), ...(bullet ? { bullet } : {}) });
  }
  return out.slice(0, 300);
}
/** What the posting's words ask for, counted like a résumé. Pure. */
export function readPosting(posting: string): DiscResult {
  const x: ProfileInput = { source: 'resume', statements: asksOf(posting) }, foreign = !looksEnglish(x);
  const evidence = foreign ? [] : x.statements.flatMap(({ text, section }) => ASKS.flatMap(([trait, re]): Evidence[] => { const m = re.exec(text); return m ? [{ trait, kind: 'shown', quote: text, section, cue: m[0].toLowerCase().replace(/\s+/g, ' ') }] : []; }));
  return score('resume', evidence, { ...observe(x, evidence), skills: [], titles: [], vague: [] }, foreign ? [LIMIT.language] : []);
}
/** One of the four that the posting asks more of than the résumé shows, and the words that say so. */
export interface AskedMore { d: Dim; /** Its share in the posting, and in the résumé. */ asked: number; shown: number; traits: { t: Trait; /** Lines of the résumé that speak of it. */ lines: number; quotes: string[] }[] }
export interface BesidePosting { /** Why nothing can be said; '' when it can. */ why: string; /** Null when the two are about alike. */ more: AskedMore | null }
/** Differences under this many points are not worth a word, as both are estimates. */
const APART = 10;
/** What the posting's own words ask more of than the résumé shows. Never that one mix is better, or that you should say what is not so. Pure. */
export function besidePosting(r: DiscResult, posting: string): BesidePosting {
  if (!r.shares) return { why: 'The résumé says too little to compare it with the posting.', more: null };
  if (!posting.trim()) return { why: 'The words of the posting are not here.', more: null };
  const p = readPosting(posting), a = p.shares, b = r.shares;
  if (!a) return { why: p.limits.length ? 'The posting seems to be in another language, and the fixed rules only know English words.' : 'The posting says too little about how you would work to compare.', more: null };
  const d = itemAt([...DIM_KEYS].sort((x, y) => Number(p.dims[y].lines >= 2) - Number(p.dims[x].lines >= 2) || (a[y] - b[y]) - (a[x] - b[x])), 0);
  if (p.dims[d].lines < 2 || a[d] - b[d] < APART) return { why: '', more: null };
  const gap = (t: Trait) => p.traits[t].score - r.traits[t].score;
  const traits = TRAIT_KEYS.filter((t) => TRAITS[t][0] === d && p.traits[t].lines).sort((x, y) => gap(y) - gap(x)).slice(0, 2);
  return { why: '', more: { d, asked: a[d], shown: b[d], traits: traits.map((t) => ({ t, lines: r.traits[t].lines, quotes: p.evidence.filter((e) => e.trait === t).slice(0, 2).map((e) => e.quote) })) } };
}
/** The same in words. `asks`: what the posting asks more of, or that the two are about alike, or why it is not known. `own`: where the résumé stands. Pure. */
export function besideWords({ why, more }: BesidePosting): { asks: string; own: string } {
  if (why) return { asks: `What the posting asks more of is not known. ${why}`, own: '' };
  if (!more) return { asks: 'The posting’s words and this résumé are about alike.', own: '' };
  const names = more.traits.map((x) => TRAITS[x.t][1].toLowerCase()).join(', ');
  return { asks: `The posting’s words ask more of ${DIMS[more.d]} (${names}) than this résumé shows.`,
    own: more.traits.map(({ t, lines }) => `${TRAITS[t][1]}: ${lines ? `${lines} line${lines === 1 ? '' : 's'} of this résumé` : 'no line of this résumé'}`).join(' · ') };
}
/** What to ask of whoever writes the résumé, to send or to change: only what is there already. Pure. */
export const wishFor = (m: AskedMore) => `Show more of my ${m.traits.map((x) => TRAITS[x.t][1].toLowerCase()).join(', and of my ')}, where my résumés say it.`;
