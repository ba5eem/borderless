// Scores a résumé against a posting with the ATS scanner that came with Éleve (vendor/ats, #288),
// away from the page so that it stays quick to use. Fixed rules, no AI; it only loads its own two
// data files from this site.
import { analyze } from './vendor/ats/analyze.ts';
import type { AtsOptions, AtsReport, AtsRequirement } from './vendor/ats/analyze.ts';

/** What the page asks: the résumé as a file or as text, and the posting. */
export interface AtsAsk { id: number; file?: Uint8Array; text?: string; jobText?: string; jobUrl?: string; day: string }
export type AtsDigest = ReturnType<typeof digest>;
/** What comes back for that id. */
export interface AtsAnswer { id: number; out?: AtsDigest; error?: string }

let data: Promise<AtsOptions['data']> | null = null;
const load = () => (data ??= Promise.all(['onet', 'linguist'].map((n) => fetch(new URL(`./vendor/ats/data/${n}.json`, import.meta.url)).then((r) => { if (!r.ok) throw new Error('The scanner’s data did not load.'); return r.json(); })))
  .then(([onet, linguist]) => ({ onet, linguist })).catch((err) => { data = null; throw err; }));

/** What the app needs from a scan: the score, what the posting asks for that was not found, and what to improve. */
export function digest(report: AtsReport) {
  const asked = (report.requirements ?? []).filter((r) => r.applicable && !r.inferred);
  const name = (r: AtsRequirement) => (r.labels?.length ? r.labels.join(' or ') : r.text);
  const gone = asked.filter((r) => ['not_found', 'related', 'not_met'].includes(r.status) && r.kind !== 'title');
  return {
    score: report.scores.readiness.display ?? null,
    missing: [...new Set(gone.map(name))],
    notes: (report.recommendations ?? []).slice(0, 10).map((x) => `${x.title}: ${x.message} ${x.recommendation ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 300)),
  };
}

if (typeof self !== 'undefined' && typeof document === 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = async ({ data: { id, file, text, jobText, jobUrl, day } }: MessageEvent<AtsAsk>) => {
    try {
      const report = await analyze({ ...(file ? { file, fileName: 'resume.docx' } : { text }), jobText, jobUrl }, { data: await load(), effectiveDate: day });
      self.postMessage({ id, out: digest(report) });
    } catch (err) { self.postMessage({ id, error: (err as Error)?.message || String(err) }); }
  };
}
