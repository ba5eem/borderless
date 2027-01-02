// "Customize résumé" (#288): a résumé for one posting, made from all the résumés you have saved. It
// first says which résumés go to which AI service and for about how much, and sends them only when you
// press the button there (#377). The AI writes a draft; the ATS scanner that came with
// Éleve scores the Word file, here in the browser; the AI gets the scanner's notes and tries again,
// at most three times, until the score is 90. The result is a file to check, download (Word or PDF) and send.
//
// Everything in it must already be in one of your résumés. Code checks that too, not only the prompt: a
// skill you do not list is taken out, and numbers, employers, schools, skills or credentials that are new
// are pointed out. When a posting asks for things you have not done, 90 is out of reach, and the box says so.

import { NO_CONTACT, noContact } from './documents.ts';
import { trackRecord, recordFor, verdictFor, kindOf, bulletsOf } from './bullets.ts';
import { answerFor, confirmedText, keyOf, CONFIRMED } from './career.ts';
import { ext, h, usd, fmtDay } from './dom.ts';
import { hold } from './modes.ts';
import { capitalNouns, mentions, unnamed } from './mentions.ts';
import { paperBox } from './paper.ts';
import { besidePaste } from './posting-link.ts';
import { addressFact, maybeAddress, noAddressFact, projectsIn, strangeAddresses, toldAddress, webUrl, withProjectLinks } from './project-links.ts';
import { discCard } from './disc-ui.ts';
import { jobKey, localDay } from './tracker.ts';
import { matchSkills } from './workspace.ts';
import { ownLink, resumeDocx, resumeText, textDocx, DOCX } from './resume-file.ts';
import type { Tight } from './resume-file.ts';
import { SKILL_BY_KEY, skillsIn } from './skillwords.ts';
import { toast } from './toast.ts';
import { redact } from './redact.ts';
import { activeProvider, aiName, isClaude, modelFor, priceOf, sentTo } from './llm/providers.ts';
import { sure } from './sure.ts';
import type { AtsAnswer, AtsAsk, AtsDigest } from './ats-worker.ts';
import type { CareerStore } from './career.ts';
import type { CustomResume, EarlierDraft, NamedText, PaidError } from './claude.ts';
import type { Documents } from './documents.ts';
import type { Kid } from './dom.ts';
import type { Source } from './project-links.ts';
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
  const seen = new Map<string, NamedText | null>(), resumes: NamedText[] = [], left: string[] = [];
  for (const { name, text, links } of docs) {
    const key = squash(text), same = seen.get(key);
    if (!key) continue;
    // The same text again, as a PDF of the Word file, can have the links that the other lost.
    if (seen.has(key)) { if (same && !same.links && links?.length) same.links = links; continue; }
    if (resumes.length && text.length > room) { seen.set(key, null); left.push(name); continue; }
    room -= text.length;
    const one: NamedText = { name, text, ...(links?.length ? { links } : {}) };
    seen.set(key, one); resumes.push(one);
  }
  return { resumes, left };
}

// Something you have not done, know little of or do not hold, said of yourself: at the start of a
// sentence (after “I”, a name or nothing), or hung on its end with a “but”.
const DO = String.raw`(?:do(?:es)?(?: not|n['’]t)|did(?: not|n['’]t)|ha(?:s|ve|d)(?: not|n['’]t| never|ve never)|is(?: not|n['’]t)|am not|never)`;
const KNOW = String.raw`(?:have|had|hold|possess|bring|include|claim|worked|used|built|done|written|held|been|experienced|familiar|proficient|skilled|trained|certified|exposed|experience|exposure|knowledge)`;
const NOUN = String.raw`(?:experience|exposure|background|knowledge|familiarity|training|expertise|certifications?|qualifications?)`;
const HAS_NO = String.raw`(?:has|have|having|with)\s+(?:no|little|limited|minimal)\s+(?:[\w-]+\s+){0,3}?${NOUN}\b`, UN = String.raw`(?:not|not yet|yet to be|un)\s*(?:yet\s+)?(?:experienced|familiar|proficient|skilled|certified|trained)\b`;
const DENY = String.raw`(?:${DO}\s+(?:[\w-]+\s+){0,3}?${KNOW}\b|${HAS_NO}|(?:lacks?|lacking)\s|${UN})`;
const ALONE = new RegExp(String.raw`^(?:(?:currently|also)\s+)?(?:${DENY}|(?:no|little|limited|minimal|without(?: any)?)\s+(?:[\w-]+\s+){0,3}?${NOUN}\b)`, 'iu');
const SUBJECT = new RegExp(String.raw`^(?:(?:the |this )?(?:i|he|she|they|candidate|applicant))\s+(?:(?:currently|also)\s+)?${DENY}`, 'iu');
const TAIL = new RegExp(String.raw`[,;]?\s+(?:but|though|although|however|while)\s+(?:(?:i|he|she|they)\s+)?(?:currently\s+)?${DENY}[^.!?]*`, 'iu');
/**
 * Text without the parts that say what you have not done (#334). A résumé is for what you did; a gap is
 * yours to bring up or not, and the box names it to you instead. name: whose résumé it is. → { text, cut: [what went] } Pure.
 */
export function noDenials(text: string, name = ''): { text: string; cut: string[] } {
  const first = name.trim().split(/\s+/)[0], denies = (s: string) => ALONE.test(s) || SUBJECT.test(s) || (!!first && s.startsWith(first) && SUBJECT.test(s.replace(name.trim(), 'I').replace(first, 'I')));
  const cut: string[] = [], out: string[] = [];
  for (const s of text.split(/(?<=[.!?])\s+(?=[\p{Lu}\d“"])/u)) {
    if (denies(s)) { cut.push(s); continue; }
    const tail = TAIL.exec(s);
    if (tail) cut.push(tail[0].trim());
    out.push(tail ? s.replace(tail[0], '') : s);
  }
  return { text: out.join(' ').trim(), cut };
}

/**
 * Lines of Education with no year in them, and the year your résumés give for it, if one does: many
 * forms ask for one. → [{ i, line, year }] Pure.
 */
export function undated(r: Pick<ResumeParts, 'education'>, texts: string[]): { i: number; line: string; year: string }[] {
  const YEAR = /\b(?:19|20)\d\d\b/g, rows = texts.flatMap((t) => t.split('\n'));
  const names = (s: string) => (s.match(/\p{Lu}[\p{L}]{3,}/gu) ?? []).filter((w) => !/^(?:Full|Stack|Development|Bachelor|Master|Arts|Science|University|College|School|Certificate|Course|Bootcamp|Boot|Camp|Studies|Engineering|Computer|Software|State|Institute|Academy)$/.test(w));
  return r.education.flatMap((line, i) => {
    if (line.match(YEAR)) return [];
    const mine = names(line).map(squash), known = rows.filter((x) => x.match(YEAR)).map((x) => { const has = squash(x); return { x, n: mine.filter((w) => has.includes(w)).length }; }).sort((a, b) => b.n - a.n)[0];
    const row = known?.n ? known.x : undefined;
    return [{ i, line, year: row?.match(YEAR)?.at(-1) ?? '' }];
  });
}

/**
 * About what it will cost: one round, and all of them. null when the price of the model is not known.
 * A round answers with about 5,000 tokens, thinking included, and a later one also reads the last
 * draft. Counted without what a service saves on text it has read before, so it is rather too much.
 */
export function roughCost(ai: Pick<typeof import('./claude.ts'), 'estimate' | 'SONNET'>, sent: { resumes: NamedText[]; posting: string; track?: unknown[] }): { one: number; all: number } | null {
  if (!isClaude() && !priceOf(modelFor(ai.SONNET))) return null;
  const chars = 6000 + JSON.stringify(sent).length, one = ai.estimate(ai.SONNET, chars, 5000);
  return { one, all: one + (ROUNDS - 1) * ai.estimate(ai.SONNET, chars + 8000, 5000) };
}

/** Takes out empty parts, what you have not done, and skills your résumé does not mention. → { resume, dropped } Pure. */
export function onlyYours(r: Partial<ResumeParts>, original: string): { dropped: string[]; resume: ResumeParts } {
  const has = mentions(original), dropped: string[] = [], t = (v: unknown) => String(v ?? '').trim(), list = (xs: string[] | null | undefined) => (xs ?? []).map(t).filter(Boolean);
  const own = (v: unknown) => noDenials(t(v), t(r.name)).text, lines = (xs: string[] | null | undefined) => list(xs).map(own).filter(Boolean);
  const skills = (r.skills ?? []).map((g) => ({ group: t(g.group), items: list(g.items).filter((s) => { const ok = has(s); if (!ok) dropped.push(s); return ok; }) })).filter((g) => g.items.length);
  const other = (r.other ?? []).map((s) => ({ title: t(s.title), items: lines(s.items) })).filter((s) => s.items.length), links = (r.links ?? []).filter((l) => webUrl(l.url) && other.some((s) => s.items.some((x) => ownLink(s.title, x, [l]))));
  return { dropped, resume: {
    name: t(r.name), headline: own(r.headline), contact: list(r.contact), summary: own(r.summary), skills, education: list(r.education),
    experience: (r.experience ?? []).map((e) => ({ role: t(e.role), company: t(e.company), location: t(e.location), dates: t(e.dates), bullets: lines(e.bullets) })),
    other, ...(links.length ? { links } : {}),
  } };
}
/**
 * What a draft says that your résumés do not: numbers, employers, titles, schools, every skill in its list, and the
 * names and credentials in its headline, summary and lines (#468).
 * With several résumés (texts), also a title or dates put with an employer that no single one of
 * them puts together. Pure.
 */
export function notInResume(r: ResumeParts, original: string, posting = '', texts = [original], sources: Source[] = texts.map((t) => ({ text: t }))): string[] {
  const has = squash(original), names = mentions(original), nums = new Set(numbers(original)), out: string[] = [], text = resumeText(r);
  for (const n of new Set(numbers(text))) if (!nums.has(n)) out.push(`the number ${n}`);
  out.push(...strangeAddresses(text, [{ text: original }, ...sources]).map((x) => `the address ${x}`));
  for (const e of r.experience) for (const [k, v] of [['employer', e.company], ['job title', e.role]]) if (v && (!has.includes(squash(v)) || (!/\s/.test(v) && !names(v)))) out.push(`the ${k} “${v}”`);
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
  for (const s of r.education) for (const w of s.match(/\p{Lu}[\p{L}]{3,}/gu) ?? []) if (!names(w)) { out.push(`“${w}” in “${s}”`); break; }
  // Known skills: any tool, language or certificate; a practice ("customer support") only where the posting asks for it, since it has many wordings.
  const before = new Set(matchSkills({ posting, resume: original }).rows.filter((x) => !x.have).map((x) => x.key));
  const fresh = [...matchSkills({ posting, resume: text }).rows.filter((x) => x.have && before.has(x.key)), ...matchSkills({ posting: text, resume: original }).rows.filter((x) => !x.have && SKILL_BY_KEY.get(x.key)?.kind !== 'skill')].filter((x) => !names(x.label));
  const skills = new Map(fresh.map((x) => [x.key, x.label])), named = (s: string) => skillsIn('', s).some(([k]) => skills.has(k)) || [...skills.values()].includes(s);
  out.push(...[...skills.values()].map((l) => `the skill ${l}`), ...new Set(r.skills.flatMap((g) => g.items).filter((s) => !names(s) && !named(s)).map((s) => `the skill ${s}`)));
  const nouns = capitalNouns(original), said = new Set<string>();
  const look = (t: string, where: string, headline = false) => { for (const w of unnamed(t, names, { headline, nouns })) if (!named(w) && !said.has(w)) { said.add(w); out.push(`“${w}” in ${where}`); } };
  look(r.headline, 'the headline', true);
  look(r.summary, 'the summary');
  for (const b of [...r.experience.flatMap((e) => e.bullets), ...r.other.flatMap((s) => s.items)]) look(b, `“${b.length > 60 ? `${b.slice(0, 57).trim()}…` : b}”`);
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
  /** How many pages it takes, and how close together it is set for that; null when no length was asked for, or it could not be counted (#505). */
  size: { tight: Tight; took: number } | null;
}
/** before: what the words of your main résumé score, as the same kind of file. */
export interface Tailored extends TailoredDraft { before: number | null; rounds: number; usd: number }
export interface Step { step: 'read' | 'write' | 'score'; round?: number; score?: number | null; n?: number; of?: number }
export interface FitOptions {
  write(earlier: EarlierDraft | null): Promise<CustomResume>;
  score(x: Pick<AtsAsk, 'file'>): Promise<AtsDigest>;
  texts: string[];
  /** The same résumés with the addresses behind words in them (#566). */
  sources?: Source[];
  posting: string;
  target?: number;
  rounds?: number;
  /** The most pages it may take, and what counts them (resume-pdf.ts). */
  pages?: number;
  count?(r: ResumeParts, max: number): Promise<{ tight: Tight; took: number }>;
  onStep?: (step: Step) => void;
}
/**
 * The rounds. write(earlier) → { resume, missing, usd }; score({ file }) → { score, missing, notes }.
 * texts: your résumés, the main one first. → { resume, file, score, before, missing, conflicts, extra, dropped, rounds, usd }. The best draft wins: nothing
 * made up counts before the score, then that it fits the pages you chose. A later round that fails leaves the earlier draft standing.
 */
export async function fit({ write, score, texts, sources, posting, target = TARGET, rounds = ROUNDS, pages, count, onStep = () => {} }: FitOptions): Promise<Tailored> {
  const scan = async (x: Pick<AtsAsk, 'file'>): Promise<AtsDigest> => { try { return await score(x); } catch (err) { console.warn('ATS scan:', err); return { score: null, missing: [], notes: [] }; } };
  const original = texts.join('\n\n'), [main] = texts, before = main === undefined ? null : (await scan({ file: textDocx(main) })).score; // as a Word file too: the same scan on both sides (#366)
  let best: TailoredDraft | null = null, last: TailoredDraft | null = null, spent = 0, n = 0;
  const over = (d: TailoredDraft) => (pages && d.size ? Math.max(0, d.size.took - pages) : 0);
  const better = (a: TailoredDraft, b: TailoredDraft | null) => !b || (a.extra.length - b.extra.length || over(a) - over(b) || (b.score ?? -1) - (a.score ?? -1)) < 0;
  while (n < rounds) {
    n++;
    onStep({ step: 'write', round: n, score: last?.score ?? null });
    let out: CustomResume;
    try { out = await write(last && { draft: last.resume, score: last.score, notes: last.notes, not_in_resume: [...last.extra, ...last.dropped.map((s) => `the skill ${s}`)], ...(last.size && over(last) ? { pages: last.size.took } : {}) }); }
    catch (err) { spent += (err as PaidError | undefined)?.usd ?? 0; if (!best || (err as Error | undefined)?.name === 'AbortError') throw Object.assign(err as Error, { usd: spent }); break; }
    spent += out.usd;
    const { resume, dropped } = onlyYours(out.resume, original);
    const size = pages && count ? await count(resume, pages).catch((err) => { console.warn('Counting pages:', err); return null; }) : null, file = resumeDocx(resume, size?.tight);
    onStep({ step: 'score', round: n, score: last?.score ?? null });
    const s = await scan({ file });
    last = { resume, file, dropped, size, score: s.score, notes: s.notes, missing: [...new Set([...out.missing, ...s.missing])], conflicts: out.conflicts ?? [], extra: notInResume(resume, original, posting, texts, sources) };
    if (better(last, best)) best = last;
    // Without a score there is nothing to improve towards.
    if (!last.extra.length && !over(last) && (last.score === null || last.score >= target)) break;
  }
  return { ...sure(best, 'a draft'), before, rounds: n, usd: spent };
}

/** A file name people can tell apart: "Name - Role - Employer.docx". */
export const fileName = (r: Pick<ResumeParts, 'name'>, job: Job) => `${[r.name || 'Resume', job.title, job.companyName].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.docx`;

const SCAN_MS = 60_000, IDLE_MS = 120_000;
/**
 * The scanner, in a worker started when first needed and stopped when nothing was scanned for two minutes: its
 * word lists are large (#555). One scan at a time, so one that takes too long is the only one that fails.
 */
export function scanner() {
  interface Scan { msg: Omit<AtsAsk, 'id'>; ok(x: AtsDigest): void; bad(e: Error): void }
  let worker: Worker | null = null, id = 0, now: Scan | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  const queue: Scan[] = [];
  const stop = () => { worker?.terminate(); worker = null; };
  const end = (settle: (s: Scan) => void) => { const s = now; now = null; clearTimeout(timer); if (s) settle(s); next(); };
  function next() {
    if (now) return;
    clearTimeout(timer);
    now = queue.shift() ?? null;
    if (!now) { timer = setTimeout(stop, IDLE_MS); return; }
    timer = setTimeout(() => { stop(); end((s) => s.bad(new Error('The scan took too long.'))); }, SCAN_MS);
    if (!worker) {
      worker = new Worker(new URL('./ats-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<AtsAnswer>) => { if (data.id === id) end((s) => { if (data.out && !data.error) s.ok(data.out); else s.bad(new Error(data.error || 'The scan gave no answer.')); }); };
      worker.onerror = () => { stop(); for (const s of queue.splice(0)) s.bad(new Error('The scanner could not start.')); end((s) => s.bad(new Error('The scanner could not start.'))); };
    }
    worker.postMessage({ id: ++id, ...now.msg });
  }
  return (msg: Omit<AtsAsk, 'id'>) => new Promise<AtsDigest>((ok, bad) => { queue.push({ msg, ok, bad }); try { next(); } catch (err) { end((s) => s.bad(err as Error)); } });
}

export interface CustomizeContext {
  docs: Pick<Documents, 'load' | 'readStored' | 'list' | 'sources' | 'canRead' | 'readText' | 'get' | 'addFile' | 'saveButtons' | 'setGeneral' | 'setUse' | 'open' | 'saveParts' | 'setScore'>;
  /** What you confirmed yourself (#333): one more source, and where your answers go. */
  career: CareerStore;
  tracker: Pick<Tracker, 'data' | 'open' | 'setDocs'>;
  getKey(): string;
  addSpend(usd: number): unknown;
  openKey(): unknown;
  openWork(job: Job): unknown;
  /** The cover letter box for the same job (#335). */
  openCover?(job: Job): unknown;
  companyName(id: string): string;
  /** A posting's words pasted before, here or elsewhere, when there are any. */
  postingOf?(key: string): Promise<string>;
  /** Keeps what you pasted, for every box that asks for it (#567). */
  keepPosting?(job: Job, text: string): void;
  /** Where the employer lists its roles, when the posting's own page is not known. */
  careersOf?(job: Job): string | null;
  onChange?(): unknown;
  /** You changed the résumé for this role, or came back to its score (#414). */
  onWork?(job: Job, kind: 'edit' | 'ats'): unknown;
}
export type Customize = ReturnType<typeof createCustomize>;
/** One job's résumé, from opening the box to the result. */
interface Work {
  key: string;
  job: Job;
  state: 'loading' | 'need' | 'running' | 'ready' | 'made' | 'error';
  posting: string;
  /** The posting was read here, so it is not one you have to paste. */
  read?: boolean;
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
  /** What you would like it to bring out (#568): goes with the posting, as you left it. */
  wish?: string;
  /** The most pages it may take, as you chose (#505). */
  pages?: number;
  /** You confirmed something since it was made. */
  told?: boolean;
  /** The page of the document, kept so that drawing the box again does not lose what you are typing. */
  page?: { id: string; el: HTMLElement };
  rescoring?: boolean;
  /** The project whose address is being changed. */
  changing?: string;
  /** What is open in the DISC reading. */
  folds?: Set<string>;
  /** How often it was changed here: a score of an older text is not kept. */
  changes?: number;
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
    if (!S) all.set(key, S = { key, job, state: 'loading', posting: job.jd ?? '', read: !!job.jd });
    shown = S;
    render();
    if (!dialog.open) dialog.showModal();
    if (S.state === 'loading' || S.state === 'error' || S.state === 'need') await prepare(S);
  }
  /** Finds the posting and your résumés, then shows the one made before, or asks. Nothing is sent from here (#377). */
  async function prepare(S: Work) {
    S.state = 'loading'; render(S);
    await Promise.all([ctx.docs.load(), ctx.career.load()]);
    await ctx.docs.readStored?.().catch(() => {}); // PDFs added before they could be read here
    const { job } = S;
    if (!S.posting && job.id !== null && job.id !== undefined && !job.source) {
      try {
        const r = await fetch(`/api/postings/${encodeURIComponent(job.id)}`);
        if (r.ok) { const d: PostingDetail = await r.json(); S.posting = d.description ?? ''; S.read = !!S.posting; S.job = { ...job, title: job.title ?? d.title, url: job.url ?? d.url, companyName: job.companyName || (d.companies ?? []).map(ctx.companyName).join(' / ') }; }
      } catch { /* you can paste it */ }
    }
    S.posting ||= await ctx.postingOf?.(S.key) ?? '';
    const made = ctx.docs.list('resume').find((d) => d.forJob === S.key);
    if (made) { S.state = 'made'; S.doc = made; ctx.onWork?.(S.job, 'ats'); return render(S); }
    if (S.state !== 'loading') return;
    S.state = 'need'; render(S);
  }
  /** What goes to the AI, as the résumés are ticked now. */
  function toSend(S: Work) {
    const { use, unread } = ctx.docs.sources(), { resumes, left } = gather(use), told = confirmedText(ctx.career.data);
    const all = told ? [...resumes, { name: CONFIRMED, text: told }] : resumes;
    const track = recordFor(trackRecord(ctx.tracker.data.jobs, ctx.docs.get), all.map((x) => x.text), S.job.title);
    return { resumes: all, track, left, scans: ctx.docs.canRead() ? unread : [] };
  }

  /** Is there a résumé to work from: one with its text, or a PDF Claude can read first? */
  const hasSource = () => { const s = ctx.docs.sources(); return s.use.length + (ctx.docs.canRead() ? s.unread.length : 0) > 0; };

  /** Has Claude read the PDFs whose text is not known yet, three at a time, once each. → { usd, failed: [names] } */
  async function readPdfs(S: Work, claude: typeof import('./claude.ts'), signal: AbortSignal) {
    const todo = ctx.docs.sources().unread, of = todo.length, failed: string[] = [];
    if (!ctx.docs.canRead()) return { usd: 0, failed: todo.map((d) => d.name) };
    let n = 0, spent = 0;
    const next = async () => {
      for (let d: Doc | undefined; (d = todo.shift());) {
        S.step = { step: 'read', n: ++n, of }; render(S);
        try { spent += await ctx.docs.readText(d, claude, { signal }); }
        catch (err) { if (signal.aborted) throw err; console.warn('Reading a PDF:', err); const paid = (err as PaidError | undefined)?.usd; if (paid) ctx.addSpend(paid); failed.push(d.name); }
      }
    };
    await Promise.all([next(), next(), next()]);
    return { usd: spent, failed };
  }

  async function start(S: Work) {
    const key = ctx.getKey();
    if (!hasSource() || !key || S.state === 'running') return;
    const ctl = new AbortController();
    Object.assign(S, { state: 'running', useOpen: undefined, step: { step: 'write', round: 1 }, error: '', ctl });
    const release = hold();
    render(S);
    const claude = await import('./claude.ts').catch(() => null);
    try {
      if (!claude) throw new Error('This part could not be loaded. Check your connection and try again.');
      const client = await claude.makeClient(key), day = localDay(), { title, companyName, url } = S.job;
      const jobText = `${title ?? ''}\n\n${S.posting}`;
      const read = await readPdfs(S, claude, ctl.signal);
      const { resumes, left } = gather(ctx.docs.sources().use);
      if (!resumes.length) throw new Error('None of your résumés could be read. Open 📄 Résumés & letters and add the text of one.');
      await ctx.career.saved();
      const told = confirmedText(ctx.career.data);
      if (told) resumes.push({ name: CONFIRMED, text: told });
      const rec = trackRecord(ctx.tracker.data.jobs, ctx.docs.get), track = recordFor(rec, resumes.map((x) => x.text), title);
      const pages = pagesOf(S), { fitPages } = await import('./resume-pdf.ts');
      const R: NonNullable<Work['R']> = await fit({
        pages, count: fitPages,
        texts: resumes.map((x) => x.text), sources: resumes, posting: S.posting,
        write: async (earlier) => {
          const r = await claude.customizeResume(client, { title, company: companyName, posting: S.posting.slice(0, 60_000), resumes, track, earlier, pages, wish: S.wish?.trim() }, { signal: ctl.signal });
          // A year you added once is there again, also when the AI leaves it out (#331).
          r.resume.education = (r.resume.education ?? []).map((line) => ctx.career.data.facts[keyOf(line)]?.text ?? line);
          // Each project with its address, as far as your files and answers give one (#566).
          r.resume = withProjectLinks(r.resume, resumes, ctx.career.data);
          return r;
        },
        score: (x) => scan({ ...x, jobText, jobUrl: url ?? undefined, day }),
        onStep: (step) => { S.step = step; render(S); },
      });
      ctx.addSpend(R.usd);
      const doc = await ctx.docs.addFile(new File([R.file], fileName(R.resume, S.job), { type: DOCX }), 'resume', { forJob: S.key, score: R.score, resume: R.resume, missing: R.missing.slice(0, 20), pages, ...R.size });
      R.usd += read.usd;
      const said = bulletsOf({ resume: R.resume });
      R.proven = track.length ? { n: said.filter((b) => { const g = rec.find(b); return g && verdictFor(rec, g, kindOf(title)) === 'better'; }).length, of: said.length } : null;
      Object.assign(S, { state: 'ready', R, doc, from: resumes.map((x) => x.name), told: false, left: [...left, ...read.failed] });
      ctx.tracker.open(S.job, 'resume');
      ctx.tracker.setDocs(S.key, { resume: doc.id });
      ctx.onChange?.();
      if (shown !== S) toast(h('span', null, `Your résumé for ${title} is ready. `, ctx.docs.saveButtons(doc, 'lk').flatMap((b): Kid[] => [b, ' '])), { ms: 8000 });
    } catch (err) {
      const paid = (err as PaidError | undefined)?.usd; if (paid) ctx.addSpend(paid);
      if ((err as Error | undefined)?.name === 'AbortError' || ctl.signal.aborted) S.state = 'need';
      else {
        // Your key never shows in an error message.
        S.state = 'error'; S.error = redact(claude ? (await claude.describeError(err)).text : (err as Error).message, [key]);
        if (shown !== S) toast(`The résumé for ${S.job.title} could not be made: ${S.error}`, { ms: 8000 });
      }
    }
    release();
    render(S);
  }

  /** The pages to ask for: what you picked here, else what this résumé or your last one was made for, else two. */
  const pagesOf = (S: Work) => S.pages ?? S.doc?.pages ?? ctx.docs.list('resume').find((d) => d.forJob && d.pages)?.pages ?? 2;
  function pagesPick(S: Work) {
    const now = pagesOf(S);
    return h('div', { class: 'fld' }, h('span', { class: 'lbl', id: 'cz-pages' }, 'Length'),
      h('span', { class: 'segs', role: 'group', 'aria-labelledby': 'cz-pages' }, [1, 2, 3].map((n) => h('button', { class: `sg sm${n === now ? ' on' : ''}`, type: 'button', 'aria-pressed': String(n === now), 'data-pages': n,
        onclick: () => { S.pages = n; render(S); dialog.querySelector<HTMLElement>(`[data-pages="${n}"]`)?.focus(); } }, n === 1 ? '1 page' : `${n} pages`))),
      h('span', { class: 'mut hint' }, 'At most this long. The AI keeps what fits the posting best, every job stays, and the text is set closer together if that is enough.'));
  }
  /** How long it came out, and what to do when that is more than you chose. */
  function lengthLine(d: Doc): Kid {
    if (!d.pages || !d.took) return null;
    const n = (x: number) => `${x} page${x === 1 ? '' : 's'}`;
    return d.took <= d.pages ? h('p', { class: 'mut' }, `${n(d.took)}, within the ${n(d.pages)} you chose.`)
      : h('p', { class: 'cz-warn', role: 'note' }, h('strong', null, `It takes ${n(d.took)}, not the ${d.pages} you chose. `), 'The AI did not get it shorter. Take out lines yourself with “Edit by hand” below, or make a new one.');
  }

  // ---------- view ----------
  const button = (text: string, onclick: () => unknown, cls = 'sg') => h('button', { class: cls, type: 'button', onclick }, text);
  /** Back to the step that says what is sent: making another one sends them again (#377). */
  const ask = (S: Work) => { S.state = 'need'; S.useOpen = undefined; render(S); dialog.querySelector<HTMLElement>('.cz-sends')?.focus(); };
  const again = (S: Work, text = 'Make a new one') => button(text, () => ask(S));
  function scoreLine(R: { score: number | null; before?: number | null }) {
    if (R.score === null) return h('p', { class: 'mut' }, 'The ATS scanner could not score this one.');
    return h('div', { class: 'cz-score' }, h('b', { class: `cz-n${R.score >= TARGET ? ' good' : ''}` }, String(R.score)), h('div', null, h('strong', null, 'ATS score out of 100'),
      h('p', { class: 'mut hint' }, `${R.before === null || R.before === undefined ? '' : `The words of your main résumé score ${R.before} for this posting, put in a Word file the same way. `}It is this scanner’s estimate of how a hiring system reads the file against the posting, not a promise from any employer.`)));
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
    return h('details', { class: 'cz-use', open: S.useOpen ?? (S.state === 'need' || S.state === 'error'), ontoggle: (e: Event & { target: HTMLDetailsElement }) => { S.useOpen = e.target.open; } }, h('summary', null, `Using ${use.length + unread.length} of your ${own.length} résumés`),
      h('ul', null, own.map((d) => h('li', null, h('label', null, h('input', { type: 'checkbox', checked: !d.off, onchange: async (e: Event & { target: HTMLInputElement }) => { await ctx.docs.setUse(d.id, e.target.checked); render(S); } }), ' ', d.name),
        d.off || d.text ? null : h('span', { class: 'mut' }, left.includes(d) ? ' · no text yet, so not used: add it in 📄 Résumés & letters' : ' · a PDF with no words in it (a scan?): ' + (ctx.docs.canRead() ? 'Claude reads it first, once' : 'only a Claude key can read it, so add its text in 📄 Résumés & letters'))))));
  }
  /** Before anything goes: which résumés, to whom, and about what it costs (#377). */
  function sendsBox(S: Work): Kid {
    const { resumes, track, left, scans } = toSend(S), { local } = activeProvider(), names = resumes.map((x) => x.name).filter((n) => n !== CONFIRMED);
    if (!names.length && !scans.length) return null;
    const also = ['the posting', resumes.length > names.length ? 'what you confirmed in your career profile' : '', track.length ? 'how often their lines were followed by an interview (counts only)' : ''].filter(Boolean);
    return h('div', { class: 'cz-need cz-sends', role: 'group', 'aria-label': 'What is sent', tabindex: '-1' },
      names.length ? h('p', null, h('strong', null, local ? `${aiName()} reads these on your own computer: ` : `Sent to ${sentTo()} with your own key: `), names.join(', '), `. With ${also.join(also.length > 2 ? ', ' : ' and ')}.`) : null,
      scans.length ? h('p', null, h('strong', null, 'Sent to Anthropic with your Claude key, to be read first: '), scans.map((d) => d.name).join(', '), `. No words could be read from ${scans.length === 1 ? 'this PDF' : 'these PDFs'} here; reading one costs well under a cent, once.`, names.length ? null : ` Its text and the posting then go to ${local ? aiName() + ' on your own computer' : sentTo()}.`) : null,
      names.length && resumes.every((x) => noContact(x.text)) ? h('p', { class: 'mut' }, `${names.length === 1 ? NO_CONTACT.replace('its text', 'your résumé') : NO_CONTACT.replace('its text', 'your résumés')} The one made from ${names.length === 1 ? 'it' : 'them'} will have none either: add them in 📄 Résumés & letters first.`) : null,
      left.length ? h('p', { class: 'mut' }, `Too much to send at once, so left out: ${left.join(', ')}.`) : null,
      h('p', { class: 'mut hint' }, 'Nothing is sent until you press the button, and nothing of it goes to Borderless. ', h('span', { class: 'cz-est' })));
  }
  /** Fills in the expected cost; the prices come with the AI code. */
  async function price(S: Work) {
    const ai = await import('./claude.ts').catch(() => null), el = dialog.querySelector('.cz-est');
    if (!ai || !el || shown !== S) return;
    const { resumes, track } = toSend(S), c = roughCost(ai, { resumes, track, posting: S.posting.slice(0, 60_000) });
    el.textContent = activeProvider().local ? 'It costs nothing: the model runs on your computer.' : c ? `A rough estimate: ${usd(c.one)} for one round, ${usd(c.all)} if it takes all three.` : 'What it costs is not known: this model has no price in ✦ AI settings.';
  }
  const fromLine = (S: Work) => (S.from ? h('p', { class: 'mut' }, ((own) => (own.length === 1 ? `Made from ${own[0]}` : `Made from ${own.length} different résumés of yours`))(S.from.filter((n) => n !== CONFIRMED)), S.from.includes(CONFIRMED) ? ' and what you confirmed here.' : '.', S.left?.length ? ` Not used, because ${S.left.length === 1 ? 'it' : 'they'} could not be read or did not fit: ${S.left.join(', ')}.` : '') : null);
  /** The résumé as its page, to read and to change by hand; a change is scored again, which is free. */
  function pageOf(S: Work, d: Doc): HTMLElement {
    if (S.page?.id !== d.id) S.page = { id: d.id, el: paperBox(d, { docs: ctx.docs, onSaved: (saved) => { rescore(S, saved); } }) };
    return S.page.el;
  }
  async function rescore(S: Work, doc: Doc) {
    const n = S.changes = (S.changes ?? 0) + 1, { resume } = doc;
    S.doc = doc; S.rescoring = true;
    ctx.onWork?.(S.job, 'edit');
    if (S.R && resume) { const texts = [...ctx.docs.sources().use.map((d) => d.text), confirmedText(ctx.career.data)]; S.R.extra = notInResume(resume, texts.join('\n\n'), S.posting, texts, ctx.docs.sources().use); }
    render(S);
    if (resume && S.posting.trim()) {
      const file = resumeDocx(resume, doc.tight), { title, url } = S.job;
      const r = await scan({ file, jobText: `${title ?? ''}\n\n${S.posting}`, jobUrl: url ?? undefined, day: localDay() }).catch((err) => { console.warn('ATS scan:', err); return null; });
      // Not if it was changed again meanwhile.
      if (n !== S.changes) return;
      if (r) { await ctx.docs.setScore(doc.id, r.score); S.doc = ctx.docs.get(doc.id) ?? S.doc; if (S.R) S.R.score = r.score; }
    }
    S.rescoring = false; render(S);
  }
  /** What the posting asks for and your résumés do not show, to be answered yes or no (#333). */
  function questions(S: Work): Kid {
    const all = [...new Set((S.R?.missing ?? S.doc?.missing ?? []).map((x) => x.trim()).filter(Boolean))].slice(0, 12);
    if (!all.length) return null;
    const C = ctx.career.data, rows = all.map((name) => ({ name, a: answerFor(C, name) })), left = rows.filter((r) => !r.a).length;
    const answer = async (name: string, have: boolean) => { await ctx.career.setSkill(name, { have }); if (have) S.told = true; render(S); dialog.querySelector<HTMLElement>(have ? `[data-where="${CSS.escape(name)}"]` : `[data-ask="${CSS.escape(name)}"]`)?.focus(); };
    return h('section', { class: 'cz-ask' }, h('h3', { class: 'h' }, 'Have you done any of these?'),
      h('p', { class: 'mut hint' }, 'The posting asks for them, and your résumés do not show them. Say yes only where it is true: it is added to your skills profile and can go in this résumé and later ones. A no is remembered and never written in a résumé.'),
      h('ul', null, rows.map(({ name, a }) => h('li', null,
        h('div', { class: 'cz-q' }, h('span', null, name), h('span', { class: 'segs', role: 'group', 'aria-label': name },
          h('button', { class: `sg sm${a?.have ? ' on' : ''}`, type: 'button', 'aria-pressed': String(!!a?.have), onclick: () => answer(name, true) }, 'Yes'),
          h('button', { class: `sg sm${a && !a.have ? ' on' : ''}`, type: 'button', 'data-ask': name, 'aria-pressed': String(!!a && !a.have), onclick: () => answer(name, false) }, 'No'))),
        a?.have ? h('input', { class: 'inp', type: 'text', maxlength: 600, value: a.where ?? '', 'data-where': name, 'aria-label': `Where you did it, and what: ${name}`, placeholder: 'Which job, and what did you do with it? Without this it only goes in the skills list.',
          onchange: async (e: Event & { target: HTMLInputElement }) => { await ctx.career.setSkill(a.name, { have: true, where: e.target.value }); S.told = true; } }) : null))),
      rows.some((r) => r.a?.have) && S.posting.trim() && ctx.getKey() && hasSource() ? h('div', { class: 'row' }, button('Make it again with these', () => ask(S), S.told ? 'sg on' : 'sg')) : left ? null : h('p', { class: 'mut hint' }, 'Nothing here to add, then. The score says how the file matches the posting, not whether you should apply.'));
  }
  /** Training or a degree with no year: many forms and scanners ask for one (#331). */
  function years(S: Work): Kid {
    const r = S.doc?.resume, todo = r ? undated(r, [...ctx.docs.sources().use.map((d) => d.text), confirmedText(ctx.career.data)]) : [];
    return todo.length ? h('section', { class: 'cz-ask' }, h('h3', { class: 'h' }, 'No year given'), h('ul', null, todo.map(({ i, line, year }) => {
      const inp = h('input', { class: 'inp yr', type: 'text', inputmode: 'numeric', maxlength: 4, value: year, 'aria-label': `Year of ${line}`, placeholder: 'Year' });
      return h('li', null, h('form', { class: 'cz-q', onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
        if (!/^(?:19|20)\d\d$/.test(inp.value.trim())) { inp.focus(); return; }
        const d = S.doc && ctx.docs.get(S.doc.id), resume = d?.resume && structuredClone(d.resume), dated = `${line.replace(/[\s,.]+$/, '')}, ${inp.value.trim()}`;
        if (!d || !resume || resume.education[i] !== line) return;
        resume.education[i] = dated;
        await ctx.career.setFact(line, dated);
        const saved = await ctx.docs.saveParts(d.id, { resume });
        S.page = undefined; rescore(S, saved);
      } }, h('span', null, line), h('span', null, inp, ' ', h('button', { class: 'sg sm', type: 'submit' }, 'Add the year'))));
    })), h('p', { class: 'mut hint' }, todo.some((x) => x.year) ? 'The year is from another résumé of yours. Once added, later résumés have it too.' : 'None of your résumés gives one. Once added, later résumés have it too.')) : null;
  }
  /** The projects in it and where each one links to (#566). One whose address is not sure has no link, and can get it here; a link that is wrong can go. */
  function projects(S: Work): Kid {
    const r = S.doc?.resume, all = r ? projectsIn(r) : [], links = r?.links ?? [], mine: Source[] = ctx.docs.sources().use;
    const rows = all.filter((p) => !p.shown).map((p) => { const told = toldAddress(ctx.career.data, p.name), url = links.find((l) => l.text === p.name)?.url ?? null; return { name: p.name, url, told, maybe: told ? null : maybeAddress(p.name, mine) }; });
    if (!rows.length) return null;
    /** url: null for no link, which is remembered too, so that it does not come back by itself. */
    const save = async (name: string, url: string | null) => {
      const d = S.doc && ctx.docs.get(S.doc.id), resume = d?.resume && structuredClone(d.resume);
      if (!d || !resume) return;
      await ctx.career.setFact(...(url ? addressFact(name, url) : noAddressFact(name)));
      resume.links = [...(resume.links ?? []).filter((l) => l.text !== name), ...(url ? [{ text: name, url }] : [])];
      const saved = await ctx.docs.saveParts(d.id, { resume });
      S.page = undefined; S.changing = undefined; rescore(S, saved);
    };
    const button = (text: string, label: string, onclick: () => unknown) => h('button', { class: 'lk', type: 'button', 'aria-label': label, onclick }, text);
    const change = (name: string) => { S.changing = name; render(S); dialog.querySelector<HTMLElement>('.cz-url')?.focus(); };
    const none = rows.filter((x) => !x.url && !x.told).length, one = none === 1;
    return h('section', { class: 'cz-ask', 'aria-label': 'Links to your projects' }, h('h3', { class: 'h' }, 'Links to your projects'),
      none ? h('p', { class: 'mut hint' }, `The ${one ? 'address of one project is' : `addresses of ${none} projects are`} not sure from your résumés, so ${one ? 'it has' : 'they have'} no link. Add ${one ? 'it' : 'them'} here, and later résumés have ${one ? 'it' : 'them'} too.`) : null,
      h('ul', null, rows.map(({ name, url, told, maybe }) => {
        if ((url || told === 'none') && S.changing !== name) return h('li', null, h('div', { class: 'cz-q' }, h('span', null, `${name}: `, url ? ext(url, url) : h('span', { class: 'mut' }, 'no link, as you said')),
          h('span', null, button(url ? 'Change' : 'Add one', `${url ? 'Change' : 'Add'} the address of ${name}`, () => change(name)), url ? [' · ', button('Remove', `Remove the link of ${name}`, () => save(name, null))] : null)));
        const said = h('p', { class: 'err', role: 'alert' }), had = told && told !== 'none' ? told : null, inp = h('input', { class: 'inp cz-url', type: 'text', inputmode: 'url', autocomplete: 'off', value: url ?? had ?? maybe ?? '', 'aria-label': `Web address of ${name}`, placeholder: 'https://' });
        return h('li', null, h('form', { onsubmit: async (e: SubmitEvent) => {
          e.preventDefault();
          const to = webUrl(inp.value);
          if (to && addressFact(name, to)[1].length <= 300) { await save(name, to); return; }
          said.textContent = to ? 'That address is too long to keep.' : 'Type a web address, like example.com/project.'; inp.focus();
        } }, h('div', { class: 'cz-q' }, h('span', null, name, url || told === 'none' ? null : h('span', { class: 'mut' }, had ? ' · the address you gave before, not in this résumé yet' : maybe ? ' · this address stands with it in your résumé. Is it the project’s own?' : ' · address not known')),
          h('span', null, told || url ? null : [button('It has none', `${name} has no address`, () => save(name, null)), ' '], h('button', { class: 'sg sm', type: 'submit' }, url ? 'Save the address' : !url && maybe && !had ? 'Yes, link to it' : 'Add the address'))), inp, said));
      })));
  }
  function body(S: Work): Kid {
    if (S.state === 'loading') return h('p', { class: 'mut', role: 'status' }, 'Loading…');
    if (S.state === 'running') {
      const now: Step = S.step ?? { step: 'write', round: 1 }, { step, round, score, n, of } = now, reading = step === 'read';
      return h('div', { class: 'cz-run' }, h('span', { class: 'cz-spin', 'aria-hidden': 'true' }), h('div', null,
        h('p', { role: 'status' }, h('strong', null, reading ? `Claude is reading your PDF résumés, ${n} of ${of}…` : step === 'score' ? 'Scoring the file against the posting…' : round === 1 ? aiName() + ' is writing your résumé for this posting…' : aiName() + ' is improving the draft…')),
        h('p', { class: 'mut' }, `${reading ? 'Only the first time: their text is kept in this browser' : `Round ${round} of up to ${ROUNDS}${score === null || score === undefined ? '' : ` · last score ${score}, aiming for ${TARGET}`}`}. You can close this and carry on; a message tells you when it is ready.`),
        button('Stop', () => { S.ctl?.abort(); })));
    }
    if ((S.state === 'ready' || S.state === 'made') && S.doc) {
      const d = S.doc;
      const R = S.R ? { score: S.R.score, before: S.R.before } : typeof d.score === 'number' ? { score: d.score } : null;
      return [
        h('div', { class: 'cz-ready' }, h('p', { role: 'status' }, h('strong', null, S.state === 'ready' ? 'Your résumé is ready.' : `You made one for this role on ${fmtDay(d.addedAt)}.`)), h('div', { class: 'row' }, ctx.docs.saveButtons(d, 'sg on')),
          d.resume ? h('p', { class: 'mut hint' }, 'Same words in both. Send the one the employer asks for; if they don’t say, Word is the one that was scored.') : null),
        S.rescoring ? h('p', { class: 'mut', role: 'status' }, 'Scoring your changes…') : R ? scoreLine(R) : null,
        lengthLine(d),
        S.R?.extra.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Check these before you send it. '), 'Your résumés do not say: ', S.R.extra.join('; '), '.') : null,
        S.R?.proven?.n ? h('p', null, h('strong', null, `${S.R.proven.n} of its ${S.R.proven.of} bullets`), ` ${S.R.proven.n === 1 ? 'has' : 'have'} come before interviews more often than your others. See Applications → What works.`) : null,
        S.R?.conflicts.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Your résumés disagree. '), 'This one follows your main résumé. ', h('ul', null, S.R.conflicts.map((x) => h('li', null, x)))) : null,
        S.R && S.R.score !== null && S.R.score < TARGET ? h('p', null, `It stopped at ${S.R.score} after ${S.R.rounds} round${S.R.rounds === 1 ? '' : 's'}: going higher would mean claiming things your résumés do not show${d.pages ? ', or more pages' : ''}. If they leave something out, say so here.`) : null,
        questions(S), years(S), projects(S),
        d.text ? discCard(d.text, S.folds ??= new Set(), { posting: S.posting, ...(S.posting.trim() && ctx.getKey() && hasSource() ? { onWish: (wish: string) => { S.wish = wish; ask(S); } } : {}) }) : null,
        d.resume ? h('section', { class: 'cz-page', 'aria-label': 'Read it before you send it' }, h('h3', { class: 'h' }, 'Read it before you send it'), pageOf(S, d))
          : h('details', { class: 'cz-text', open: S.state === 'ready' }, h('summary', null, 'Read it before you send it'), h('pre', { tabindex: '0' }, d.text ?? '')),
        fromLine(S), basePick(S), usePick(S),
        h('div', { class: 'row' }, ctx.openCover ? button('Write a cover letter too', () => { close(); ctx.openCover?.(S.job); }) : null, button('Put it beside the posting', () => { close(); ctx.openWork(S.job); }), S.posting.trim() && ctx.getKey() && hasSource() ? again(S) : null,
          h('span', { class: 'mut hint' }, `${S.R ? `Cost ${usd(S.R.usd)}. ` : ''}Kept in 📄 Résumés & letters, in this browser only, and set as the résumé for this role.`)),
      ];
    }
    const has = hasSource(), key = ctx.getKey();
    const paste = h('textarea', { class: 'inp', id: 'cz-post', rows: '8', placeholder: 'Paste the job description here', oninput: () => { S.posting = paste.value; go.disabled = !ready(); price(S); }, onchange: () => { if (!S.read) ctx.keepPosting?.(S.job, paste.value); } });
    paste.value = S.posting;
    const ready = () => !!(key && has && S.posting.trim());
    const wish = h('textarea', { class: 'inp', id: 'cz-wish', rows: '2', maxlength: 400, placeholder: 'Optional. For example: more of my planning', oninput: () => { S.wish = wish.value; } });
    wish.value = S.wish ?? '';
    const go = button('Customize my résumé', () => start(S), 'sg on');
    go.disabled = !ready();
    if (key && has) price(S);
    return [
      S.error ? h('p', { class: 'err', role: 'alert' }, S.error) : null,
      h('p', null, aiName() + ' reads the résumés you choose and writes one for this posting from what fits best, using only what they already say. An ATS scanner scores the file, and the AI improves it, up to three rounds, aiming for 90. You get it as Word or PDF, to check and send.'),
      key ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs your own AI key. '), 'The key stays in this browser. Your résumés and the posting go to the AI service you choose (Anthropic for Claude), not to Borderless.'), button('Add your AI key', () => { close(); ctx.openKey(); })),
      has ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs a résumé of yours. '), ctx.docs.sources().left.length ? 'The one you added has no text yet: open it and press “Add its text”.' : 'Add the ones you have, as PDF, Word or text. The more you add, the more there is to choose from.'), button('📄 Résumés & letters', () => { close(); ctx.docs.open(); })),
      basePick(S), usePick(S), pagesPick(S), key ? sendsBox(S) : null,
      h('label', { class: 'fld', for: 'cz-post' }, h('span', { class: 'lbl' }, 'The job description'), paste), S.read ? null : besidePaste(S.job, ctx.careersOf?.(S.job)),
      h('label', { class: 'fld', for: 'cz-wish' }, h('span', { class: 'lbl' }, 'Anything it should bring out?'), wish, h('span', { class: 'mut hint' }, 'Sent with the posting. It chooses among what your résumés say: nothing is added that they do not.')),
      h('div', { class: 'row' }, go, S.doc ? button('Back to the one you made', () => { S.state = S.R ? 'ready' : 'made'; S.error = ''; render(S); }) : null),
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
