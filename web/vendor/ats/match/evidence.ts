// Skill evidence classification: where and how a concept appears in the resume.
// Presence (keyword coverage) and evidence strength are reported separately.
import { relate, ancestors } from '../taxonomy/index.ts';
import { STRONG_VERBS, OUTCOME_VERBS } from '../nlp/lexicon.ts';
import { stripBullet } from '../resume/structure.ts';
import type { Bullet, Config, Entry, EvidenceItem, EvidenceMap, EvidenceRecord, Line, Occurrence, Relation, Resume, Strength, Taxonomy } from '../types.ts';

const NEGATION = /\b(no|not|never|without|lack(?:ing|s)?|unfamiliar with|zero|none|n\/a|don't have|do not have|haven't|have not|hasn't|has not)\b(?:\s+\w+){0,4}\s*$/i;
const NEG_AFTER = /^\s*(?:\(|-|–|:)?\s*(?:not (?:yet )?(?:used|required)|none|no experience)\b/i;
const LEARNING = /(?<!\b(?:machine|deep|reinforcement|e-|online|distance|lifelong|blended|federated|transfer|supervised|unsupervised|semi-supervised|active|statistical|organizational|adaptive|experiential|social-emotional|personalized)[ -]?)\b(learning(?!\s+(?:and development|management|platform|systems?|models?|algorithms?|engineer|experience|objectives|outcomes|path|culture|technolog\w+|analytics|design))|currently (?:learning|studying|taking)|studying|interested in|interest in|eager to learn|want to learn|would like to learn|plan(?:ning)? to learn|exploring|self-taught basics of|beginner(?:'s)? (?:course|knowledge)|introduction to|intro to|coursera course|udemy course|bootcamp in progress|getting started with|familiarizing myself with|aspiring)\b/i;
const PLANNED = /\b(pursuing|in progress|expected|planned|planning to|preparing for|studying for|scheduled|enrolled in|working towards|working toward|candidate for)\b/i;
const EXP_SECTIONS = new Set(['experience', 'internships', 'volunteer', 'military', 'projects', 'research', 'leadership', 'open_source']);

export function classifyOccurrence(o: Occurrence, resume: Resume, lines: Line[]): { state: EvidenceItem['state']; why: string | null } {
  const ln = lines[o.lineIndex];
  const text = ln.text;
  const before = text.slice(Math.max(0, o.start - 60), o.start);
  const after = text.slice(o.end, o.end + 40);
  const clauseBefore = before.split(/[.;!?]|\bbut\b|\bhowever\b/i).pop()!;
  if (NEGATION.test(clauseBefore) || NEG_AFTER.test(after)) return { state: 'negated', why: `negation near "${o.surface}"` };
  const clause = (clauseBefore + o.surface + after.split(/[.;!?]/)[0]);
  if (LEARNING.test(clause)) return { state: 'learning', why: 'learning or interest statement' };
  if (PLANNED.test(clause) && (o.section === 'certifications' || o.section === 'education' || o.section === 'training' || /certif|exam|degree/i.test(clause))) return { state: 'planned', why: 'planned or in-progress credential' };
  return { state: 'stated', why: null };
}

export function evidenceStrength(o: Occurrence, resume: Resume, lines: Line[]): { strength: Strength; reason: string; entry?: Entry; bullet?: Bullet } {
  if (o.hidden) return { strength: 'unsupported', reason: 'hidden text (not visible to a human reader)' };
  const section = o.section;
  if (EXP_SECTIONS.has(section)) {
    const entry = [...resume.experience, ...resume.projects].find((e) => o.lineIndex >= (e.startLine ?? Infinity) && o.lineIndex <= e.endLine!);
    const bullet = entry?.bullets.find((b) => b.lineIndexes.includes(o.lineIndex));
    if (bullet) {
      const first = (bullet.text.match(/^[A-Za-z-]+/) || [''])[0].toLowerCase();
      const outcome = OUTCOME_VERBS.test(bullet.text) || /\d/.test(bullet.text.replace(/\b(19|20)\d\d\b/g, ''));
      const strong = STRONG_VERBS.has(first) || /^(built|led|ran|wrote|shipped)$/.test(first);
      const words = bullet.text.split(/\s+/).length;
      if ((strong || outcome) && words >= 8 && outcome) return { strength: 'demonstrated', reason: 'used in a work/project accomplishment with an outcome', entry, bullet };
      if (words >= 6) return { strength: 'applied', reason: 'used in work/project context; outcome or depth unclear', entry, bullet };
      return { strength: 'applied', reason: 'mentioned in a work/project entry', entry, bullet };
    }
    if (entry) return { strength: 'applied', reason: 'named in a work/project entry header or technology line', entry };
    return { strength: 'listed', reason: 'mentioned in an experience section outside a recognized entry' };
  }
  if (section === 'certifications' || section === 'licenses') return { strength: 'applied', reason: 'supported by a listed certification' };
  if (section === 'education' || section === 'training') return { strength: /\b(project|thesis|built|developed|implemented|designed|research)\b/i.test(lines[o.lineIndex].text) ? 'applied' : 'listed', reason: 'academic coursework or training' };
  return { strength: 'listed', reason: section === 'skills' ? 'listed in skills section without experience detail' : `mentioned in ${section} section` };
}

// Build a per-concept evidence profile for the whole resume.
export function conceptEvidence(resume: Resume, lines: Line[]): EvidenceMap {
  const map: EvidenceMap = new Map();
  for (const o of resume.occurrences) {
    const cls = classifyOccurrence(o, resume, lines);
    const ev: { strength: Strength; reason: string | null; entry?: Entry } = cls.state === 'stated' ? evidenceStrength(o, resume, lines) : { strength: cls.state === 'negated' ? 'unsupported' : 'learning', reason: cls.why };
    const rec: EvidenceRecord = map.get(o.id) || { id: o.id, occurrences: [], sections: new Set(), best: null };
    const item: EvidenceItem = { ...o, state: cls.state, strength: ev.strength, reason: ev.reason, entryId: ev.entry?.id || null, entryEnd: ev.entry?.dates?.end || null, entryTitle: ev.entry?.title || null };
    rec.occurrences.push(item);
    if (!o.hidden) (rec.sections as Set<string>).add(o.section);
    map.set(o.id, rec);
  }
  const order = { demonstrated: 4, applied: 3, listed: 2, learning: 1, unsupported: 0 };
  for (const rec of map.values()) {
    const vis = rec.occurrences.filter((x) => x.state === 'stated' && !x.hidden);
    rec.best = vis.sort((a, b) => order[b.strength] - order[a.strength] || a.lineIndex - b.lineIndex)[0] || null;
    rec.negatedOnly = !vis.length && rec.occurrences.some((x) => x.state === 'negated');
    rec.learningOnly = !vis.length && rec.occurrences.some((x) => x.state === 'learning' || x.state === 'planned');
    rec.hiddenOnly = rec.occurrences.length > 0 && rec.occurrences.every((x) => x.hidden);
    rec.sections = [...rec.sections];
    rec.count = rec.occurrences.filter((x) => !x.hidden).length;
  }
  return map;
}

// Find the best evidence for a required concept: direct, then contextual/related concepts.
export function bestEvidenceFor(reqId: string, evidence: EvidenceMap, tax: Taxonomy, config: Config) {
  const direct = evidence.get(reqId);
  const cands: { via: string; relation: Relation | null; rec: EvidenceRecord }[] = [];
  if (direct) cands.push({ via: reqId, relation: direct.best ? (direct.best.kind === 'contextual' ? 'contextual' : direct.best.kind === 'exact' ? 'exact' : 'equivalent') : null, rec: direct });
  const req = tax.get(reqId);
  for (const [id, rec] of evidence) {
    if (id === reqId) continue;
    let rel: Relation | null = relate(tax, reqId, id);
    // A specific credential satisfies a generic requirement for that credential family
    if (req?.type === 'cert' && ancestors(tax, id).has(reqId)) rel = 'equivalent';
    if (rel) cands.push({ via: id, relation: rel, rec });
  }
  let best: { via: string; relation: Relation; strength: Strength; credit: number; occurrence: EvidenceItem; reason: string | null; rec: EvidenceRecord } | null = null;
  for (const c of cands) {
    const b = c.rec.best;
    if (!b || !c.relation) continue;
    const rc = config.relationshipCredit[c.relation];
    const ec = config.evidenceCredit[b.strength] ?? 0;
    const credit = c.relation === 'related' ? Math.min(rc, rc * ec * 2) : rc * ec;
    if (!best || credit > best.credit || (credit === best.credit && b.lineIndex < best.occurrence.lineIndex)) best = { via: c.via, relation: c.relation, strength: b.strength, credit, occurrence: b, reason: b.reason, rec: c.rec };
  }
  return { best, direct };
}
