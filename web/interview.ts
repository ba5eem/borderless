// ✦ Interview prep (#301): for a role you saved or hear back about, what to say, what they may
// probe, what to ask and what to review, from its posting and the résumé you sent. It runs only
// when you press the button, with your own AI key, and shows what it will cost first. The result
// is kept in this browser:
//
//   kv 'interviewPrep' { <job key>: { at, resumeHash, resumeName, model, usd, prep } }   the newest 60

import { h, usd, fmtDay } from './dom.ts';
import { hold } from './modes.ts';
import * as store from './store.ts';
import { besidePaste } from './posting-link.ts';
import { jobKey } from './tracker.ts';
import { aiName, sentTo } from './llm/providers.ts';
import { redact } from './redact.ts';
import { localDay, shortHash } from './browser-safe.ts';
import { toast } from './toast.ts';
import type { InterviewContext, InterviewPrep, PaidError } from './claude.ts';
import type { Documents } from './documents.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';
import type { CompanyDetail, CompanyFacts, Doc, Fit, IsoTime, Job, PostingDetail } from './types.ts';

declare module './store.ts' {
  interface KvSchema { interviewPrep: Record<string, SavedPrep>; }
}

/** A prep as this browser keeps it. */
export interface SavedPrep { at: IsoTime; resumeHash: string; resumeName: string; model: string; usd: number; prep: InterviewPrep }
export interface InterviewOptions {
  docs: Pick<Documents, 'load' | 'list' | 'sources' | 'get' | 'open'>;
  tracker: Pick<Tracker, 'get'>;
  getKey(): string;
  addSpend(usd: number): unknown;
  openKey(): unknown;
  companyOf?(id: string | null | undefined): CompanyFacts | null;
  /** Called without an id for a role added by hand: then there is no score. */
  fitOf?(id: number): Fit | null;
  /** A posting's words from the workspace, when there are any. */
  postingOf?(key: string): Promise<string>;
  /** Keeps what you pasted, for every box that asks for it (#567). */
  keepPosting?(job: Job, text: string): void;
  /** Where the employer lists its roles, when the posting's own page is not known. */
  careersOf?(job: Job): string | null;
}
export type Interview = ReturnType<typeof createInterview>;
/** One job's prep, from opening the window to the result. */
interface PrepWork {
  key: string;
  job: Job;
  state: 'loading' | 'ask' | 'running' | 'done';
  posting: string;
  /** The posting was read here, so it is not one you have to paste. */
  read?: boolean;
  resumeId: string | null;
  error: string;
  had?: SavedPrep | null;
  d?: CompanyDetail | null;
  doc?: Doc | null;
  hash?: string;
  context?: InterviewContext | null;
  /** What it will cost; null when that is not known. */
  est?: number | null;
  ctl?: AbortController;
}

const KEEP = 60, STORE = 'interviewPrep';

const flat = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').replace(/^[\s"'•*-]+|[\s"'.,;]+$/g, '');
/** Whether the résumé really says it: every quote is checked here, not taken on trust. */
export const inResume = (quote: string, resume: string) => { const q = flat(quote); return q.length > 3 && flat(resume).includes(q); };

export async function textHash(text: string): Promise<string> {
  return shortHash(String(text));
}

export interface ContextParts {
  job: Pick<Job, 'title' | 'companyName'>;
  posting: string;
  resume: string;
  d?: Pick<CompanyDetail, 'news' | 'open'> | null;
  company?: Partial<CompanyFacts> | null;
  fit?: Pick<Fit, 'gaps'> | null;
  missing?: string[];
}
/** What is sent. d: /api/companies/:id, or null; fit: a fit score, or null; gaps: from Customize résumé. */
export function contextFor({ job, posting, resume, d = null, company = null, fit = null, missing = [] }: ContextParts): InterviewContext {
  const c: Partial<CompanyFacts> = company ?? {};
  const facts = d || company ? {
    stack: c.tech ?? [], culture: c.culture ?? null, size: c.size ?? null, remote: c.remote ?? null, startup: c.startup ?? null,
    news: (d?.news ?? []).slice(0, 6).map((n) => ({ title: n.title, day: n.day })), other_open_roles: (d?.open ?? []).slice(0, 25).map((r) => r.title),
  } : {};
  return { title: job.title ?? '', company: job.companyName ?? '', posting: String(posting).slice(0, 30_000), resume: String(resume).slice(0, 30_000), facts, gaps: [...new Set([...missing, ...(fit?.gaps ?? [])])].slice(0, 15) };
}

export function toMarkdown(job: Pick<Job, 'title' | 'companyName'>, prep: InterviewPrep, at: IsoTime): string {
  const part = (title: string, rows: string[]) => (rows.length ? `## ${title}\n\n${rows.join('\n')}\n` : '');
  return [`# Interview prep: ${job.title ?? 'a role'}${job.companyName ? ` at ${job.companyName}` : ''}\n`, `Made ${localDay(at)} by an AI from your résumé and the posting. Check it before you rely on it.\n`,
    part('What to say', prep.talking_points.map((t) => `- **${t.requirement}**: ${t.say}\n  - From your résumé: “${t.resume_quote}”${t.checked === false ? ' (not found there word for word)' : ''}`)),
    part('What they may probe', prep.gap_probes.map((g) => `- **${g.question}** ${g.answer}`)),
    part('What to ask them', prep.company_questions.map((q) => `- ${q.question} (${q.why})`)),
    part('What to review', prep.technical_focus.map((t) => `- **${t.topic}**: ${t.why}`))].filter(Boolean).join('\n');
}

/** ctx: { docs, tracker, getKey(), addSpend(usd), openKey(), companyOf(id), fitOf(id), postingOf(key) } */
export function createInterview(ctx: InterviewOptions) {
  const dialog = h('dialog', { class: 'settings interview', 'aria-label': 'Interview prep' });
  let S: PrepWork | null = null;
  const busy = new Map<string, PrepWork>(); // job key → a prep still being written after its window was closed
  const button = (text: string, onclick: () => unknown, cls = 'sg') => h('button', { class: cls, type: 'button', onclick }, text);
  const close = () => dialog.close();
  dialog.addEventListener('close', () => { S = null; });

  async function open(job: Job) {
    const going = busy.get(jobKey(job));
    if (going) { S = going; render(); if (!dialog.open) dialog.showModal(); return; }
    const mine: PrepWork = S = { key: jobKey(job), job, state: 'loading', posting: job.jd ?? '', resumeId: null, error: '' };
    render();
    if (!dialog.open) dialog.showModal();
    await ctx.docs.load();
    const rec = ctx.tracker.get(job), saved = await store.get('kv', STORE).catch(() => null);
    mine.had = saved?.[mine.key] ?? null;
    const [p, d]: [PostingDetail | null, CompanyDetail | null] = await Promise.all([
      !mine.posting && job.id != null && !job.source ? fetch(`/api/postings/${encodeURIComponent(job.id)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
      job.company ? fetch(`/api/companies/${encodeURIComponent(job.company)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null]);
    mine.read = !!(mine.posting || p?.description);
    if (p) mine.job = { ...job, url: job.url ?? p.url };
    mine.posting ||= p?.description || await ctx.postingOf?.(mine.key) || '';
    mine.d = d;
    // The résumé that went with this application; else the one made for it; else the main one.
    const made = ctx.docs.list('resume').find((x) => x.forJob === mine.key);
    mine.resumeId = [rec?.docs?.resume, made?.id, ctx.docs.sources().use[0]?.id].find((id) => id && ctx.docs.get(id)?.text) ?? null;
    if (S !== mine) return;
    mine.state = mine.had ? 'done' : 'ask';
    await price(mine);
    render();
  }
  async function price(s: PrepWork) {
    const doc = s.resumeId ? ctx.docs.get(s.resumeId) : null;
    s.doc = doc; s.hash = doc ? await textHash(doc.text) : '';
    if (doc && s.posting.trim()) s.context = contextFor({ job: s.job, posting: s.posting, resume: doc.text, d: s.d, company: ctx.companyOf?.(s.job.company), fit: s.job.id == null ? null : ctx.fitOf?.(s.job.id), missing: doc.missing ?? [] });
    else s.context = null;
    if (s.context && ctx.getKey()) { const ai = await import('./claude.ts').catch(() => null); s.est = ai?.priceKnown(ai.SONNET) ? ai.interviewCost(s.context) : null; }
  }
  async function run() {
    const s = S, key = ctx.getKey();
    if (!s?.context || !key || s.state === 'running') return;
    const { context, hash = '', doc } = s, ctl = new AbortController(), { signal } = ctl;
    if (!doc) return; // what is sent was made from it
    Object.assign(s, { state: 'running', error: '', ctl });
    busy.set(s.key, s);
    const release = hold();
    render();
    const ai = await import('./claude.ts').catch(() => null);
    try {
      if (!ai) throw new Error('This part could not be loaded. Check your connection and try again.');
      const r = await ai.interviewPrep(await ai.makeClient(key), context, { signal });
      ctx.addSpend(r.usd);
      for (const t of r.prep.talking_points) t.checked = inResume(t.resume_quote, context.resume);
      s.had = { at: new Date().toISOString(), resumeHash: hash, resumeName: doc.name, model: r.model, usd: r.usd, prep: r.prep };
      const all = { ...(await store.get('kv', STORE).catch(() => null)), [s.key]: s.had };
      await store.put('kv', STORE, Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, KEEP)));
      s.state = 'done';
    } catch (err) {
      const spent = (err as PaidError | undefined)?.usd;
      if (spent) ctx.addSpend(spent);
      s.state = s.had ? 'done' : 'ask';
      if (!signal.aborted) s.error = redact(ai ? (await ai.describeError(err)).text : (err as Error).message, [key]);
    }
    busy.delete(s.key); release();
    if (S === s) render();
    else if (!signal.aborted) toast(s.error ? `Interview prep for ${s.job.title} could not be made: ${s.error}` : `Interview prep for ${s.job.title} is ready: Applications → ✦ Interview prep.`, { ms: 8000 });
  }

  const part = (title: string, hint: string, rows: Kid[]) => (rows.length ? h('section', null, h('h3', { class: 'h' }, title), h('p', { class: 'mut hint' }, hint), h('ul', null, rows)) : null);
  function result({ job, hash }: PrepWork, { prep, at, resumeName, resumeHash, model, usd: paid }: SavedPrep) {
    const md = () => toMarkdown(job, prep, at);
    return [
      hash && resumeHash !== hash ? h('p', { class: 'cz-warn', role: 'note' }, `Made with ${resumeName}, which has changed since or is not the one chosen now.`) : null,
      part('What to say', 'What they ask for, and the line of your résumé to build on.', prep.talking_points.map((t) => h('li', null, h('strong', null, t.requirement), h('p', null, t.say),
        h('p', { class: 'mut' }, t.checked === false ? h('strong', { class: 'err' }, 'Not in your résumé word for word, so check it: ') : 'Your résumé: ', `“${t.resume_quote}”`)))),
      part('What they may probe', 'Things the posting asks for that your résumé does not show.', prep.gap_probes.map((g) => h('li', null, h('strong', null, g.question), h('p', null, g.answer)))),
      part('What to ask them', 'Check any fact in these before you use it.', prep.company_questions.map((q) => h('li', null, h('strong', null, q.question), h('p', { class: 'mut' }, q.why)))),
      part('What to review', 'Most likely first.', prep.technical_focus.map((t) => h('li', null, h('strong', null, t.topic), h('p', null, t.why)))),
      h('div', { class: 'row' },
        button('Copy', async () => { try { await navigator.clipboard.writeText(md()); toast('Copied.'); } catch { toast('Your browser did not allow copying. Use Download.'); } }),
        button('Download', () => { const a = h('a', { href: URL.createObjectURL(new Blob([md()], { type: 'text/markdown' })), download: `Interview prep - ${`${job.companyName ?? ''} ${job.title ?? ''}`.trim().replace(/[^\p{L}\p{N} .-]+/gu, ' ').slice(0, 80)}.md` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000); }),
        h('span', { class: 'mut hint' }, `Made ${fmtDay(at)} by ${model} · ${usd(paid)}. Kept in this browser only.`)),
    ];
  }
  /** What it costs and what is sent, once there is a résumé and a posting. */
  const costs = (s: PrepWork) => (ctx.getKey() && s.context ? `${s.est == null ? 'The cost is not known: Borderless has no price for this model' : `About ${usd(s.est)}`}. Sends that résumé, the posting and what Borderless knows about the company to ${sentTo()}, not to Borderless.` : '');
  function form(s: PrepWork, again: boolean) {
    const key = ctx.getKey(), docs = ctx.docs.list('resume').filter((d) => d.text);
    const post = h('textarea', { class: 'inp', id: 'iv-post', rows: '6', placeholder: 'Paste the job description here', oninput: () => { s.posting = post.value; },
      // Not drawn again: you may be pressing what is beside it.
      onchange: async () => { if (!s.read) ctx.keepPosting?.(s.job, s.posting); await price(s); go.disabled = !key || !s.context; said.textContent = costs(s); } });
    post.value = s.posting;
    const go = button(again ? 'Make a new one' : 'Prepare me', run, again ? 'sg' : 'sg on');
    const said = h('span', { class: 'mut hint' }, costs(s));
    go.disabled = !key || !s.context;
    return [
      key ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs your own AI key. '), 'The key stays in this browser.'), button('Add your AI key', () => { close(); ctx.openKey(); })),
      docs.length ? h('label', { class: 'fld', for: 'iv-res' }, h('span', { class: 'lbl' }, 'The résumé they have'), h('select', { class: 'inp', id: 'iv-res', onchange: async (e: Event & { target: HTMLSelectElement }) => { s.resumeId = e.target.value; await price(s); render(); } }, docs.map((d) => h('option', { value: d.id, selected: d.id === s.resumeId }, d.name))))
        : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs a résumé of yours. '), 'Add the one you sent.'), button('Open 📄 Résumés & letters', () => { close(); ctx.docs.open(); })),
      again ? null : h('label', { class: 'fld', for: 'iv-post' }, h('span', { class: 'lbl' }, 'The job description'), post), again || s.read ? null : besidePaste(s.job, ctx.careersOf?.(s.job)),
      h('div', { class: 'row' }, go, said),
    ];
  }
  function render() {
    const s = S;
    if (!s) return;
    const body = s.state === 'loading' ? h('p', { class: 'mut', role: 'status' }, 'Loading…')
      : s.state === 'running' ? h('div', { class: 'cz-run' }, h('span', { class: 'cz-spin', 'aria-hidden': 'true' }), h('div', null, h('p', { role: 'status' }, h('strong', null, `${aiName()} is reading the posting beside your résumé…`)), button('Stop', () => s.ctl?.abort())))
        : s.state === 'done' && s.had ? [result(s, s.had), h('details', null, h('summary', null, 'Make it again'), form(s, true))]
          : [h('p', null, 'What to say, what they may probe, what to ask and what to review, from this posting and the résumé you sent. Every point names the line of your résumé it rests on.'), form(s, false)];
    dialog.replaceChildren(h('div', { class: 'shead' }, h('h2', { class: 'h' }, 'Interview prep'), button('Close', close, 'jb')),
      h('div', { class: 'sform cz iv' }, h('p', { class: 'cz-for' }, h('strong', null, s.job.title ?? 'This role'), s.job.companyName ? ` · ${s.job.companyName}` : ''), s.error ? h('p', { class: 'err', role: 'alert' }, s.error) : null, body));
  }
  return { dialog, open };
}
