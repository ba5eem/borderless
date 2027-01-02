// "Help me choose" (#414): one role instead of a list, with where you stand on it and the steps that are left. The
// same popup answers "where do I stand?" for a role you keep coming back to. Which role, and every line said about
// it, comes from choose.ts; nothing is sent to an AI, and nothing is applied to for you.

import { canStart, jobOfRole, optionsOf, rankOptions, reasonsFor, stageFor, stepsFor } from './choose.ts';
import { h, fmtDay, safeUrl } from './dom.ts';
import { usualKinds } from './insights.ts';
import { applyControl, customizeResume, customizeTip } from './jobui.ts';
import { notOpen } from './links.ts';
import { markEl } from './marks.ts';
import { agoText, jobKey } from './tracker.ts';
import { matchSkills } from './workspace.ts';
import type { Option, Posting, Step } from './choose.ts';
import type { Documents } from './documents.ts';
import type { InsightsStore } from './insights-store.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';
import type { AiLabel, Draft, Fit, Job, JobRecord, OpenRole, PostingDetail, Profile } from './types.ts';

export interface ChooserContext {
  ai: { readonly data: { open: OpenRole[] | null; candidates: OpenRole[]; error: string }; readonly profile: Profile; labelOf(id: number): AiLabel | null | undefined; fitOf(id: number): Fit | null | undefined; refresh(): Promise<void>; openPosting(id: number): unknown };
  /** The places of the roles closest to you, when that is on. */
  places(roles: OpenRole[]): Map<number, { place: number }> | null;
  tracker: Tracker;
  docs: Pick<Documents, 'load' | 'sources' | 'generals' | 'open' | 'onChange'>;
  insights: InsightsStore;
  drafts(): Promise<Record<string, Draft>>;
  /** Roles you hid in Matches or Opportunities. */
  hiddenHere(id: number): boolean;
  companyName(id: string): string;
  openWork(job: Job): unknown;
  openCover(job: Job): unknown;
  openPrefs(): unknown;
  openRoles(): unknown;
}
/** How many postings are read before the first one is shown, to put skills in the order too. */
const AHEAD = 6;

export function createChooser(ctx: ChooserContext) {
  const { ai, tracker, docs, insights } = ctx;
  const dialog = h('dialog', { class: 'settings choose', 'aria-label': 'Help me choose' });
  const postings = new Map<string, Posting | null>();
  interface Shown { list: Option[]; i: number; fixed: boolean; usual: boolean; gone: { title: string; key: string; was: JobRecord | null } | null; state: 'loading' | 'ready' | 'error' }
  let C: Shown = { list: [], i: 0, fixed: false, usual: false, gone: null, state: 'loading' }, req = 0;
  const close = () => dialog.close();
  dialog.addEventListener('close', () => { req++; });
  const redraw = () => { if (dialog.open && C.state === 'ready') draw(); };
  tracker.onChange(redraw);
  docs.onChange(() => { for (const [k, p] of postings) if (p) postings.set(k, withSkills(p, k)); redraw(); });

  const resume = () => docs.sources().use.map((d) => d.text).join('\n\n');
  const withSkills = (p: Posting, key: string): Posting => ({ ...p, skills: p.text ? matchSkills({ title: C.list.find((o) => o.key === key)?.job.title ?? '', posting: p.text, resume: resume() }) : null });
  async function read(o: Option) {
    if (postings.get(o.key)) return;
    let d: PostingDetail | null = null;
    if (typeof o.job.id === 'number' && !o.job.source) try { const r = await fetch(`/api/postings/${o.job.id}`); if (r.ok) d = await r.json() as PostingDetail; } catch { /* said as not known; asked for again next time */ }
    if (!d) { postings.set(o.key, null); return; }
    o.job = { ...o.job, url: d.url, title: o.job.title ?? d.title, companyName: o.job.companyName || (d.companies ?? []).map(ctx.companyName).join(' / ') };
    postings.set(o.key, { text: d.description ?? '', facts: d.facts, location: d.location, workplace: d.workplace, closed: !!d.closed_on, untracked: d.tracked_until, skills: matchSkills({ title: d.title, posting: d.description ?? '', resume: resume() }) });
  }
  const read6 = (from: number) => Promise.all(C.list.slice(from, from + AHEAD).map(read));
  const known = () => new Map([...postings].filter((x): x is [string, Posting] => !!x[1]));
  async function worked(): Promise<Set<string>> {
    const d = await ctx.drafts().catch(() => ({}));
    return new Set([...insights.data.work.map((w) => w.key), ...Object.keys(d), ...tracker.data.opens.filter((o) => o.kind === 'resume' || o.kind === 'cover').map((o) => o.key)]);
  }

  /** job: where you stand on this one. Without it: the one to start with. */
  async function open(job?: Job) {
    const mine = ++req, still = () => mine === req && dialog.open;
    C = { list: [], i: 0, fixed: !!job, usual: false, gone: null, state: 'loading' };
    dialog.setAttribute('aria-label', job ? 'Where you stand' : 'Help me choose');
    draw();
    if (!dialog.open) dialog.showModal();
    try {
      const [done] = await Promise.all([worked(), docs.load(), insights.load()]);
      // The open roles load with the page; on a slow line you may be here first.
      for (let n = 0; !ai.data.open && !ai.data.error && n < 100 && still(); n++) await new Promise((r) => setTimeout(r, 200));
      if (!still()) return;
      if (!ai.data.open && !job) { C.state = 'error'; return draw(); }
      const label = (id: number) => ai.labelOf(id) ?? null, fitOf = (id: number) => ai.fitOf(id) ?? null;
      if (job) {
        const key = jobKey(job), p = ai.data.open?.find((x) => x.id === job.id && !job.source) ?? null, r = tracker.get(job);
        const only: Option = { job: p ? { ...jobOfRole(p, ctx.companyName), ...job } : job, key, role: p, r, stage: stageFor(r, done), label: p ? label(p.id) : null, fit: p ? fitOf(p.id) : null, place: null };
        C.list = [only];
        await read(only);
      } else {
        const places = ctx.places(ai.data.candidates), usual = insights.data.on ? usualKinds(tracker.data) : {}, profile = ai.profile;
        C.usual = Object.keys(usual).length > 0;
        C.list = rankOptions(optionsOf({ open: ai.data.open ?? [], candidates: ai.data.candidates, T: tracker.data, profile, labelOf: label, fitOf, placeOf: (id) => places?.get(id)?.place ?? null, isHidden: (j) => tracker.isHidden(j) || (typeof j.id === 'number' && ctx.hiddenHere(j.id)), companyName: ctx.companyName, worked: done }), { profile, usual });
        await read6(0);
        // Only the ones just read move among themselves, so that one not read yet is not pushed down for it.
        C.list = [...rankOptions(C.list.slice(0, AHEAD), { profile, usual, postings: known() }), ...C.list.slice(AHEAD)];
      }
      if (!still()) return;
      C.state = 'ready'; draw();
      dialog.querySelector<HTMLElement>('h3')?.focus();
    } catch (err) { console.warn('Help me choose:', err); if (still()) { C.state = 'error'; draw(); } }
  }

  async function next() {
    const mine = req;
    C.i++; C.gone = null;
    while (C.i < C.list.length) {
      const o = C.list[C.i];
      if (!o) break;
      if (!postings.has(o.key)) { draw(true); await read6(C.i); if (mine !== req) return; }
      if (canStart(postings.get(o.key))) break;
      C.i++;
    }
    draw();
    (dialog.querySelector<HTMLElement>('h3') ?? dialog).focus();
  }
  function notForMe(o: Option) {
    const had = tracker.data.jobs[o.key], was = had ? structuredClone(had) : null, title = o.job.title ?? 'The role';
    tracker.touch(o.job); tracker.setDecision(o.key, 'decided');
    if (C.fixed) { close(); return; }
    next().then(() => { C.gone = { title, key: o.key, was }; draw(); });
  }

  /** A posting Borderless has itself; one from elsewhere opens on its own page. */
  const inApp = (job: Job) => typeof job.id === 'number' && !job.source;
  const btn = (label: Kid, onclick: () => unknown, cls = 'sg', title?: string) => h('button', { class: cls, type: 'button', title, onclick }, label);
  function stepEl(o: Option, st: Step, now: boolean): HTMLElement {
    const main = now ? 'sg on' : 'lk', more = now ? 'sg' : 'lk', job = o.job, usual = docs.generals()[0];
    const acts: Kid[] = st.done ? [] : st.key === 'read' ? [inApp(job) ? btn('Read it', () => { tracker.open(job, 'read'); if (typeof job.id === 'number') ai.openPosting(job.id); }, main) : h('a', { class: main, href: safeUrl(job.url), target: '_blank', rel: 'noopener noreferrer', onclick: () => tracker.open(job, 'link') }, 'Read it ↗')]
      : st.key === 'resume' ? [usual ? btn(['Use ', h('span', { 'data-private': '' }, `“${usual.name}”`)], () => { tracker.touch(job); tracker.setDocs(o.key, { resume: usual.id }); }, main, 'Use this résumé as it is. It is linked to the role, so you can see later which one you sent.') : btn('Add a résumé', () => docs.open(), main),
        btn('Work on it', () => ctx.openWork(job), more, 'The posting beside your résumé, to edit it yourself'), btn('Customize', () => customizeResume(job), more, customizeTip())]
        : st.key === 'cover' ? [btn('Write one', () => ctx.openCover(job), 'lk')]
          : [applyControl(job, { tracker, cls: `${main} ch-go` }), btn('Mark applied', () => tracker.setApplied(job, true), more)];
    return h('li', { class: `${st.done ? 'done' : now ? 'now' : ''}`, 'aria-current': now ? 'step' : null },
      h('span', { class: 'ch-n' }, st.done ? markEl('yes', 'Done') : null),
      h('div', null, h('p', null, st.label, st.optional && !st.done ? h('span', { class: 'mut' }, ' · only if they ask') : null), acts.some(Boolean) ? h('div', { class: 'ch-acts' }, acts) : null));
  }
  function card(o: Option, loading: boolean): Kid[] {
    o.r = tracker.get(o.job);
    const post = postings.get(o.key) ?? null, hasResume = docs.sources().use.length > 0, steps = stepsFor(o.r, tracker.data).filter((x) => x.key !== 'read' || x.done || inApp(o.job) || safeUrl(o.job.url)), applied = !!o.r?.appliedAt;
    const now = steps.find((x) => !x.done && !x.optional)?.key, where = o.role?.location ?? post?.location ?? o.r?.location, rows = reasonsFor(o, post, { profile: ai.profile, hasResume }), skills = hasResume ? [...post?.skills?.rows ?? []].sort((a, b) => Number(b.have) - Number(a.have)) : [];
    const had = o.r?.savedAt ? `You saved it ${agoText(o.r.savedAt)}` : o.r?.opened ? `You first opened it ${agoText(o.r.opened)}` : o.role ? `First seen ${fmtDay(o.role.firstSeen)}` : '';
    const fix: Partial<Record<string, Kid>> = {
      wants: ai.profile.categories?.length || ai.profile.include?.length ? null : btn('Say what you want', () => { close(); ctx.openPrefs(); }, 'lk'),
      skills: hasResume ? null : btn('Add a résumé', () => docs.open(), 'lk'),
    };
    return [
      h('div', { class: 'ch-who' }, h('h3', { tabindex: '-1' }, o.job.title ?? 'This role'), h('p', null, h('strong', null, o.job.companyName || 'Employer not named'), where ? ` · ${where}` : ''), had ? h('p', { class: 'mut' }, `${had}.`, post?.closed ? ' The posting has closed since.' : '') : null,
        post?.untracked ? h('p', { class: 'mut' }, `${notOpen(null, post.untracked)}. Check on its own page first.`) : null),
      applied ? h('p', { class: 'ch-sent', role: 'status' }, markEl('yes', ''), h('span', null, h('strong', null, 'Applied.'), ' It is in Applications, where you can set a day to follow up.')) : null,
      h('div', { class: `ch-cols${loading ? ' wait' : ''}` },
        h('section', null, h('h4', null, C.fixed ? 'What is known' : 'Why this one'), h('dl', { class: 'ch-why' }, rows.map((r) => h('div', { class: r.mark }, h('dt', null, markEl(r.mark), r.label), h('dd', null, h('p', null, r.text, fix[r.key] ? [' ', fix[r.key]] : null),
          r.key === 'skills' && skills.length ? h('ul', { class: 'ch-skills' }, skills.slice(0, 14).map((k) => h('li', { class: k.have ? 'have' : '', title: `“${k.quote}”` }, k.label, h('span', { class: 'vh' }, k.have ? ', in your résumé' : ', not in your résumé')))) : null,
          r.note ? h('p', { class: 'mut' }, r.note) : null))))),
        h('section', null, h('h4', null, applied ? 'All steps' : 'What is left'), h('ol', { class: 'ch-steps' }, steps.map((x) => stepEl(o, x, x.key === now))))),
    ];
  }
  function draw(loading = false) {
    const o = C.list[C.i], at = dialog.contains(document.activeElement) ? (document.activeElement as HTMLElement).textContent : null, top = dialog.scrollTop;
    const applied = !!o && !!tracker.get(o.job)?.appliedAt, left = C.list.length - C.i - 1;
    const head = h('div', { class: 'shead' }, h('h2', null, C.fixed ? 'Where you stand' : 'Start with this one'), btn('Close', close, 'jb'));
    const body: Kid[] = C.state === 'loading' ? [h('div', { class: 'ch-wait', role: 'status' }, h('p', null, C.fixed ? 'Reading the posting…' : 'Looking through the roles that fit you…'), h('i'), h('i'), h('i'))]
      : C.state === 'error' ? [h('div', { class: 'ch-none' }, h('p', null, 'The open roles could not be loaded. Nothing of yours is lost.'), btn('Try again', async () => { C.state = 'loading'; draw(); await ai.refresh().catch(() => {}); open(); }, 'sg on'))]
        : !o ? [h('div', { class: 'ch-none' }, h('h3', { tabindex: '-1' }, C.i ? 'Those were all of them' : 'Nothing to choose from yet'),
          h('p', null, C.i ? 'You have seen every open role that fits what you asked for. New ones come in every hour.' : 'No open role passes your filters and is open to where you are. Loosen them a little, or search the roles yourself.'),
          h('div', { class: 'ch-acts' }, C.i ? btn('Start again from the first', () => open(), 'sg on') : btn('Change my preferences', () => { close(); ctx.openPrefs(); }, 'sg on'), btn('Search the roles', () => { close(); ctx.openRoles(); })))]
          : card(o, loading);
    const foot = o && C.state === 'ready' ? h('div', { class: 'ch-foot' },
      C.fixed ? null : btn(applied ? 'Pick the next one' : left ? 'Show me another' : 'That was the last one', () => next(), applied ? 'sg on' : 'sg'), applied ? null : btn('Not for me', () => notForMe(o), 'sg', 'It will not be offered again'),
      C.fixed ? null : h('details', null, h('summary', null, 'How it is picked'), h('p', null, `What you started comes first, then what you saved. After that: an AI score if you already have one, where the role is open, ${C.usual ? 'the kinds of job you usually apply to, ' : ''}skills your résumé shows, and how new it is. Worked out in this browser. No AI is asked, and the choice stays yours.`))) : null;
    const gone = C.gone;
    dialog.replaceChildren(head, ...[gone ? h('p', { class: 'ch-gone', role: 'status' }, `${gone.title} will not be offered again. `, btn('Undo', () => { tracker.restore(gone.key, gone.was); C.i = Math.max(0, C.list.findIndex((x) => x.key === gone.key)); C.gone = null; draw(); }, 'lk')) : null, h('div', { class: 'ch-body' }, body), foot].filter(Boolean) as Node[]);
    dialog.scrollTop = top;
    // The button you pressed may be drawn again: stay on it, or at the step that is next.
    if (at !== null && !loading) ([...dialog.querySelectorAll<HTMLElement>('button, a, summary')].find((b) => b.textContent === at) ?? dialog.querySelector<HTMLElement>('.now button, .now a, .ch-foot button'))?.focus({ preventScroll: true });
  }
  return { dialog, open };
}
