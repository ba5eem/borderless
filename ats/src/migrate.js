// Report schema migrations. Stored reports (scan history) are upgraded step by step to the current
// schema when they are read, so old scans stay comparable in shape. A migration only adds or
// renames fields with neutral values; it never recomputes scores, so a migrated report still shows
// the results of the version that produced it (see report.versions).
import { REPORT_SCHEMA_VERSION } from './version.js';

const STEPS = {
  // 1.0.0 → 1.1.0: requirement match confidence, proficiency, original text, management fit;
  // line bounding boxes; experience signals; certification issuer; corrected-text provenance.
  '1.0.0': (r) => {
    r.requirements = r.requirements && r.requirements.map((q) => ({ matchConfidence: null, strength: null, proficiency: null, original: q.text, seniority: null, management: null, education: null, ...q }));
    if (r.document?.lines) r.document.lines = r.document.lines.map((l) => ({ bbox: null, ...l }));
    if (r.resume?.experience) r.resume.experience = r.resume.experience.map((e) => ({ management: null, signals: [], ...e }));
    if (r.resume?.certifications) r.resume.certifications = r.resume.certifications.map((c) => ({ issuer: null, credentialId: null, expires: null, ...c }));
    if (r.input) r.input = { correctedFrom: null, ...r.input };
    return '1.1.0';
  },
};

export function migrateReport(report) {
  if (!report || typeof report !== 'object') throw new Error('Not a report');
  const r = structuredClone(report);
  const from = r.schemaVersion || '1.0.0';
  let v = from;
  const applied = [];
  while (v !== REPORT_SCHEMA_VERSION) {
    const step = STEPS[v];
    if (!step) throw new Error(`No migration from report schema ${v} to ${REPORT_SCHEMA_VERSION}. Rescan the resume.`);
    const next = step(r);
    applied.push(`${v}→${next}`);
    v = next;
  }
  r.schemaVersion = v;
  if (applied.length) r.migrated = { from, steps: applied };
  return r;
}
