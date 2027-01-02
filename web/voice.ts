// What was said, as a command (#447). Pure: no page and no microphone here, so every phrase can be
// tested. handsfree.ts carries a command out.

export type Command =
  /** `open` when it was said so: a job is then opened, not only chosen. */
  | { kind: 'number'; n: number; open?: true }
  | { kind: 'name'; words: string; n: number | null }
  /** A job listing by its number, and what to do with it ('' chooses it) (#500). */
  | { kind: 'job'; n: number; words: string }
  /** A company by its number, and what to do with it ('' opens it). */
  | { kind: 'company'; n: number; words: string }
  /** `show` is null when it flips: “numbers” alone. */
  | { kind: 'numbers'; show: boolean | null }
  | { kind: 'actions'; show: boolean }
  | { kind: 'scroll'; to: 'down' | 'up' | 'top' | 'bottom'; where: 'list' | 'panel' | null }
  | { kind: 'type'; text: string }
  /** Only in a field: what is in it is changed, and not written after. */
  | { kind: 'replace'; text: string }
  | { kind: 'clear' | 'undo' }
  | { kind: 'back' | 'close' | 'help' | 'stop' | 'yes' | 'no' | 'done' };

const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** What dictation writes for a number said on its own. */
const SOUNDS: Record<string, number> = { won: 1, to: 2, too: 2, for: 4, ate: 8 };

/** "12", "twelve", "twenty-one", "one hundred and four", or null. */
export function numberOf(text: string, { alone = false } = {}): number | null {
  const t = text.trim().toLowerCase();
  if (/^\d{1,3}$/.test(t)) return +t;
  if (alone && Object.hasOwn(SOUNDS, t)) return SOUNDS[t] ?? null;
  const words = t.split(/[\s-]+/).filter((w) => w !== 'and');
  if (!words.length || !words[0]) return null;
  let n = 0, last = Infinity; // what the next part must stay under: "twenty one", never "one twenty"
  for (const [i, w] of words.entries()) {
    if (w === 'hundred' && i === 1 && n > 0 && n < 10) { n *= 100; last = 100; continue; }
    const v = Object.hasOwn(ONES, w) ? ONES[w] : Object.hasOwn(TENS, w) ? TENS[w] : undefined;
    if (v === undefined || v >= last) return null;
    n += v; last = v >= 20 ? 10 : 0;
  }
  return n;
}

/** Lower case, without the punctuation dictation adds. */
export const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f’']/g, '').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();

/** What people put around a command: “okay, can you open job two for me”. */
const BEFORE = /^(?:(?:um+|uh+|okay|ok|hey|please|(?:can|could|would|will) you|i want (?:you )?to|i would like to|id like to|lets|let me|go ahead and) )+(?=.)/;
const AFTER = /(?<=.)(?: (?:please|for me|thanks|thank you))+$/;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const NTH = new RegExp(`\\b(?:the )?(?:(${ORDINALS.join('|')})|(\\d{1,2})(?:st|nd|rd|th)) (jobs?|roles?|compan(?:y|ies)|employers?|one)\\b`);
/** The same said the short way: “can you open up the second job” is “open job 2”. */
const short = (t: string) => t.replace(BEFORE, '').replace(AFTER, '').replace(/^(?:open|pull|bring) up (?=.)/, 'open ')
  .replace(NTH, (_, word: string | undefined, digits: string | undefined, what: string) => { const n = word ? ORDINALS.indexOf(word) + 1 : Number(digits); return what === 'one' ? String(n) : `${what} ${n}`; });

const VERB = /^(?:please )?(?:open|click|press|tap|select|choose|pick|hit|push|go to|show|read out)(?: on)?(?: the)? /;
const WORDS: Record<string, Command> = {
  back: { kind: 'back' }, 'go back': { kind: 'back' },
  close: { kind: 'close' }, 'close this': { kind: 'close' }, 'close it': { kind: 'close' }, cancel: { kind: 'close' },
  help: { kind: 'help' }, 'what can i say': { kind: 'help' },
  stop: { kind: 'stop' }, 'stop listening': { kind: 'stop' }, 'hands free off': { kind: 'stop' }, 'turn off': { kind: 'stop' },
  ...Object.fromEntries(['baby mode off', 'turn off baby mode', 'turn baby mode off', 'stop baby mode', 'exit baby mode', 'close baby mode'].map((t) => [t, { kind: 'stop' } as const])),
  yes: { kind: 'yes' }, 'yes please': { kind: 'yes' }, no: { kind: 'no' }, 'never mind': { kind: 'no' },
  done: { kind: 'done' },
  'show available commands': { kind: 'help' }, 'available commands': { kind: 'help' }, 'show commands': { kind: 'help' }, commands: { kind: 'help' },
  numbers: { kind: 'numbers', show: null }, 'show numbers': { kind: 'numbers', show: true }, 'hide numbers': { kind: 'numbers', show: false },
  actions: { kind: 'actions', show: true }, 'show actions': { kind: 'actions', show: true }, 'show all actions': { kind: 'actions', show: true }, 'hide actions': { kind: 'actions', show: false },
};

/** Commands only while a field is chosen; elsewhere “clear” is the name of a button. Said alone, because “clear goals” is an answer. */
const IN_FIELD: Record<string, Command> = {
  ...Object.fromEntries(['clear', 'clear it', 'clear that', 'clear this', 'clear the field', 'clear field', 'replace', 'replace it', 'replace that', 'replace this'].map((t) => [t, { kind: 'clear' } as const])),
  undo: { kind: 'undo' }, 'undo that': { kind: 'undo' }, 'undo it': { kind: 'undo' },
};
const REPLACE = /^\s*replace (?:it|that|this|everything)(?: all)? (?:with|by)[\s,:]+(.+)$/is;

/** Words that only choose a job, and do nothing with it yet. */
const CHOOSE = /^(?:select|choose|pick|focus|click|press|tap|go(?: to)?|show|(?:show )?actions|number)$/;
const NUMBERED = { job: /^(.*?)\b(?:jobs?|roles?) (?:number )?(.+)$/, company: /^(.*?)\b(?:compan(?:y|ies)|employers?) (?:number )?(.+)$/ };
/** "save job 3", "quick apply to job two", "mark job 3 as applied", "job 2", "open company two", or null. */
function numbered(kind: 'job' | 'company', t: string): Command | null {
  const [, lead, tail] = NUMBERED[kind].exec(t) ?? [];
  if (lead === undefined || tail === undefined) return null;
  const said = tail.split(' ');
  for (let k = Math.min(said.length, 5); k > 0; k--) {
    const n = numberOf(said.slice(0, k).join(' '), { alone: said.length === 1 });
    if (!n) continue;
    const before = lead.trim().replace(/^please /, '').replace(/(?:^| )(?:(?:to|for|on|of|with|from) )?(?:the|this)?$/, '').replace(/ (?:to|for|on|of|with|from)$/, '');
    const words = `${before} ${said.slice(k).join(' ').replace(/^(?:as|to|please)\b/, '').trim()}`.trim();
    return { kind, n, words: CHOOSE.test(words) ? '' : words };
  }
  return null;
}

/**
 * What to do for what was said, or null for nothing. `exact` takes the words as they are: while an answer is dictated,
 * “I want to close” is an answer and not “close”.
 */
export function parseCommand(said: string, { exact = false } = {}): Command | null {
  const typed = /^\s*(?:type|write|enter)[\s,:]+(.+)$/is.exec(said)?.[1];
  if (typed) return { kind: 'type', text: typed.trim() };
  const t = exact ? plain(said) : short(plain(said));
  if (!t) return null;
  if (exact) {
    const other = REPLACE.exec(said)?.[1];
    if (other) return { kind: 'replace', text: other.trim() };
    if (Object.hasOwn(IN_FIELD, t)) return IN_FIELD[t] ?? null;
  }
  if (Object.hasOwn(WORDS, t)) return WORDS[t] ?? null;
  const roll = /^(?:scroll |page |go )?(?:the )?(?:(list|panel|side|jobs) )?(down|up|top|bottom|to the top|to the bottom)(?: (?:in |on )?(?:the )?(list|panel|side|jobs))?$/.exec(t);
  if (roll?.[2]) { const w = roll[1] ?? roll[3]; return { kind: 'scroll', to: roll[2].replace('to the ', '') as 'down', where: !w ? null : w === 'list' ? 'list' : 'panel' }; }
  const one = numbered('job', t) ?? numbered('company', t);
  if (one) return one;
  const rest = t.replace(VERB, '').replace(/^(?:number|item) /, '');
  const n = numberOf(rest, { alone: true });
  if (n !== null) return /^(?:please )?open /.test(t) ? { kind: 'number', n, open: true } : { kind: 'number', n };
  // "read two": the second Read. The words stay whole too, for a name that ends in a number.
  const m = /^(.+?) (?:number )?(\S+(?: \S+)?)$/.exec(t), last = t.split(' ');
  for (const k of [2, 1]) if (m && last.length > k) { const v = numberOf(last.slice(-k).join(' ')); if (v) return { kind: 'name', words: last.slice(0, -k).join(' ').replace(/ number$/, ''), n: v }; }
  return { kind: 'name', words: t, n: null };
}

/**
 * Which of the names on the page were meant: the same words, else names that start with them, else names
 * that hold them as whole words. Said with "open" or "click" in front, the words are tried as they are
 * first, because a button can be called "Open posting". Pure.
 */
export function matchNames(names: string[], words: string): number[] {
  const all = names.map(plain);
  for (const w of new Set([words, words.replace(VERB, '')])) {
    if (!w) continue;
    for (const ok of [(s: string) => s === w, (s: string) => s.startsWith(w + ' '), (s: string) => ` ${s} `.includes(` ${w} `)]) {
      const hit = all.flatMap((s, i) => (ok(s) ? [i] : []));
      if (hit.length) return hit;
    }
  }
  return [];
}

/** The posting on the employer's own site: what people call it, and the buttons that open it. */
export const EMPLOYER_PAGE = /^(?:(?:open|show|go to) )?(?:the )?(?:employers?|company|companys) (?:page|site|website|posting)$/;
export const AT_EMPLOYER = ['open posting', 'open the posting to apply'];
/** What people call an action, and the buttons that do it, the best one first. */
const CALLED: [words: RegExp, names: string[]][] = [
  [/^(?:open|view)$/, ['read', 'open posting']],
  [EMPLOYER_PAGE, AT_EMPLOYER],
  [/^(?:(?:check|read|show|see) )?(?:the )?(?:requirements|details|description)$/, ['read']],
  [/^apply$/, ['quick apply', 'open posting']],
  [/^customi[sz]e(?: (?:the |my )?resume)?$/, ['customize resume', 'customize']],
];
/** Which of a job's buttons was meant. Pure. */
export function jobAction(names: string[], words: string): number[] {
  for (const w of CALLED.find(([said]) => said.test(words))?.[1] ?? [words]) { const hit = matchNames(names, w); if (hit.length) return hit; }
  return [];
}

/**
 * The numbers for what is on the screen now, in its order. What had a number keeps it, also after it was scrolled away
 * and back; what is new goes on counting. It starts at one again when nothing that had one is left, as in another list,
 * and when it would count past `limit`. Pure: gives a new map.
 */
export function keepNumbers(had: ReadonlyMap<string, number>, keys: string[], limit = 99): Map<string, number> {
  if (!keys.length) return new Map(had);
  const out = new Map(keys.some((k) => had.has(k)) ? had : []);
  let last = Math.max(0, ...out.values());
  for (const k of keys) if (!out.has(k)) out.set(k, ++last);
  return last > limit && out.size > keys.length ? new Map(keys.map((k, i) => [k, i + 1])) : out;
}

/** Buttons that take something away or send something on: a misheard word must not press them. */
export const needsYes = (name: string) => /\b(erase|delete|remove|clear|reset|forget|sign out|log out|i sent it|yes sent|send|looks right|approve|file|submit)\b/.test(plain(name));

// ---------- what the browser's own listening is told to expect ----------
const SMALL = Object.keys(ONES).slice(0, 20), TEN = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** 21 as it is said: "twenty one". Up to 999. */
export const numberWords = (n: number): string => (n < 20 ? SMALL[n] ?? String(n) : n < 100 ? `${TEN[Math.floor(n / 10)]} ${n % 10 ? SMALL[n % 10] : ''}`.trim() : `${SMALL[Math.floor(n / 100)]} hundred ${n % 100 ? numberWords(n % 100) : ''}`.trim());

export interface Hint { phrase: string; boost: number }
/** How much likelier a phrase is made, from 0 to 10: what does something more than a name that is only on the page. */
const SURE = 4, MAYBE = 2, MOST_HINTS = 200;
const ALWAYS = ['open job', 'open company', 'save job', 'read job', 'quick apply to job', 'mark job as applied', 'open employer page', 'go back', 'close', 'scroll down', 'scroll up', 'show actions', 'hide actions', 'show numbers', 'hide numbers', 'help', 'stop', 'baby mode off'];
/** What can be said now, for a listener that takes hints. In a field anything can be said, so only what is done with the field is one. Pure. */
export function hintsFor({ jobs, companies, names, writing = false, asking = false }: { jobs: number[]; companies: number[]; names: string[]; writing?: boolean; asking?: boolean }): Hint[] {
  if (writing) return ['done', 'clear', 'undo'].map((phrase) => ({ phrase, boost: SURE }));
  const out = new Map<string, number>(), add = (phrase: string, boost: number) => { if (phrase && !out.has(phrase) && out.size < MOST_HINTS) out.set(phrase, boost); };
  if (asking) for (const p of ['yes', 'no']) add(p, SURE);
  for (const p of ALWAYS) add(p, SURE);
  for (const [what, ns] of [['job', jobs], ['company', companies]] as const) for (const n of ns) { add(`${what} ${numberWords(n)}`, SURE); add(`open ${what} ${numberWords(n)}`, SURE); }
  for (const name of names) { const p = plain(name); if (p.split(' ').length <= 6 && /\p{L}{2}/u.test(p)) add(p, MAYBE); }
  return [...out].map(([phrase, boost]) => ({ phrase, boost }));
}

/** Of what a listener thinks was said, the likeliest first: the first one that can be done here, else the likeliest. Pure. */
export function bestGuess(guesses: string[], works: (c: Command) => boolean): string {
  return guesses.find((g) => { const c = parseCommand(g); return !!c && works(c); }) ?? guesses[0] ?? '';
}
