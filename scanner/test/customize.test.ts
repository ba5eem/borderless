// Customize résumé (#288): what may be in a draft, the rounds, the Word file and the scanner.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { onlyYours, notInResume, gather, fit, fileName, roughCost, scanner } from '../../web/customize.ts';
import { linksIn, resumeDocx, resumeText, textDocx } from '../../web/resume-file.ts';
import { fitPages, resumePdf, notInPdf, pdfOf, readFont } from '../../web/resume-pdf.ts';
import { pdfText } from '../../web/pdf-text.ts';
import { GlobalWorkerOptions } from '../../web/vendor/pdfjs/pdf.js';
import { textOf } from '../../web/documents.ts';
import { digest } from '../../web/ats-worker.ts';
import { analyze } from '../../web/vendor/ats/analyze.ts';
import { estimate, SONNET } from '../../web/llm/price.ts';
import { setActive } from '../../web/llm/providers.ts';
import type { AtsAsk, AtsDigest } from '../../web/ats-worker.ts';
import type { CustomResume, EarlierDraft } from '../../web/claude.ts';
import type { ResumeParts } from '../../web/types.ts';
import { part } from './make.ts';

const ORIGINAL = `Jordan Sample
jordan@samplemail.org, Lisbon
Umbrella Health. Backend Engineer. Mar 2021 - Present
Built a Node.js billing API, 2,000,000 invoices a month.
Skills: JavaScript, Node.js, PostgreSQL
BSc Computer Science, University of Lisbon, 2017`;
const draft = (over: Partial<ResumeParts> = {}): ResumeParts => ({
  name: 'Jordan Sample', headline: 'Backend Engineer', contact: ['jordan@samplemail.org', 'Lisbon'], summary: 'Backend engineer.',
  experience: [{ role: 'Backend Engineer', company: 'Umbrella Health', location: '', dates: 'Mar 2021 - Present', bullets: ['Built a Node.js billing API for 2,000,000 invoices a month.'] }],
  skills: [{ group: 'Languages', items: ['JavaScript', 'Node.js', 'PostgreSQL'] }], education: ['BSc Computer Science, University of Lisbon, 2017'], other: [], ...over,
});
const POSTING = 'Requirements\n- 3+ years of Node.js\n- PostgreSQL\n- Kubernetes';

test('skills that are not in your résumé are taken out, and other new claims are named', () => {
  const { resume, dropped } = onlyYours(draft({ skills: [{ group: 'Tools', items: ['Node.js', 'Kubernetes', ' '] }, { group: 'Cloud', items: ['Terraform'] }] }), ORIGINAL);
  assert.deepEqual(resume.skills, [{ group: 'Tools', items: ['Node.js'] }]);
  assert.deepEqual(dropped, ['Kubernetes', 'Terraform']);
  assert.deepEqual(notInResume(onlyYours(draft(), ORIGINAL).resume, ORIGINAL, POSTING), []);
  const bad = onlyYours(draft({ summary: 'Runs Kubernetes and saved 35% of cost.', experience: [{ role: 'Staff Engineer', company: 'Initech', location: '', dates: '', bullets: [] }], education: ['MSc, Stanford University'] }), ORIGINAL).resume;
  const said = notInResume(bad, ORIGINAL, POSTING).join('; ');
  for (const re of [/number 35/, /employer “Initech”/, /job title “Staff Engineer”/, /Stanford/, /Kubernetes/]) assert.match(said, re);
});

const SUPPORT = `Maria Cruz
Support specialist who maintained a help center
Acme, 2019 - 2024
- Trusted to answer customers; was applied to scalable Google Sheets macros
- Wrote JavaScript snippets, to go live each week
- Kept it's as a team, and the rest`;
const kept = (original: string, ...items: string[]) => onlyYours(draft({ skills: [{ group: 'x', items }] }), original).resume.skills.flatMap((g) => g.items);

test('a skill is yours only as a whole word, in any of the ways it is written (#468)', () => {
  assert.deepEqual(kept(SUPPORT, 'Java', 'Go', 'Rust', 'Scala', 'R', 'C', 'SAP', 'AI', 'SAS', 'REST', 'IT'), []);
  assert.deepEqual(kept(SUPPORT, 'JavaScript', 'JS', 'Google Sheets', 'Customers'), ['JavaScript', 'JS', 'Google Sheets', 'Customers']);
  const all = ['React', 'ReactJS', 'React.js', 'Node', 'NodeJS', 'Node.js', 'C++', 'C#', '.NET', 'CI/CD', 'CICD', 'API', 'Kubernetes', 'Postgres', 'SQL', 'HTML/CSS', 'Python', 'CI/CD (GitHub Actions)', 'Machine Learning', 'Frontend', 'Google Tag Manager', 'Go', 'R'];
  const own = `Built APIs with React.js, NodeJS, C++ and C# on .NET. CI/CD in GitHub Actions. K8s, PostgreSQL.
HTML5 and CSS3, Python3, ML. Front-end work with Google Tag
Manager. Services in Go, statistics in R.`;
  assert.deepEqual(kept(own, ...all), all);
  assert.deepEqual(kept(own, 'C', 'Java', 'Next.js', 'Nest', 'Rust', 'Kotlin'), []);
  assert.deepEqual(kept('skills: react, go, docker, node', 'React', 'Go', 'Docker', 'Node.js'), ['React', 'Go', 'Docker', 'Node.js'], 'a list written small');
  // Initials, grades, other words with a capital, and an address.
  assert.deepEqual(kept('Maria C. Reyes, maria@work.net\nHepatitis C study. R&D and Go-to-market. React quickly to incidents. Canvas.', 'C', 'R', 'Go', 'React', 'Canva', '.NET'), []);
});

test('a skill or credential your résumés do not have is named wherever the draft says it, and ordinary rewording is not (#468)', () => {
  const said = (over: Partial<ResumeParts>, posting = '') => notInResume({ ...draft({ name: 'Maria Cruz', headline: 'Support specialist', summary: '', experience: [], skills: [], education: [] }), ...over }, SUPPORT, posting);
  assert.deepEqual(said({ headline: 'Certified SAP Solutions Architect' }), ['“Certified SAP Solutions Architect” in the headline']);
  assert.deepEqual(said({ summary: 'Certified SAP architect who knows Scala and GraphQL.' }), ['the skill GraphQL', '“Certified SAP” in the summary', '“Scala” in the summary']);
  assert.deepEqual(said({ experience: [{ role: '', company: 'Acme', location: '', dates: '2019 - 2024', bullets: ['Automated replies in Zapier.'] }] }), ['“Zapier” in “Automated replies in Zapier.”']);
  // Not taken out of a list you typed yourself, so named there.
  assert.deepEqual(said({ skills: [{ group: 'Tools', items: ['SAP', 'JavaScript'] }] }), ['the skill SAP']);
  assert.deepEqual(said({ headline: 'Experienced support specialist', summary: 'Specialist with five years of support. Improved how customers get answers in Google Sheets and with JS, in May and since.' }), []);
  assert.match(said({ experience: [{ role: 'Specialist', company: 'Help', location: '', dates: '', bullets: [] }, { role: '', company: 'Team', location: '', dates: '', bullets: [] }, { role: '', company: 'Scala', location: '', dates: '', bullets: [] }] }).join('; '), /employer “Scala”/);
});

const OTHER = `Jordan Sample
Umbrella Health. Senior Engineer. Mar 2020 - Present
Ran Kafka pipelines for 40 teams.
Acme Tools. Web Developer. Jun 2017 - Feb 2021`;

test('all your résumés count: each different text once, the main one first, as many as fit', () => {
  const docs = [{ name: 'main', text: ORIGINAL }, { name: 'copy', text: ` ${ORIGINAL.toUpperCase()} ` }, { name: 'other', text: OTHER }, { name: 'empty', text: ' ' }];
  assert.deepEqual(gather(docs).resumes.map((x) => x.name), ['main', 'other']);
  const tight = gather(docs, ORIGINAL.length + 10);
  assert.deepEqual([tight.resumes.map((x) => x.name), tight.left], [['main'], ['other']]);
  assert.equal(gather(docs, 5).resumes.length, 1, 'the main one always goes');
});

test('facts of different résumés may be used together, but not mixed into a job no résumé describes', () => {
  const texts = [ORIGINAL, OTHER], all = texts.join('\n\n');
  const job = (over?: Partial<ResumeParts['experience'][number]>) => ({ role: 'Backend Engineer', company: 'Umbrella Health', location: '', dates: 'Mar 2021 - Present', bullets: ['Ran Kafka pipelines for 40 teams.'], ...over });
  const said = (...experience: ResumeParts['experience']) => notInResume(onlyYours(draft({ experience }), all).resume, all, POSTING, texts);
  assert.deepEqual(said(job(), job({ role: 'Web Developer', company: 'Acme Tools', dates: 'Jun 2017 - Feb 2021', bullets: [] })), []);
  assert.deepEqual(said(job({ role: 'Web Developer', company: 'Umbrella Health' })), [], 'the second résumé has both; telling whose title it is takes reading');
  assert.match(said(job({ role: 'Backend Engineer', company: 'Acme Tools', dates: 'Jun 2017 - Feb 2021' })).join(), /“Backend Engineer” as your job title at “Acme Tools”/);
  assert.match(said(job({ dates: '2020 - 2017, 2,000,000' })).join(), /the dates/);
});

test('it stops at 90, tries three times at most, and a truthful draft beats a higher score', async () => {
  const run = (scores: number[], drafts: ResumeParts[] = []) => {
    const asked: (EarlierDraft | null)[] = []; let n = -1, scans = 0;
    return fit({ texts: [ORIGINAL], posting: POSTING, score: async () => ({ score: scans++ ? scores[n] : 40, missing: ['Kubernetes'], notes: ['n'] }) as AtsDigest,
      write: async (earlier) => { n++; asked.push(earlier); return { resume: drafts[n] ?? draft(), missing: ['Kubernetes'], usd: 0.1 } as CustomResume; } }).then((r) => ({ ...r, asked }));
  };
  const one = await run([93]);
  assert.deepEqual([one.rounds, one.score, one.before], [1, 93, 40]);
  assert.deepEqual(one.missing, ['Kubernetes']);
  const three = await run([70, 82, 78]);
  assert.deepEqual([three.rounds, three.score], [3, 82]);
  assert.equal(three.asked[0], null);
  assert.equal(three.asked[1]!.score, 70);
  assert.ok(Math.abs(three.usd - 0.3) < 1e-9);
  const lied = await run([97, 80, 80], [draft({ summary: 'Saved 35%.' })]);
  assert.equal(lied.score, 80);
  assert.deepEqual(lied.extra, []);
  assert.match(lied.asked[1]!.not_in_resume.join(), /35/);
});

test('without the scanner one draft is enough; a failed first round fails with its cost, a later one does not', async () => {
  const base = { texts: [ORIGINAL], posting: POSTING };
  const warn = console.warn; console.warn = () => {};
  try {
    const r = await fit({ ...base, score: async () => { throw new Error('no worker'); }, write: async () => part({ resume: draft(), missing: [], usd: 0.1 }) });
    assert.deepEqual([r.rounds, r.score, r.before], [1, null, null]);
  } finally { console.warn = warn; }
  const score = async () => ({ score: 60, missing: [], notes: [] }) as AtsDigest;
  await assert.rejects(fit({ ...base, score, write: async () => { throw Object.assign(new Error('x'), { usd: 0.2 }); } }), (e: any) => e.usd === 0.2);
  let n = 0;
  const later = await fit({ ...base, score, write: async () => { if (n++) throw Object.assign(new Error('x'), { usd: 0.2 }); return part({ resume: draft(), missing: [], usd: 0.1 }); } });
  assert.equal(later.score, 60);
  assert.ok(Math.abs(later.usd - 0.3) < 1e-9);
});

test('the PDF has the words of the Word file, on as many pages as it takes', () => {
  const words = 'Cut the cost of the (nightly) invoice run by half, with a queue and fewer calls. ';
  const r = onlyYours(draft({ name: 'Ana Núñez', summary: '“Quotes” – 5\u2011year → done', experience: Array.from({ length: 12 }, (_, i) => ({ role: `Engineer ${i}`, company: 'Umbrella Health', location: 'Lisbon', dates: '2020', bullets: [words.repeat(3), 'x'.repeat(300)] })) }), ORIGINAL).resume;
  const pdf = Buffer.from(resumePdf(r)).toString('latin1');
  assert.ok(Number(/\/Count (\d+)/.exec(pdf)![1]) > 1);
  // The table at the end points at each object, and each stream is as long as it says.
  const at = Number(/startxref\n(\d+)/.exec(pdf)![1]);
  assert.equal(pdf.slice(at, at + 4), 'xref');
  [...pdf.slice(at).matchAll(/^(\d{10}) 00000 n /gm)].forEach((m, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
  for (const m of pdf.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) assert.equal(m[2].length, Number(m[1]));
  // By hand: Node 20's own windows-1252 decoder leaves bytes 128 to 159 as they are.
  const cp: Record<string, string> = { '\x93': '“', '\x94': '”', '\x95': '•', '\x96': '–' };
  const said = [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(\d{3}|.)/g, (_, c) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : c)).replace(/[\x80-\x9f]/g, (c) => cp[c] ?? c)).join('');
  const flat = (s: string) => s.replace(/[\s•]/g, '');
  assert.equal(flat(said), flat(resumeText(r).replace(/^- /gm, '')).replace('\u2011', '-').replace('→', '->'));
  // Nothing below or above the margins.
  for (const m of pdf.matchAll(/Tm|1 0 0 1 (\S+) (\S+)/g)) if (m[1]) assert.ok(+m[2] >= 45 && +m[2] <= 747, m[0]);
});

GlobalWorkerOptions.workerSrc = new URL('../../web/vendor/pdfjs/pdf.worker.js', import.meta.url).href;
const font = (name: string) => readFont(new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'web', 'fonts', `pdf-sans-${name}.ttf`))).buffer);
const fonts = Promise.all([font('regular'), font('bold')]).then(([regular, bold]) => ({ regular, bold }));
/** The words a PDF reader finds in it. */
const readBack = async (pdf: Uint8Array) => (await pdfText('x.pdf', new Uint8Array(pdf).buffer)).text;

test('any apostrophe goes into the PDF, without another font (#331)', async () => {
  const r = onlyYours(draft({ name: 'Jordan Sample', education: ['BA, University of Hawaiʻi, 2017', 'Dev League, Honoluluʼs bootcamp'], summary: 'It‛s O＇Brien′s ﬁrst 🚀 year ✓ → done.' }), ORIGINAL).resume;
  assert.deepEqual(notInPdf(r), []);
  const text = await readBack(await pdfOf({ resume: r }, () => assert.fail('no font is loaded for these')));
  assert.match(text, /University of Hawai‘i, 2017/);
  assert.match(text, /Honolulu’s bootcamp/);
  assert.match(text, /It’s O'Brien's first year -> done\./);
});

test('a PDF never changes a name: letters Helvetica lacks come with a font in the file (#331)', async () => {
  const r = onlyYours(draft({ name: 'Łukasz Żak', headline: 'Инженер в Umbrella', education: ['Πανεπιστήμιο Αθηνών, 2017'] }), ORIGINAL).resume;
  assert.deepEqual(notInPdf(r).slice(0, 2), ['Ł', 'Ż']);
  const pdf = await pdfOf({ resume: r }, () => fonts), text = await readBack(pdf);
  for (const s of ['Łukasz Żak', 'Инженер в Umbrella', 'Πανεπιστήμιο Αθηνών, 2017', 'Backend Engineer, Umbrella Health']) assert.ok(text.includes(s), `${s} in ${text}`);
  // Each object is where the table says, with the fonts' own bytes counted.
  const raw = Buffer.from(pdf).toString('latin1');
  [...raw.slice(Number(/startxref\n(\d+)/.exec(raw)![1])).matchAll(/^(\d{10}) 00000 n /gm)].forEach((m, i) => assert.ok(raw.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
  assert.ok(pdf.length < 250_000, String(pdf.length));
  await assert.rejects(pdfOf({ resume: { ...r, name: '山田' } }, () => fonts), /山 田.*Word file has all/);
});

test('the Word file reads back as the same words, with odd characters kept whole', async () => {
  const r = onlyYours(draft({ name: 'Ana <Núñez> & Co', summary: 'Tabs\tand\u0007 “quotes”.' }), ORIGINAL).resume;
  const text = await textOf('r.docx', resumeDocx(r).buffer as ArrayBuffer);
  assert.match(text, /Ana <Núñez> & Co/);
  assert.match(text, /Tabs and “quotes”\./);
  assert.match(text, /Backend Engineer, Umbrella Health \| Mar 2021 - Present/);
  assert.match(resumeText(r), /^- Built a Node\.js billing API/m);
  assert.equal(fileName({ name: 'Ana / N' }, { title: 'Dev: "A"', companyName: 'Co' }), 'Ana N - Dev A - Co.docx');
});

test('the vendored scanner scores the file and names what is missing', async () => {
  const dir = path.join(import.meta.dirname, '..', '..', 'web', 'vendor', 'ats', 'data');
  const [onet, linguist] = ['onet', 'linguist'].map((n) => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8')));
  const scan = async (r: ResumeParts) => digest(await analyze({ file: resumeDocx(r), fileName: 'resume.docx', jobText: `Backend Engineer\n\n${POSTING}` }, { data: { onet, linguist }, effectiveDate: '2026-12-31' }));
  // The same words score the same as a résumé made here and as one of yours: both are scanned as a Word file (#366).
  const mine = onlyYours(draft({ headline: '' }), ORIGINAL).resume, asFile = async (file: Uint8Array) => digest(await analyze({ file, fileName: 'resume.docx', jobText: `Backend Engineer\n\n${POSTING}` }, { data: { onet, linguist }, effectiveDate: '2026-12-31' })).score;
  assert.equal(await asFile(textDocx(resumeText(mine))), await asFile(resumeDocx(mine)));
  const good = await scan(onlyYours(draft(), ORIGINAL).resume);
  assert.ok(good.score! > 50 && good.score! <= 100, String(good.score));
  assert.ok(good.missing.some((m) => /Kubernetes/.test(m)), good.missing.join());
  assert.ok(!good.missing.some((m) => /Node\.js|PostgreSQL/.test(m)), good.missing.join());
  assert.ok((await scan({ ...draft(), experience: [], skills: [] })).score! < good.score!);
});

test('before and after are scanned the same way, as a Word file (#366)', async () => {
  const seen: unknown[] = [];
  await fit({ texts: [ORIGINAL], posting: POSTING, score: async (x) => { seen.push(x); return { score: 95, missing: [], notes: [] } as AtsDigest; }, write: async () => ({ resume: draft(), missing: [], conflicts: [], usd: 0 }) });
  assert.equal(seen.length, 2);
  for (const x of seen as { file: Uint8Array }[]) { assert.deepEqual(Object.keys(x), ['file']); assert.equal(String.fromCharCode(...x.file.subarray(0, 2)), 'PK'); }
  assert.equal(await textOf('r.docx', (seen[0] as { file: Uint8Array<ArrayBuffer> }).file as unknown as ArrayBuffer), ORIGINAL);
});

test('the cost said before anything is sent: three rounds cost more than one, a local model nothing, an unknown one is said to be unknown (#377)', () => {
  const sent = { resumes: [{ name: 'a', text: ORIGINAL }], posting: POSTING }, ai = { estimate, SONNET } as const;
  const c = roughCost(ai, sent)!;
  assert.ok(c.one > 0.03 && c.one < 0.15 && c.all > 2 * c.one && c.all < 0.5, JSON.stringify(c));
  try {
    setActive({ provider: 'ollama', strong: 'llama' });
    assert.deepEqual(roughCost(ai, sent), { one: 0, all: 0 });
    setActive({ provider: 'openrouter', strong: 'some/model' });
    assert.equal(roughCost(ai, sent), null);
  } finally { setActive(null); }
});

test('addresses are links in the PDF and the Word file, over the same words (#505)', async () => {
  const at = (t: string) => linksIn(t).map((l) => l.href);
  assert.deepEqual(at('jo@example.org | github.com/jo | www.jo.dev | +63 912 345 6789 | Cebu'), ['mailto:jo@example.org', 'https://github.com/jo', 'https://www.jo.dev/']);
  assert.deepEqual(at('Live (https://a.example/x_(y)), and borderless.cyclebyte.dev. See GitHub.com/jo/app; done'), ['https://a.example/x_(y)', 'https://borderless.cyclebyte.dev/', 'https://github.com/jo/app']);
  for (const t of ['Node.js, React.js and ASP.NET/C#', 'Socket.io, Vue.js/Nuxt, main.py', 'Worked at Booking.com on v2.0', 'e.g. 3.5/5 or U.S. clients', '@jo on X', 'javascript:alert(1)']) assert.deepEqual(at(t), [], t);
  const r = onlyYours(draft({ contact: ['jordan@samplemail.org', 'github.com/jordan'], other: [{ title: 'Projects', items: ['Conspectus, maps & alerts: conspectus.example.dev/a?b=1&c=(2).'] }] }), ORIGINAL).resume;
  const raw = Buffer.from(resumePdf(r)).toString('latin1');
  assert.deepEqual([...raw.matchAll(/\/URI \(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1].replace(/\\(.)/g, '$1')), ['mailto:jordan@samplemail.org', 'https://github.com/jordan', 'https://conspectus.example.dev/a?b=1&c=(2)']);
  for (const m of raw.matchAll(/\/Rect \[(\S+) (\S+) (\S+) (\S+)\]/g)) assert.ok(+m[1] >= 50 && +m[1] < +m[3] && +m[3] <= 562 && +m[2] < +m[4], m[0]);
  const doc = resumeDocx(r), xml = Buffer.from(doc).toString('utf8');
  assert.match(xml, /<w:hyperlink r:id="rLink3"[^>]*><w:r>.*?conspectus\.example\.dev\/a\?b=1&amp;c=\(2\)<\/w:t>/);
  assert.match(xml, /Id="rLink3"[^>]*Target="https:\/\/conspectus\.example\.dev\/a\?b=1&amp;c=\(2\)" TargetMode="External"/);
  const plain = (t: string) => t.replace(/\s+/g, ' ');
  assert.equal(plain(await textOf('r.docx', doc.buffer as ArrayBuffer)), plain(resumeText(r)), 'the text is what it was');
  assert.match(await readBack(resumePdf(r)), /maps & alerts: conspectus\.example\.dev/);
});

test('a résumé is set closer together to fit, and one that is too long says how long (#505)', async () => {
  const of = (jobs: number) => onlyYours(draft({ experience: Array.from({ length: jobs }, () => ({ role: 'Backend Engineer', company: 'Umbrella Health', location: 'Lisbon', dates: '2020', bullets: Array(4).fill('Built a Node.js billing API for 2,000,000 invoices a month.') })) }), ORIGINAL).resume;
  const count = (r: ResumeParts, tight: 0 | 1 | 2) => Number(/\/Count (\d+)/.exec(Buffer.from(resumePdf(r, null, tight)).toString('latin1'))![1]);
  assert.deepEqual(await fitPages(of(2), 1), { tight: 0, took: 1 }, 'nothing changes when it fits');
  const snug = of(6), s = await fitPages(snug, 1);
  assert.equal(count(snug, 0), 2); assert.ok(s.tight > 0); assert.equal(s.took, 1); assert.equal(count(snug, s.tight), 1);
  const long = await fitPages(of(30), 1);
  assert.ok(long.took > 1 && long.tight === 2);
  // No letter under nine points, in either file.
  assert.ok([...Buffer.from(resumePdf(snug, null, 2)).toString('latin1').matchAll(/\/F\d (\S+) Tf/g)].every((m) => +m[1] >= 9));
  assert.ok([...Buffer.from(resumeDocx(snug, 2)).toString('utf8').matchAll(/<w:sz w:val="(\d+)"/g)].every((m) => +m[1] >= 18));
});

test('rounds with a length: the next one hears how long the draft is, and one that fits wins over a better score (#505)', async () => {
  const jobs = (n: number) => draft({ experience: Array.from({ length: n }, () => ({ ...draft().experience[0], bullets: Array(8).fill(draft().experience[0].bullets[0]) })) });
  const drafts = [jobs(30), jobs(2), jobs(30)], told: (EarlierDraft | null)[] = [], scores = [40, 95, 60, 95];
  const r = await fit({ texts: [ORIGINAL], posting: POSTING, pages: 1, count: fitPages, score: async () => ({ score: scores.shift()!, missing: [], notes: [] }) as AtsDigest,
    write: async (earlier) => { told.push(earlier); return { resume: drafts.shift()!, missing: [], conflicts: [], usd: 0 }; } });
  assert.ok(told[1]!.pages! > 1); assert.equal(told[2]!.pages, undefined, 'the second fits');
  assert.deepEqual([r.score, r.size!.took], [60, 1]);
  assert.equal((await fit({ texts: [ORIGINAL], posting: POSTING, score: async () => ({ score: 95, missing: [], notes: [] }) as AtsDigest, write: async () => ({ resume: draft(), missing: [], conflicts: [], usd: 0 }) })).size, null);
});

test('the scanner: one scan that hangs is the only one that fails, and it stops when it is not used (#555)', async (t) => {
  const was = globalThis.Worker, asked: string[] = [];
  let started = 0, stopped = 0;
  globalThis.Worker = class {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    constructor() { started++; }
    postMessage(x: AtsAsk) { asked.push(x.text!); if (x.text !== 'hangs') queueMicrotask(() => this.onmessage?.({ data: { id: x.id, out: { score: 70, missing: [], notes: [] } } })); }
    terminate() { stopped++; }
  } as unknown as typeof Worker;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const scan = scanner(), ask = (text: string) => scan({ text, day: '2026-01-01' });
    const first = ask('hangs'), second = ask('fine');
    t.mock.timers.tick(60_000);
    await assert.rejects(first, /too long/);
    assert.equal((await second).score, 70);
    assert.deepEqual([asked, started, stopped], [['hangs', 'fine'], 2, 1]);
    t.mock.timers.tick(119_000);
    await ask('fine');
    t.mock.timers.tick(119_000);
    assert.equal(stopped, 1);
    t.mock.timers.tick(1_000);
    assert.equal(stopped, 2);
    await ask('fine');
    assert.equal(started, 3);
  } finally { globalThis.Worker = was; }
});
