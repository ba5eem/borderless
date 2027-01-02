// Transparent, reproducible score aggregation (see METHODOLOGY.md).
//   category_score = 100 * Σ(w_i * credit_i) / Σ(w_i over applicable KNOWN requirements)
//   coverage       = Σ(w known) / Σ(w all applicable)
//   readiness      = Σ(W_c * score_c) / Σ(W_c over included categories)
import { SCORING_VERSION } from '../version.ts';
import type { Config, Importance, Match, Requirement, RuleResult } from '../types.ts';

const round1 = (x: number) => Math.round(x * 10 + Number.EPSILON * 10) / 10;

export function requirementWeight(r: Pick<Requirement, 'importance' | 'inferred' | 'mentions'>, config: Config) {
  let w = config.importanceWeight[r.importance] ?? 0.75;
  if (r.inferred) w *= config.inferredRequirementWeight;
  const extra = Math.min(config.repetitionBonusCap, config.repetitionBonusPerMention * Math.max(0, (r.mentions || 1) - 1));
  return Math.round(w * (1 + extra) * 1000) / 1000;
}

export interface ScoredItem { id: string; label: string; weight: number; credit: number | null; status: string; range?: [number, number] | null }
export interface Scored { id: string; status: string; weight: number; credit: number }
interface CategoryTally { key: string; weight: number; items: ScoredItem[]; knownW: number; allW: number; sum: number; lo: number; hi: number }

export function compatibilityScore(matchOut: Pick<Match, 'results' | 'responsibilities'>, config: Config) {
  const cats: Record<string, CategoryTally> = {};
  const ensure = (k: string) => (cats[k] ||= { key: k, weight: config.compatibilityWeights[k], items: [], knownW: 0, allW: 0, sum: 0, lo: 0, hi: 0 });
  for (const m of matchOut.results) {
    const r = m.req;
    if (!m.applicable || !r.category || !(r.category in config.compatibilityWeights)) continue;
    const w = requirementWeight(r, config);
    const c = ensure(r.category);
    c.allW += w;
    const item = { id: r.id, label: r.labels?.join(' OR ') || r.text, weight: w, credit: m.credit, status: m.status, range: m.range || null };
    if (m.credit != null) { c.knownW += w; c.sum += w * m.credit; c.lo += w * m.credit; c.hi += w * m.credit; }
    else { const [a, b] = m.range || [0, 1]; c.lo += w * a; c.hi += w * b; }
    c.items.push(item);
  }
  // Responsibilities: each responsibility line is a requirement with credit = term coverage
  const resp = matchOut.responsibilities.filter((x) => x.coverage != null);
  if (resp.length) {
    const c = ensure('responsibilities');
    for (const x of resp) { const w = 0.75; c.allW += w; c.knownW += w; c.sum += w * x.coverage!; c.lo += w * x.coverage!; c.hi += w * x.coverage!; c.items.push({ id: x.id, label: x.text.slice(0, 80), weight: w, credit: Math.round(x.coverage! * 1000) / 1000, status: 'coverage' }); }
  }
  const categories = Object.values(cats).map((c) => ({
    key: c.key, weight: c.weight, items: c.items,
    score: c.knownW > 0 ? round1((100 * c.sum) / c.knownW) : null,
    coverage: c.allW > 0 ? round1((100 * c.knownW) / c.allW) / 100 : null,
    range: c.allW > 0 ? [round1((100 * c.lo) / c.allW), round1((100 * c.hi) / c.allW)] : null,
    formula: c.knownW > 0 ? `100 × ${round3(c.sum)} / ${round3(c.knownW)}` : 'no known applicable requirements',
  }));
  categories.sort((a, b) => Object.keys(config.compatibilityWeights).indexOf(a.key) - Object.keys(config.compatibilityWeights).indexOf(b.key));
  const included = categories.filter((c) => c.score != null);
  const totW = included.reduce((a, c) => a + c.weight, 0);
  const score = totW ? round1(included.reduce((a, c) => a + c.weight * c.score!, 0) / totW) : null;
  const allW = categories.filter((c) => c.range).reduce((a, c) => a + c.weight, 0);
  const range = allW ? [round1(categories.filter((c) => c.range).reduce((a, c) => a + c.weight * c.range![0], 0) / allW), round1(categories.filter((c) => c.range).reduce((a, c) => a + c.weight * c.range![1], 0) / allW)] : null;
  const coverage = allW ? round1(categories.filter((c) => c.coverage != null).reduce((a, c) => a + c.weight * c.coverage!, 0) / allW * 100) / 100 : null;
  // Keyword coverage (presence only, exact/equivalent) — separate metric
  const kw = matchOut.results.filter((m) => m.applicable && (m.req.kind === 'skill' || m.req.kind === 'certification') && !m.req.inferred);
  const kwFor = (imp: Importance) => { const xs = kw.filter((m) => m.req.importance === imp); return xs.length ? { found: xs.filter((m) => m.presence).length, total: xs.length, percent: round1((100 * xs.filter((m) => m.presence).length) / xs.length) } : null; };
  // Explicitly unmet mandatory requirements are surfaced, never hidden by averages
  const unmetMandatory = matchOut.results.filter((m) => m.applicable && m.req.importance === 'mandatory' && ['not_found', 'negated', 'not_met', 'hidden_only', 'contradicted'].includes(m.status)).map((m) => ({ id: m.req.id, label: m.req.labels?.join(' OR ') || m.req.text, status: m.status }));
  return {
    score, range, coverage, provisional: coverage != null && coverage < config.provisionalCoverageThreshold, categories,
    keywordCoverage: { mandatory: kwFor('mandatory'), preferred: kwFor('preferred'), unknown: kwFor('unknown') },
    unmetMandatory, formula: totW ? included.map((c) => `${c.weight}×${c.score}`).join(' + ') + ` / ${totW}` : null, version: SCORING_VERSION,
  };
}

function round3(x: number) { return Math.round(x * 1000) / 1000; }

// Rule-based category scores (parseability, content, formatting, consistency).
export function ruleCategoryScores(ruleResults: Pick<RuleResult, 'ruleId' | 'category' | 'severity' | 'status' | 'weight' | 'scored'>[], config: Config) {
  const cats: Record<string, { key: string; num: number; den: number; rules: Scored[] }> = {};
  for (const r of ruleResults) {
    if (!r.scored) continue;
    const c = (cats[r.category] ||= { key: r.category, num: 0, den: 0, rules: [] });
    const sw = config.severityWeight[r.severity] ?? 1;
    const w = sw * (r.weight ?? 1);
    if (!w) continue;
    const credit = config.ruleStatusCredit[r.status];
    if (credit == null) continue;
    c.num += w * credit; c.den += w;
    c.rules.push({ id: r.ruleId, status: r.status, weight: w, credit });
  }
  const out: Record<string, { score: number | null; formula: string | null; rules: Scored[] }> = {};
  for (const c of Object.values(cats)) out[c.key] = { score: c.den ? round1((100 * c.num) / c.den) : null, formula: c.den ? `100 × ${round3(c.num)} / ${round3(c.den)}` : null, rules: c.rules };
  return out;
}

export interface Readiness { score: number | null; display?: number | null; incomplete?: boolean; reason?: string; components?: { key: string; weight: number; score: number }[]; formula?: string }

export function readinessScore(parts: Record<string, number | null | undefined>, config: Config, { blocked }: { blocked: boolean }): Readiness {
  if (blocked) return { score: null, incomplete: true, reason: 'The document could not be read, so no readiness estimate is produced.' };
  const comps: { key: string; weight: number; score: number }[] = [];
  for (const [k, w] of Object.entries(config.readinessWeights)) {
    const s = parts[k];
    if (s == null) continue;
    comps.push({ key: k, weight: w, score: s });
  }
  if (!parts.compatibility && parts.compatibility !== 0) return { score: null, components: comps, reason: 'Application readiness requires a job description (it is 50% job compatibility). See the standalone category scores instead.' };
  const tw = comps.reduce((a, c) => a + c.weight, 0);
  const score = tw ? round1(comps.reduce((a, c) => a + c.weight * c.score!, 0) / tw) : null;
  return { score, display: score == null ? null : Math.round(score), components: comps, formula: comps.map((c) => `${c.weight}×${c.score}`).join(' + ') + ` / ${tw}` };
}
