// What was said, as a command (#447). Pure: no page and no microphone here, so every phrase can be
// tested. handsfree.ts carries a command out.

export type Command =
  | { kind: 'number'; n: number }
  | { kind: 'name'; words: string; n: number | null }
  /** A job listing by its number, and what to do with it ('' chooses it) (#500). */
  | { kind: 'job'; n: number; words: string }
  /** `show` is null when it flips: “numbers” alone. */
  | { kind: 'numbers'; show: boolean | null }
  | { kind: 'actions'; show: boolean }
  | { kind: 'scroll'; to: 'down' | 'up' | 'top' | 'bottom'; where: 'list' | 'panel' | null }
  | { kind: 'type'; text: string }
  | { kind: 'back' | 'close' | 'help' | 'stop' | 'yes' | 'no' | 'done' };

const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** What dictation writes for a number said on its own. */
const SOUNDS: Record<string, number> = { won: 1, to: 2, too: 2, for: 4, ate: 8 };

/** "12", "twelve", "twenty-one", "one hundred and four", or null. */
export function numberOf(text: string, { alone = false } = {}): number | null {
  const t = text.trim().toLowerCase();
  if (/^\d{1,3}$/.test(t)) return +t;
  if (alone && Object.hasOwn(SOUNDS, t)) return SOUNDS[t];
  const words = t.split(/[\s-]+/).filter((w) => w !== 'and');
  if (!words.length || !words[0]) return null;
  let n = 0, last = Infinity; // what the next part must stay under: "twenty one", never "one twenty"
  for (const [i, w] of words.entries()) {
    if (w === 'hundred' && i === 1 && n > 0 && n < 10) { n *= 100; last = 100; continue; }
    const v = Object.hasOwn(ONES, w) ? ONES[w] : Object.hasOwn(TENS, w) ? TENS[w] : null;
    if (v === null || v >= last) return null;
    n += v; last = v >= 20 ? 10 : 0;
  }
  return n;
}

/** Lower case, without the punctuation dictation adds. */
export const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f’']/g, '').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();

const VERB = /^(?:please )?(?:open|click|press|tap|select|choose|pick|hit|push|go to|show|read out)(?: on)?(?: the)? /;
const WORDS: Record<string, Command> = {
  back: { kind: 'back' }, 'go back': { kind: 'back' },
  close: { kind: 'close' }, 'close this': { kind: 'close' }, 'close it': { kind: 'close' }, cancel: { kind: 'close' },
  help: { kind: 'help' }, 'what can i say': { kind: 'help' },
  stop: { kind: 'stop' }, 'stop listening': { kind: 'stop' }, 'hands free off': { kind: 'stop' }, 'turn off': { kind: 'stop' },
  yes: { kind: 'yes' }, 'yes please': { kind: 'yes' }, no: { kind: 'no' }, 'never mind': { kind: 'no' },
  done: { kind: 'done' },
  'show available commands': { kind: 'help' }, 'available commands': { kind: 'help' }, 'show commands': { kind: 'help' }, commands: { kind: 'help' },
  numbers: { kind: 'numbers', show: null }, 'show numbers': { kind: 'numbers', show: true }, 'hide numbers': { kind: 'numbers', show: false },
  actions: { kind: 'actions', show: true }, 'show actions': { kind: 'actions', show: true }, 'show all actions': { kind: 'actions', show: true }, 'hide actions': { kind: 'actions', show: false },
};

/** Words that only choose a job, and do nothing with it yet. */
const CHOOSE = /^(?:select|choose|pick|focus|click|press|tap|go(?: to)?|show|(?:show )?actions|number)$/;
/** "save job 3", "quick apply to job two", "mark job 3 as applied", "job 2", or null. */
function jobCommand(t: string): Command | null {
  const m = /^(.*?)\b(?:job|role) (?:number )?(.+)$/.exec(t);
  if (!m) return null;
  const said = m[2].split(' ');
  for (let k = Math.min(said.length, 5); k > 0; k--) {
    const n = numberOf(said.slice(0, k).join(' '), { alone: said.length === 1 });
    if (!n) continue;
    const before = m[1].trim().replace(/^please /, '').replace(/(?:^| )(?:(?:to|for|on|of|with|from) )?(?:the|this)?$/, '').replace(/ (?:to|for|on|of|with|from)$/, '');
    const words = `${before} ${said.slice(k).join(' ').replace(/^(?:as|to|please)\b/, '').trim()}`.trim();
    return { kind: 'job', n, words: CHOOSE.test(words) ? '' : words };
  }
  return null;
}

/** What to do for what was said, or null for nothing. */
export function parseCommand(said: string): Command | null {
  const typed = /^\s*(?:type|write|enter)[\s,:]+(.+)$/is.exec(said);
  if (typed) return { kind: 'type', text: typed[1].trim() };
  const t = plain(said);
  if (!t) return null;
  if (Object.hasOwn(WORDS, t)) return WORDS[t];
  const roll = /^(?:scroll |page |go )?(?:the )?(?:(list|panel|side|jobs) )?(down|up|top|bottom|to the top|to the bottom)(?: (?:in |on )?(?:the )?(list|panel|side|jobs))?$/.exec(t);
  if (roll) { const w = roll[1] ?? roll[3]; return { kind: 'scroll', to: roll[2].replace('to the ', '') as 'down', where: !w ? null : w === 'list' ? 'list' : 'panel' }; }
  const job = jobCommand(t);
  if (job) return job;
  const rest = t.replace(VERB, '').replace(/^(?:number|item) /, '');
  const n = numberOf(rest, { alone: true });
  if (n !== null) return { kind: 'number', n };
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

/** What people call an action, and the buttons that do it, the best one first. */
const CALLED: [words: RegExp, names: string[]][] = [
  [/^(?:open|view)$/, ['open posting', 'read']],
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
