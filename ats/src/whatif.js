// What-if simulation. Every estimate is a full deterministic recomputation, so
// interacting recommendations are never double counted. Nothing modifies the
// user's actual resume; previews are separate texts/reports.
import { ruleCategoryScores, readinessScore } from './score/scoring.js';
import { CATEGORY_BUCKET } from './rules/index.js';
import { analyze } from './analyze.js';
import { insertIntoText } from './library.js';

function bucketsFrom(rules, config) {
  const bucket = {};
  for (const r of rules) {
    const b = CATEGORY_BUCKET[r.category];
    if (!b || !r.scored) continue;
    const credit = config.ruleStatusCredit[r.status]; const w = (config.severityWeight[r.severity] ?? 1) * (r.weight ?? 1);
    if (credit == null || !w) continue;
    (bucket[b] ||= { num: 0, den: 0 }); bucket[b].num += w * credit; bucket[b].den += w;
  }
  return Object.fromEntries(Object.entries(bucket).map(([k, v]) => [k, v.den ? Math.round((1000 * v.num) / v.den) / 10 : null]));
}
const readiness = (rules, compat, config) => readinessScore({ ...bucketsFrom(rules, config), compatibility: compat }, config, { blocked: false }).score;
const standaloneAvg = (rules, config) => { const b = bucketsFrom(rules, config); const v = Object.values(b).filter((x) => x != null); return v.length ? Math.round((v.reduce((a, x) => a + x, 0) / v.length) * 10) / 10 : null; };

// Impact of fixing each failing/warning rule individually and all together.
export function ruleFixImpacts(report) {
  const { rules, config } = report;
  const compat = report.scores.compatibility?.score ?? null;
  const metric = (rs) => (compat != null ? readiness(rs, compat, config) : standaloneAvg(rs, config));
  const base = metric(rules);
  const fixable = rules.filter((r) => r.scored && (r.status === 'fail' || r.status === 'warning'));
  const each = fixable.map((r) => {
    const rs = rules.map((x) => (x === r ? { ...x, status: 'pass' } : x));
    return { ruleId: r.ruleId, name: r.name, from: r.status, scoreAfter: metric(rs), delta: Math.round((metric(rs) - base) * 10) / 10 };
  }).sort((a, b) => b.delta - a.delta || a.ruleId.localeCompare(b.ruleId));
  const allFixed = metric(rules.map((x) => (fixable.includes(x) ? { ...x, status: 'pass' } : x)));
  return { metric: compat != null ? 'application readiness' : 'average of standalone category scores', base, each, allFixed, note: 'Assumes each fix fully resolves the finding; rule interactions are handled by recomputing from scratch, not by summing deltas.' };
}

// Requirements that resume editing cannot resolve (dates, degrees, eligibility).
export function unresolvable(report) {
  const out = [];
  for (const e of report.eligibility || []) if (e.status === 'not_met') out.push({ kind: 'eligibility', label: e.label, why: 'Eligibility requirement stated in the posting; wording changes cannot satisfy it.' });
  for (const r of report.requirements || []) {
    if (r.kind === 'experience_years' && (r.status === 'not_met' || r.status === 'contradicted')) out.push({ kind: 'experience', label: r.text, why: 'Dated experience is below the threshold. Do not alter dates; consider whether undated or unlisted relevant experience exists.' });
    if (r.kind === 'education' && r.status === 'not_met') out.push({ kind: 'education', label: r.text, why: 'The degree requirement is not met by stated education.' });
  }
  return out;
}

// Recompute with verified library additions (text-level preview).
export async function simulateAdditions(report, docLines, libraryEntries, analyzeInput, options) {
  const baseText = docLines.map((l) => l.text).join('\n');
  const previewText = insertIntoText(docLines, libraryEntries);
  const [before, after] = await Promise.all([
    analyze({ text: baseText, jobText: analyzeInput.jobText, jobUrl: analyzeInput.jobUrl }, options),
    analyze({ text: previewText, jobText: analyzeInput.jobText, jobUrl: analyzeInput.jobUrl }, options),
  ]);
  return {
    previewText,
    compatibilityBefore: before.scores.compatibility?.score ?? null, compatibilityAfter: after.scores.compatibility?.score ?? null,
    changedRequirements: after.requirements ? after.requirements.filter((r, i) => r.status !== before.requirements[i]?.status).map((r) => ({ id: r.id, label: r.labels?.join(' OR ') || r.text, from: before.requirements.find((x) => x.id === r.id)?.status, to: r.status })) : [],
    note: 'Both values are computed from extracted text only (layout excluded) so the comparison isolates the content change. Review every addition before using it.',
  };
}

// Compatibility recomputed from the report's own category items with some credits replaced.
// Same formula as compatibilityScore: per category 100 × Σ(w × credit) / Σ(w over known), then
// the weighted mean of categories that have a score.
function compatWith(report, credits) {
  const cats = report.scores.compatibility?.categories;
  if (!cats) return null;
  let num = 0, den = 0;
  for (const c of cats) {
    let s = 0, w = 0;
    for (const it of c.items) { const cr = credits.has(it.id) ? credits.get(it.id) : it.credit; if (cr == null) continue; s += it.weight * cr; w += it.weight; }
    if (w > 0) { num += c.weight * (100 * s / w); den += c.weight; }
  }
  return den ? Math.round((num / den) * 10) / 10 : null;
}
const round1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

// Requirements a resume change could improve, with the score each would give if its evidence were
// shown in a work bullet. "listed" skills move to the demonstrated credit; missing ones to full
// credit. This is only true if you really have the skill: the estimate never says that you do.
const IMPROVABLE = ['listed', 'related', 'contextual', 'learning', 'not_found', 'hidden_only'];
export function requirementImpacts(report) {
  if (!report.requirements || report.scores.compatibility?.score == null) return null;
  const { config, rules } = report;
  const baseCompat = report.scores.compatibility.score;
  const baseReady = readiness(rules, baseCompat, config);
  const each = report.requirements.filter((r) => r.applicable && ['skill', 'certification', 'soft_skill'].includes(r.kind) && IMPROVABLE.includes(r.status)).map((r) => {
    const target = config.evidenceCredit.demonstrated ?? 1;
    const compat = compatWith(report, new Map([[r.id, target]]));
    return { requirementId: r.id, label: r.labels?.join(' OR ') || r.text, importance: r.importance, from: r.status, credit: r.credit, compatibilityAfter: compat, compatibilityDelta: round1(compat - baseCompat), readinessAfter: readiness(rules, compat, config), readinessDelta: round1(readiness(rules, compat, config) - baseReady), assumes: r.status === 'listed' ? 'you show where you used it in an experience or project bullet' : 'you have it and show it in an experience or project bullet' };
  }).sort((a, b) => b.compatibilityDelta - a.compatibilityDelta || a.requirementId.localeCompare(b.requirementId));
  return { baseCompatibility: baseCompat, baseReadiness: baseReady, each, note: 'Each row recomputes compatibility with one requirement credited as demonstrated. Only make a change that is true.' };
}

// Best attainable score with verified experience: every scored rule finding fixed, plus the
// requirements your library can evidence (by ID) credited as demonstrated. Requirements nothing
// can evidence stay as they are, so the result is not a promise of 100.
export function bestAttainable(report, verifiedRequirementIds = []) {
  const { config, rules } = report;
  const fixed = rules.map((x) => (x.scored && (x.status === 'fail' || x.status === 'warning') ? { ...x, status: 'pass' } : x));
  const credits = new Map(verifiedRequirementIds.map((id) => [id, config.evidenceCredit.demonstrated ?? 1]));
  const compat = report.scores.compatibility?.score != null ? compatWith(report, credits) : null;
  const score = compat != null ? readiness(fixed, compat, config) : standaloneAvg(fixed, config);
  const base = compat != null ? readiness(rules, report.scores.compatibility.score, config) : standaloneAvg(rules, config);
  return { metric: compat != null ? 'application readiness' : 'average of standalone category scores', base, best: score, compatibilityAfter: compat, rulesFixed: fixed.filter((x, i) => x !== rules[i]).length, requirementsEvidenced: credits.size, note: 'All rule findings fixed and only the requirements your verified library content supports credited. Everything else is unchanged.' };
}
