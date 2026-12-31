// Dictionary spelling (Hunspell-compatible en-US dictionary via nspell, both MIT/BSD-licensed),
// with technical-term exemptions, proper-noun skipping, user dictionary and regional handling.
import { BRITISH_AMERICAN } from './normalize.ts';
import type { Line, Spell } from '../types.ts';
const AMERICAN_BRITISH = new Map([...BRITISH_AMERICAN].map(([b, a]) => [a, b]));

// Ordinary engineering and workplace words that the general en-US dictionary lacks. Kept short and
// literal: each is a real word in resumes, so flagging it would be a false positive.
export const WORK_VOCABULARY = new Set('uptime downtime backend backends frontend frontends middleware microservice microservices codebase codebases onboarding offboarding serverless deployable hotfix hotfixes failover runbook runbooks toolchain toolchains changelog changelogs autoscaling observability latencies webhook webhooks repo repos sharding sharded cacheable upskilled upskilling dashboarding dataset datasets'.split(' '));

export function spellCheckLines(lines: Line[], spell: Spell | null, { exempt = new Set(), userWords = new Set(), region = 'US', skipLine = () => false }: { exempt?: Set<string>; userWords?: Set<string>; region?: string; skipLine?: (l: Line, i: number) => boolean } = {}) {
  const issues: { lineIndex: number; word: string; start: number; suggestions: string[]; confidence: number }[] = []; const regional: { lineIndex: number; word: string; variant: string; suggestion: string | undefined }[] = [];
  if (!spell) return { available: false, issues, regional };
  const cache = new Map<string, boolean>();
  const ok = (w: string) => { if (cache.has(w)) return cache.get(w); const r = spell.correct(w); cache.set(w, r); return r; };
  lines.forEach((ln, li) => {
    if (skipLine(ln, li)) return;
    // A URL wrapped across lines ("linkedin.com/in/alex-" + "rivera-dev"): the continuation is part of the URL.
    const prevText = (lines[li - 1]?.text || '').trimEnd();
    const head = /(?:https?:\/\/|www\.|\b\S+\.(?:com|io|dev|org|net)\/)\S*[-/_.]$/i.test(prevText) ? ln.text.replace(/^\s*\S+/, ' ') : ln.text;
    const text = head.replace(/\b[\w.+-]+@[\w.-]+\.\w+\b/g, ' ').replace(/\b(?:https?:\/\/|www\.)\S+|\b\S+\.(com|io|dev|org|net)\S*/gi, ' ');
    const re = /[A-Za-z][A-Za-z'’]*[A-Za-z]|[A-Za-z]/g;
    let m;
    while ((m = re.exec(text))) {
      let w = m[0].replace(/[’]/g, "'").replace(/'s$/i, '');
      if (w.length < 3) continue;
      const prevChar = text[m.index - 1] || ' ', nextChar = text[m.index + m[0].length] || ' ';
      if (/[\d_/.#+-]/.test(prevChar) || /[\d_#+]/.test(nextChar) || (nextChar === '.' && /[A-Za-z]/.test(text[m.index + m[0].length + 1] || ''))) continue; // tech tokens like node.js, S3
      if (w === w.toUpperCase()) continue; // acronyms
      if (/[a-z][A-Z]/.test(w)) continue; // camelCase product names (JavaScript, GitHub)
      const lower = w.toLowerCase();
      if (exempt.has(lower) || userWords.has(lower) || WORK_VOCABULARY.has(lower)) continue;
      const atStart = m.index === 0 || /^[\s•\-–*]*$/.test(text.slice(0, m.index)) || /[.!?:]\s*$/.test(text.slice(0, m.index));
      if (/^[A-Z]/.test(w) && !atStart) continue; // proper nouns mid-sentence
      if (ok(w) || ok(lower)) {
        if (region === 'US' && BRITISH_AMERICAN.has(lower)) regional.push({ lineIndex: li, word: w, variant: 'british', suggestion: BRITISH_AMERICAN.get(lower) });
        if (region === 'GB' && AMERICAN_BRITISH.has(lower)) regional.push({ lineIndex: li, word: w, variant: 'american', suggestion: AMERICAN_BRITISH.get(lower) });
        continue;
      }
      if (BRITISH_AMERICAN.has(lower)) { regional.push({ lineIndex: li, word: w, variant: 'british', suggestion: BRITISH_AMERICAN.get(lower) }); continue; }
      if (/^[A-Z]/.test(w) && atStart && !ok(lower) && w.length > 3) { issues.push({ lineIndex: li, word: w, start: m.index, suggestions: spell.suggest(lower).slice(0, 3), confidence: 0.6 }); continue; }
      issues.push({ lineIndex: li, word: w, start: m.index, suggestions: spell.suggest(lower).slice(0, 3), confidence: 0.85 });
    }
  });
  return { available: true, issues, regional };
}

// Words split by extraction ("Ex perience") or merged ("teamleader").
export function fragmentAndMerge(lines: Pick<Line, 'text'>[], spell: Spell | null, exempt = new Set<string>()) {
  const fragments: { lineIndex: number; text: string; joined: string }[] = []; const merged: { lineIndex: number; text: string; split: string }[] = [];
  if (!spell) return { available: false, fragments, merged };
  const ok = (w: string) => spell.correct(w) || spell.correct(w.toLowerCase()) || exempt.has(w.toLowerCase());
  lines.forEach((ln, li) => {
    const text = ln.text.replace(/\b[\w.+-]+@[\w.-]+\.\w+\b/g, (m) => ' '.repeat(m.length)).replace(/\b(?:https?:\/\/|www\.)\S+|\b\S+\.(com|io|dev|org|net|me|co)\b\S*/gi, (m) => ' '.repeat(m.length));
    const toks = [...text.matchAll(/[A-Za-z]+/g)];
    for (let k = 0; k < toks.length - 1; k++) {
      const a = toks[k][0], b = toks[k + 1][0];
      if (text.slice(toks[k].index + a.length, toks[k + 1].index) !== ' ') continue;
      if (((a.length <= 3 || b.length <= 3) && (!ok(a) || !ok(b)) || (!ok(a) && !ok(b))) && ok(a + b) && (a + b).length >= 5 && !/^[A-Z]{2,}$/.test(a)) fragments.push({ lineIndex: li, text: a + ' ' + b, joined: a + b });
    }
    for (const t of toks) {
      const w = t[0];
      if (w.length < 9 || w !== w.toLowerCase() || ok(w)) continue;
      for (let s = 3; s <= w.length - 3; s++) if (spell.correct(w.slice(0, s)) && spell.correct(w.slice(s)) && w.slice(0, s).length >= 3 && w.slice(s).length >= 4) { merged.push({ lineIndex: li, text: w, split: w.slice(0, s) + ' ' + w.slice(s) }); break; }
    }
  });
  return { available: true, fragments, merged };
}
