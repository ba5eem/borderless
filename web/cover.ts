// A cover letter for one posting (#335), written from your résumés, the letters you sent before and the
// posting, with your own AI key; or started from a blank page without one. Either way it ends as a page you
// change by hand (paper.ts) and download as Word or PDF. Kept in Résumés & letters, as the letter of this role.

import { confirmedText, CONFIRMED } from './career.ts';
import { h, usd, fmtDay } from './dom.ts';
import { capitalNouns, mentions, unnamed } from './mentions.ts';
import { hold } from './modes.ts';
import { jobKey } from './tracker.ts';
import { letterDocx, letterText, DOCX } from './resume-file.ts';
import { paperBox } from './paper.ts';
import { besidePaste } from './posting-link.ts';
import { skillsIn, SKILL_BY_KEY } from './skillwords.ts';
import { aiName, sentTo } from './llm/providers.ts';
import { toast } from './toast.ts';
import type { CareerStore } from './career.ts';
import type { CoverAsk, NamedText, PaidError } from './claude.ts';
import type { Documents } from './documents.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';
import type { Doc, Job, LetterParts, PostingDetail } from './types.ts';

/** Earlier letters the AI reads for how you write: the newest few say it as well as all of them. */
export const SAMPLES = 5;

const numbers = (s: string) => (s.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]+$/, '').replace(/,/g, ''));
const day = (d = new Date()) => d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

// ---------- what you have not done (#579) ----------

// A sentence is taken out only when it is you who says it of yourself, in one of a few plain forms ("I have no experience
// with …", "I have not used X"). "I trained 40 colleagues who had no experience with SQL" is what you did, and a rule of
// words cannot always tell: whatever else sounds like a gap stays in the letter and is pointed out to you.
const THING = String.raw`(?:experience|exposure|background|knowledge|familiarity|training|expertise|certifications?|qualifications?|skills?|degree)`;
const SOFT = String.raw`(?:(?:also|currently|still|yet|as yet|personally|really|simply|honestly)\s+)*`;
/** What may follow, to the end: "with Kubernetes in production", and not "that I did not use". */
const AFTER = String.raw`(?:\s+(?:with|in|of|using|on|as|at|yet|so far)\b(?!.*\b(?:when|until|before|but|who|that|which|because|so|without|than)\b).*)?$`;
const OF_ME = [
  String.raw`^I\s+${SOFT}(?:have|hold|possess|bring)\s+${SOFT}(?:(?:only|very)\s+)?(?:no|little|limited|minimal)\s+(?:[\w-]+\s+){0,3}?${THING}${AFTER}`,
  String.raw`^I\s+${SOFT}(?:do not|don't|may not|might not)\s+${SOFT}(?:have|hold|possess|bring)\s+(?:(?!(?:gaps?|lack|doubts?|with|without|in|for|from|who)\b)[\w+.#-]+\s+){0,6}?(?:${THING}|years)${AFTER}`,
  String.raw`^I\s+${SOFT}lack\s+(?:[\w+.#-]+\s+){0,4}?${THING}${AFTER}`,
  String.raw`^my\s+(?:[\w+.#-]+\s+){0,3}?${THING}\s+(?:(?:with|in|of)\s+[\w+.# -]+?\s+)?is\s+(?:(?:still|rather|quite|fairly|very)\s+)?(?:limited|minimal|thin|weak)$`,
  String.raw`^I\s+(?:(?:must|have to|want to)\s+)?apologi[sz]e\s+for\s+(?:(?:the|a|any|my)\s+)?(?:gaps?|lack|limited|missing|not having)\b`,
].map((x) => new RegExp(x, 'i'));
/** The same, but only of a tool or a name: "I have never worked with Terraform", not "… with a nicer team". */
const OF_ME_AND = [
  String.raw`^I\s+${SOFT}(?:have\s+not|haven't|have\s+never|'ve\s+never|'ve\s+not|never)\s+${SOFT}(?:used|worked\s+(?:with|in|on)|written|touched|tried)\s+(.+)$`,
  String.raw`^I(?:\s+am|'m)\s+(?:not\s+(?:yet\s+)?(?:an?\s+)?|less\s+)(?:expert|experienced|familiar|proficient|skilled|certified|trained|fluent)\s+(?:in|with|on)\s+(.+)$`,
  String.raw`^I\s+have\s+yet\s+to\s+(?:work\s+(?:with|in|on)|use|learn|try|touch)\s+(.+)$`,
  String.raw`^(.+?)\s+is\s+(?:(?:still|all)\s+)?new\s+to\s+me$`,
].map((x) => new RegExp(x, 'i'));
/** "Despite my lack of …": only what comes after such a word. */
const DESPITE = new RegExp(String.raw`^(?:my|the)\s+(?:lack\s+of|limited|little|missing)\s+(?:[\w+.#-]+\s+){0,4}?${THING}${AFTER}|^(?:having\s+(?:no|little|limited)|not\s+having(?:\s+any)?)\s+(?:[\w+.#-]+\s+){0,4}?${THING}${AFTER}`, 'i');
const isName = (x: string) => !/\b(?:when|until|without|who|that|which|than|outside|as|since|because|not)\b|[,;]/i.test(x) && (/^(?:the\s+)?\p{Lu}/u.test(x) || skillsIn('', x).length > 0);
/** Words before the point: "Unfortunately, …", "I must admit that …". */
const LEAD = /^(?:(?:unfortunately|honestly|admittedly|to be honest|however|but|yet|and|so),?\s+|I\s+(?:must|should|want to|have to)\s+(?:be\s+(?:honest|clear|open)|admit|say|confess)(?:\s+that)?,?\s+|you\s+(?:may|will|might)\s+(?:notice|see)\s+(?:that\s+)?)+/i;
const plainly = (c: string) => c.replace(/[’‘]/g, "'").replace(/[.!?\s]+$/, '').replace(LEAD, '').trim();
/** You say of yourself that you lack something, and no more than that. */
function lacks(part: string): boolean {
  const c = plainly(part);
  return OF_ME.some((re) => re.test(c)) || OF_ME_AND.some((re) => { const m = re.exec(c); return !!m?.[1] && isName(m[1]); });
}
// What only sounds like a gap: of you or of somebody else, this cannot say.
const SOUNDS = new RegExp(String.raw`\b(?:(?:lack|lacking|no|little|limited|minimal|without(?:\s+any)?|not having(?:\s+any)?)\s+(?:of\s+)?(?:[\w-]+\s+){0,3}?${THING}(?!\s+(?:data|checks?|budget|material))|(?:not|n't|never|yet to)\s+(?:[\w-]+\s+){0,3}?(?:used?|worked?|have|held|hold|know|expert|experienced|familiar|proficient|skilled|certified|trained|qualified)|less (?:familiar|experienced)|still learning|(?:need|have) to learn|(?<!not )new to me|gaps? in my (?:experience|knowledge|skills?|cv|r[ée]sum[ée]|background|work history))\b|\b${THING}\s+(?:(?:with|in|of)\s+[\w+.# -]+?\s+)?is\s+(?:(?:still|rather|quite)\s+)?(?:limited|minimal|thin|weak)\b`, 'i');
/** What makes such words no gap of yours: somebody else they are about, or a turn of phrase. */
const OTHERS = /\b(?:who|whom|whose|for|because|our|we|they|their|them|people|users?|customers?|clients?|colleagues?|teams?|hires?|many|trained|taught|mentor\w*)\b|\b(?:not|n't)\s+(?:only|just|merely|simply|have to|need)\b|\bno\s+(?:doubt|longer|downtime)\b/i;
const sounds = (s: string) => { const c = s.replace(/[’‘]/g, "'"), m = SOUNDS.exec(c); return !!m && !OTHERS.test(c.slice(0, m.index + m[0].length)); };

const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?=[\p{Lu}\d“"])/u);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A sentence without what it says you lack, and the words that went. A fact in the same sentence stays; where the two cannot be told apart, all of it does. */
function withoutGap(s: string): { rest: string; cut: string } | null {
  if (lacks(s)) return { rest: '', cut: s };
  // "Although I have not used X, I …"
  const granted = /^((?:although|though|even though|even if|while|whilst|whereas|as|since|because|despite|in spite of)\s+(.+?)),\s+((?:I|my)\b.+)$/iu.exec(s);
  if (granted?.[1] && granted[2] && granted[3] && (lacks(granted[2]) || DESPITE.test(plainly(granted[2])))) return lacks(granted[3]) ? { rest: '', cut: s } : { rest: upper(granted[3]), cut: granted[1] };
  // "I run X, but I have not used Y", and the other way round.
  for (const m of s.matchAll(/[,;]?\s+(?:but|and|so|though|although|however|while)\s+(?=(?:I|my)\b)/giu)) {
    const first = s.slice(0, m.index), second = s.slice(m.index + m[0].length);
    if (lacks(second)) return lacks(first) ? { rest: '', cut: s } : { rest: `${first}.`, cut: second };
    if (lacks(first)) return { rest: upper(second), cut: first };
  }
  return null;
}
/** The parts of your note that ask the letter to speak of a gap. "Don't mention my gap" is not one. */
function gapsAskedFor(notes: string): string {
  const silence = /\b(?:do not|don['’]t|never|avoid|no need to|without|leave out|skip)\s+(?:[\w-]+\s+){0,2}?(?:mention|say|writ|bring|talk|includ|apologi|stat|tell|admit|explain|nam|point|my|the|any)/i;
  const asks = /\b(?:gaps?|career break|lack|unemployed|out of work|laid off|(?:still|am|['’]m) learning|new to|no (?:[\w-]+\s+){0,3}?experience|(?:not|n['’]t|never)\s+(?:[\w-]+\s+){0,3}?(?:use|used|know|have|had|work|worked|done|hold|held))\b/i;
  return sentences(notes.replace(/\n+/g, '. ')).filter((s) => !silence.test(s) && (asks.test(s) || sounds(s) || !!withoutGap(s))).join(' ');
}
/**
 * Text without what you say you lack, unless your own note speaks of it: that is your choice. cut: the words that went. look: sentences left
 * in that may say it too. Taking things out never leaves a letter empty: then they all stay, to look at. Pure.
 */
export function withoutGaps(body: string[], { notes = '' }: { notes?: string } = {}): { body: string[]; cut: string[]; look: string[] } {
  const asked = gapsAskedFor(notes), named = new Set(skillsIn('', asked).map(([k]) => k)), noted = mentions(notes), cut: string[] = [], look: string[] = [];
  /** Whether it is the gap the note speaks of, and not another one. */
  const wanted = (s: string) => { const about = skillsIn('', s); return !!asked && (about.length ? about.every(([k]) => named.has(k)) : !unnamed(s, noted).length); };
  const out = body.map((p) => sentences(p).map((s) => {
    const x = wanted(s) ? null : withoutGap(s), rest = x ? x.rest : s;
    if (x) cut.push(x.cut);
    if (rest && sounds(rest) && !wanted(rest)) look.push(rest);
    return rest;
  }).filter(Boolean).join(' ')).filter(Boolean);
  return cut.length && !out.length ? { body, cut: [], look: body.flatMap(sentences) } : { body: out, cut, look };
}

/** The parts of a letter, trimmed and dated, with what the AI left out filled in. */
function partsOf(x: Partial<LetterParts>, company: string | null, today: string): LetterParts {
  const t = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim(), list = (v: unknown) => (Array.isArray(v) ? v : []).map(t).filter(Boolean);
  return { name: t(x.name), contact: list(x.contact), date: today, to: list(x.to).length ? list(x.to) : [t(company)].filter(Boolean),
    greeting: t(x.greeting) || `Dear ${company ? `${company} team` : 'hiring team'},`, body: list(x.body), closing: t(x.closing) || 'Kind regards,' };
}
/** The AI's letter made safe to keep: see withoutGaps for what is taken out (cut) and what you are asked to look at (look). Pure. */
export function letterOf(x: Partial<LetterParts>, { company = '', notes = '', today = day() }: { company?: string | null; notes?: string; today?: string } = {}): { letter: LetterParts; cut: string[]; look: string[] } {
  const letter = partsOf(x, company, today), { body, cut, look } = withoutGaps(letter.body, { notes });
  return { letter: { ...letter, body }, cut, look };
}

// ---------- what nothing you gave it says ----------

const COUNT = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
/** "Ten years", "a dozen years": a count of years in words, as the number. */
const yearsInWords = (s: string) => [...s.matchAll(new RegExp(String.raw`\b(${COUNT.slice(1).join('|')}|a dozen)[\s-]+(?:[\w-]+\s+)?years?\b`, 'gi'))].map((m) => String((COUNT.indexOf((m[1] ?? '').toLowerCase()) + 1) || 12));
/** The number a posting goes by, which a letter may name: four digits or more, so never a count of years. */
const ownNumber = (posting: string) => new Set([...posting.matchAll(/\b(?:req(?:uisition)?|ref(?:erence)?|(?:job|posting|vacancy|position)\s*(?:id|no|nr|number|code|ref\w*|#))\b[\s.:#-]*(?:id|no|nr|number|code)?[\s.:#-]*((?:[a-z]{1,4}-?)?\d[\d-]{3,})/gi)].flatMap((m) => numbers((m[1] ?? ''))));
/** Written with a capital, and claiming nothing. */
const EVERYDAY = /^(?:APIs?|English|European?|Europe|Internet|(?:CE|E|P|C|M)S?T|UTC|GMT|CEO|CTO|HR)$/;
const ONLY_THEIRS = ' (only the posting says it)';
/** Whether a sentence says of you what its name stands for, and not something about them. before: what comes ahead of the name. */
function saidOfYou(sentence: string, name: string): boolean {
  const before = sentence.slice(0, Math.max(0, sentence.indexOf(name)));
  return /\b(?:years|worked|time|career|employed|served)\b[^.]*\b(?:at|for|with|from|in)\s+(?:the\s+)?$/i.test(before)
    || (/\b(?:I|my|me)\b/i.test(before) && !/\b(?:you|your|would|will|want|hope|interested|drawn|apply|applying|like|read|saw|see|notice|noticed|asks?|join|joining)\b|['’](?:d|ll)\b/i.test(sentence));
}
/**
 * What a letter says that nothing you gave it does (sources: your files, letters, answers and note): numbers, skills, and the names of
 * employers, titles and people. The posting was written by others, and it can hold orders to the AI, so what only it says is pointed out
 * too: a number always, apart from the one the posting goes by, and a name when the letter says it of you. Pure.
 */
export function notInSources(l: LetterParts, sources: string[], { posting = '', company = '', title = '' }: { posting?: string; company?: string | null; title?: string | null } = {}): string[] {
  const own = sources.join('\n'), text = l.body.join('\n'), out: string[] = [];
  const mine = new Set([...numbers(own), ...yearsInWords(own)]), asked = new Set([...numbers(posting), ...yearsInWords(posting)]), theirNumber = ownNumber(posting), years = new Set([...yearsInWords(text), ...[...text.matchAll(/(\d+)\+?[\s-]+(?:[\w-]+\s+)?years?\b/gi)].map((m) => (m[1] ?? ''))]);
  for (const n of new Set([...numbers(text), ...yearsInWords(text)])) {
    if (mine.has(n) || theirNumber.has(n) || (numbers(title ?? '').includes(n) && !years.has(n))) continue;
    out.push(`the number ${n}${asked.has(n) ? ONLY_THEIRS : ''}`);
  }
  const have = new Set(skillsIn('', own).map(([k]) => k)), fresh = new Set(skillsIn('', text).filter(([k]) => !have.has(k)).map(([k]) => k));
  for (const k of fresh) out.push(`the skill ${SKILL_BY_KEY.get(k)?.label ?? k}`);
  const yours = mentions(own), job = mentions(`${company ?? ''}\n${title ?? ''}`), theirs = mentions(posting), nouns = capitalNouns(`${text}\n${posting}`), said = new Set<string>();
  const add = (w: string, what: string) => { if (!said.has(w)) { said.add(w); out.push(what); } };
  for (const s of l.body.flatMap(sentences)) for (const w of unnamed(s, (x) => yours(x) || job(x), { nouns })) {
    if (EVERYDAY.test(w) || skillsIn('', w).some(([k]) => fresh.has(k))) continue; // no claim, or said above
    if (!theirs(w)) add(w, `“${w}”`); else if (saidOfYou(s, w)) add(w, `“${w}”${ONLY_THEIRS}`);
  }
  // Who it goes to, and who it is from.
  const anyone = (x: string) => yours(x) || job(x) || theirs(x), office = /\b(?:dear|hello|hi|hiring|team|managers?|recruit\w*|people|talent|acquisition|department|human|resources|sir|madam|hr|committee|selection|to whom it may concern|m[rs]s?|dr)\b\.?/gi;
  for (const line of [l.greeting, ...l.to]) for (const w of unnamed(`to ${line.replace(office, ' ')}`, anyone)) add(w, `“${w}”, who it is written to`);
  if (l.name && !yours(l.name)) out.push(`the name “${l.name}”`);
  const plain = (x: string) => x.toLowerCase().replace(/^https?:\/\/(?:www\.)?|[^\p{L}\p{N}@]/gu, ''), known = plain(own);
  for (const c of l.contact.flatMap((x) => x.split(/[,|·•]/)).map((x) => x.trim())) if (plain(c) && !known.includes(plain(c))) out.push(`“${c}” in your contact details`);
  return out;
}
/** A letter to fill in yourself: your name and details from your résumé, the rest as short hints. Pure. */
export function blankLetter(resume: Pick<Doc, 'text' | 'resume'> | null, job: Pick<Job, 'title' | 'companyName'>, today = day()): LetterParts {
  const rows = String(resume?.text ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  const name = resume?.resume?.name ?? (rows[0] && /^[\p{L}][\p{L}’'. -]{2,60}$/u.test(rows[0]) ? rows[0] : ''), mail = /[\w.+-]+@[\w-]+\.[\w.-]+/.exec(rows.slice(0, 8).join(' '))?.[0];
  // Not through withoutGaps: a job can be called "Assistant, No Experience Required".
  return partsOf({ name, contact: resume?.resume?.contact ?? (mail ? [mail] : []), body: [
    `The ${job.title ?? 'role'} role: say here the most relevant thing you have done for it, and what came of it.`,
    'Then one more example from your work that answers what the posting asks for most.',
    `I would be glad to talk about how I can help${job.companyName ? ` ${job.companyName}` : ''}.`] }, job.companyName ?? null, today);
}

export interface CoverContext {
  docs: Pick<Documents, 'load' | 'list' | 'get' | 'sources' | 'addFile' | 'saveParts' | 'saveButtons' | 'open'>;
  tracker: Pick<Tracker, 'get' | 'open' | 'setDocs'>;
  career: CareerStore;
  getKey(): string;
  addSpend(usd: number): unknown;
  openKey(): unknown;
  /** A posting's words from the workspace, when there are any. */
  postingOf?(key: string): Promise<string>;
  /** Keeps what you pasted, for every box that asks for it (#567). */
  keepPosting?(job: Job, text: string): void;
  /** Where the employer lists its roles, when the posting's own page is not known. */
  careersOf?(job: Job): string | null;
}
export type Cover = ReturnType<typeof createCover>;
interface Work {
  key: string;
  job: Job;
  state: 'loading' | 'ask' | 'running' | 'done';
  posting: string;
  /** The posting was read here, so it is not one you have to paste. */
  read?: boolean;
  resumeId: string | null;
  /** The earlier letters to learn from, by id. */
  use: Set<string>;
  notes: string;
  error: string;
  doc?: Doc | null;
  /** What nothing you gave it says. */
  extra: string[];
  /** What was left out of it, because it said what you lack. */
  cut: string[];
  /** What is still in it and may say what you lack. */
  look: string[];
  paid?: number;
  ctl?: AbortController;
  page?: { id: string; el: HTMLElement };
  blank?: boolean;
}

export function createCover(ctx: CoverContext) {
  const dialog = h('dialog', { class: 'settings customize cover', 'aria-label': 'Cover letter' });
  const all = new Map<string, Work>();
  let shown: Work | null = null, est = 0, priced = 0;
  const close = () => dialog.close();
  const button = (text: string, onclick: () => unknown, cls = 'sg') => h('button', { class: cls, type: 'button', onclick }, text);
  dialog.addEventListener('close', () => { shown = null; });
  const earlier = (S: Work) => ctx.docs.list('cover').filter((d) => d.text && d.forJob !== S.key);

  async function open(job: Job) {
    const key = jobKey(job);
    let S = all.get(key);
    if (!S) all.set(key, S = { key, job, state: 'loading', posting: job.jd ?? '', resumeId: null, use: new Set(), notes: '', error: '', extra: [], cut: [], look: [] });
    shown = S;
    render();
    if (!dialog.open) dialog.showModal();
    if (S.state === 'loading') await prepare(S);
  }
  async function prepare(S: Work) {
    await Promise.all([ctx.docs.load(), ctx.career.load()]);
    const { job } = S;
    if (!S.posting && job.id != null && !job.source) {
      try { const r = await fetch(`/api/postings/${encodeURIComponent(job.id)}`); if (r.ok) { const p = (await r.json()) as PostingDetail; S.posting = p.description ?? ''; S.job = { ...job, url: job.url ?? p.url }; } } catch { /* you can paste it */ }
    }
    S.read = !!S.posting;
    S.posting ||= await ctx.postingOf?.(S.key) ?? '';
    const rec = ctx.tracker.get(job), resumes = ctx.docs.list('resume');
    S.resumeId = [rec?.docs?.resume, resumes.find((d) => d.forJob === S.key)?.id, ctx.docs.sources().use[0]?.id].find((id) => id && ctx.docs.get(id)?.text) ?? null;
    S.use = new Set(earlier(S).slice(0, SAMPLES).map((d) => d.id));
    S.doc = ctx.docs.list('cover').find((d) => d.forJob === S.key && d.letter) ?? null;
    S.state = S.doc ? 'done' : 'ask';
    price(S); render(S);
  }

  /** What goes to the AI: the résumé that goes with this application first, then your other own ones, as far as they fit. */
  function askOf(S: Work): CoverAsk {
    const first = S.resumeId ? ctx.docs.get(S.resumeId) : null, resumes: NamedText[] = [];
    let room = 90_000;
    for (const d of [first, ...ctx.docs.sources().use]) if (d?.text && !resumes.some((r) => r.text === d.text) && (!resumes.length || d.text.length < room)) { resumes.push({ name: d.name, text: d.text }); room -= d.text.length; }
    const told = confirmedText(ctx.career.data);
    if (told) resumes.push({ name: CONFIRMED, text: told });
    return { title: S.job.title, company: S.job.companyName, posting: S.posting.slice(0, 60_000), resumes, letters: earlier(S).filter((d) => S.use.has(d.id)).slice(0, SAMPLES).map((d) => ({ name: d.name, text: d.text.slice(0, 8000) })), notes: S.notes };
  }
  async function price(S: Work) {
    const mine = ++priced;
    if (!ctx.getKey() || !S.resumeId || !S.posting.trim()) { est = 0; return; }
    const ai = await import('./claude.ts').catch(() => null);
    if (mine !== priced || !ai) return;
    est = ai.coverCost(askOf(S));
    const el = dialog.querySelector('.cv-est'); if (el) el.textContent = ai.priceKnown(ai.SONNET) ? `About ${usd(est)}. ` : 'The cost is not known: Borderless has no price for this model. ';
  }
  async function keep(S: Work, letter: LetterParts, blank = false) {
    const name = `${[letter.name || 'Cover letter', S.job.title, S.job.companyName, 'Cover letter'].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.docx`;
    S.doc = await ctx.docs.addFile(new File([letterDocx(letter)], name, { type: DOCX }), 'cover', { forJob: S.key, letter, text: letterText(letter) });
    S.page = undefined; S.blank = blank; S.state = 'done';
    ctx.tracker.open(S.job, 'cover');
    ctx.tracker.setDocs(S.key, { cover: S.doc.id });
  }
  async function byHand(S: Work) {
    try { S.extra = []; S.cut = []; S.look = []; S.paid = undefined; await keep(S, blankLetter(S.resumeId ? ctx.docs.get(S.resumeId) : null, S.job), true); } catch (err) { S.error = (err as Error).message; }
    render(S);
  }
  async function write(S: Work) {
    const key = ctx.getKey();
    if (!key || S.state === 'running') return;
    const ask = askOf(S), ctl = new AbortController();
    Object.assign(S, { state: 'running', error: '', ctl });
    const release = hold();
    render(S);
    const ai = await import('./claude.ts').catch(() => null);
    try {
      if (!ai) throw new Error('This part could not be loaded. Check your connection and try again.');
      const r = await ai.writeCoverLetter(await ai.makeClient(key), ask, { signal: ctl.signal });
      ctx.addSpend(r.usd); S.paid = r.usd;
      const { letter, cut, look } = letterOf(r.letter, { company: S.job.companyName, notes: S.notes });
      if (!letter.body.length) throw new Error('The answer had no letter in it. Try again.');
      S.cut = cut; S.look = look;
      S.extra = notInSources(letter, [...ask.resumes, ...(ask.letters ?? [])].map((x) => x.text).concat(S.notes), { posting: S.posting, company: S.job.companyName, title: S.job.title });
      await keep(S, letter);
      if (shown !== S) toast(h('span', null, `Your cover letter for ${S.job.title} is ready. `, button('Read it', () => open(S.job), 'lk')), { ms: 8000 });
    } catch (err) {
      const paid = (err as PaidError | undefined)?.usd; if (paid) ctx.addSpend(paid);
      S.state = S.doc ? 'done' : 'ask';
      if (!ctl.signal.aborted) {
        S.error = String(ai ? (await ai.describeError(err)).text : (err as Error).message).split(key).join('[key]');
        if (shown !== S) toast(`The cover letter for ${S.job.title} could not be made: ${S.error}`, { ms: 8000 });
      }
    }
    release();
    render(S);
  }

  // ---------- view ----------
  function form(S: Work): Kid {
    const key = ctx.getKey(), resumes = ctx.docs.list('resume').filter((d) => d.text), letters = earlier(S);
    const ready = () => !!(key && S.resumeId && S.posting.trim());
    const go = button(S.doc ? 'Write a new one' : 'Write my letter', () => write(S), S.doc ? 'sg' : 'sg on');
    go.disabled = !ready();
    const changed = () => { go.disabled = !ready(); price(S); };
    const area = (id: string, value: string, rows: number, placeholder: string, set: (v: string) => void, left = () => {}) => { const t = h('textarea', { class: 'inp', id, rows, placeholder, oninput: () => { set(t.value); go.disabled = !ready(); }, onchange: () => { changed(); left(); } }); t.value = value; return t; };
    return [
      key ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'Writing it for you needs your own AI key. '), 'The key stays in this browser. Without one, start from a blank letter below.'), button('Add your AI key', () => { close(); ctx.openKey(); })),
      resumes.length ? h('label', { class: 'fld', for: 'cv-res' }, h('span', { class: 'lbl' }, 'The résumé that goes with it'), h('select', { class: 'inp', id: 'cv-res', onchange: (e: Event & { target: HTMLSelectElement }) => { S.resumeId = e.target.value; changed(); } }, resumes.map((d) => h('option', { value: d.id, selected: d.id === S.resumeId }, d.name))))
        : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs a résumé of yours. '), 'The facts in the letter come from it.'), button('Open 📄 Résumés & letters', () => { close(); ctx.docs.open(); })),
      letters.length ? h('details', { class: 'cz-use' }, h('summary', null, `Learns how you write from ${letters.length === 1 ? 'your earlier letter' : `up to ${SAMPLES} of your ${letters.length} earlier letters`}`),
        h('ul', null, letters.map((d) => h('li', null, h('label', null, h('input', { type: 'checkbox', checked: S.use.has(d.id), onchange: (e: Event & { target: HTMLInputElement }) => { if (e.target.checked) S.use.add(d.id); else S.use.delete(d.id); price(S); } }), ' ', d.name)))))
        : h('p', { class: 'mut hint' }, 'Add letters you sent before to 📄 Résumés & letters and it learns how you write.'),
      h('label', { class: 'fld', for: 'cv-notes' }, h('span', { class: 'lbl' }, 'Anything it should say? (optional)'), area('cv-notes', S.notes, 2, 'Why this company, someone you know there, when you can start…', (v) => { S.notes = v; })),
      S.doc && S.posting.trim() ? null : [h('label', { class: 'fld', for: 'cv-post' }, h('span', { class: 'lbl' }, 'The job description'), area('cv-post', S.posting, 6, 'Paste the job description here', (v) => { S.posting = v; }, () => { if (!S.read) ctx.keepPosting?.(S.job, S.posting); })), S.read ? null : besidePaste(S.job, ctx.careersOf?.(S.job))],
      h('div', { class: 'row' }, go, S.doc ? null : button('Start from a blank letter', () => byHand(S)),
        key ? h('span', { class: 'mut hint' }, h('span', { class: 'cv-est' }, est ? `About ${usd(est)}. ` : ''), `Sends your résumés, the letters you ticked and the posting to ${sentTo()}, not to Borderless.`) : null)];
  }
  function body(S: Work): Kid {
    if (S.state === 'loading') return h('p', { class: 'mut', role: 'status' }, 'Loading…');
    if (S.state === 'running') return h('div', { class: 'cz-run' }, h('span', { class: 'cz-spin', 'aria-hidden': 'true' }), h('div', null, h('p', { role: 'status' }, h('strong', null, `${aiName()} is writing your letter…`)), h('p', { class: 'mut' }, 'You can close this and carry on; a message tells you when it is ready.'), button('Stop', () => S.ctl?.abort())));
    if (S.state === 'ask') return [h('p', null, 'A letter for this posting, from your résumés and in the way your earlier letters are written. You read it, change what you like by hand, and download it as Word or PDF.'), form(S)];
    const d = S.doc && ctx.docs.get(S.doc.id);
    if (!d?.letter) { S.doc = null; S.state = 'ask'; return form(S); }
    if (S.page?.id !== d.id) S.page = { id: d.id, el: paperBox(d, { docs: ctx.docs, editing: S.blank }) };
    return [
      h('div', { class: 'cz-ready' }, h('p', { role: 'status' }, h('strong', null, S.blank ? 'Your letter, to fill in.' : S.paid === undefined ? `Your letter for this role, from ${fmtDay(d.addedAt)}.` : 'Your letter is ready.')), h('div', { class: 'row' }, ctx.docs.saveButtons(d, 'sg on'))),
      S.extra.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Check these before you send it. '), 'Your files and answers do not say: ', S.extra.join('; '), '.') : null,
      S.cut.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Left out of it: '), S.cut.map((x) => `“${x}”`).join(' '), ' It says what you have not done or do not have. To speak of it, say so in the box for what it should say, or add it by hand.') : null,
      S.look.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Still in it: '), S.look.map((x) => `“${x}”`).join(' '), ' This may say what you have not done. Keep it if that is what you want to say.') : null,
      S.page.el,
      h('p', { class: 'mut hint' }, `${S.paid === undefined ? '' : `Cost ${usd(S.paid)}. `}Kept in 📄 Résumés & letters, in this browser only, and set as the cover letter for this role.`),
      h('details', { class: 'cz-use' }, h('summary', null, 'Write another one'), h('p', { class: 'mut hint' }, 'This one stays in Résumés & letters.'), form(S))];
  }
  function render(S = shown) {
    if (!S || S !== shown) return;
    dialog.replaceChildren(h('div', { class: 'shead' }, h('h2', { class: 'h' }, 'Cover letter'), button('Close', close, 'jb')),
      h('div', { class: 'sform cz' }, h('p', { class: 'cz-for' }, h('strong', null, S.job.title ?? 'This role'), S.job.companyName ? ` · ${S.job.companyName}` : ''), S.error ? h('p', { class: 'err', role: 'alert' }, S.error) : null, body(S)));
  }
  return { dialog, open };
}
