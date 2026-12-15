// Personal content library: previously imported resumes (stored locally by the
// user). Finds verified existing content that evidences unmet requirements.
// Never fabricates: every suggestion is a verbatim line with full provenance.
import { buildResume } from './resume/structure.js';
import { conceptEvidence } from './match/evidence.js';
import { relate } from './taxonomy/index.js';
import { fnv1a } from './util/hash.js';

// Convert an analysis-ready document into storable library entries.
export function libraryEntriesFromDoc(doc, tax, { sourceName, effectiveDate, importedAt = null }) {
  const resume = buildResume(doc, tax, { effectiveDate });
  const entries = [];
  for (const e of [...resume.experience, ...resume.projects]) for (const b of e.bullets) {
    if (doc.lines[b.lineIndex]?.hidden) continue;
    const concepts = [...new Set(resume.occurrences.filter((o) => b.lineIndexes.includes(o.lineIndex) && !o.hidden).map((o) => o.id))];
    entries.push({ id: 'lib-' + fnv1a(sourceName + '|' + b.text), kind: e.section === 'projects' ? 'project' : 'experience', text: b.text, concepts, provenance: { source: sourceName, importedAt, employer: e.employer, title: e.title, dates: e.dates?.text || null, section: e.section, line: doc.lines[b.lineIndex].id } });
  }
  for (const ed of resume.education) entries.push({ id: 'lib-' + fnv1a(sourceName + '|edu|' + ed.lines.join(',')), kind: 'education', text: ed.lines.map((i) => doc.lines[i].text).join(' | '), concepts: [], provenance: { source: sourceName, importedAt, institution: ed.institution, section: 'education' } });
  for (const c of resume.certifications) entries.push({ id: 'lib-' + fnv1a(sourceName + '|cert|' + c.text), kind: 'certification', text: c.text, concepts: c.conceptIds, provenance: { source: sourceName, importedAt, status: c.status, section: 'certifications' } });
  return entries;
}

export function searchLibrary(entries, report, tax, { query = null } = {}) {
  if (query) {
    const q = query.toLowerCase();
    return { results: entries.filter((e) => e.text.toLowerCase().includes(q) || e.concepts.some((id) => tax.get(id)?.label.toLowerCase().includes(q))).map((e) => ({ entry: e })) };
  }
  if (!report?.requirements) return { results: [], gaps: [] };
  const current = new Set(report.document.lines.map((l) => l.text.trim().toLowerCase()));
  const targets = report.requirements.filter((r) => r.labels && ['not_found', 'listed', 'related', 'learning'].includes(r.status));
  const out = []; const gaps = [];
  for (const r of targets) {
    const ids = r.conceptIds || [];
    const hits = [];
    for (const e of entries) {
      if (current.has(e.text.trim().toLowerCase())) continue; // already in this resume
      const rel = e.concepts.map((c) => ids.map((id) => (id === c ? 'exact' : relate(tax, id, c))).find(Boolean)).find(Boolean);
      if (!rel || rel === 'related') continue;
      const weight = r.importance === 'mandatory' ? 3 : r.importance === 'unknown' ? 2 : 1;
      hits.push({ entry: e, relation: rel, score: weight * (rel === 'exact' || rel === 'equivalent' ? 1 : 0.6) * (e.kind === 'experience' ? 1 : 0.8) });
    }
    hits.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
    if (hits.length) out.push({ requirementId: r.id, requirement: r.labels.join(' OR '), importance: r.importance, currentStatus: r.status, classification: 'content_gap', explanation: 'Your library contains verified content for this requirement that is not in the current resume.', suggestions: dedupe(hits).slice(0, 5) });
    else gaps.push({ requirementId: r.id, requirement: r.labels.join(' OR '), importance: r.importance, currentStatus: r.status, classification: 'possible_skill_gap', explanation: 'No stored content evidences this requirement. It may be a genuine skill gap — or experience you have not written down yet.' });
  }
  return { results: out, gaps };
}

function dedupe(hits) {
  const seen = new Set();
  return hits.filter((h) => { const k = h.entry.text.toLowerCase().replace(/\W+/g, ' ').trim(); if (seen.has(k)) return false; seen.add(k); return true; });
}

// Insert verified library lines into the extracted resume text under the matching role
// (same employer and title), or in a clearly labelled block. Returns new text for preview.
export function insertIntoText(lines, entries) {
  const out = lines.map((l) => l.text);
  const extra = [];
  for (const e of entries) {
    const p = e.provenance;
    const idx = p.employer ? out.findIndex((t) => t.includes(p.employer) && (!p.title || t.includes(p.title))) : -1;
    if (idx >= 0) { let j = idx + 1; while (j < out.length && /^\s*[•\-–*]/.test(out[j])) j++; out.splice(j, 0, '• ' + e.text); }
    else extra.push(`• ${e.text} (${[p.title, p.employer, p.dates].filter(Boolean).join(', ') || p.source})`);
  }
  if (extra.length) out.push('ADDITIONAL EXPERIENCE', ...extra);
  return out.join('\n');
}
