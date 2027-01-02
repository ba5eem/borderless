// The free ATS scanner (/ats-scanner): the app's own scanner on a page of its own. Your file and text stay in this tab.

import { atsReport, demandPart, fullScan, loadDemand } from './ats-view.ts';
import { aiSection, scanForm } from './scan-form.ts';
import type { AtsView } from './ats-report.ts';

let now: { view: AtsView; posting: string } | null = null;
const fresh = aiSection(async () => (await import('./scan-ai.ts')).aiPanel({ what: 'the text of my résumé, and the job description if I gave one,', ask: () => {
  if (!now) throw new Error('Scan a résumé first.');
  const { view: v, posting } = now;
  return { kind: 'ats', text: v.read.text, posting, findings: { score: v.score, parts: v.parts.map(({ label, score }) => ({ label, score })), fixes: v.fixes.map((f) => f.what).slice(0, 12), missing: v.skills?.missing.map((g) => g.name) ?? [], only_listed: v.skills?.listed ?? [] } };
} }));

scanForm({
  takes: ['pdf', 'docx', 'rtf', 'txt', 'md'], wrong: 'Choose a PDF, Word (.docx), RTF or text file. For an older .doc or a Pages file, save it as .docx or PDF first, or paste the text.',
  // A first scan loads the word lists: this has them here before the button is pressed.
  warm: () => { fullScan({ text: 'Resume' }).catch(() => {}); loadDemand().catch(() => {}); },
  async scan({ file, text, posting }) {
    const view = await fullScan({ ...(file ? { file: new Uint8Array(await file.arrayBuffer()), fileName: file.name } : { text }), jobText: posting });
    now = { view, posting };
    fresh();
    (document.getElementById('ai') as HTMLElement).hidden = !!view.blocked;
    return atsReport(view, view.blocked ? null : demandPart({ titles: [view.title, ...view.titles], text: view.read.text }));
  },
});
