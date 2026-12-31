// Analysis pipeline: ingest → language → resume structure → job → match →
// eligibility → rules → scores → prioritized recommendations → report.
// Pure and deterministic: identical inputs + effectiveDate + config ⇒ identical report.
import { ingest } from './ingest/index.ts';
import { detectLanguage } from './nlp/language.ts';
import { buildTaxonomy, isHardSkill } from './taxonomy/index.ts';
import { buildResume } from './resume/structure.ts';
import { seniorityOf } from './resume/titles.ts';
import { parseJob } from './job/parse.ts';
import { matchJob } from './match/job-match.ts';
import { conceptEvidence } from './match/evidence.ts';
import { evaluateEligibility } from './match/eligibility.ts';
import { mergeConfig } from './score/config.ts';
import { compatibilityScore, ruleCategoryScores, readinessScore } from './score/scoring.ts';
import { runRules } from './rules/engine.ts';
import { ALL_RULES, CATEGORY_BUCKET, CATEGORY_LABELS } from './rules/index.ts';
import { CAREER_PROFILES, suggestProfile, withDocType } from './profiles/career.ts';
import { PROVIDERS, detectProvider, PROVIDER_PROFILES_VERSION } from './providers/profiles.ts';
import { generateSearches } from './search/simulate.ts';
import { sha256Hex } from './util/hash.ts';
import { tokenize } from './nlp/tokenize.ts';
import { SCANNER_VERSION, REPORT_SCHEMA_VERSION, RULESET_VERSION, SCORING_VERSION, TAXONOMY_VERSION } from './version.ts';
import type { AtsInput, AtsOptions, Deadline, Doc, EligibilityResult, Job, Match, Provider, Resume, RuleContext, RuleResult, ScannerData, Taxonomy } from './types.ts';

let taxCache: { key: string; tax: Taxonomy; exempt: Set<string> | null } | null = null;
export function getTaxonomy(data: ScannerData, custom: string[] = []): { key: string; tax: Taxonomy; exempt: Set<string> } {
  const key = (data.onet?.meta?.version || '') + '|' + custom.join('\u0001');
  if (!taxCache || taxCache.key !== key) taxCache = { key, tax: buildTaxonomy({ onet: data.onet, linguist: data.linguist, custom }), exempt: null };
  if (!taxCache.exempt) {
    const ex = new Set<string>();
    for (const c of taxCache.tax.concepts.values()) for (const t of [c.label, ...(c.aliasTexts || [])]) for (const w of t.toLowerCase().match(/[a-z]+/g) || []) if (w.length >= 3) ex.add(w);
    taxCache.exempt = ex;
  }
  return { ...taxCache, exempt: taxCache.exempt };
}

const SEV_RANK: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
const STATUS_RANK: Record<string, number> = { fail: 2, warning: 1, info: 0 };

// Results cache keyed by a SHA-256 of the inputs, every option that affects the result, and all
// version numbers. A hit returns a deep copy, so callers can never change the cached report.
const CACHE_SIZE = 8;
const resultCache = new Map<string, AtsReport>();
export function clearAnalysisCache() { resultCache.clear(); }
async function cacheKey(input: AtsInput, options: AtsOptions) {
  const content = input.text != null ? 'text:' + input.text : input.file ? 'file:' + (await sha256Hex(input.file)) + ':' + (input.fileName || '') : 'none';
  const opts = { effectiveDate: options.effectiveDate || null, profile: options.profile || null, docType: options.docType || null, provider: options.provider || null, config: options.config || null, eligibilityAnswers: options.eligibilityAnswers || null, overrides: options.overrides || null, customSkills: options.customSkills || null, userDictionary: options.userDictionary || null, spellingRegion: options.spellingRegion || null, limits: options.limits || null, spell: !!options.spell, pdfjs: !!options.pdfjs, correctedFrom: input.correctedFrom || null };
  const versions = [SCANNER_VERSION, REPORT_SCHEMA_VERSION, RULESET_VERSION, SCORING_VERSION, TAXONOMY_VERSION, PROVIDER_PROFILES_VERSION, options.data?.onet?.meta?.version, options.data?.linguist?.meta?.commit];
  return sha256Hex([content, input.jobText || '', input.jobUrl || '', JSON.stringify(opts), versions.join('|')].join('\u0000'));
}

export type { AtsInput, AtsOptions } from './types.ts';
/** Everything a scan found. */
export type AtsReport = Awaited<ReturnType<typeof analyzeUncached>>;
export type AtsRequirement = NonNullable<AtsReport['requirements']>[number];

// Default processing-time limit for one scan; options.limits.timeMs overrides it.
export const DEFAULT_TIME_LIMIT_MS = 120_000;

/**
 * Scans one résumé, given as a file or as pasted `text`, against an optional posting.
 * `effectiveDate` is 'YYYY-MM-DD'.
 */
export async function analyze(input: AtsInput, options: AtsOptions): Promise<AtsReport> {
  // onProgress/signal callers want live progress, and a no-effective-date call depends on the clock.
  const cacheable = options.cache !== false && options.effectiveDate && !options.onProgress && !options.signal;
  const key = cacheable ? await cacheKey(input, options) : null;
  if (key && resultCache.has(key)) { const hit = resultCache.get(key)!; resultCache.delete(key); resultCache.set(key, hit); return structuredClone(hit); }
  const report = await analyzeUncached(input, options);
  if (key) { resultCache.set(key, structuredClone(report)); while (resultCache.size > CACHE_SIZE) resultCache.delete(resultCache.keys().next().value!); }
  return report;
}

async function analyzeUncached(input: AtsInput, options: AtsOptions) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const timeMs = options.limits?.timeMs ?? DEFAULT_TIME_LIMIT_MS;
  const deadline: Deadline = { at: Date.now() + timeMs, ms: timeMs };
  const effectiveDate = options.effectiveDate || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) throw new Error('effectiveDate must be YYYY-MM-DD');
  const config = mergeConfig(options.config);
  const progress = (phase: string, extra: Record<string, unknown> = {}) => options.onProgress?.({ phase, ...extra });
  const abortCheck = () => {
    if (options.signal?.aborted) throw Object.assign(new Error('Scan cancelled'), { name: 'AbortError' });
    if (Date.now() > deadline.at) throw Object.assign(new Error(`The scan took longer than the ${timeMs / 1000} s limit and was stopped.`), { name: 'TimeoutError' });
  };

  progress('ingest');
  const doc = input.text != null ? await ingest(input.text, { pasted: true, limits: options.limits }) : await ingest(input.file, { fileName: input.fileName, pdfjs: options.pdfjs, limits: options.limits });
  abortCheck();
  progress('taxonomy');
  const { tax, exempt } = getTaxonomy(options.data, options.customSkills || []);
  const visible = doc.lines.filter((l) => !l.hidden).map((l) => l.text).join('\n');
  const language = detectLanguage(visible);
  progress('structure');
  const resume = buildResume(doc, tax, { effectiveDate });
  const evidence = conceptEvidence(resume, doc.lines);
  abortCheck();

  let job: Job | null = null, match: Match | null = null, eligibility: EligibilityResult[] = [], compatibility: ReturnType<typeof compatibilityScore> | null = null;
  const jobText = (input.jobText || '').trim();
  if (jobText) {
    progress('job');
    job = parseJob(jobText, tax);
    applyRequirementEdits(job, options.overrides?.requirements?.text, tax);
    match = matchJob({ resume, doc, job, tax, config, onet: options.data.onet, overrides: options.overrides?.requirements || {} });
    eligibility = evaluateEligibility(job, options.eligibilityAnswers || {}, { resume, tax, matchResults: match.results });
    compatibility = doc.status === 'blocked' ? null : compatibilityScore(match, config);
  }

  const providerDetection: { provider?: Provider; confidence: number; evidence: string } = options.provider && PROVIDERS[options.provider] ? { confidence: 1, evidence: 'Selected by the user.' } : detectProvider(input.jobUrl);
  const provider = (options.provider && PROVIDERS[options.provider]) || providerDetection.provider || PROVIDERS.generic;
  const suggested = suggestProfile(resume, job);
  const profile = withDocType(CAREER_PROFILES[options.profile!] || CAREER_PROFILES[suggested.id], options.docType);
  const extractionConfidence = computeExtractionConfidence(doc, resume);
  const ctx: RuleContext = { doc, resume, job, match, evidence, tax, profile, provider, config, language, effectiveDate, extractionConfidence, exemptWords: exempt, env: { spell: options.spell || null }, options: { userDictionary: options.userDictionary, spellingRegion: options.spellingRegion }, helpers: { seniorityOf, isHardSkill } };

  let rules: RuleResult[] = [];
  if (doc.status === 'blocked') {
    rules = runRules(ALL_RULES.filter((r) => r.id === 'ATS-PARSE-001' || r.id === 'ATS-PARSE-002'), ctx, { overrides: options.overrides || {} });
  } else {
    progress('rules');
    rules = runRules(ALL_RULES, ctx, { overrides: options.overrides || {}, onProgress: (p) => progress('rules', p), signal: options.signal, deadline });
  }
  abortCheck();

  // ---- Scores ----
  const catScores = ruleCategoryScores(rules, config);
  const bucket: Record<string, { num: number; den: number }> = {};
  for (const r of rules) {
    const b = CATEGORY_BUCKET[r.category];
    if (!b || !r.scored) continue;
    const credit = config.ruleStatusCredit[r.status]; const w = (config.severityWeight[r.severity] ?? 1) * (r.weight ?? 1);
    if (credit == null || !w) continue;
    (bucket[b] ||= { num: 0, den: 0 }); bucket[b].num += w * credit; bucket[b].den += w;
  }
  const bucketScore = Object.fromEntries(Object.entries(bucket).map(([k, v]) => [k, v.den ? Math.round((1000 * v.num) / v.den) / 10 : null]));
  const parts = { ...bucketScore, compatibility: compatibility?.score ?? null };
  const readiness = readinessScore(parts, config, { blocked: doc.status === 'blocked' });
  const standalone = doc.status === 'blocked' ? null : {
    parseability: bucketScore.parseability ?? null, content: bucketScore.content ?? null, formatting: bucketScore.formatting ?? null, consistency: bucketScore.consistency ?? null,
    formula: 'Each bucket = 100 × Σ(severity weight × status credit) / Σ(severity weight) over scored rules; pass=1, warning=0.5, fail=0; info and not-applicable rules excluded.',
  };

  const searches = job && doc.status !== 'blocked' ? generateSearches(job, doc, resume, tax, provider) : null;
  const recommendations = prioritize(rules, match, eligibility);
  const hashes = { resume: doc.hash, job: jobText ? await sha256Hex(jobText) : null };
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    versions: { scanner: SCANNER_VERSION, ruleset: RULESET_VERSION, scoring: SCORING_VERSION, taxonomy: TAXONOMY_VERSION, providerProfiles: PROVIDER_PROFILES_VERSION, onet: options.data.onet?.meta?.version || null, linguist: options.data.linguist?.meta?.commit || null },
    effectiveDate, inputHashes: hashes, config,
    input: { fileName: doc.fileName, format: doc.format, byteLength: doc.byteLength, detected: doc.detected, pasted: doc.format === 'paste', correctedFrom: input.correctedFrom || null },
    status: doc.status, blockedReason: doc.blockedReason, warnings: doc.warnings,
    language, extractionConfidence,
    document: summarizeDoc(doc),
    resume: summarizeResume(resume, tax),
    profile: { id: profile.id, label: profile.label, docType: profile.docType, docTypeLabel: profile.docTypeLabel, suggested, notes: profile.notes },
    provider: { id: provider.id, name: provider.name, verified: provider.verified, facts: provider.facts || [], notes: provider.notes || [], sourcesTried: provider.sourcesTried || null, detection: { confidence: providerDetection.confidence, evidence: providerDetection.evidence } },
    job: job ? summarizeJob(job) : null,
    requirements: match ? match.results.map((m) => ({ id: m.req.id, kind: m.req.kind, text: m.req.text, labels: m.req.labels || null, conceptIds: m.req.conceptIds || [], importance: m.req.importance, inferred: !!m.req.inferred, category: m.req.category, op: m.req.op || null, mentions: m.req.mentions || 1, status: m.status, statusLabel: m.statusLabel, credit: m.credit, range: m.range || null, presence: m.presence ?? null, applicable: m.applicable, evidence: m.evidence || [], explanation: m.explanation, recency: m.recency || null, confidence: m.req.confidence, matchConfidence: m.matchConfidence ?? null, strength: m.strength || null, proficiency: m.proficiency || null, original: m.req.original || m.req.text, edited: !!m.req.edited, note: m.req.note || null, seniority: m.seniority || null, management: m.management || null, education: m.req.kind === 'education' ? { level: m.req.level || null, rank: m.req.rank ?? null, field: m.req.field || null } : null, overridden: m.overridden || null, assumptions: m.assumptions || null })) : null,
    responsibilities: match ? match.responsibilities.map((r) => ({ id: r.id, text: r.text, coverage: r.coverage, matched: r.matched, missing: r.missing })) : null,
    eligibility,
    scores: {
      readiness, compatibility, standalone, ruleCategories: Object.fromEntries(Object.entries(catScores).map(([k, v]) => [k, { ...v, label: CATEGORY_LABELS[k] }])),
      notes: ['Scores are product-defined estimates with adjustable weights, not predictions of hiring outcomes or of any specific employer\'s ranking.', 'Eligibility (knockout) results are kept separate and never folded into numeric scores.'],
    },
    rules,
    recommendations,
    searches,
    limitations: limitations(doc, job, options),
    timings: { ms: Math.round(t1 - t0) },
  };
}

// User corrections to a requirement's text: the edited text is parsed on its own (as one line of a
// requirements list) and replaces the original requirement, keeping its importance. The original
// text is kept on the requirement so the report shows both.
function applyRequirementEdits(job: Job, edits: Record<string, string> | undefined, tax: Taxonomy) {
  if (!edits || !Object.keys(edits).length) return;
  const out: Job['requirements'] = [];
  for (const r of job.requirements) {
    const t = edits[r.id];
    if (t == null || !t.trim() || t.trim() === r.text) { out.push(r); continue; }
    const parsed = parseJob('Requirements\n- ' + t.trim(), tax).requirements;
    if (!parsed.length) { out.push({ ...r, kind: 'unparsed', text: t.trim(), original: r.text, edited: true, note: 'The edited text names no skill, credential, degree, title or years that the scanner recognizes.' }); continue; }
    parsed.forEach((p, k) => out.push({ ...p, id: `${r.id}-e${k + 1}`, importance: r.importance, original: r.text, edited: true }));
  }
  job.requirements = out;
}

function computeExtractionConfidence(doc: Doc, resume: Resume): RuleContext['extractionConfidence'] {
  if (doc.status === 'blocked') return { document: 0, sections: {}, factors: ['document blocked'] };
  let c = 1; const factors: string[] = [];
  const ex = doc.extraction;
  if (ex.garbledRatio! > 0.02) { c -= Math.min(0.5, ex.garbledRatio! * 2); factors.push(`garbled tokens ${(ex.garbledRatio! * 100).toFixed(1)}%`); }
  if ((ex.imageOnlyPages || []).length) { c -= 0.3; factors.push('image-only pages'); }
  if (doc.layout.columns.some((x) => x.count > 1 && x.source === 'geometry')) { c -= 0.1 * (1 - Math.min(...doc.layout.columns.filter((x) => x.count > 1).map((x) => x.confidence || 0.5))); factors.push('multi-column reading order reconstructed'); }
  if (!resume.headings.length) { c -= 0.2; factors.push('no headings recognized'); }
  if (ex.mojibakeSequences! + ex.replacementChars! > 3) { c -= 0.15; factors.push('encoding damage'); }
  if (doc.status === 'partial') { c -= 0.2; factors.push('partial extraction'); }
  const sections: Record<string, number> = {};
  for (const s of resume.sections) if (s.type !== 'header') sections[s.type + (sections[s.type] ? '_' + s.index : '')] = Math.round(Math.max(0, Math.min(1, c * (s.confidence ?? 1))) * 100) / 100;
  return { document: Math.round(Math.max(0, c) * 100) / 100, sections, factors };
}

function summarizeDoc(doc: Doc) {
  return {
    format: doc.format, status: doc.status, capabilities: doc.capabilities,
    lines: doc.lines.map((l) => ({ id: l.id, text: l.text, page: l.page, bbox: l.bbox ? l.bbox.map((v) => Math.round(v * 10) / 10) : null, region: l.region, hidden: l.hidden, hiddenReason: l.hiddenReason, column: l.column ?? null, table: l.table ? l.table.id : null, fontSize: l.fontSize, bold: l.bold })),
    extraction: doc.extraction, links: doc.links,
    layout: { pageCount: doc.layout.pageCount, pageCountSource: doc.layout.pageCountSource, columns: doc.layout.columns, tables: doc.layout.tables.length, textboxes: doc.layout.textboxes, images: doc.layout.images.length, margins: doc.layout.margins, fonts: Object.keys(doc.layout.fontsUsed), readingOrder: doc.layout.readingOrder },
  };
}

function summarizeResume(r: Resume, tax: Taxonomy) {
  return {
    contact: { name: r.contact.name?.value || null, emails: r.contact.emails.map((e) => e.value), phones: r.contact.phones.map((p) => p.raw), locations: r.contact.locations.map((l) => l.value), linkedin: r.contact.linkedin?.url || null, github: r.contact.github?.url || null, portfolio: r.contact.portfolio?.url || null, urls: r.contact.urls.map((u) => u.url) },
    sections: r.sections.map((s) => ({ type: s.type, heading: s.heading, confidence: s.confidence, lines: s.lines.length, headingLineIndex: s.headingLineIndex })),
    experience: r.experience.map((e) => ({ title: e.title, employer: e.employer, location: e.location, dates: e.dates?.text || null, current: !!e.current, roleTypes: e.roleTypes, seniority: e.seniority?.level || null, management: !!e.isManagement, signals: (e.signals || []).map((s) => s.kind), bullets: e.bullets.length, startLine: e.startLine })),
    projects: r.projects.map((e) => ({ title: e.title || e.headerText, dates: e.dates?.text || null, bullets: e.bullets.length })),
    education: r.education.map((e) => ({ degree: e.degree, level: e.level, field: e.field, institution: e.institution, status: e.status, date: e.date?.text || null })),
    certifications: r.certifications.map((c) => ({ text: c.text, status: c.status, issuer: c.issuer || null, credentialId: c.credentialId || null, expires: c.expires || null, concepts: c.conceptIds.map((id) => tax.get(id)!.label) })),
    skills: [...new Set(r.occurrences.filter((o) => !o.hidden).map((o) => o.id))].map((id) => ({ id, label: tax.get(id)!.label, type: tax.get(id)!.type })),
    totalExperience: r.totalExperience,
    summary: r.summary ? { text: r.summary.text, kind: r.summary.kind } : null,
    headline: r.headline?.text || null,
  };
}

function summarizeJob(job: Job) {
  const { lines, ...rest } = job;
  return { ...rest, requirements: undefined, requirementCount: job.requirements.length };
}

// Prioritize: impact × severity × confidence; unmet mandatory requirements and
// blocking issues first; one recommendation per root cause.
export interface Recommendation { kind: string; ruleId?: string; requirementId?: string; title: string; message?: string; recommendation?: string | null; severity: string; status: string; evidenceClass?: string; items?: unknown[]; score: number }
function prioritize(rules: RuleResult[], match: Match | null, eligibility: EligibilityResult[]) {
  const recs: Recommendation[] = [];
  for (const r of rules) {
    if (!['fail', 'warning'].includes(r.status) || r.ignored || r.suppressedBy) continue;
    const impact = (SEV_RANK[r.severity] + 1) * (STATUS_RANK[r.status] + 1) * (r.confidence ?? 0.8) * (r.category === 'parseability' || r.category === 'contact' ? 1.5 : 1);
    recs.push({ kind: 'rule', ruleId: r.ruleId, title: r.name, message: r.message, recommendation: r.recommendation, severity: r.severity, status: r.status, evidenceClass: r.evidenceClass, items: (r.items || []).slice(0, 5), score: Math.round(impact * 100) / 100 });
  }
  if (match) for (const m of match.results) {
    if (!m.applicable || !['not_found', 'negated', 'hidden_only', 'listed', 'related', 'learning', 'contradicted'].includes(m.status) || m.req.kind === 'title') continue;
    const w = (m.req.importance === 'mandatory' ? 3 : m.req.importance === 'unknown' ? 2 : 1) * (m.req.kind === 'soft_skill' ? 0.3 : m.req.inferred ? 0.5 : 1);
    const gap = 1 - (m.credit ?? 0);
    const advice = m.status === 'listed' ? `If you have used ${m.req.labels?.join(' or ')}, show where in an experience or project bullet.` : m.status === 'related' ? `You show related experience. If you have also used ${m.req.labels?.join(' or ')} directly, state it explicitly.` : m.status === 'not_found' ? `If you have this qualification, add evidence of it in your own words. If you do not, do not add it — consider whether the requirement is a true dealbreaker.` : m.explanation;
    recs.push({ kind: 'requirement', requirementId: m.req.id, title: `${m.req.importance === 'mandatory' ? 'Mandatory' : m.req.importance === 'preferred' ? 'Preferred' : 'Requirement'}: ${m.req.labels?.join(' OR ') || m.req.text}`, message: m.explanation, recommendation: advice, severity: m.req.importance === 'mandatory' ? 'high' : 'medium', status: m.status, items: (m.evidence || []).slice(0, 3), score: Math.round(w * gap * 3 * 100) / 100 });
  }
  for (const e of eligibility) if (e.status === 'not_met' || e.status === 'unknown') recs.push({ kind: 'eligibility', title: `Eligibility: ${e.label}`, message: e.explanation, recommendation: e.status === 'unknown' ? 'Confirm this in the eligibility answers; it is never inferred.' : 'Review whether to apply; this is a stated requirement of the posting.', severity: e.status === 'not_met' ? 'critical' : 'info', status: e.status, score: e.status === 'not_met' ? 20 : 0.5 });
  recs.sort((a, b) => b.score - a.score || (a.ruleId || a.requirementId || a.title).localeCompare(b.ruleId || b.requirementId || b.title));
  return recs.map((r, i) => ({ rank: i + 1, ...r }));
}

function limitations(doc: Doc, job: Job | null, options: AtsOptions) {
  const L = [
    'No scanner can reproduce a specific employer\'s ATS configuration, recruiter searches, or hiring decisions. Results estimate machine-readability and evidence alignment only.',
    'All analysis is rule-based and deterministic (dictionaries, regular expressions, occupational data, statistics). No AI or machine-learning models are used; meaning that is not expressed in words recognized by these rules can be missed.',
  ];
  if (doc.format === 'paste') L.push('Pasted text has no layout, fonts, page, header/footer or hidden-text information, so those checks are marked unavailable rather than passed or failed.');
  if (doc.format === 'pdf') L.push('PDFs do not store tables or reading order explicitly; both are reconstructed from glyph positions.');
  if (!options.spell) L.push('Spelling checks were unavailable in this run (no dictionary loaded).');
  if (!job) L.push('No job description was provided, so job compatibility and application readiness scores are not produced.');
  L.push('OCR is not included: scanned or image-only pages cannot be read.');
  return L;
}
