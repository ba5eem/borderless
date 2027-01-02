// The free DISC scanner (/disc): the app's own reading on a page of its own. Your file and text stay in this tab.

import { h } from './dom.ts';
import { analyze, checkQuotes, inputOf } from './disc.ts';
import { bars, discReport, title } from './disc-view.ts';
import { aiSection, scanForm } from './scan-form.ts';
import { ext, textOf, tidy } from './file-text.ts';
import type { DiscResult, ProfileInput } from './disc.ts';

let now: { text: string; posting: string; x: ProfileInput; r: DiscResult } | null = null;
const scanned = () => { if (!now) throw new Error('Scan a text first.'); return now; };
const fresh = aiSection(async () => {
  const [{ aiPanel }, { behaviorCost, readBehavior }, { withoutContact }] = await Promise.all([import('./scan-ai.ts'), import('./claude.ts'), import('./advice.ts')]);
  // The quotes are checked against what was sent, so the reading is made from that too.
  const sent = () => inputOf(scanned().x.source, withoutContact(scanned().text)), lines = (x: ProfileInput) => x.statements.map(({ section, text }, i) => ({ n: i + 1, section, text })).slice(0, 400);
  return aiPanel({
    what: 'this text, and the job description if I gave one,',
    ask: () => { const { text, posting, r } = scanned(); return { kind: 'disc', text, posting, findings: { shares: r.shares, confidence: r.confidence, traits: Object.fromEntries(Object.entries(r.traits).map(([k, t]) => [k, { score: t.score, lines: t.lines }])) } }; },
    moreCost: () => behaviorCost(lines(sent())),
    async more(client, signal) {
      const x = sent(), out = await readBehavior(client, lines(x), { signal }), r = analyze(x, checkQuotes(x, out.evidence));
      return { usd: out.usd, show: h('div', { class: 'dx' }, h('h4', null, 'The four, counted from the lines it found'), title(r), r.shares ? bars(r) : h('p', null, 'It found too few lines that say how you work.')) };
    },
  });
});

/** LinkedIn's own export, as well as a document. */
async function read(file: File): Promise<{ text: string; linkedin: boolean }> {
  const e = ext(file.name);
  if (e === 'zip' || e === 'csv') return { text: await (await import('./linkedin.ts')).readLinkedIn(file), linkedin: true };
  const buf = await file.arrayBuffer();
  if (e === 'pdf') { const r = await (await import('./pdf-text.ts')).pdfText(file.name, buf); if (!r.text) throw new Error(`${r.why ?? 'No words could be read from this PDF.'} Paste the text instead.`); return { text: tidy(r.text), linkedin: false }; }
  const text = await textOf(file.name, buf).catch(() => '');
  if (!text) throw new Error(`No words could be read from ${file.name}. Paste the text instead.`);
  return { text, linkedin: false };
}

scanForm({
  takes: ['pdf', 'docx', 'txt', 'md', 'zip', 'csv'], wrong: 'Choose a PDF, Word (.docx) or text file, or the .zip LinkedIn sends you. For an older .doc, save it as .docx or PDF first, or paste the text.',
  async scan({ file, text: typed, posting }) {
    const { text, linkedin } = file ? await read(file) : { text: tidy(typed), linkedin: false };
    const x = inputOf(linkedin ? 'linkedin' : 'resume', text), r = analyze(x);
    now = { text, posting, x, r };
    fresh();
    return discReport(r, posting);
  },
});
