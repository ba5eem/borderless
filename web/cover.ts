// A cover letter for one posting (#335), written from your résumés, the letters you sent before and the
// posting, with your own AI key; or started from a blank page without one. Either way it ends as a page you
// change by hand (paper.ts) and download as Word or PDF. Kept in Résumés & letters, as the letter of this role.

import { confirmedText, CONFIRMED } from './career.ts';
import { noDenials } from './customize.ts';
import { h, usd, fmtDay } from './dom.ts';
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

/** The AI's letter made safe to keep: trimmed, dated, and without a word about what you have not done unless you asked for it. Pure. */
export function letterOf(x: Partial<LetterParts>, { company = '', notes = '', today = day() }: { company?: string | null; notes?: string; today?: string } = {}): LetterParts {
  const t = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim(), list = (v: unknown) => (Array.isArray(v) ? v : []).map(t).filter(Boolean);
  return { name: t(x.name), contact: list(x.contact), date: today, to: list(x.to).length ? list(x.to) : [t(company)].filter(Boolean),
    greeting: t(x.greeting) || `Dear ${company ? `${company} team` : 'hiring team'},`, body: list(x.body).map((p) => (notes.trim() ? p : noDenials(p, t(x.name)).text)).filter(Boolean), closing: t(x.closing) || 'Kind regards,' };
}
/** What a letter says that nothing you gave it does: numbers, and skills by name. Pure. */
export function notInSources(l: LetterParts, sources: string[], posting: string): string[] {
  const own = sources.join('\n'), text = l.body.join('\n'), nums = new Set([...numbers(own), ...numbers(posting)]), have = new Set(skillsIn('', own).map(([k]) => k));
  return [...[...new Set(numbers(text))].filter((n) => !nums.has(n)).map((n) => `the number ${n}`), ...skillsIn('', text).filter(([k]) => !have.has(k)).map(([k]) => `the skill ${SKILL_BY_KEY.get(k)?.label ?? k}`)];
}
/** A letter to fill in yourself: your name and details from your résumé, the rest as short hints. Pure. */
export function blankLetter(resume: Pick<Doc, 'text' | 'resume'> | null, job: Pick<Job, 'title' | 'companyName'>, today = day()): LetterParts {
  const rows = String(resume?.text ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  const name = resume?.resume?.name ?? (rows[0] && /^[\p{L}][\p{L}’'. -]{2,60}$/u.test(rows[0]) ? rows[0] : ''), mail = /[\w.+-]+@[\w-]+\.[\w.-]+/.exec(rows.slice(0, 8).join(' '))?.[0];
  return letterOf({ name, contact: resume?.resume?.contact ?? (mail ? [mail] : []), body: [
    `The ${job.title ?? 'role'} role: say here the most relevant thing you have done for it, and what came of it.`,
    'Then one more example from your work that answers what the posting asks for most.',
    `I would be glad to talk about how I can help${job.companyName ? ` ${job.companyName}` : ''}.`] }, { company: job.companyName, notes: 'yours', today });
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
  extra: string[];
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
    if (!S) all.set(key, S = { key, job, state: 'loading', posting: job.jd ?? '', resumeId: null, use: new Set(), notes: '', error: '', extra: [] });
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
    try { S.extra = []; S.paid = undefined; await keep(S, blankLetter(S.resumeId ? ctx.docs.get(S.resumeId) : null, S.job), true); } catch (err) { S.error = (err as Error).message; }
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
      const letter = letterOf(r.letter, { company: S.job.companyName, notes: S.notes });
      if (!letter.body.length) throw new Error('The answer had no letter in it. Try again.');
      S.extra = notInSources(letter, [...ask.resumes, ...(ask.letters ?? [])].map((x) => x.text).concat(S.notes), S.posting);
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
      S.extra.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Check these before you send it. '), 'Nothing you gave it says: ', S.extra.join('; '), '.') : null,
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
