// Compare two reports (versions of a resume, or PDF vs DOCX of the same resume).
export function compatibleVersions(a, b) {
  const keys = ['ruleset', 'scoring', 'taxonomy'];
  const diff = keys.filter((k) => a.versions[k] !== b.versions[k]);
  return { compatible: diff.length === 0, differences: diff.map((k) => ({ key: k, a: a.versions[k], b: b.versions[k] })) };
}

export function compareReports(a, b) {
  const v = compatibleVersions(a, b);
  const skillsA = new Set(a.resume.skills.map((s) => s.label)), skillsB = new Set(b.resume.skills.map((s) => s.label));
  const delta = (x, y) => (x == null || y == null ? null : Math.round((y - x) * 10) / 10);
  const scores = {
    readiness: { a: a.scores.readiness?.score ?? null, b: b.scores.readiness?.score ?? null },
    compatibility: { a: a.scores.compatibility?.score ?? null, b: b.scores.compatibility?.score ?? null },
    ...Object.fromEntries(['parseability', 'content', 'formatting', 'consistency'].map((k) => [k, { a: a.scores.standalone?.[k] ?? null, b: b.scores.standalone?.[k] ?? null }])),
  };
  for (const s of Object.values(scores)) s.delta = delta(s.a, s.b);
  const rank = { pass: 0, info: 1, warning: 2, fail: 3 };
  const ra = new Map(a.rules.map((r) => [r.ruleId, r]));
  const improved = [], regressed = [];
  for (const r of b.rules) { const p = ra.get(r.ruleId); if (!p || rank[p.status] == null || rank[r.status] == null) continue; if (rank[r.status] < rank[p.status]) improved.push({ ruleId: r.ruleId, name: r.name, from: p.status, to: r.status }); else if (rank[r.status] > rank[p.status]) regressed.push({ ruleId: r.ruleId, name: r.name, from: p.status, to: r.status }); }
  const reqChanges = [];
  if (a.requirements && b.requirements && a.inputHashes.job === b.inputHashes.job) for (const r of b.requirements) { const p = a.requirements.find((x) => x.id === r.id); if (p && p.status !== r.status) reqChanges.push({ id: r.id, label: r.labels?.join(' OR ') || r.text, from: p.status, to: r.status }); }
  // Rule catalog changes between the two scans: rules only one scan ran, and rules whose version
  // differs (their logic changed, so a status change may come from the rule, not the resume).
  const verA = new Map(a.rules.map((r) => [r.ruleId, r.ruleVersion ?? 1])), verB = new Map(b.rules.map((r) => [r.ruleId, r.ruleVersion ?? 1]));
  const ruleChanges = {
    added: [...verB.keys()].filter((id) => !verA.has(id)),
    removed: [...verA.keys()].filter((id) => !verB.has(id)),
    versionChanged: [...verB].filter(([id, v]) => verA.has(id) && verA.get(id) !== v).map(([id, v]) => ({ ruleId: id, from: verA.get(id), to: v })),
  };
  const changedIds = new Set(ruleChanges.versionChanged.map((x) => x.ruleId));
  for (const x of [...improved, ...regressed]) if (changedIds.has(x.ruleId)) x.note = 'rule logic changed between these scans';
  const linesA = new Set(a.document.lines.map((l) => l.text.trim())), linesB = new Set(b.document.lines.map((l) => l.text.trim()));
  return {
    versions: v, sameJob: a.inputHashes.job === b.inputHashes.job, scores,
    keywordsAdded: [...skillsB].filter((x) => !skillsA.has(x)).sort(), keywordsRemoved: [...skillsA].filter((x) => !skillsB.has(x)).sort(),
    linesAdded: [...linesB].filter((x) => !linesA.has(x)), linesRemoved: [...linesA].filter((x) => !linesB.has(x)),
    improved, regressed, requirementChanges: reqChanges, ruleChanges,
    extraction: { a: { format: a.input.format, words: a.document.extraction.wordCount, confidence: a.extractionConfidence.document }, b: { format: b.input.format, words: b.document.extraction.wordCount, confidence: b.extractionConfidence.document } },
    note: v.compatible ? null : 'Rule, scoring or taxonomy versions differ: rescan both resumes with the current version before comparing scores.',
  };
}

// Pick the strongest resume for one job by the disclosed methodology: compatibility,
// then readiness, then fewer failed rules. Ties are reported as ties.
export function strongestForJob(reports) {
  const key = (r) => [r.scores.compatibility?.score ?? -1, r.scores.readiness?.score ?? -1, -r.rules.filter((x) => x.status === 'fail').length];
  const sorted = [...reports].sort((x, y) => { const a = key(x), b = key(y); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i]; return 0; });
  return { ranking: sorted.map((r) => ({ fileName: r.input.fileName, compatibility: r.scores.compatibility?.score ?? null, readiness: r.scores.readiness?.score ?? null })), method: 'Ordered by job compatibility, then application readiness, then fewest failed checks.' };
}
