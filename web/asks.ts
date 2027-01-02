// What a posting says about applying to it (#501): the degree, a cover letter, a test, interview stages, what else the
// application needs and who reads it. Fixed rules, no AI. The scanner stores the answers with the posting's other
// facts (facts.ts), each with the sentence it came from, and the list of open roles carries them in a compact form.
//
// Only what the text says is an answer. What it does not mention is null: not known, never "not needed".

import type { AskedDegree, ExtraAsk, PostingAsks, RoleAsks } from './types.ts';

/** Shorter than this a text is a stub, and its silence says nothing. */
const ENOUGH = 60;
/** What is read of a very long text. */
const MAX_TEXT = 60_000;

/** The sentence or line around a match. */
function sentence(t: string, i: number, len: number): string {
  const start = Math.max(t.lastIndexOf('\n', i - 1) + 1, t.lastIndexOf('. ', i - 1) + 1, i - 120);
  const rest = t.slice(i + len, i + len + 140), end = rest.search(/\n|[.!?](?=\s|$)/);
  return t.slice(start, i + len + (end < 0 ? rest.length : end + 1)).replace(/\s+/g, ' ').trim().slice(0, 200);
}
/** The first match whose sentence passes, as [match, sentence]. At most 40 are tried. */
function first(t: string, re: RegExp, ok: (s: string, at: number) => boolean = () => true): [RegExpMatchArray & { index: number }, string] | null {
  let n = 0;
  for (const m of t.matchAll(re)) {
    if (++n > 40) return null;
    const s = sentence(t, m.index, m[0].length);
    if (ok(s, m.index)) return [m, s];
  }
  return null;
}

// ---------- degree ----------
const NO_DEGREE = /\bno (?:college |university |formal )?degree (?:is )?(?:required|needed|necessary)|\bdegree (?:is )?(?:not|n['’]t) (?:required|needed|necessary)|\b(?:do not|don['’]t) (?:need|require) a (?:college |university )?degree\b/gi;
const DEGREES: [AskedDegree['level'], RegExp][] = [
  ['bachelor', /\bbachelor(?:['’]?s)?\b|\bB\.?(?:Sc|S|A)\.?(?:\/M\.?S\.?)? (?:degree|in)\b|\b(?:undergraduate|university|college|four[- ]year|4[- ]year) degree\b|\bdegree in [a-z]/gi],
  ['master', /\bmaster['’]?s? (?:degree|in|or)\b|\bM\.?Sc\b|\bMBA\b|\bM\.?S\.? (?:degree|in)\b/gi],
  ['phd', /\bph\.?\s?d\b(?!s)|\bdoctorate\b|\bdoctoral degree\b/gi],
];
const NOT_ASKED = /\b(?:our|their) (?:founders?|team|people|engineers)\b|\bfounded by\b|\bteam of\b|\btuition\b|\breimburs|\bscrum master\b/i;
const SOFT = /\bprefer(?:red|ably|ence)?\b|\b(?:a|is a|big|huge) plus\b|\bnice[- ]to[- ]have\b|\bbonus\b|\bideally\b|\bdesirable\b|\badvantage(?:ous)?\b/i;
const EQUIVALENT = /\bequivalent\b|\bor (?:relevant|comparable|similar|practical|work) (?:work |professional |practical )?experience\b/i;
/** The heading above says that what follows is only nice to have. */
function underSoft(t: string, at: number): boolean {
  const lines = t.slice(Math.max(0, at - 800), at).split('\n').slice(0, -1).reverse();
  const head = lines.find((l) => l.length < 70 && /:\s*$|\b(?:requirements?|qualifications?|must[- ]haves?|nice[- ]to[- ]haves?|bonus points|pluses|you have|you bring)\b/i.test(l) && !/^\s*[-•*]/.test(l));
  return !!head && SOFT.test(head);
}
function degreeOf(t: string): PostingAsks['degree'] {
  const no = first(t, NO_DEGREE);
  if (no) return { level: 'none', need: 'required', quote: no[1] };
  for (const [level, re] of DEGREES) {
    const hit = first(t, re, (s) => !NOT_ASKED.test(s));
    if (hit) return { level, need: EQUIVALENT.test(hit[1]) ? 'equivalent' : SOFT.test(hit[1]) || underSoft(t, hit[0].index) ? 'preferred' : 'required', quote: hit[1] };
  }
  return null;
}

// ---------- cover letter ----------
const LETTER = /\b(?:cover(?:ing)?|motivation(?:al)?) letters?\b|\bletter of motivation\b/gi;
function coverOf(t: string): PostingAsks['cover'] {
  const hit = first(t, LETTER);
  if (!hit) return null;
  const s = hit[1];
  const no = /\bno (?:need (?:for|to (?:send|write|include)) )?(?:a )?(?:cover|motivation)|\b(?:do not|don['’]t) (?:need|send|include|require|want|bother with|read) (?:us )?(?:a |your )?(?:cover|motivation)|letters? (?:is |are )?(?:not|isn['’]t|aren['’]t) (?:required|needed|necessary|mandatory)|\bwithout a cover/i.test(s);
  return { need: no ? 'no' : /\boptional|\bif you (?:like|want|wish|would like)|\bwelcome\b|\bfeel free\b|\bencouraged?\b|\bnice to have\b/i.test(s) ? 'optional' : 'asked', quote: s };
}

// ---------- tests and stages ----------
/** Words that say a text is about how people are hired, not about the work itself. */
const HIRING = /\b(?:interview(?:s|ing)?|candidates?|applicants?|(?:hiring|recruitment|recruiting|selection|application) (?:process|stages?|steps?)|next steps|you(?:['’]ll| will) be (?:asked|invited))\b/i;
const TAKE_HOME = /\btake[- ]home (?:assignment|test|task|exercise|challenge|project|assessment|interview)|\bhome (?:assignment|task)\b|\b(?:paid |short )?(?:trial|test) (?:project|task|week|day)\b|\bwork sample\b|\bcase study (?:exercise|interview|round|presentation)\b/gi;
const TEST = /\b(?:technical|coding|skills?|online|written|aptitude|cognitive|psychometric|language) (?:assessment|test|challenge|exercise)\b|\blive[- ]coding\b|\bcoding interview\b/gi;
function testOf(t: string): PostingAsks['test'] {
  const about = (_: string, at: number) => HIRING.test(t.slice(Math.max(0, at - 250), at + 200));
  const home = first(t, TAKE_HOME, about);
  if (home) return { kind: 'takehome', quote: home[1] };
  const test = first(t, TEST, about);
  return test && { kind: 'test', quote: test[1] };
}
const NUM: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const COUNT = `([2-8]|${Object.keys(NUM).join('|')})`;
const STAGES = new RegExp(`\\b${COUNT}[- ](?:stages?|steps?|rounds?|parts?) (?:interview|hiring|recruitment|selection|application)|\\b${COUNT} (?:rounds? of )?interviews?(?: rounds?| stages?)?\\b|\\b(?:interview|hiring|recruitment|selection) process (?:has|have|is|includes|consists of|involves) (?:of )?${COUNT} (?:stages|steps|rounds|parts|interviews)`, 'gi');
const PROCESS_HEAD = /(?:^|\n)[^\n]{0,40}\b(?:interview|hiring|recruitment|selection|application) (?:process|stages|steps)[^\n]{0,30}\n/gi;
const STEP = /\b(?:calls?|interviews?|screen(?:ing)?|assessment|assignment|conversations?|chats?|round|meet(?:ing)?|test|task|presentation|exercise|challenge)\b/i;
function stagesOf(t: string): PostingAsks['stages'] {
  const said = first(t, STAGES);
  if (said) { const w = said[0].slice(1).find(Boolean)?.toLowerCase(); if (w) return { n: NUM[w] ?? Number(w), quote: said[1] }; }
  let tries = 0;
  for (const m of t.matchAll(PROCESS_HEAD)) {
    if (++tries > 10) return null;
    const at = m.index + m[0].length, steps: string[] = [];
    for (const line of t.slice(at, at + 1500).split('\n').map((x) => x.trim())) {
      if (!line) continue;
      if (line.length > 140 || !STEP.test(line) || steps.length === 8) break;
      steps.push(line.replace(/^[-•*\d.)\s]+/, ''));
    }
    if (steps.length >= 2) return { n: steps.length, quote: steps.join(' → ').slice(0, 200) };
  }
  return null;
}

// ---------- what else, and who reads it ----------
const GIVE = /\b(?:submit|send|include|attach|share|provide|record|upload|add|answer|apply|application)\b/i;
const EXTRAS: [ExtraAsk, RegExp, (s: string) => boolean][] = [
  ['video', /\b(?:short|brief|\d{1,3}[- ](?:minute|second|min)) (?:intro(?:duction|ductory)? )?video\b|\bvideo (?:introduction|cover letter|resume|résumé|application|submission)\b|\bloom video\b/gi, (s) => GIVE.test(s)],
  ['questions', /\banswer (?:to )?(?:the|these|our|all|a few) (?:following |application |screening |short )?questions\b|\b(?:application|screening) questions\b|\bin your application,? (?:please )?(?:tell|include|answer|describe|explain)\b/gi, () => true],
  ['portfolio', /\bportfolio\b(?!\s+(?:of|management|compan|manager|level|strategy)|-)/gi, (s) => /\b(?:submit|send|include|attach|share|provide|link to)\b[^\n]{0,60}\bportfolio|\bportfolio\b[^\n]{0,30}\b(?:required|must)\b/i.test(s)],
];
const AI_READS = /\b(?:use|uses|using|utili[sz]es?)\b[^.\n]{0,60}(?:\bAI\b|\bartificial intelligence\b|\bautomated\b)/gi;
const IN_HIRING = /\b(?:hiring|recruit(?:ment|ing)|selection|application) process|\b(?:review|screen|assess|evaluat|rank)(?:ing|e)? (?:of )?(?:job )?(?:applications|candidates|applicants|r[eé]sum[eé]s|CVs)/i;
const PERSON_READS = /\b(?:every|each|all) (?:single )?applications?\b[^.\n]{0,60}\b(?:read|reviewed?)\b[^.\n]{0,40}\bby (?:a |an |our |real |actual )*(?:human|person|people|team|recruiter|hiring)|\b(?:we|our team|humans?) (?:personally |carefully )?(?:read|review) (?:every|each|all) (?:single )?applications?|\b(?:do not|don['’]t|never) use (?:AI|automated|artificial intelligence)[^.\n]{0,60}\b(?:screen|review|reject|read|filter)/gi;
const BY_EMAIL = /\b(?:send|e-?mail|forward|submit)\b[^.\n]{0,80}\b(?:cv|resume|résumé|application|portfolio)\b[^.\n]{0,60}\b(?:to|at)\b[^.\n]{0,20}?[\w.+-]{1,60}@[\w-]{1,60}\.\w/gi;
function readerOf(t: string): PostingAsks['reader'] {
  const person = first(t, PERSON_READS);
  if (person) return { who: 'person', quote: person[1] };
  const ai = first(t, AI_READS, (s) => IN_HIRING.test(s) && !/\b(?:you|candidates?|applicants?)\b[^.\n]{0,25}\b(?:use|using)\b|\b(?:not|never|don['’]t) use\b/i.test(s));
  if (ai) return { who: 'ai', quote: ai[1] };
  const mail = first(t, BY_EMAIL, (s) => !/\bagenc|\baccommodat|\b(?:do not|don['’]t)\b/i.test(s));
  return mail && { who: 'email', quote: mail[1] };
}

/** Everything above from one posting's text. Null when there is no text to read. */
export function asksOf(text: string | null | undefined): PostingAsks | null {
  const t = String(text ?? '').slice(0, MAX_TEXT).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n');
  if (t.trim().length < ENOUGH) return null;
  const extra: PostingAsks['extra'] = [];
  for (const [kind, re, ok] of EXTRAS) { const hit = first(t, re, ok); if (hit) extra.push({ kind, quote: hit[1] }); }
  return { degree: degreeOf(t), cover: coverOf(t), test: testOf(t), stages: stagesOf(t), extra, reader: readerOf(t) };
}

// ---------- the compact form (/api/open) ----------
// Parts with a letter each, joined with ";": y years, d degree (level, need), c cover letter, t test, s stages, x extras,
// r reader, b in the board's first read (so its age is not known), k skills, two base-36 digits each into the list's
// `skills`, n no text to read: only b and k can be known then (#524). '' is a text that was read and said none of it.
// null came from a server before #524, for no text: not even b is known.
const LEVEL = { n: 'none', b: 'bachelor', m: 'master', p: 'phd' } as const, NEED = { r: 'required', e: 'equivalent', p: 'preferred' } as const;
const COVER = { a: 'asked', o: 'optional', n: 'no' } as const, KIND = { h: 'takehome', t: 'test' } as const;
const EXTRA = { v: 'video', q: 'questions', p: 'portfolio' } as const, READER = { p: 'person', a: 'ai', e: 'email' } as const;
const letter = (map: Record<string, string>, v: string) => Object.keys(map).find((k) => map[k] === v) ?? '';
const word = <T extends Record<string, string>>(map: T, k: string | undefined): T[keyof T] | null => (k !== undefined && Object.hasOwn(map, k) ? map[k as keyof T] : null);

export function packAsks(f: { years?: number | null; asks?: PostingAsks | null } | null | undefined, { baseline = false, skills = [] as number[] } = {}): string {
  const a = f?.asks;
  return [
    ...(!a ? ['n'] : [
      f.years ? `y${f.years}` : '', a.degree ? `d${letter(LEVEL, a.degree.level)}${letter(NEED, a.degree.need)}` : '', a.cover ? `c${letter(COVER, a.cover.need)}` : '',
      a.test ? `t${letter(KIND, a.test.kind)}` : '', a.stages ? `s${a.stages.n}` : '', a.extra.length ? `x${a.extra.map((e) => letter(EXTRA, e.kind)).join('')}` : '',
      a.reader ? `r${letter(READER, a.reader.who)}` : '',
    ]), baseline ? 'b' : '', skills.length ? `k${skills.map((i) => i.toString(36).padStart(2, '0')).join('')}` : '',
  ].filter(Boolean).join(';');
}

/** What packAsks wrote, or null when it is not known. What this version has no word for is left out. */
export function unpackAsks(s: string | null | undefined, skillKeys: readonly string[]): RoleAsks | null {
  if (s === null || s === undefined) return null;
  const at = new Map(s.split(';').filter(Boolean).map((p) => [p[0], p.slice(1)]));
  const n = (k: string) => Number(at.get(k)) || null;
  const d = at.get('d'), level = word(LEVEL, d?.[0]), need = word(NEED, d?.[1]);
  return {
    years: n('y'), degree: level && need ? { level, need } : null, cover: word(COVER, at.get('c')), test: word(KIND, at.get('t')), stages: n('s'),
    extra: [...at.get('x') ?? ''].map((c) => word(EXTRA, c)).filter((x) => x !== null), reader: word(READER, at.get('r')), baseline: at.has('b'), ...(at.has('n') && { unread: true }),
    skills: (at.get('k')?.match(/../g) ?? []).flatMap((c) => skillKeys[parseInt(c, 36)] || []),
  };
}
