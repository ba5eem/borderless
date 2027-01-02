// Whether a text names a skill or a thing, as whole words (#468): "SAP" is not in "was applied", and "Java" is not
// in "JavaScript". The usual ways to write one name are the same name: React.js, ReactJS and React, CI/CD and CICD,
// APIs and API. Fixed rules, no AI. Pure.

interface Word { s: string; from: number; to: number }
/** Letters and digits, with the + and # that C++, C# and F# need. */
const WORD = /[\p{L}\p{N}]+(?:\+\+(?!\p{L})|#(?!\p{L}))?/gu;
const plain = (s: string) => s.normalize('NFKC').replace(/[’‘ʼ]/g, "'")
  // An apostrophe parts no word ("it's as" is not SAS), and .NET is a name, but not in an address.
  .replace(/(?<=\p{L})'(?=\p{L})/gu, '').replace(/(?<![\p{L}\p{N}@.-])\.net\b/giu, ' dotnet').replace(/\b(asp|vb|ado)\.net\b/gi, '$1 dotnet');
const wordsOf = (s: string): Word[] => [...s.matchAll(WORD)].map((m) => ({ s: fold(m[0]), from: m.index, to: m.index + m[0].length }));
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** One of a thing and several of it are the same word. "Canvas" is not several Canvas. */
const one = (w: string) => (w === 'restful' ? 'rest' : w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && /s$/.test(w) && !/(?:ss|as|js)$/.test(w) ? w.slice(0, -1) : w);
/** Two names of one thing, as `keyOf` leaves them without this list. */
const SAME: Record<string, string> = Object.assign(Object.create(null), Object.fromEntries(([
  ['js', 'javascript', 'ecmascript'], ['ts', 'typescript'], ['go', 'golang'], ['c#', 'csharp'], ['c++', 'cpp', 'cplusplus'], ['postgres', 'postgresql'], ['mongo', 'mongodb'],
  ['k8s', 'kubernetes'], ['aws', 'amazon web services'], ['gcp', 'google cloud', 'google cloud platform'], ['ml', 'machine learning'], ['ai', 'artificial intelligence'], ['llm', 'large language model'],
  ['ui', 'user interface'], ['ux', 'user experience'], ['qa', 'quality assurance'], ['seo', 'search engine optimization'], ['cicd', 'continuous integration and continuous delivery'], ['rails', 'ruby on rails'],
  ['sklearn', 'scikit-learn'], ['excel', 'microsoft excel', 'ms excel'], ['word', 'microsoft word', 'ms word'], ['powerpoint', 'microsoft powerpoint', 'ms powerpoint'], ['spark', 'apache spark'], ['kafka', 'apache kafka'], ['airflow', 'apache airflow'],
] as [string, ...string[]][]).flatMap(([to, ...names]) => names.map((n) => [n.split(/[ -]/).map(one).join(''), one(to)]))));
/** What a name is compared by: its words joined, one of them for several, without the .js or the version at its end. */
function keyOf(words: string[]): string {
  const all = words.map(one).join(''), bare = all.replace(/(?<=\p{L}.*[^\d]{2,})\d+$/u, '').replace(/(?<=..)js$/, '');
  return SAME[all] ?? SAME[bare] ?? bare;
}

/** Names that are also everyday words: written small in a sentence, they are the word ("react to it", "go live", "the rest"). */
const EVERYDAY = new Set(('access ant backbone beam chef dart dash ember excel express flask helm hive it jest linear make meteor nest next node notion outlook puppet react rest rust salt segment '
  + 'sketch slack soap spark spring storm swift team vault word zoom').split(' '));
/** Too short to tell by its capital alone: C and R are also initials and grades, and "Go-to-market" is no language. */
const SHORT = (key: string) => key === 'go' || /^[a-z]$/.test(key);
const LIST_BEFORE = /(?:^|[\n,;|•·/():]|[-–*]\s)\s*$/, LIST_AFTER = /^\s*(?:$|[\n,;|•·/()]|\.(?:\s|$))/;
const WITH_BEFORE = /(?:\b(?:in|with|using|and|or)|&)\s+$/i, WITH_AFTER = /^\s+(?:(?:and|or|&)\s|(?:programming|languages?|developers?|engineers?|development|code|scripts?|packages?|services?|microservices|backends?|apis?|studio|shiny)\b)/i;
/** At the start of a sentence every word has a capital: there, what follows says whether it is the name ("React components", not "React quickly"). */
const STARTS = /(?:^|[\n.!?•]|[-–*]\s)\s*$/, VERB_AFTER = /^\s+(?!(?:and|or|for|with|apps?|applications?|components?|hooks?|front|back|developers?|engineers?|development|apis?|services?|servers?|boot|macros?|models?|pivot|formulas?|spreadsheets?|jobs?|pipelines?|code|scripts?|charts?)\b)\p{Ll}/u;

/** Whether the name at this place is meant as the name. */
function meant(text: string, from: number, to: number, key: string): boolean {
  const before = text.slice(Math.max(0, from - 20), from), after = text.slice(to, to + 24), listed = LIST_BEFORE.test(before) && LIST_AFTER.test(after), capital = /\p{Lu}/u.test(text.slice(from, to));
  if (listed) return true;
  if (!capital) return false;
  if (!SHORT(key)) return !(STARTS.test(before) && VERB_AFTER.test(after));
  if (/^[-&'.]\S/.test(after) || /[&'.-]$/.test(before)) return false;
  return /\b(?:in|using)\s+$/i.test(before) || ((LIST_BEFORE.test(before) || WITH_BEFORE.test(before)) && (LIST_AFTER.test(after) || WITH_AFTER.test(after)));
}

/** Names with a part of each in them: "CI/CD (GitHub Actions)", "Git and GitHub". */
const PARTS = /[/(),;&|:]|\s[-–]\s|\band\b/i;

/** A test for one text: does it name this? A name of several things is there when each of them is. */
export function mentions(source: string): (name: string) => boolean {
  const text = plain(source), W = wordsOf(text), known = new Map<string, boolean>();
  function whole(name: string): boolean {
    const mine = wordsOf(plain(name)).map((w) => w.s);
    if (!mine.length) return false;
    const key = keyOf(mine), starts = new Set([key, ...Object.entries(SAME).flatMap(([from, to]) => (to === key ? [from] : []))].map((k) => k[0])), plainWord = EVERYDAY.has(key) || SHORT(key);
    // Any of the SQL databases is SQL.
    if (key === 'sql' && W.some((w) => /sql|^postgres$/.test(w.s) && w.s !== 'nosql')) return true;
    for (let i = 0; i < W.length; i++) {
      const a = W[i];
      if (a && starts.has(a.s[0])) for (let j = i, n = 0, b: Word | undefined = a, was = a; b && j < i + mine.length + 4; was = b, b = W[++j]) {
        n += b.s.length;
        if (n > Math.max(key.length, 24) + 16) break;
        // A name can be broken over two lines, but runs over no comma, bullet, blank line or end of a sentence.
        if (j > i && /[.!?;,|•]\s|\n\s*(?:\n|\S)/.test(text.slice(was.to, b.from))) break;
        const here = W.slice(i, j + 1).map((w) => w.s);
        if (keyOf(here) !== key) continue;
        // "Node.js" and "golang" can be nothing else; the bare word can.
        if (!plainWord || here.length > 1 || one(a.s) !== key || meant(text, a.from, b.to, key)) return true;
      }
    }
    return false;
  }
  return (name) => {
    let ok = known.get(name);
    if (ok === undefined) {
      const parts = name.split(PARTS).map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x));
      known.set(name, ok = whole(name) || (parts.length > 1 && parts.every(whole)));
    }
    return ok;
  };
}

/** Words of a headline that claim nothing by themselves. */
const FILLER = new Set(('a an the and or of for in on at to with from by as is who i my over across years year experienced experience professional specialist focused focusing focus skilled passionate driven oriented based remote '
  + 'remotely work working role candidate expertise background strong proven plus more team').split(' '));
/** A word that says you hold something, whatever else is in the sentence. */
const HOLDS = /^(?:certified|certifi\w*|licen[sc]ed|accredited|chartered|patented|award-?winning)$/i;
/** Written with a capital wherever it stands. */
const ALWAYS = /^(?:I|OK|AM|PM|USA?|UK|EU|CV|Mr|Ms|Mrs|Dr|(?:Jan|Febr)uary|March|April|May|June|July|August|(?:Septem|Octo|Novem|Decem)ber|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)$/;
/**
 * The names and credentials in a text that the source does not have, in the text's own words, each once: what has a
 * capital in the middle of a sentence, or is written like a name anywhere ("SAP", "GraphQL", "C++"). In a headline every
 * word counts that is not filler. An ordinary word said another way is not one of them. nouns: a text in which every
 * noun has a capital, as in German, where a capital alone says nothing. Pure.
 */
export function unnamed(text: string, has: (name: string) => boolean, { headline = false, nouns = false } = {}): string[] {
  const out: string[] = [];
  let run: string[] = [], start = true;
  const flush = () => { if (run.length) out.push(run.join(' ')); run = []; };
  for (const raw of text.split(/\s+/)) {
    const t = raw.replace(/^[^\p{L}\p{N}.]+|^\.(?!\p{L})|[^\p{L}\p{N}+#]+$/gu, '').replace(/['’]s$/, ''), first = start;
    start = /[.!?:]["”')]*$/.test(raw) || !/[\p{L}\p{N}]/u.test(raw);
    const shaped = (w: string) => !ALWAYS.test(w) && !/^\P{L}*$/u.test(w) && (/\p{L}.*\p{Lu}|^\p{Lu}[+#]|^\.\p{Lu}/u.test(w) || (!first && !nouns && /^\p{Lu}/u.test(w) && (w.length > 1 || /^[CR]$/.test(w))));
    const claims = (w: string) => HOLDS.test(w) || (headline ? /\p{L}/u.test(w) && !FILLER.has(w.toLowerCase()) : shaped(w));
    const pieces = claims(t) && !has(t) ? t.split(/[/–-]/).filter((w) => claims(w) && !has(w)) : [];
    if (pieces.length) run.push((pieces.length === 1 && pieces[0]) || t); else flush();
    if (/[,;.!?|]$/.test(raw)) flush();
  }
  flush();
  return [...new Set(out)];
}
/** Is this written in German, where every noun has a capital? Pure. */
export const capitalNouns = (text: string) => (text.match(/(?<!\p{L})(?:und|der|für|mit|bei|von)(?!\p{L})/giu)?.length ?? 0) > 5;
