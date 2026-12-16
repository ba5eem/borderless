// Report exports: JSON (full), Markdown, plain text. Optional redaction removes
// contact details and resume line text before sharing.
export function redact(report) {
  const r = structuredClone(report);
  const secrets = [
    ...(r.resume.contact.emails || []),
    ...(r.resume.contact.phones || []),
    r.resume.contact.name,
    ...(r.resume.contact.locations || []),
    ...(r.resume.contact.urls || []),
    r.resume.contact.linkedin,
    r.resume.contact.github,
    r.resume.contact.portfolio,
    r.input.fileName,
  ].filter((x) => typeof x === 'string' && x.length >= 2);
  const secretRes = [...new Set(secrets)].sort((a, b) => b.length - a.length).map((x) => new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'));
  const scrub = (s) => { if (typeof s !== 'string') return s; let t = s; for (const re of secretRes) t = t.replace(re, '[redacted]'); return t; };
  r.resume.contact = { name: '[redacted]', emails: [], phones: [], locations: [], urls: [], linkedin: null, github: null, portfolio: null };
  r.document.lines = r.document.lines.map((l) => ({ ...l, text: '[redacted]' }));
  r.document.links = [];
  r.input.fileName = r.input.fileName ? '[redacted]' : null;
  const walk = (o) => { if (Array.isArray(o)) return o.map(walk); if (o && typeof o === 'object') { for (const k of Object.keys(o)) o[k] = walk(o[k]); return o; } return scrub(o); };
  const hideSpans = (arr) => (arr || []).map((x) => (x && typeof x === 'object' ? { ...x, text: x.text != null ? '[redacted]' : x.text, surface: x.surface != null ? '[redacted]' : x.surface, suggestion: undefined } : x));
  r.rules = walk(r.rules).map((x) => ({ ...x, items: hideSpans(x.items) }));
  r.recommendations = walk(r.recommendations).map((x) => ({ ...x, items: hideSpans(x.items) }));
  r.requirements = r.requirements && walk(r.requirements).map((x) => ({ ...x, evidence: hideSpans(x.evidence) }));
  if (r.resume.summary) r.resume.summary = { ...r.resume.summary, text: '[redacted]' };
  if (r.resume.headline) r.resume.headline = '[redacted]';
  if (Array.isArray(r.resume.sections)) r.resume.sections = r.resume.sections.map((s) => ({ ...s, heading: scrub(s.heading) }));
  if (Array.isArray(r.resume.experience)) r.resume.experience = r.resume.experience.map((e) => ({ ...e, employer: e.employer ? '[redacted]' : null, location: e.location ? '[redacted]' : null }));
  if (Array.isArray(r.resume.education)) r.resume.education = r.resume.education.map((e) => ({ ...e, institution: e.institution ? '[redacted]' : null }));
  if (Array.isArray(r.resume.projects)) r.resume.projects = r.resume.projects.map((p) => ({ ...p, title: p.title ? '[redacted]' : null }));
  if (Array.isArray(r.resume.certifications)) r.resume.certifications = r.resume.certifications.map((c) => ({ ...c, text: '[redacted]' }));
  r.searches = null;
  r.redacted = true;
  return r;
}

const fmt = (x) => (x == null ? '—' : String(x));
export function toMarkdown(report) {
  const L = [];
  L.push(`# ATS scan report`, '', `Scanner ${report.versions.scanner} · rules ${report.versions.ruleset} · scoring ${report.versions.scoring} · effective date ${report.effectiveDate}`, '');
  if (report.status === 'blocked') { L.push(`**Extraction blocked:** ${report.blockedReason.message}`, ''); return L.join('\n'); }
  L.push('## Scores', '', '| Score | Value |', '|---|---|');
  L.push(`| Application readiness | ${fmt(report.scores.readiness?.score)} |`, `| Job compatibility | ${fmt(report.scores.compatibility?.score)}${report.scores.compatibility?.range ? ` (range ${report.scores.compatibility.range.join('–')})` : ''} |`);
  for (const k of ['parseability', 'content', 'formatting', 'consistency']) L.push(`| ${k[0].toUpperCase() + k.slice(1)} | ${fmt(report.scores.standalone?.[k])} |`);
  L.push('', '_Scores are product-defined estimates, not predictions of hiring outcomes._', '');
  if (report.eligibility?.length) { L.push('## Eligibility (not scored)', ''); for (const e of report.eligibility) L.push(`- **${e.label}:** ${e.statusLabel} — ${e.explanation}`); L.push(''); }
  if (report.requirements) { L.push('## Requirements', '', '| Requirement | Importance | Status | Credit |', '|---|---|---|---|'); for (const r of report.requirements) L.push(`| ${(r.labels?.join(' OR ') || r.text).replace(/\|/g, '/')} | ${r.importance} | ${r.statusLabel} | ${fmt(r.credit)} |`); L.push(''); }
  L.push('## Top recommendations', ''); for (const r of report.recommendations.slice(0, 15)) L.push(`${r.rank}. **${r.title}** — ${r.message || ''} ${r.recommendation ? '→ ' + r.recommendation : ''}`); L.push('');
  L.push('## All checks', '', '| ID | Check | Status | Details |', '|---|---|---|---|');
  for (const r of report.rules) L.push(`| ${r.ruleId} | ${r.name} | ${r.status} | ${(r.message || '').replace(/\|/g, '/').replace(/\n/g, ' ')} |`);
  L.push('', '## Limitations', '', ...report.limitations.map((x) => `- ${x}`));
  return L.join('\n');
}
// The parsed resume itself (not the report): what a parser read, grouped by detected section.
// Hidden lines are kept but labelled, so the export shows exactly what was extracted.
export function toParsedText(report) {
  const L = [];
  const lines = report.document.lines;
  const starts = new Map((report.resume.sections || []).filter((s) => s.headingLineIndex != null).map((s) => [s.headingLineIndex, s.type]));
  let page = null;
  lines.forEach((l, i) => {
    if (l.page != null && l.page !== page) { if (page != null) L.push(''); L.push(`--- page ${l.page} ---`); page = l.page; }
    if (starts.has(i)) L.push('', `[section: ${starts.get(i)}]`);
    const tags = [l.hidden ? `hidden: ${l.hiddenReason || 'not visible'}` : null, l.region && l.region !== 'body' ? l.region : null].filter(Boolean);
    L.push(tags.length ? `${l.text}    [${tags.join('; ')}]` : l.text);
  });
  return L.join('\n') + '\n';
}

export function toText(report) { return toMarkdown(report).replace(/\*\*|_|`/g, '').replace(/^#+\s*/gm, '').replace(/^\|---.*$/gm, ''); }
