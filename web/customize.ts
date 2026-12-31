// "Customize résumé" (#288): a résumé for one posting, made from all the résumés you have saved. It
// runs only when you press the button. Claude (Sonnet, your own key) writes a draft; the ATS scanner that came with
// Éleve scores the Word file, here in the browser; Claude gets the scanner's notes and tries again,
// at most three times, until the score is 90. The result is a file to check, download (Word or PDF) and send.
//
// Everything in it must already be in one of your résumés. Code checks that too, not only the prompt: a
// skill you do not list is taken out, and numbers, employers or schools that are new are pointed
// out. When a posting asks for things you have not done, 90 is out of reach, and the box says so.

import { trackRecord, recordFor, verdictFor, kindOf, bulletsOf } from './bullets.ts';
import { h, usd, fmtDay } from './dom.ts';
import { jobKey } from './tracker.ts';
import { matchSkills } from './workspace.ts';
import { resumeDocx, resumeText, DOCX } from './resume-file.ts';
import { toast } from './issue.ts';
import { aiName } from './llm/providers.ts';
import type { AtsAnswer, AtsAsk, AtsDigest } from './ats-worker.ts';
import type { CustomResume, EarlierDraft, NamedText, PaidError } from './claude.ts';
import type { Documents } from './documents.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';
import type { Doc, Job, PostingDetail, ResumeParts } from './types.ts';

export const TARGET = 90, ROUNDS = 3;

const squash = (s: unknown) => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '');
const numbers = (s: unknown) => (String(s ?? '').match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]+$/, '').replace(/,/g, ''));

/**
 * What Claude reads: the text of each résumé, the main one first, each different text once, as many
 * as fit. → { resumes: [{ name, text }], left: [names that did not fit] } Pure.
 */
export function gather(docs: NamedText[], room = 200_000): { resumes: NamedText[]; left: string[] } {
  const seen = new Set<string>(), resumes: NamedText[] = [], left: string[] = [];
  for (const { name, text } of docs) {
    const key = squash(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (resumes.length && text.length > room) { left.push(name); continue; }
    room -= text.length;
    resumes.push({ name, text });
  }
  return { resumes, left };
}

/** Takes out empty parts, and skills your résumé does not mention. → { resume, dropped } Pure. */
export function onlyYours(r: Partial<ResumeParts>, original: string): { dropped: string[]; resume: ResumeParts } {
  const has = squash(original), dropped: string[] = [], t = (v: unknown) => String(v ?? '').trim(), list = (xs: string[] | null | undefined) => (xs ?? []).map(t).filter(Boolean);
  const skills = (r.skills ?? []).map((g) => ({ group: t(g.group), items: list(g.items).filter((s) => { const ok = has.includes(squash(s)); if (!ok) dropped.push(s); return ok; }) })).filter((g) => g.items.length);
  return { dropped, resume: {
    name: t(r.name), headline: t(r.headline), contact: list(r.contact), summary: t(r.summary), skills, education: list(r.education),
    experience: (r.experience ?? []).map((e) => ({ role: t(e.role), company: t(e.company), location: t(e.location), dates: t(e.dates), bullets: list(e.bullets) })),
    other: (r.other ?? []).map((s) => ({ title: t(s.title), items: list(s.items) })).filter((s) => s.items.length),
  } };
}
/**
 * What a draft says that your résumés do not: numbers, employers, titles, schools and known skills.
 * With several résumés (texts), also a title or dates put with an employer that no single one of
 * them puts together. Pure.
 */
export function notInResume(r: ResumeParts, original: string, posting = '', texts = [original]): string[] {
  const has = squash(original), nums = new Set(numbers(original)), out: string[] = [], text = resumeText(r);
  for (const n of new Set(numbers(text))) if (!nums.has(n)) out.push(`the number ${n}`);
  for (const e of r.experience) for (const [k, v] of [['employer', e.company], ['job title', e.role]]) if (v && !has.includes(squash(v))) out.push(`the ${k} “${v}”`);
  if (texts.length > 1) {
    const each = texts.map((t) => ({ has: squash(t), nums: new Set(numbers(t)) }));
    for (const e of r.experience) {
      const at = each.filter((t) => e.company && t.has.includes(squash(e.company)));
      if (!at.length) continue; // named above
      if (e.role && has.includes(squash(e.role)) && !at.some((t) => t.has.includes(squash(e.role)))) out.push(`“${e.role}” as your job title at “${e.company}”`);
      const years = numbers(e.dates);
      if (years.every((n) => nums.has(n)) && !at.some((t) => years.every((n) => t.nums.has(n)))) out.push(`the dates “${e.dates}” at “${e.company}”`);
    }
  }
  for (const s of r.education) for (const w of s.match(/\p{Lu}[\p{L}]{3,}/gu) ?? []) if (!has.includes(squash(w))) { out.push(`“${w}” in “${s}”`); break; }
  const before = new Set(matchSkills({ posting, resume: original }).rows.filter((x) => !x.have).map((x) => x.key));
  for (const x of matchSkills({ posting, resume: text }).rows) if (x.have && before.has(x.key)) out.push(`the skill ${x.label}`);
  return out;
}

/** One round's résumé, scored and checked. extra: what it says that yours do not; dropped: skills taken out. */
export interface TailoredDraft {
  resume: ResumeParts;
  file: ReturnType<typeof resumeDocx>;
  dropped: string[];
  score: number | null;
  notes: string[];
  missing: string[];
  conflicts: string[];
  extra: string[];
}
/** before: what your main résumé scores. */
export interface Tailored extends TailoredDraft { before: number | null; rounds: number; usd: number }
export interface Step { step: 'read' | 'write' | 'score'; round?: number; score?: number | null; n?: number; of?: number }
export interface FitOptions {
  write(earlier: EarlierDraft | null): Promise<CustomResume>;
  score(x: Pick<AtsAsk, 'file' | 'text'>): Promise<AtsDigest>;
  texts: string[];
  posting: string;
  target?: number;
  rounds?: number;
  onStep?: (step: Step) => void;
}
/**
 * The rounds. write(earlier) → { resume, missing, usd }; score({ file } | { text }) → { score, missing, notes }.
 * texts: your résumés, the main one first. → { resume, file, score, before, missing, conflicts, extra, dropped, rounds, usd }. The best draft wins: nothing
 * made up counts before the score. A later round that fails leaves the earlier draft standing.
 */
export async function fit({ write, score, texts, posting, target = TARGET, rounds = ROUNDS, onStep = () => {} }: FitOptions): Promise<Tailored> {
  const scan = async (x: Pick<AtsAsk, 'file' | 'text'>): Promise<AtsDigest> => { try { return await score(x); } catch (err) { console.warn('ATS scan:', err); return { score: null, missing: [], notes: [] }; } };
  const original = texts.join('\n\n'), before = (await scan({ text: texts[0] })).score;
  let best: TailoredDraft | null = null, last: TailoredDraft | null = null, spent = 0, n = 0;
  const better = (a: TailoredDraft, b: TailoredDraft | null) => !b || a.extra.length < b.extra.length || (a.extra.length === b.extra.length && (a.score ?? -1) > (b.score ?? -1));
  while (n < rounds) {
    n++;
    onStep({ step: 'write', round: n, score: last?.score ?? null });
    let out: CustomResume;
    try { out = await write(last && { draft: last.resume, score: last.score, notes: last.notes, not_in_resume: [...last.extra, ...last.dropped.map((s) => `the skill ${s}`)] }); }
    catch (err) { spent += (err as PaidError | undefined)?.usd ?? 0; if (!best || (err as Error | undefined)?.name === 'AbortError') throw Object.assign(err as Error, { usd: spent }); break; }
    spent += out.usd;
    const { resume, dropped } = onlyYours(out.resume, original), file = resumeDocx(resume);
    onStep({ step: 'score', round: n, score: last?.score ?? null });
    const s = await scan({ file });
    last = { resume, file, dropped, score: s.score, notes: s.notes, missing: [...new Set([...out.missing, ...s.missing])], conflicts: out.conflicts ?? [], extra: notInResume(resume, original, posting, texts) };
    if (better(last, best)) best = last;
    // Without a score there is nothing to improve towards.
    if (!last.extra.length && (last.score === null || last.score >= target)) break;
  }
  return { ...best!, before, rounds: n, usd: spent };
}

/** A file name people can tell apart: "Name - Role - Employer.docx". */
export const fileName = (r: Pick<ResumeParts, 'name'>, job: Job) => `${[r.name || 'Resume', job.title, job.companyName].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.docx`;

/** The scanner, in a worker started when first needed. */
function scanner() {
  let worker: Worker | null = null, id = 0;
  const waiting = new Map<number, { ok: (x: AtsDigest) => void; bad: (e: Error) => void }>();
  const drop = (err: Error) => { for (const w of waiting.values()) w.bad(err); waiting.clear(); worker?.terminate(); worker = null; };
  return (msg: Omit<AtsAsk, 'id'>) => new Promise<AtsDigest>((ok, bad) => {
    if (!worker) {
      worker = new Worker(new URL('./ats-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<AtsAnswer>) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.bad(new Error(data.error)); else w?.ok(data.out!); };
      worker.onerror = () => drop(new Error('The scanner could not start.'));
    }
    const mine = ++id, timer = setTimeout(() => { if (waiting.has(mine)) drop(new Error('The scan took too long.')); }, 60_000);
    waiting.set(mine, { ok: (x) => { clearTimeout(timer); ok(x); }, bad: (e) => { clearTimeout(timer); bad(e); } });
    worker.postMessage({ id: mine, ...msg });
  });
}

export interface CustomizeContext {
  docs: Pick<Documents, 'load' | 'readStored' | 'list' | 'sources' | 'canRead' | 'readText' | 'get' | 'addFile' | 'saveButtons' | 'setGeneral' | 'setUse' | 'open'>;
  tracker: Pick<Tracker, 'data' | 'open' | 'setDocs'>;
  getKey(): string;
  addSpend(usd: number): unknown;
  openKey(): unknown;
  openWork(job: Job): unknown;
  companyName(id: string): string;
  onChange?(): unknown;
}
export type Customize = ReturnType<typeof createCustomize>;
/** One job's résumé, from opening the box to the result. */
interface Work {
  key: string;
  job: Job;
  state: 'loading' | 'need' | 'running' | 'ready' | 'made' | 'error';
  posting: string;
  doc?: Doc;
  /** proven: how many of its bullets did better than your others. */
  R?: Tailored & { proven?: { n: number; of: number } | null };
  /** The names of the résumés it was made from, and of those left out. */
  from?: string[];
  left?: string[];
  step?: Step;
  error?: string;
  ctl?: AbortController;
  useOpen?: boolean;
}
/** ctx: { docs, tracker, getKey(), addSpend(usd), openKey(), openWork(job), companyName(id), onChange() } */
export function createCustomize(ctx: CustomizeContext) {
  const dialog = h('dialog', { class: 'settings customize', 'aria-label': 'Customize résumé' });
  const all = new Map<string, Work>(); // job key → what is going on with it
  const scan = scanner();
  let shown: Work | null = null;
  const close = () => dialog.close();
  dialog.addEventListener('close', () => { shown = null; });

  async function open(job: Job) {
    const key = jobKey(job);
    let S = all.get(key);
    if (!S) all.set(key, S = { key, job, state: 'loading', posting: job.jd ?? '' });
    shown = S;
    render();
    if (!dialog.open) dialog.showModal();
    if (S.state === 'loading' || S.state === 'error' || S.state === 'need') await prepare(S);
  }
  /** Finds the posting and your résumés; starts at once when nothing is missing and nothing was made before. */
  async function prepare(S: Work) {
    S.state = 'loading'; render(S);
    await ctx.docs.load();
    await ctx.docs.readStored?.().catch(() => {}); // PDFs added before they could be read here
    const { job } = S;
    if (!S.posting && job.id !== null && job.id !== undefined && !job.source) {
      try {
        const r = await fetch(`/api/postings/${encodeURIComponent(job.id)}`);
        if (r.ok) { const d: PostingDetail = await r.json(); S.posting = d.description ?? ''; S.job = { ...job, title: job.title ?? d.title, url: job.url ?? d.url, companyName: job.companyName || (d.companies ?? []).map(ctx.companyName).join(' / ') }; }
      } catch { /* you can paste it */ }
    }
    const made = ctx.docs.list('resume').find((d) => d.forJob === S.key);
    if (made) { S.state = 'made'; S.doc = made; return render(S); }
    if (S.state !== 'loading') return;
    if (!ctx.getKey() || !hasSource() || !S.posting.trim()) { S.state = 'need'; return render(S); }
    start(S);
  }

  /** Is there a résumé to work from: one with its text, or a PDF Claude can read first? */
  const hasSource = () => { const s = ctx.docs.sources(); return s.use.length + (ctx.docs.canRead() ? s.unread.length : 0) > 0; };

  /** Has Claude read the PDFs whose text is not known yet, three at a time, once each. → { usd, failed: [names] } */
  async function readPdfs(S: Work, claude: typeof import('./claude.ts')) {
    const todo = ctx.docs.sources().unread, of = todo.length, failed: string[] = [];
    if (!ctx.docs.canRead()) return { usd: 0, failed: todo.map((d) => d.name) };
    let n = 0, spent = 0;
    const next = async () => {
      for (let d: Doc | undefined; (d = todo.shift());) {
        S.step = { step: 'read', n: ++n, of }; render(S);
        try { spent += await ctx.docs.readText(d, claude, { signal: S.ctl!.signal }); }
        catch (err) { if (S.ctl!.signal.aborted) throw err; console.warn('Reading a PDF:', err); if ((err as PaidError | undefined)?.usd) ctx.addSpend((err as PaidError).usd!); failed.push(d.name); }
      }
    };
    await Promise.all([next(), next(), next()]);
    return { usd: spent, failed };
  }

  async function start(S: Work) {
    const key = ctx.getKey();
    if (!hasSource() || !key || S.state === 'running') return;
    Object.assign(S, { state: 'running', step: { step: 'write', round: 1 }, error: '', ctl: new AbortController() });
    render(S);
    const claude = await import('./claude.ts').catch(() => null);
    try {
      if (!claude) throw new Error('This part could not be loaded. Check your connection and try again.');
      const client = await claude.makeClient(key), day = new Date().toISOString().slice(0, 10), { title, companyName, url } = S.job;
      const jobText = `${title ?? ''}\n\n${S.posting}`;
      const read = await readPdfs(S, claude);
      const { resumes, left } = gather(ctx.docs.sources().use);
      if (!resumes.length) throw new Error('None of your résumés could be read. Open 📄 Résumés & letters and add the text of one.');
      const rec = trackRecord(ctx.tracker.data.jobs, ctx.docs.get), track = recordFor(rec, resumes.map((x) => x.text), title);
      const R: NonNullable<Work['R']> = await fit({
        texts: resumes.map((x) => x.text), posting: S.posting,
        write: (earlier) => claude.customizeResume(client, { title, company: companyName, posting: S.posting.slice(0, 60_000), resumes, track, earlier }, { signal: S.ctl!.signal }),
        score: (x) => scan({ ...x, jobText, jobUrl: url ?? undefined, day }),
        onStep: (step) => { S.step = step; render(S); },
      });
      ctx.addSpend(R.usd);
      const doc = await ctx.docs.addFile(new File([R.file], fileName(R.resume, S.job), { type: DOCX }), 'resume', { forJob: S.key, score: R.score, resume: R.resume, missing: R.missing.slice(0, 20) });
      R.usd += read.usd;
      const said = bulletsOf({ resume: R.resume });
      R.proven = track.length ? { n: said.filter((b) => { const g = rec.find(b); return g && verdictFor(rec, g, kindOf(title)) === 'better'; }).length, of: said.length } : null;
      Object.assign(S, { state: 'ready', R, doc, from: resumes.map((x) => x.name), left: [...left, ...read.failed] });
      ctx.tracker.open(S.job, 'resume');
      ctx.tracker.setDocs(S.key, { resume: doc.id });
      ctx.onChange?.();
      if (shown !== S) toast(h('span', null, `Your résumé for ${title} is ready. `, ctx.docs.saveButtons(doc, 'lk').flatMap((b): Kid[] => [b, ' '])), { ms: 8000 });
    } catch (err) {
      if ((err as PaidError | undefined)?.usd) ctx.addSpend((err as PaidError).usd!);
      if ((err as Error | undefined)?.name === 'AbortError' || S.ctl!.signal.aborted) S.state = 'need';
      else {
        // Your key never shows in an error message.
        S.state = 'error'; S.error = String(claude ? (await claude.describeError(err)).text : (err as Error).message).split(key).join('[key]');
        if (shown !== S) toast(`The résumé for ${S.job.title} could not be made: ${S.error}`, { ms: 8000 });
      }
    }
    render(S);
  }

  // ---------- view ----------
  const button = (text: string, onclick: () => unknown, cls = 'sg') => h('button', { class: cls, type: 'button', onclick }, text);
  const again = (S: Work, text = 'Make a new one') => button(text, () => start(S));
  function scoreLine(R: { score: number | null; before?: number | null }) {
    if (R.score === null) return h('p', { class: 'mut' }, 'The ATS scanner could not score this one.');
    return h('div', { class: 'cz-score' }, h('b', { class: `cz-n${R.score >= TARGET ? ' good' : ''}` }, String(R.score)), h('div', null, h('strong', null, 'ATS score out of 100'),
      h('p', { class: 'mut hint' }, `${R.before === null || R.before === undefined ? '' : `Your main résumé scores ${R.before} for this posting. `}It is this scanner’s estimate of how a hiring system reads the file against the posting, not a promise from any employer.`)));
  }
  /** The main résumé: the one for your name, contact details and anything the others disagree on. */
  function basePick(S: Work) {
    const own = ctx.docs.sources().use;
    if (own.length < 2) return null;
    return h('label', { class: 'fld' }, h('span', { class: 'lbl' }, 'Your main résumé'),
      h('select', { class: 'inp', id: 'cz-base', onchange: async (e: Event & { target: HTMLSelectElement }) => { await ctx.docs.setGeneral(e.target.value); render(S); } },
        own.map((d, i) => h('option', { value: d.id, selected: i === 0 }, d.name))),
      h('span', { class: 'mut hint' }, 'Your name, contact details and list of jobs come from it, and it wins where the others say something else.'));
  }
  /** Which résumés to use: all, unless you turn one off. */
  function usePick(S: Work) {
    const own = ctx.docs.list('resume').filter((d) => !d.forJob), { use, unread, left } = ctx.docs.sources();
    if (own.length < 2) return null;
    return h('details', { class: 'cz-use', open: !!S.useOpen, ontoggle: (e: Event & { target: HTMLDetailsElement }) => { S.useOpen = e.target.open; } }, h('summary', null, `Using ${use.length + unread.length} of your ${own.length} résumés`),
      h('ul', null, own.map((d) => h('li', null, h('label', null, h('input', { type: 'checkbox', checked: !d.off, onchange: async (e: Event & { target: HTMLInputElement }) => { await ctx.docs.setUse(d.id, e.target.checked); render(S); } }), ' ', d.name),
        d.off || d.text ? null : h('span', { class: 'mut' }, left.includes(d) ? ' · no text yet, so not used: add it in 📄 Résumés & letters' : ' · a PDF with no words in it (a scan?): ' + (ctx.docs.canRead() ? 'Claude reads it first, once' : 'only a Claude key can read it, so add its text in 📄 Résumés & letters'))))));
  }
  const fromLine = (S: Work) => (S.from ? h('p', { class: 'mut' }, S.from.length === 1 ? `Made from ${S.from[0]}.` : `Made from ${S.from.length} different résumés of yours.`, S.left!.length ? ` Not used, because ${S.left!.length === 1 ? 'it' : 'they'} could not be read or did not fit: ${S.left!.join(', ')}.` : '') : null);
  function body(S: Work): Kid {
    if (S.state === 'loading') return h('p', { class: 'mut', role: 'status' }, 'Loading…');
    if (S.state === 'running') {
      const { step, round, score, n, of } = S.step!, reading = step === 'read';
      return h('div', { class: 'cz-run' }, h('span', { class: 'cz-spin', 'aria-hidden': 'true' }), h('div', null,
        h('p', { role: 'status' }, h('strong', null, reading ? `Claude is reading your PDF résumés, ${n} of ${of}…` : step === 'score' ? 'Scoring the file against the posting…' : round === 1 ? aiName() + ' is writing your résumé for this posting…' : aiName() + ' is improving the draft…')),
        h('p', { class: 'mut' }, `${reading ? 'Only the first time: their text is kept in this browser' : `Round ${round} of up to ${ROUNDS}${score === null || score === undefined ? '' : ` · last score ${score}, aiming for ${TARGET}`}`}. You can close this and carry on; a message tells you when it is ready.`),
        button('Stop', () => { S.ctl!.abort(); })));
    }
    if (S.state === 'ready' || S.state === 'made') {
      const R = S.R ?? (typeof S.doc!.score === 'number' ? { score: S.doc!.score } : null);
      return [
        h('div', { class: 'cz-ready' }, h('p', { role: 'status' }, h('strong', null, S.state === 'ready' ? 'Your résumé is ready.' : `You made one for this role on ${fmtDay(S.doc!.addedAt)}.`)), h('div', { class: 'row' }, ctx.docs.saveButtons(S.doc!, 'sg on')),
          S.doc!.resume ? h('p', { class: 'mut hint' }, 'Same words in both. Send the one the employer asks for; if they don’t say, Word is the one that was scored.') : null),
        R ? scoreLine(R) : null,
        S.R?.extra.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Check these before you send it. '), 'Your résumés do not say: ', S.R.extra.join('; '), '.') : null,
        S.R?.proven?.n ? h('p', null, h('strong', null, `${S.R.proven.n} of its ${S.R.proven.of} bullets`), ` ${S.R.proven.n === 1 ? 'has' : 'have'} come before interviews more often than your others. See Applications → What works.`) : null,
        S.R?.conflicts.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Your résumés disagree. '), 'This one follows your main résumé. ', h('ul', null, S.R.conflicts.map((x) => h('li', null, x)))) : null,
        S.R && S.R.score !== null && S.R.score < TARGET ? h('p', null, `It stopped at ${S.R.score} after ${S.R.rounds} round${S.R.rounds === 1 ? '' : 's'}: going higher would mean claiming things your résumés do not show.`) : null,
        S.R?.missing.length ? h('p', null, h('strong', null, 'The posting asks for, and your résumés do not show: '), S.R.missing.slice(0, 12).join(', '), '. ', h('span', { class: 'mut' }, 'If you have done any of these, add it to one of your résumés and make a new one.')) : null,
        h('details', { class: 'cz-text', open: S.state === 'ready' }, h('summary', null, 'Read it before you send it'), h('pre', { tabindex: '0' }, S.doc!.text ?? '')),
        fromLine(S), basePick(S), usePick(S),
        h('div', { class: 'row' }, button('Edit it in the workspace', () => { close(); ctx.openWork(S.job); }), S.posting.trim() && ctx.getKey() && hasSource() ? again(S) : null,
          h('span', { class: 'mut hint' }, `${S.R ? `Cost ${usd(S.R.usd)}. ` : ''}Kept in 📄 Résumés & letters, in this browser only, and set as the résumé for this role.`)),
      ];
    }
    const has = hasSource(), key = ctx.getKey();
    const paste = h('textarea', { class: 'inp', id: 'cz-post', rows: '8', placeholder: 'Paste the job description here', oninput: () => { S.posting = paste.value; go.disabled = !ready(); } });
    paste.value = S.posting;
    const ready = () => !!(key && has && S.posting.trim());
    const go = button('Customize my résumé', () => start(S), 'sg on');
    go.disabled = !ready();
    return [
      S.error ? h('p', { class: 'err', role: 'alert' }, S.error) : null,
      h('p', null, aiName() + ' reads all your saved résumés and writes one for this posting from what fits best, using only what they already say. An ATS scanner scores the file, and the AI improves it, up to three rounds, aiming for 90. You get it as Word or PDF, to check and send.'),
      key ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs your own AI key. '), 'The key stays in this browser. Your résumés and the posting go to the AI service you choose (Anthropic for Claude), not to Borderless.'), button('Add your AI key', () => { close(); ctx.openKey(); })),
      has ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs a résumé of yours. '), ctx.docs.sources().left.length ? 'The one you added has no text yet: open it and press “Add its text”.' : 'Add the ones you have, as PDF, Word or text. The more you add, the more there is to choose from.'), button('📄 Résumés & letters', () => { close(); ctx.docs.open(); })),
      basePick(S), usePick(S),
      h('label', { class: 'fld', for: 'cz-post' }, h('span', { class: 'lbl' }, 'The job description'), paste),
      h('div', { class: 'row' }, go, h('span', { class: 'mut hint' }, 'Uses Sonnet with your key, usually well under half a dollar.')),
    ];
  }
  /** Draws the box, unless it now shows another job. */
  function render(S = shown) {
    if (!S || S !== shown) return;
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, 'Customize résumé'), button('Close', close, 'jb')),
      h('div', { class: 'sform cz' }, h('p', { class: 'cz-for' }, h('strong', null, S.job.title ?? 'This role'), S.job.companyName ? ` · ${S.job.companyName}` : ''), body(S)));
  }
  return { dialog, open };
}
