// Recruiter search simulator: builds plausible Boolean queries from the job and
// runs them against the resume in exact-match and synonym-aware modes.
// These are illustrations of how searches work, not the employer's actual queries.
import { buildSearchIndex, runQuery } from './boolean.ts';
import { coreTitle } from '../resume/titles.ts';
import type { Doc, Job, Provider, Resume, Taxonomy } from '../types.ts';

const q = (s: string) => (/\s/.test(s) ? `"${s}"` : s);
export function generateSearches(job: Job, doc: Doc, resume: Resume, tax: Taxonomy, provider: Provider) {
  const index = buildSearchIndex(doc, resume);
  const queries: { label: string; query: string; single?: boolean }[] = [];
  if (job.title) { const core = coreTitle(job.title); queries.push({ label: 'Job title', query: core && core !== job.title.toLowerCase() ? `${q(job.title)} OR ${q(core)}` : q(job.title) }); }
  const mand = job.requirements.filter((r) => r.importance === 'mandatory' && r.conceptIds?.length && !r.inferred && (r.kind === 'skill' || r.kind === 'certification'));
  const groups = mand.slice(0, 6).map((r) => r.conceptIds!.length > 1 ? '(' + r.conceptIds!.map((id) => q(tax.get(id)!.label)).join(' OR ') + ')' : q(tax.get(r.conceptIds![0])!.label));
  if (groups.length) queries.push({ label: 'Must-have skills', query: groups.join(' AND ') });
  if (groups.length > 2) queries.push({ label: 'Top-2 skills', query: groups.slice(0, 2).join(' AND ') });
  const pref = job.requirements.filter((r) => r.importance === 'preferred' && r.conceptIds?.length && (r.kind === 'skill' || r.kind === 'certification')).slice(0, 4);
  if (pref.length) queries.push({ label: 'Nice-to-have skills (any)', query: pref.map((r) => q(tax.get(r.conceptIds![0])!.label)).join(' OR ') });
  for (const r of mand.slice(0, 8)) queries.push({ label: `Skill: ${r.labels!.join(' / ')}`, query: r.conceptIds!.length > 1 ? r.conceptIds!.map((id) => q(tax.get(id)!.label)).join(' OR ') : q(tax.get(r.conceptIds![0])!.label), single: true });
  return {
    note: 'Illustrative queries built from the posting. Real recruiters write their own; matching rules differ by system (e.g., Workable documents fuzzy matching by default; not simulated here).',
    providerSyntax: provider.facts?.find((f) => f.key === 'boolean') || null,
    results: queries.map((x) => { const operators = provider.facts?.find((f) => f.key === 'boolean')?.operators || null; return { ...x, exact: runQuery(x.query, index, { mode: 'exact', tax, operators }), synonyms: runQuery(x.query, index, { mode: 'synonyms', tax, operators }) }; }),
  };
}
