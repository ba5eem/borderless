// Central rule engine: typed, versioned rule definitions; dependency/capability-
// aware execution; root-cause de-duplication; user overrides; per-rule error isolation.
import { RULESET_VERSION } from '../version.ts';
import type { Capability, Deadline, Rule, RuleContext, RuleItem, RuleOverrides, RuleResult, RuleStatus } from '../types.ts';

export const STATUSES = ['pass', 'fail', 'warning', 'info', 'unknown', 'not_applicable', 'skipped', 'error'];
export const EVIDENCE_CLASSES = ['observed_failure', 'documented_provider_behavior', 'potential_compatibility_risk', 'resume_writing_guidance', 'experimental_heuristic'];
const SEV_ORDER: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
const STATUS_ORDER: Record<string, number> = { fail: 3, warning: 2, info: 1, pass: 0 };

const CAP_EXPLAIN: Record<string, string> = {
  layout: 'Original layout (columns, positions, page geometry) is not available for this input. Pasted text and TXT files carry no typography or page information, so this check cannot be assessed — it has not failed.',
  fonts: 'Font information is not available for this input format.',
  pageGeometry: 'Page size and margins are not available for this input format.',
  headersFooters: 'Header/footer regions are not distinguishable in this input format.',
  tables: 'Table structure is not available for this input format (PDF tables are drawn, not structured).',
  textboxes: 'Text-box structure is only available for DOCX/RTF.',
  images: 'Embedded image information is not available for this input format.',
  hiddenText: 'Hidden/white text detection needs the original DOCX/PDF/RTF.',
  colors: 'Text color information is not available for this input format.',
  styles: 'Paragraph style/spacing information is only available for DOCX.',
  readingOrder: 'Reading-order comparison needs a positioned PDF text layer.',
  spell: 'Spelling dictionary is not loaded in this environment.',
  english: 'Spelling and grammar checks currently support English only; other languages are marked unavailable rather than producing unreliable results.',
  job: 'Requires a job description.',
};

// Order rules so each runs after the rules it depends on (stable otherwise). A cycle is a
// programming error in the catalog and throws.
export function orderRules<T extends Pick<Rule, 'id' | 'dependsOn'>>(rules: T[]): T[] {
  const byId = new Map(rules.map((r) => [r.id, r]));
  const out: T[] = [], state = new Map<string, number>();
  const visit = (r: T) => {
    if (state.get(r.id) === 2) return;
    if (state.get(r.id) === 1) throw new Error(`Rule dependency cycle at ${r.id}`);
    state.set(r.id, 1);
    for (const d of r.dependsOn || []) if (byId.has(d)) visit(byId.get(d)!);
    state.set(r.id, 2); out.push(r);
  };
  rules.forEach(visit);
  return out;
}

export function runRules(rules: Rule[], ctx: RuleContext, { overrides = {}, onProgress = null, signal = null, deadline = null }: { overrides?: RuleOverrides; onProgress?: ((p: Record<string, unknown>) => void) | null; signal?: AbortSignal | null; deadline?: Deadline | null } = {}): RuleResult[] {
  const results: RuleResult[] = [];
  let i = 0;
  for (const rule of orderRules(rules)) {
    if (signal?.aborted) throw Object.assign(new Error('Scan cancelled'), { name: 'AbortError' });
    if (deadline && Date.now() > deadline.at) throw Object.assign(new Error(`The scan took longer than the ${deadline.ms / 1000} s limit and was stopped.`), { name: 'TimeoutError' });
    onProgress?.({ phase: 'rules', done: i++, total: rules.length, rule: rule.id });
    const base = { ruleId: rule.id, ruleVersion: rule.version, name: rule.name, category: rule.category, subcategory: rule.subcategory, severity: rule.severity, weight: rule.weight ?? 1, evidenceClass: rule.evidenceClass, description: rule.description, recommendation: rule.recommendation, source: rule.source || null, sourceVerifiedAt: rule.sourceVerifiedAt || null, rootCause: rule.rootCause || null, items: [], confidence: null, message: null, data: null };
    if (rule.enabled === false || overrides.disabledRules?.includes(rule.id)) { results.push({ ...base, status: 'skipped', message: 'Rule disabled in configuration.', scored: false }); continue; }
    if (rule.requiresJob && !ctx.job) { results.push({ ...base, status: 'not_applicable', message: CAP_EXPLAIN.job, scored: false }); continue; }
    if (rule.appliesTo && !rule.appliesTo.includes(ctx.doc.format)) { results.push({ ...base, status: 'not_applicable', message: `Applies to ${rule.appliesTo.join('/')} files only.`, scored: false }); continue; }
    const missing = (rule.requiredCapabilities || []).filter((c) => !hasCap(ctx, c));
    if (missing.length) { results.push({ ...base, status: 'skipped', unavailable: true, message: missing.map((c) => CAP_EXPLAIN[c] || `Requires capability: ${c}`).join(' '), scored: false }); continue; }
    const statusOf = (id: string) => results.find((x) => x.ruleId === id)?.status;
    const blockedBy = (rule.dependsOn || []).filter((d) => ['error', 'skipped', 'not_applicable'].includes(statusOf(d)!));
    if (blockedBy.length) { results.push({ ...base, status: 'skipped', message: `Depends on ${blockedBy.join(', ')}, which did not run (${blockedBy.map(statusOf).join(', ')}).`, scored: false }); continue; }
    let out: ReturnType<Rule['check']>;
    try { out = rule.check(ctx) || { status: 'pass' }; }
    catch (e) { results.push({ ...base, status: 'error', message: 'Rule failed to run: ' + ((e as Error)?.message || e), scored: false }); continue; }
    const r = { ...base, ...out, severity: out.severity || rule.severity, recommendation: out.recommendation || rule.recommendation, items: (out.items || []).slice(0, 60), totalItems: (out.items || []).length } as RuleResult; // scored is set below
    if (r.confidence == null) r.confidence = r.status === 'pass' ? null : rule.defaultConfidence ?? 0.8;
    const ov = overrides.ignoredRules?.includes(rule.id);
    if (ov) { r.ignored = true; r.originalStatus = r.status; }
    r.scored = !r.ignored && ['pass', 'warning', 'fail'].includes(r.status) && r.severity !== 'info' && r.category !== 'informational';
    results.push(r);
  }
  const pos = new Map(rules.map((r, k) => [r.id, k]));
  results.sort((a, b) => pos.get(a.ruleId)! - pos.get(b.ruleId)!);
  // Root-cause grouping: only the most severe finding per root cause is scored.
  const byRoot = new Map<string, RuleResult>();
  for (const r of results) {
    if (!r.rootCause || !r.scored || r.status === 'pass') continue;
    const prev = byRoot.get(r.rootCause);
    if (!prev || STATUS_ORDER[r.status] * 10 + SEV_ORDER[r.severity] > STATUS_ORDER[prev.status] * 10 + SEV_ORDER[prev.severity]) byRoot.set(r.rootCause, r);
  }
  for (const r of results) {
    if (!r.rootCause || !r.scored || r.status === 'pass') continue;
    const keep = byRoot.get(r.rootCause)!;
    if (keep !== r) { r.scored = false; r.suppressedBy = keep.ruleId; r.message = (r.message || '') + ` (Grouped with ${keep.ruleId}: same root cause, not penalized twice.)`; }
  }
  return results;
}

function hasCap(ctx: RuleContext, c: string) {
  if (c === 'spell') return !!ctx.env?.spell;
  if (c === 'english') return ctx.language?.code === 'en' || ctx.language?.code == null && (ctx.doc.extraction.wordCount || 0) < 20;
  return !!ctx.doc.capabilities?.[c as Capability];
}

export function ruleCatalog(rules: Rule[]) {
  return rules.map((r) => ({ id: r.id, version: r.version, name: r.name, category: r.category, subcategory: r.subcategory, severity: r.severity, evidenceClass: r.evidenceClass, requiresJob: !!r.requiresJob, dependsOn: r.dependsOn || [], appliesTo: r.appliesTo || ['any'], requiredCapabilities: r.requiredCapabilities || [], description: r.description, recommendation: r.recommendation, source: r.source || null, sourceVerifiedAt: r.sourceVerifiedAt || null, rootCause: r.rootCause || null, rulesetVersion: RULESET_VERSION }));
}

// Helpers shared by rule definitions
export function ref(ctx: Pick<RuleContext, 'doc' | 'resume'>, lineIndex: number | null, extra: RuleItem = {}): RuleItem {
  const ln = ctx.doc.lines[lineIndex!];
  if (!ln) return { lineIndex, ...extra };
  const si = ctx.resume.lineSection[lineIndex!];
  return { lineIndex, lineId: ln.id, page: ln.page, text: ln.text.length > 220 ? ln.text.slice(0, 217) + '…' : ln.text, section: si != null ? ctx.resume.sections[si].type : null, ...extra };
}
export const worst = (statuses: RuleStatus[]) => statuses.sort((a, b) => STATUS_ORDER[b] - STATUS_ORDER[a])[0] || 'pass';
