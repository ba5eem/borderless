// Bullet-level writing analysis: deterministic, explainable signals.
import { STRONG_VERBS, WEAK_PHRASES, BUZZWORDS, FILLER_WORDS, JARGON, REDUNDANT_PHRASES, FIRST_PERSON, OUTCOME_VERBS, METHOD_WORDS, RESULT_LINKERS, CHALLENGE_WORDS, PASSIVE_AUX, PASSIVE_FALSE_POSITIVE, IRREGULAR_PAST, SUPERLATIVES } from '../nlp/lexicon.ts';
import { findMetrics } from './metrics.ts';
import type { Bullet, Entry, Resume } from '../types.ts';

export function collectBullets(resume: Resume) {
  const out: (Bullet & { entry: Entry; current: boolean; section: string })[] = [];
  for (const e of [...resume.experience, ...resume.projects]) for (const b of e.bullets) {
    if (b.text.split(/\s+/).length < 2) continue;
    out.push({ ...b, entry: e, current: !!e.current, section: e.section });
  }
  return out;
}

const firstWord = (t: string) => (t.match(/^[A-Za-z][A-Za-z'-]*/) || [''])[0];
export function verbInfo(text: string) {
  const w = firstWord(text); const lw = w.toLowerCase();
  const strong = STRONG_VERBS.has(lw);
  const past = /ed$/.test(lw) || IRREGULAR_PAST.has(lw);
  const present = /^[a-z]+(s|es)$/.test(lw) && !past && STRONG_VERBS.has(lw.replace(/e?s$/, 'ed')) || /^(lead|manage|build|design|develop|own|drive|run|write|create|maintain|support|coordinate|oversee|deliver|implement|analyze|plan|teach|sell|serve)$/.test(lw);
  const gerund = /ing$/.test(lw) && lw.length > 5;
  const weak = WEAK_PHRASES.find((p) => p.re.test(text));
  return { word: w, lower: lw, strong, past, present, gerund, weak: weak ? weak.label : null };
}

const wordRe = (list: string[]) => new RegExp('\\b(' + list.map((x) => x.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')).join('|') + ')\\b', 'gi');
const BUZZ_RE = wordRe(BUZZWORDS), FILLER_RE = wordRe(FILLER_WORDS), SUPER_RE = wordRe(SUPERLATIVES);
const BUZZ_SET = new Set(BUZZWORDS.map((x) => x.toLowerCase()));
const JARGON_RE = wordRe(JARGON.filter((x) => !BUZZ_SET.has(x)));
// A bullet that stops on a word that needs a continuation ("…and", "…such as", "…the") was cut off.
// Prepositions such as "on" or "for" can end a sentence ("tools teams rely on"), so only words that cannot are used.
const DANGLING_END = /(?:\b(?:and|or|but|the|a|an|including|such as|as well as|via|than|whereas|whose)|[,;–—-])\s*$/; // case-sensitive: "Series A" or "Plan B" are not cut off

export function analyzeBullet(text: string) {
  const words = text.split(/\s+/).filter(Boolean);
  const metrics = findMetrics(text);
  const v = verbInfo(text);
  const passive = PASSIVE_AUX.test(text) && !PASSIVE_FALSE_POSITIVE.test(text);
  const outcome = OUTCOME_VERBS.test(text);
  const method = METHOD_WORDS.test(text);
  const linker = RESULT_LINKERS.test(text);
  const challenge = CHALLENGE_WORDS.test(text);
  // Structure: action (strong verb), method (how), result (outcome/metric)
  const structure = { action: v.strong || v.past, method, result: outcome || metrics.length > 0 || linker, challenge };
  return {
    words: words.length, metrics, verb: v, passive,
    firstPerson: FIRST_PERSON.test(text),
    buzzwords: [...new Set((text.match(BUZZ_RE) || []).map((x) => x.toLowerCase()))],
    fillers: [...new Set((text.match(FILLER_RE) || []).map((x) => x.toLowerCase()))],
    jargon: [...new Set((text.match(JARGON_RE) || []).map((x) => x.toLowerCase()))],
    incomplete: DANGLING_END.test(text.replace(/[.!?]+\s*$/, (m) => (m.trim() === '.' ? '' : m))) && !/\b(?:e\.g|i\.e|etc)\.?$/i.test(text),
    superlatives: [...new Set((text.match(SUPER_RE) || []).map((x) => x.toLowerCase()))],
    redundant: REDUNDANT_PHRASES.filter(([p]) => text.toLowerCase().includes(p)),
    structure,
    teamOnly: /^(the |our )?(team|we)\b/i.test(text) || /\bwe\b/i.test(text) && !/\b(I|led|managed|owned|drove)\b/.test(text),
    endsWithPeriod: /\.\s*$/.test(text),
  };
}

// Fact-preserving rewrite guidance: restructures existing words only, adds bracketed
// prompts for facts only the user knows. Never invents numbers, tools or outcomes.
export function rewriteTemplate(text: string, a: ReturnType<typeof analyzeBullet>) {
  let core = text.replace(/\.\s*$/, '');
  let changed: string[] = [];
  const weak = WEAK_PHRASES.find((p) => p.re.test(core));
  if (weak) { core = core.replace(weak.re, '').trim(); changed.push(`removed "${weak.label}"`); }
  core = core.replace(/^(I|We)\s+/i, () => { changed.push('removed first-person pronoun'); return ''; });
  for (const f of a.fillers) { const before = core; core = core.replace(new RegExp('\\b' + f + '\\b\\s*', 'i'), ''); if (before !== core) changed.push(`removed filler "${f}"`); }
  core = core.charAt(0).toUpperCase() + core.slice(1);
  const needsVerb = !a.verb.strong || weak;
  const parts: string[] = [];
  parts.push(needsVerb ? `[Action verb] ${core.charAt(0).toLowerCase() + core.slice(1)}` : core);
  if (!a.structure.method) parts.push('by [how — tool, method or approach you actually used]');
  if (!a.structure.result) parts.push(', resulting in [outcome — what changed, with a real number if you have one]');
  const template = parts.join(' ').replace(/\s+,/g, ',');
  return { template, changed, note: 'Brackets mark facts only you can supply. Leave them out if you cannot verify a number — do not estimate.' };
}
