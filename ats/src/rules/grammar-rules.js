import { ref } from './engine.js';
import { spellCheckLines } from '../nlp/spell.js';
import { CONFUSED } from '../nlp/lexicon.js';
import { splitSentences } from '../nlp/tokenize.js';
import { readability } from '../nlp/readability.js';

const R = (o) => ({ version: 1, weight: 1, enabled: true, evidenceClass: 'resume_writing_guidance', ...o });
const vis = (ctx) => ctx.doc.lines.map((l, i) => [l, i]).filter(([l]) => !l.hidden);
const TECH = new Set(['lang', 'framework', 'library', 'db', 'cloud', 'tool', 'platform', 'devops']);

export const GRAMMAR_RULES = [
  R({ id: 'ATS-GRM-001', name: 'Spelling', category: 'grammar', subcategory: 'spelling', severity: 'medium', requiredCapabilities: ['spell', 'english'], description: 'Dictionary spell check (Hunspell en-US via nspell). Acronyms, camelCase product names, recognized skills/tools, proper nouns mid-sentence, emails and URLs are exempt. Add words to your personal dictionary to suppress false positives.', recommendation: 'Fix genuine misspellings.',
    check: (ctx) => { const r = spellCheckLines(ctx.doc.lines, ctx.env.spell, { exempt: ctx.exemptWords, userWords: new Set(ctx.options.userDictionary || []), region: ctx.options.spellingRegion || 'US', skipLine: (l) => l.hidden }); ctx._spell = r; const items = r.issues.map((x) => ref(ctx, x.lineIndex, { note: `"${x.word}"${x.suggestions.length ? ' → ' + x.suggestions.join(', ') : ''}`, word: x.word, confidence: x.confidence })); const sure = r.issues.filter((x) => x.confidence >= 0.8).length; return items.length ? { status: sure >= 3 ? 'fail' : 'warning', message: `${r.issues.length} possible misspelling(s).`, items, confidence: 0.75 } : { status: 'pass', message: 'No misspellings found.' }; } }),
  R({ id: 'ATS-GRM-002', name: 'Repeated words', category: 'grammar', subcategory: 'typos', severity: 'low', description: 'Accidental doubled words ("the the").', recommendation: 'Remove the duplicate word.',
    check: (ctx) => { const items = []; for (const [l, i] of vis(ctx)) { const m = /\b([A-Za-z]{2,})\s+\1\b/i.exec(l.text); if (m && !/^(that|had|is|bye|very|so|no)$/i.test(m[1])) items.push(ref(ctx, i, { note: `"${m[0]}"` })); } return items.length ? { status: 'warning', message: `${items.length} doubled word(s).`, items, confidence: 0.9 } : { status: 'pass', message: 'No doubled words.' }; } }),
  R({ id: 'ATS-GRM-003', name: 'Commonly confused words', category: 'grammar', subcategory: 'usage', severity: 'low', description: 'Narrow patterns for confusions such as "your welcome", "more then", "principle engineer", "could of".', recommendation: 'Use the corrected word.',
    check: (ctx) => { const items = []; for (const [l, i] of vis(ctx)) for (const c of CONFUSED) { const m = c.re.exec(l.text); if (m) items.push(ref(ctx, i, { note: `"${m[0]}" → ${c.fix} (${c.note})` })); } return items.length ? { status: 'warning', message: `${items.length} likely word confusion(s).`, items, confidence: 0.85 } : { status: 'pass', message: 'No common confusions found.' }; } }),
  R({ id: 'ATS-GRM-004', name: 'Capitalization of technical terms and headings', category: 'grammar', subcategory: 'capitalization', severity: 'info', description: 'Recognized tools written in lowercase where the official name is capitalized (e.g., "javascript" → "JavaScript", "postgresql" → "PostgreSQL"), and section headings or job titles that mix capitalization styles (ALL CAPS, Title Case, Sentence case). Matching is case-insensitive, so this affects readability, not search.', recommendation: 'Use official capitalization, and one capitalization style for headings and one for job titles.',
    check: (ctx) => { const items = []; const seen = new Set(); for (const o of ctx.resume.occurrences) { const c = ctx.tax.get(o.id); if (!c || !TECH.has(c.type) || o.hidden) continue; const s = o.surface; if (s === s.toLowerCase() && c.label !== c.label.toLowerCase() && s.replace(/[\s.-]/g, '') === c.label.toLowerCase().replace(/[\s.-]/g, '') && !/[@/]/.test(ctx.doc.lines[o.lineIndex].text.slice(Math.max(0, o.start - 1), o.start)) && !seen.has(s)) { seen.add(s); items.push(ref(ctx, o.lineIndex, { note: `"${s}" → "${c.label}"` })); } } const mixed = [...caseMix(ctx, ctx.resume.headings.map((h) => ({ i: h.lineIndex, t: h.text })), 'section headings'), ...caseMix(ctx, ctx.resume.experience.filter((e) => e.title).map((e) => ({ i: e.startLine, t: e.title })), 'job titles')]; const msg = [items.length ? `${items.length} technical term(s) not in official capitalization.` : '', ...new Set(mixed.map((m) => m.summary))].filter(Boolean).join(' '); return msg ? { status: 'info', message: msg, items: [...items, ...mixed.map((m) => m.item)] } : { status: 'pass', message: 'Technical terms use standard capitalization; headings and job titles use one style each.' }; } }),
  R({ id: 'ATS-GRM-005', name: 'Run-on sentences', category: 'grammar', subcategory: 'sentences', severity: 'low', requiredCapabilities: ['english'], description: 'Sentences over 45 words, or with several "and" clauses, are hard to read.', recommendation: 'Split long sentences.',
    check: (ctx) => { const items = []; for (const [l, i] of vis(ctx)) for (const { text: s } of splitSentences(l.text)) { const w = s.split(/\s+/).length; if (w > 45 || (w > 30 && (s.match(/\band\b/g) || []).length >= 4)) items.push(ref(ctx, i, { note: `${w}-word sentence` })); } return items.length ? { status: 'info', message: `${items.length} very long sentence(s).`, items } : { status: 'pass', message: 'No run-on sentences.' }; } }),
  R({ id: 'ATS-GRM-006', name: 'Spacing and punctuation', category: 'grammar', subcategory: 'punctuation', severity: 'info', description: 'Space before punctuation, missing space after a comma, repeated punctuation.', recommendation: 'Fix spacing around punctuation.',
    check: (ctx) => { const items = []; for (const [l, i] of vis(ctx)) { const t = l.text.replace(/https?:\/\/\S+|\S+@\S+|\b\d[\d,.]*\b|\b[\w-]+\.(?:js|io|net|com|py|NET)\b|\.NET\b/g, 'X'); const m = /\s[,;:](?!\))|[a-z],[a-zA-Z]|([!?.,])\1(?!\.)|\.{4,}/.exec(t); if (m) items.push(ref(ctx, i, { note: `"${m[0].trim()}"` })); } return items.length ? { status: 'info', message: `${items.length} line(s) with spacing/punctuation slips.`, items } : { status: 'pass', message: 'No spacing or punctuation slips detected.' }; } }),
  R({ id: 'ATS-GRM-007', name: 'Consistent regional spelling', category: 'grammar', subcategory: 'spelling', severity: 'info', requiredCapabilities: ['spell', 'english'], description: 'Mixing US and UK spellings (e.g., "optimize" and "optimise").', recommendation: 'Use one regional spelling consistently, matching the job location.',
    check: (ctx) => { const r = ctx._spell || spellCheckLines(ctx.doc.lines, ctx.env.spell, { exempt: ctx.exemptWords, skipLine: (l) => l.hidden }); const uk = r.regional.filter((x) => x.variant === 'british'); if (!uk.length) return { status: 'pass', message: 'Spelling region is consistent (US).' }; const usCount = ctx.doc.text.match(/\b\w+(ize|izing|ized|ization|or|er)\b/g)?.length || 0; return { status: 'info', message: `${uk.length} British spelling(s) found${usCount ? ' alongside American spellings' : ''}.`, items: uk.map((x) => ref(ctx, x.lineIndex, { note: `"${x.word}" (US: ${x.suggestion})` })) }; } }),
  R({ id: 'ATS-GRM-008', name: 'Readability statistics', category: 'informational', subcategory: 'readability', severity: 'info', requiredCapabilities: ['english'], evidenceClass: 'experimental_heuristic', description: 'Flesch Reading Ease and sentence statistics for full sentences in summary and experience. Informational only: resume fragments are normal.', recommendation: 'No action needed unless sentences are consistently very long.',
    check: (ctx) => { const sents = []; for (const s of ctx.resume.sections) if (['summary', 'experience', 'projects'].includes(s.type)) for (const i of s.lines) if (!ctx.doc.lines[i].hidden) sents.push(...splitSentences(ctx.doc.lines[i].text).map((x) => x.text).filter((x) => x.split(/\s+/).length >= 6)); const r = readability(sents); return r ? { status: 'info', message: `Flesch Reading Ease ${r.fleschReadingEase}; average ${r.avgSentenceLength} words per sentence; ${r.complexWordShare}% words with 3+ syllables.`, data: r } : { status: 'not_applicable', message: 'Not enough full sentences.' }; } }),
];

// Capitalization style of a short label. Small words (of, and, in…) are ignored for Title Case.
const SMALL = /^(a|an|and|as|at|but|by|for|in|of|on|or|the|to|vs\.?|via|with|&)$/i;
function caseStyle(t) {
  const words = t.replace(/[^A-Za-z&' -]/g, ' ').split(/\s+/).filter((w) => /[A-Za-z]/.test(w));
  if (!words.length) return null;
  if (t === t.toUpperCase()) return words.length === 1 && words[0].length <= 4 ? null : 'ALL CAPS';
  const rest = words.slice(1).filter((w) => !SMALL.test(w) && !/[A-Z].*[A-Z]/.test(w)); // skip acronyms/camelCase
  if (!rest.length) return null; // one word: Title and Sentence case look the same
  if (rest.every((w) => /^[A-Z]/.test(w))) return 'Title Case';
  if (rest.every((w) => /^[a-z]/.test(w))) return /^[A-Z]/.test(words[0]) ? 'Sentence case' : 'lowercase';
  return 'mixed';
}
function caseMix(ctx, labels, what) {
  const styled = labels.map((x) => ({ ...x, style: caseStyle(x.t) })).filter((x) => x.style);
  const counts = new Map(); for (const x of styled) counts.set(x.style, (counts.get(x.style) || 0) + 1);
  if (counts.size < 2) return [];
  const main = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const summary = `${what[0].toUpperCase() + what.slice(1)} mix capitalization styles (${[...counts].map(([k, v]) => `${k} ×${v}`).join(', ')}).`;
  return styled.filter((x) => x.style !== main).map((x) => ({ summary, item: ref(ctx, x.i, { note: `${x.style}; most ${what} use ${main}` }) }));
}
