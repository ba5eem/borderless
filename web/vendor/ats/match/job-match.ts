// Requirement-by-requirement evaluation of a resume against a parsed job posting.
import { bestEvidenceFor, conceptEvidence } from './evidence.ts';
import { keyTerms } from '../job/parse.ts';
import { tokenize } from '../nlp/tokenize.ts';
import { unionMonths, fmtMonths } from '../resume/dates.ts';
import { coreTitle, normalizeTitle, titleFamilies, onetCodes, seniorityOf, MANAGEMENT_RE } from '../resume/titles.ts';
import { isHardSkill } from '../taxonomy/index.ts';
import type { Config, Doc, Education, EvidenceItem, EvidenceMap, EvidenceSpan, Job, Line, Match, MatchBranch, MatchOutcome, MatchResult, OnetData, Requirement, RequirementOverrides, Resume, Taxonomy } from '../types.ts';

const STATUS_LABEL: Record<string, string> = { exact: 'Exact match', equivalent: 'Equivalent term', contextual: 'Contextual evidence', related: 'Related (not equivalent)', listed: 'Listed only', negated: 'Negated', not_found: 'Not found', unknown: 'Unknown', contradicted: 'Contradicted', met: 'Met', partial: 'Partially met', not_met: 'Not met', learning: 'Learning / planned', hidden_only: 'Hidden text only (no credit)' };

export function matchJob({ resume, doc, job, tax, config, onet, overrides = {} }: { resume: Resume; doc: Doc; job: Job; tax: Taxonomy; config: Config; onet: OnetData; overrides?: RequirementOverrides }): Match {
  const evidence = conceptEvidence(resume, doc.lines);
  const results: MatchResult[] = [];
  for (const r of job.requirements) {
    if (overrides.excluded?.includes(r.id)) { results.push({ req: r, status: 'excluded', credit: null, applicable: false, explanation: 'Excluded by user.' }); continue; }
    let res: MatchOutcome;
    switch (r.kind) {
      case 'skill': case 'soft_skill': case 'certification': res = matchConcepts(r, evidence, tax, config, resume, doc); break;
      case 'experience_years': res = matchYears(r, resume, job, tax, evidence, doc); break;
      case 'education': res = matchEducation(r, resume, config); break;
      case 'title': res = matchTitle(r, resume, onet, job); break;
      default: res = { status: 'unknown', credit: null, applicable: false, explanation: r.note || 'Not evaluated.' };
    }
    res.matchConfidence = matchConfidence(r, res);
    res.proficiency = proficiencyOf(res);
    const ov = overrides.status?.[r.id];
    if (ov) res = { ...res, overridden: { from: res.status, fromCredit: res.credit }, status: ov.status, credit: ov.credit ?? res.credit, explanation: (res.explanation || '') + ` [User override: ${ov.note || ov.status}]` };
    results.push({ req: { ...r, importance: overrides.importance?.[r.id] || r.importance }, ...res, statusLabel: STATUS_LABEL[res.status] || res.status });
  }
  // Responsibilities coverage
  const expText = [...resume.experience, ...resume.projects].flatMap((e) => [e.headerText, ...e.bullets.map((b) => b.text)]).join('\n');
  const expKeys = new Set(tokenize(expText).map((t) => t.k));
  const responsibilities = job.responsibilities.map((resp) => {
    const terms = keyTerms(resp.text);
    const hit = terms.filter((k) => expKeys.has(k));
    return { ...resp, terms, matched: hit, missing: terms.filter((k) => !expKeys.has(k)), coverage: terms.length ? hit.length / terms.length : null };
  });
  return { results, evidence, responsibilities };
}

function matchConcepts(r: Requirement, evidence: EvidenceMap, tax: Taxonomy, config: Config, resume: Resume, doc: Doc): MatchOutcome {
  const alts = r.conceptIds!.map((id) => ({ id, ...bestEvidenceFor(id, evidence, tax, config) }));
  const withBest = alts.filter((a) => a.best).sort((a, b) => b.best!.credit - a.best!.credit);
  const top = withBest[0];
  const directPresence = alts.find((a) => a.direct && a.direct.best && a.direct.best.kind !== 'contextual');
  const presence = !!directPresence; // exact/equivalent visible keyword present (coverage metric)
  if (!top) {
    const neg = alts.find((a) => a.direct?.negatedOnly);
    const learn = alts.find((a) => a.direct?.learningOnly);
    const hidden = alts.find((a) => a.direct?.hiddenOnly);
    if (neg) return { status: 'negated', credit: 0, applicable: true, presence: false, evidence: neg.direct!.occurrences.filter((o) => o.state === 'negated').map(span), explanation: `The resume states a lack of ${tax.get(neg.id)!.label}; this is treated as not satisfied.` };
    if (learn) { const c = config.evidenceCredit.learning; return { status: 'learning', credit: c, applicable: true, presence: false, evidence: learn.direct!.occurrences.map(span), explanation: `${tax.get(learn.id)!.label} appears only as learning, interest, or a planned/in-progress credential — not demonstrated proficiency.` }; }
    if (hidden) return { status: 'hidden_only', credit: 0, applicable: true, presence: false, evidence: hidden.direct!.occurrences.map(span), explanation: `${tax.get(hidden.id)!.label} appears only in hidden text, which receives no credit.` };
    return { status: 'not_found', credit: 0, applicable: true, presence: false, evidence: [], explanation: `No supporting text for ${r.labels!.join(' or ')} was found in the resume. This is missing evidence, not proof that you lack the skill.` };
  }
  const b = top.best!;
  let status: string = b.relation;
  if ((b.relation === 'exact' || b.relation === 'equivalent') && b.strength === 'listed') status = 'listed';
  const viaLabel = tax.get(b.via)!.label;
  const reqLabel = tax.get(top.id)!.label;
  const altNote = r.conceptIds!.length > 1 ? ` (alternative group: ${r.labels!.join(' OR ')}; satisfied by ${reqLabel})` : '';
  const relNote = b.relation === 'contextual' ? `${viaLabel} implies contextual use of ${reqLabel}, but direct use of ${reqLabel} is not established.` : b.relation === 'related' ? `${viaLabel} is related to, but not equivalent to, ${reqLabel}; partial credit at most.` : `Found "${b.occurrence.surface}".`;
  const recency = b.occurrence.entryEnd ? (b.occurrence.entryEnd.present ? 'current role' : `last dated ${b.occurrence.entryEnd.y}`) : null;
  return {
    status, credit: Math.round(b.credit * 1000) / 1000, applicable: true, presence, relation: b.relation, strength: b.strength,
    evidence: [span(b.occurrence), ...(top.best!.rec.occurrences.filter((o) => o !== b.occurrence && o.state === 'stated' && !o.hidden).slice(0, 4).map(span))],
    strongest: span(b.occurrence), recency, mentions: top.best!.rec.count,
    explanation: `${relNote} Evidence strength: ${b.strength} — ${b.reason}.${altNote}`,
  };
}

// How sure the scanner is that the status itself is right (not how strong the candidate is).
// A fixed table per match type, so the number is explainable and identical across runs.
const CONF: Record<string, number> = { exact: 0.95, equivalent: 0.9, listed: 0.9, hidden_only: 0.9, negated: 0.85, learning: 0.8, contextual: 0.6, related: 0.55, not_found: 0.7, contradicted: 0.85 };
function matchConfidence(r: Requirement, res: MatchOutcome) {
  if (res.status === 'excluded' || res.status === 'not_applicable') return null;
  if (r.kind === 'skill' || r.kind === 'soft_skill' || r.kind === 'certification') return CONF[res.status] ?? 0.5;
  if (r.kind === 'experience_years') return res.status === 'unknown' ? 0.3 : res.explicit ? 0.9 : res.range ? 0.5 : 0.8;
  if (r.kind === 'education') return res.status === 'not_found' ? 0.6 : res.branches?.[0]?.assumption ? 0.6 : 0.85;
  if (r.kind === 'title') return res.status === 'unknown' ? 0.3 : res.credit! >= 0.85 ? 0.85 : 0.6;
  return 0.5;
}
// Whether the resume says enough to judge proficiency in a skill: "demonstrated" (used with an
// outcome), "applied" (used in work), or "insufficient" (only named, or only learning).
function proficiencyOf(res: MatchOutcome) {
  if (res.strength === 'demonstrated') return 'demonstrated';
  if (res.strength === 'applied') return 'applied';
  if (['listed', 'learning', 'hidden_only'].includes(res.status) || res.strength === 'listed') return 'insufficient';
  return null;
}

function span(o: EvidenceItem): EvidenceSpan { return { lineIndex: o.lineIndex, lineId: o.lineId, start: o.start, end: o.end, surface: o.surface, section: o.section, state: o.state, strength: o.strength }; }

function matchYears(r: Requirement, resume: Resume, job: Job, tax: Taxonomy, evidence: EvidenceMap, doc: Doc): MatchOutcome {
  const minYears = r.minYears!;
  const req = minYears * 12;
  const te = resume.totalExperience;
  if (r.scope === 'skill' && r.conceptIds!.length) {
    // Only an explicit statement can satisfy a skill-specific duration.
    const label = r.conceptIds!.map((id) => tax.get(id)!.label).join(' / ');
    const stmt = findExplicitYears(doc.lines, r.conceptIds!, tax);
    if (stmt) {
      const met = stmt.years >= minYears;
      return { status: met ? 'met' : 'contradicted', explicit: true, credit: met ? 1 : Math.round((stmt.years / minYears) * 1000) / 1000, applicable: true, evidence: [{ lineIndex: stmt.lineIndex, lineId: doc.lines[stmt.lineIndex].id, surface: stmt.text }], explanation: met ? `The resume explicitly states ${stmt.years}+ years with ${label}; ${r.minYears}+ required.` : `The resume's own statement (${stmt.years} years with ${label}) is below the ${r.minYears}+ years required. If that number is out of date, update it; otherwise this requirement is not met.` };
    }
    // Upper bound only: union of dated entries mentioning the skill
    const entries = resume.experience.filter((e) => e.bounds && e.concepts.some((c) => r.conceptIds!.includes(c)));
    const ub = unionMonths(entries.map((e) => e.bounds!.long));
    return { status: 'unknown', credit: null, applicable: true, range: [0, Math.min(1, ub / req)], evidence: entries.map((e) => ({ lineIndex: e.startLine, surface: e.headerText })), explanation: `Skill-specific duration cannot be inferred: ${label} appears in roles spanning up to ${fmtMonths(ub)}, but mentioning a technology under a role does not prove that many years with it. State the duration explicitly if accurate (e.g., "${r.minYears}+ years of ${label}").` };
  }
  if (!te) return { status: 'unknown', credit: null, applicable: true, range: [0, 1], evidence: [], explanation: 'No dated work history could be extracted, so total experience is unknown.' };
  let minM = te.minMonths, maxM = te.maxMonths, basis = 'total professional experience (overlapping roles counted once)';
  if (r.scope === 'management') {
    const mgr = resume.experience.filter((e) => e.bounds && e.isManagement);
    minM = unionMonths(mgr.map((e) => e.bounds!.short)); maxM = unionMonths(mgr.map((e) => e.bounds!.long)); basis = 'roles with management titles or explicit team-management bullets';
  } else if (r.scope === 'domain' || job.title) {
    // Relevant experience: roles whose title shares a family with the job title, or that mention 2+ job concepts.
    const jobConcepts = new Set(job.requirements.flatMap((x) => x.conceptIds || []));
    const fams = job.title ? titleFamilies(job.title) : [];
    const rel = resume.experience.filter((e) => e.bounds && ((e.title && titleFamilies(e.title).some((f) => fams.includes(f))) || e.concepts.filter((c) => jobConcepts.has(c)).length >= 2));
    if (rel.length && r.scope === 'domain') { minM = unionMonths(rel.map((e) => e.bounds!.short)); maxM = unionMonths(rel.map((e) => e.bounds!.long)); basis = 'relevant roles (same title family or 2+ job skills)'; }
  }
  // The resume's own total-years statement ("6 years of experience") below the requirement is a
  // contradiction, unless the dated roles already meet it.
  const claim = r.scope === 'general' || r.scope === 'domain' ? statedTotalYears(resume) : null;
  if (claim && claim.years < minYears && minM < req) return { status: 'contradicted', explicit: true, credit: Math.round(Math.min(claim.years / minYears, share(maxM, req)) * 1000) / 1000, applicable: true, documented: [minM, maxM], evidence: [{ lineIndex: claim.lineIndex, surface: claim.text }], explanation: `The resume states ${claim.years} years of experience; ${r.minYears}+ years required. Dated roles show ${fmtMonths(maxM)} at most.` };
  const lo = Math.min(1, minM / req), hi = Math.min(1, maxM / req);
  const approx = te.approximate ? ' Some dates are year-only, so this is a range estimate.' : '';
  if (minM >= req) return { status: 'met', credit: 1, applicable: true, documented: [minM, maxM], evidence: [], explanation: `${fmtMonths(minM)}${maxM !== minM ? '–' + fmtMonths(maxM) : ''} of ${basis} documented; ${r.minYears}+ years required.${approx}` };
  if (maxM < req) return { status: maxM >= req * 0.75 ? 'partial' : 'not_met', credit: Math.round(hi * 1000) / 1000, applicable: true, documented: [minM, maxM], evidence: [], explanation: `${fmtMonths(maxM)} of ${basis} documented at most; ${r.minYears}+ years required. Missing dates or unlisted roles would change this.${approx}` };
  return { status: 'partial', credit: Math.round(((lo + hi) / 2) * 1000) / 1000, applicable: true, range: [lo, hi], documented: [minM, maxM], evidence: [], explanation: `Between ${fmtMonths(minM)} and ${fmtMonths(maxM)} of ${basis} (year-only dates); ${r.minYears}+ years required.` };
}

const share = (m: number, req: number) => Math.min(1, m / req);
function statedTotalYears(resume: Resume) {
  const where = [...(resume.summary ? [{ text: resume.summary.text, lineIndex: resume.summary.lines[0] }] : []), ...(resume.headline ? [{ text: resume.headline.text, lineIndex: resume.headline.lineIndex }] : [])];
  for (const w of where) { const m = /\b(\d{1,2})\+?\s*(?:years|yrs)(?:\s+of)?(?:\s+(?:professional|industry|work|relevant|hands-on))?\s+experience\b/i.exec(w.text); if (m) return { years: +m[1], text: m[0], lineIndex: w.lineIndex }; }
  return null;
}

function findExplicitYears(lines: Line[], ids: string[], tax: Taxonomy) {
  const labels = ids.flatMap((id) => { const c = tax.get(id)!; return [c.label, ...c.aliasTexts]; }).filter((s) => s.length > 1).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(\\d{1,2})\\+?\\s*(?:years?|yrs?)(?:\\s+of)?(?:\\s+(?:professional|hands-on|production|commercial))?(?:\\s+experience)?\\s+(?:with|in|using|of|building with|developing (?:with|in))?\\s*(?:${labels.join('|')})\\b|(?:${labels.join('|')})\\s*[:(\\-–]\\s*(\\d{1,2})\\+?\\s*(?:years?|yrs?)`, 'i');
  for (let i = 0; i < lines.length; i++) { const m = re.exec(lines[i].text); if (m) return { years: +(m[1] || m[2]), lineIndex: i, text: m[0] }; }
  return null;
}

const STEM_FIELDS = /computer|software|information|electrical|electronic|mathemat|math|statistic|physics|engineering|data science|informatics|computing|cyber/i;
function matchEducation(r: Requirement, resume: Resume, config: Config): MatchOutcome {
  if (r.notRequired) return { status: 'not_applicable', credit: null, applicable: false, explanation: 'Posting states a degree is not required.' };
  const eds = resume.education.filter((e) => e.rank != null);
  const best = eds.slice().sort((a, b) => b.rank! - a.rank!)[0] || null;
  const fieldOk = (e: Education) => !r.field || !e.field ? null : e.field.toLowerCase().includes(r.field.toLowerCase().split(' ')[0]) || (r.relatedFieldOk && STEM_FIELDS.test(e.field) && STEM_FIELDS.test(r.field));
  const branches: MatchBranch[] = [];
  if (best) {
    const levelOk = best.rank! >= r.rank!;
    const fo = fieldOk(best);
    let credit = levelOk ? (fo === false ? 0.6 : 1) : best.rank === r.rank! - 1 ? 0.4 : 0.2;
    if (best.status === 'in_progress') credit = Math.min(credit, 0.5);
    branches.push({ branch: 'degree', credit, explanation: `${best.degree || best.level}${best.field ? ' in ' + best.field : ''}${best.institution ? ', ' + best.institution : ''}${best.status === 'in_progress' ? ' (in progress)' : ''} vs required ${r.level}${r.field ? ' in ' + r.field : ''}${fo === false ? ' — field differs' : fo === null && r.field ? ' — field could not be compared' : ''}.`, evidence: best.lines.map((li) => ({ lineIndex: li })) });
  }
  for (const alt of r.alternatives || []) {
    if (alt.type !== 'equivalent_experience') continue;
    const need = (alt.years ?? config.equivalentExperienceYears[r.level!] ?? 4) * 12;
    const te = resume.totalExperience;
    if (te) {
      const ok = te.minMonths >= need;
      branches.push({ branch: 'equivalent_experience', credit: ok ? 0.8 : Math.min(0.6, te.maxMonths / need * 0.6), explanation: `Alternative branch "equivalent experience": ${fmtMonths(te.minMonths)} documented${alt.years ? '' : `; the posting gives no number of years, so ${need / 12} years is used as an assumption (configurable)`}. Whether experience is "equivalent" is the employer's judgment.` , assumption: !alt.years });
    }
  }
  if (!branches.length) return { status: 'not_found', credit: 0, applicable: true, explanation: `No degree was found in the resume${r.alternatives?.length ? ' and no dated experience to evaluate the equivalent-experience alternative' : ''}. Missing information is not proof of ineligibility.`, evidence: [] };
  branches.sort((a, b) => b.credit - a.credit);
  const top = branches[0];
  return { status: top.credit >= 0.99 ? 'met' : top.credit >= 0.6 ? 'partial' : 'not_met', credit: top.credit, applicable: true, branch: top.branch, branches, explanation: (r.alternatives?.length ? `Alternative group evaluated once (degree OR equivalent experience); strongest branch: ${top.branch.replace('_', ' ')}. ` : '') + top.explanation, evidence: top.evidence || [] };
}

const MANAGES_PEOPLE = /\b(direct reports|people manag\w*|manag\w* (?:a |the )?(?:team|engineers|staff|people)|lead (?:a )?team of|hire(?:s|,)? (?:and )?(?:grow|develop|mentor)|performance reviews|line manag\w*)\b/i;
function managementFit(r: Requirement, resume: Resume, job: Job): MatchOutcome['management'] {
  const expects = MANAGEMENT_RE.test(r.text) || MANAGES_PEOPLE.test((job?.lines || []).join('\n'));
  const mgr = resume.experience.filter((e) => e.isManagement);
  if (!expects && !mgr.length) return null;
  const note = expects && !mgr.length ? 'The posting describes people management; no role on the resume shows managing people. If you have managed people, say so in a bullet (team size, hiring, reviews).' : !expects && mgr.length && !/\b(lead|principal|staff|architect)\b/i.test(r.text) ? 'The posting reads as an individual-contributor role; your recent roles include people management. If you want this role, make your hands-on work visible.' : expects ? `People management shown in ${mgr.length} role(s).` : null;
  return { jobExpectsManagement: expects, resumeShowsManagement: mgr.length > 0, managementRoles: mgr.map((e) => e.title).filter((t): t is string => !!t), note };
}

function matchTitle(r: Requirement, resume: Resume, onet: OnetData, job: Job): MatchOutcome {
  const jobCore = coreTitle(r.text), jobFam = titleFamilies(r.text), jobCodes = onetCodes(onet, r.text);
  interface TitleCandidate { title: string; recency: number; lineIndex: number | null; source: string }
  const cands: TitleCandidate[] = [];
  resume.experience.forEach((e, i) => { if (e.title) cands.push({ title: e.title, recency: i === 0 ? 1 : 0.85, lineIndex: e.startLine, source: 'experience' }); });
  if (resume.headline) cands.push({ title: resume.headline.text, recency: 0.9, lineIndex: resume.headline.lineIndex, source: 'headline' });
  let best: (TitleCandidate & { score: number; why: string }) | null = null;
  for (const c of cands) {
    const core = coreTitle(c.title);
    let s = 0, why = '';
    if (core && core === jobCore) { s = 1; why = 'same functional title'; }
    else if (jobFam.length && titleFamilies(c.title).some((f) => jobFam.includes(f))) { s = 0.9; why = 'equivalent title family'; }
    else {
      const codes = onetCodes(onet, c.title);
      if (codes.length && jobCodes.length && codes.some((x) => jobCodes.includes(x))) { s = 0.8; why = 'same O*NET occupation'; }
      else if (codes.length && jobCodes.length && onet && codes.some((x) => (onet.related[x] || []).some((y) => jobCodes.includes(y)))) { s = 0.5; why = 'related O*NET occupation'; }
      else { const a = new Set(core.split(' ')), b = new Set(jobCore.split(' ')); const inter = [...a].filter((x) => b.has(x) && x.length > 2).length; const j = inter / (new Set([...a, ...b]).size || 1); if (j >= 0.5) { s = 0.6; why = 'overlapping title words'; } else if (j > 0) { s = 0.3; why = 'partially overlapping title words'; } }
    }
    const score = s * c.recency;
    if (!best || score > best.score) best = { ...c, score, why };
  }
  const js = seniorityOf(r.text);
  const recent = resume.experience[0]?.title ? seniorityOf(resume.experience[0].title) : null;
  const seniority = js?.rank != null && recent?.rank != null ? { job: js.level, resume: recent.level, gap: js.rank - recent.rank, note: js.rank - recent.rank >= 2 ? 'The posting appears more senior than your most recent title. Titles alone do not determine seniority; scope and responsibilities matter.' : js.rank - recent.rank <= -2 ? 'Your most recent title appears more senior than the posting.' : 'Seniority appears aligned.' } : null;
  const management = managementFit(r, resume, job);
  if (!best) return { status: 'unknown', credit: null, applicable: true, explanation: 'No job titles were extracted from the resume.', seniority, management };
  return { status: best.score >= 0.85 ? 'met' : best.score >= 0.5 ? 'partial' : best.score > 0 ? 'related' : 'not_found', credit: Math.round(best.score * 1000) / 1000, applicable: true, evidence: [{ lineIndex: best.lineIndex, surface: best.title }], explanation: best.score ? `"${best.title}" (${best.source}) vs "${r.text}": ${best.why}${best.recency < 1 ? ' (older role)' : ''}. Never change official historical titles to match a posting; a headline or summary can describe target-role alignment truthfully.` : `No resume title aligns with "${r.text}". Related experience under different titles may still be relevant.`, seniority, management, onet: jobCodes.length ? jobCodes : null };
}
