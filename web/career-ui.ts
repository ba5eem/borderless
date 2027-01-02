// The Career profile view (#336, #333, #398), an area of its own: how your résumés and LinkedIn come across
// (disc-ui.ts), your skills by kind, to add to and correct, and what your own search says so far (career-stats.ts): strengths, gaps, opportunities and how you apply. Every
// statement is marked as a fact, a pattern or an AI guess. Loaded when it is first opened (intel.ts).

import { CATS, answerFor, catOf } from './career.ts';
import { findings, profileOf, wantedIn } from './career-stats.ts';
import { h, usd, fmtDay } from './dom.ts';
import { applications } from './stats.ts';
import { localDay } from './tracker.ts';
import { sentTo } from './llm/providers.ts';
import { careerAside, nextSteps } from './career-aside.ts';
import { createDiscPart } from './disc-ui.ts';
import { styleName } from './disc.ts';
import type { CareerAsideContext } from './career-aside.ts';
import type { CareerStore, SkillCat, Idea } from './career.ts';
import type { CareerInput, Finding, Part, ProfileSkill } from './career-stats.ts';
import type { PaidError } from './claude.ts';
import type { DiscStore } from './disc-store.ts';
import type { Documents } from './documents.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';
import { createInsightsPart } from './insights-ui.ts';
import type { InsightsStore } from './insights-store.ts';
import type { Draft, PostingDetail } from './types.ts';

export interface CareerViewContext {
  career: CareerStore;
  disc: DiscStore;
  /** What is noticed about how you work, and the chooser (#414). */
  insights: InsightsStore;
  drafts(): Promise<Record<string, Draft>>;
  choose(): unknown;
  docs: Pick<Documents, 'load' | 'list' | 'get' | 'open' | 'onChange'>;
  tracker: Tracker;
  getKey(): string;
  addSpend(usd: number): unknown;
  openKey(): unknown;
  postingOf(key: string): Promise<string>;
  rerender(): void;
  /** What the side panel's buttons do (#403). */
  side: Pick<CareerAsideContext, 'companyName' | 'openApps' | 'openRoles'>;
}
const PARTS: [Part, string, string, string][] = [
  ['strengths', 'Strengths', 'What speaks for you so far.', 'Nothing to say yet. It fills in as you apply and note what came back.'],
  ['gaps', 'Gaps', 'What employers ask for that your résumés do not show, and where results are thinner.', 'None found so far.'],
  ['opportunities', 'Opportunities', 'What could be worth doing next.', 'Nothing stands out yet.'],
  ['behavior', 'How you apply', 'Your own habits, as the numbers have them.', 'Nothing yet. It starts with your first application.'],
];
const KIND = { fact: ['Fact', 'Counted or read from your own data'], pattern: ['Pattern', 'Compared with your own average, once there are enough answers. A sign, not proof.'], idea: ['AI guess', 'A hypothesis by the AI. Test it before you believe it.'] } as const;
/** How many postings are read for what they ask for: the newest applications first. */
const READ = 60;

export function createCareerView(ctx: CareerViewContext) {
  const U: { open: string | null; busy: boolean; error: string; note: string; est: number; estFor: string } = { open: null, busy: false, error: '', note: '', est: 0, estFor: '' };
  const postings = new Map<string, string>(), asked = new Set<string>();
  // The page you are typing in is kept until something saved changes it.
  let root: HTMLElement | null = null, stale = true, toAdd = false, section = '';
  let ready = false, reading = 0, failed = false;
  const insightsPart = createInsightsPart({ insights: ctx.insights, tracker: ctx.tracker, drafts: ctx.drafts, choose: ctx.choose, redraw: () => fresh() });
  Promise.all([ctx.career.load(), ctx.docs.load(), ctx.disc.load(), insightsPart.load()]).then(() => { ready = true; ctx.rerender(); }, () => { failed = true; ctx.rerender(); });
  const fresh = () => { stale = true; ctx.rerender(); };
  ctx.career.onChange(fresh); ctx.docs.onChange(fresh); ctx.disc.onChange(fresh); ctx.insights.onChange(fresh);
  const discPart = createDiscPart({ disc: ctx.disc, docs: ctx.docs, getKey: ctx.getKey, addSpend: ctx.addSpend, openKey: ctx.openKey, redraw: fresh });

  /** The words of the postings you applied to: from Borderless, or as you pasted them. Four at a time. */
  async function readPostings() {
    const todo = applications(ctx.tracker.data).filter((a) => !a.keys.some((k) => asked.has(k))).sort((a, b) => String(b.r.appliedAt).localeCompare(String(a.r.appliedAt))).slice(0, Math.max(0, READ - asked.size));
    if (!todo.length || reading) return;
    for (const a of todo) asked.add(a.r.key);
    reading = todo.length;
    const one = async () => {
      for (let a = todo.shift(); a; a = todo.shift()) {
        const { r } = a;
        try {
          let text = await ctx.postingOf(r.key);
          if (!text && r.id != null && !r.source) { const res = await fetch(`/api/postings/${encodeURIComponent(r.id)}`); if (res.ok) text = ((await res.json()) as PostingDetail).description ?? ''; }
          if (text) postings.set(r.key, text);
        } catch { /* this one is left out of the count, which says how many were read */ }
      }
    };
    await Promise.all([one(), one(), one(), one()]);
    reading = 0; ctx.rerender();
  }
  const input = (): CareerInput => ({ T: ctx.tracker.data, docs: ctx.docs.list(), career: ctx.career.data, postings });

  // ---------- skills ----------
  const chip = (x: ProfileSkill) => h('button', { class: `cp-chip${x.from === 'résumé' ? '' : ' own'}${U.open === x.key ? ' on' : ''}`, type: 'button', 'aria-expanded': String(U.open === x.key), 'data-skill': x.key,
    title: x.from === 'résumé' ? 'Read from your résumés' : x.from === 'you' ? 'You told us; not in a résumé yet' : 'In your résumés, and confirmed by you', onclick: () => { U.open = U.open === x.key ? null : x.key; ctx.rerender(); } }, x.name, x.from === 'you' ? h('span', { 'aria-hidden': 'true' }, ' +') : null);
  function editor(x: ProfileSkill): Kid {
    const where = h('input', { class: 'inp', id: 'cp-where', type: 'text', maxlength: 600, value: x.where ?? '', placeholder: 'Which job, and what did you do with it?' });
    const cat = h('select', { class: 'inp', id: 'cp-cat' }, Object.entries(CATS).map(([k, t]) => h('option', { value: k, selected: k === x.cat }, t)));
    const mine = answerFor(ctx.career.data, x.name);
    return h('form', { class: 'cp-edit', onsubmit: async (e: SubmitEvent) => { e.preventDefault(); U.open = null; await ctx.career.setSkill(mine?.name ?? x.name, { have: true, where: where.value, cat: cat.value as SkillCat }); } },
      h('strong', null, x.name), h('label', { for: 'cp-where' }, 'What you did with it', where), h('label', { for: 'cp-cat' }, 'Kind', cat),
      h('div', { class: 'row' }, h('button', { class: 'sg sm on', type: 'submit' }, 'Save'), mine ? h('button', { class: 'sg sm', type: 'button', onclick: async () => { U.open = null; await ctx.career.removeSkill(mine.name); } }, x.from === 'both' ? 'Remove what I added' : 'Remove') : null),
      h('p', { class: 'mut hint' }, x.from === 'résumé' ? 'From your résumés. What you add here goes into the next résumé or letter made for you.' : 'The next résumé or letter made for you can use this.'));
  }
  function skills(): Kid {
    const P = profileOf(ctx.docs.list(), ctx.career.data), no = Object.values(ctx.career.data.skills).filter((x) => !x.have), facts = Object.values(ctx.career.data.facts);
    const name = h('input', { class: 'inp', type: 'text', maxlength: 80, 'aria-label': 'A skill or tool to add', placeholder: 'A skill or tool', required: true });
    return h('section', { class: 'cp-skills', id: 'cp-skills' }, h('h3', null, 'Your skills'),
      h('p', { class: 'mut' }, P.size ? 'Read from your résumés, and what you confirmed (+). Press one to say what you did with it, or to move it.' : 'Add a résumé, and the skills in it show here. You can also add them yourself.'),
      P.size ? null : h('button', { class: 'sg', type: 'button', onclick: () => ctx.docs.open() }, 'Open 📄 Résumés & letters'),
      h('dl', null, (Object.keys(CATS) as SkillCat[]).map((c) => { const list = P.get(c), open = list?.find((x) => x.key === U.open); return list && h('div', null, h('dt', null, CATS[c]), h('dd', null, list.map(chip), open ? editor(open) : null)); })),
      h('form', { class: 'cp-add', onsubmit: async (e: SubmitEvent) => { e.preventDefault(); const n = name.value.trim(); if (!n) return; toAdd = true; await ctx.career.setSkill(n, { have: true, cat: catOf(n) }); } }, name, h('button', { class: 'sg', type: 'submit' }, 'Add')),
      no.length || facts.length ? h('details', null, h('summary', null, 'Your other answers'), no.length ? h('p', { class: 'mut' }, 'Not done yet, so never asked again and never in a résumé:') : null,
        h('ul', { class: 'cp-no' }, no.map((x) => h('li', null, x.name, ' ', h('button', { class: 'lk', type: 'button', 'aria-label': `I have done ${x.name}`, onclick: () => ctx.career.setSkill(x.name, { have: true }) }, 'I have now'), ' · ', h('button', { class: 'lk', type: 'button', 'aria-label': `Ask me about ${x.name} again`, onclick: () => ctx.career.removeSkill(x.name) }, 'Ask me again'))),
          facts.map((f) => h('li', null, f.text || `${f.about}: none`, ' ', h('button', { class: 'lk', type: 'button', 'aria-label': `Remove ${f.text || f.about}`, onclick: () => ctx.career.removeFact(f.about) }, 'Remove'))))) : null);
  }

  // ---------- findings ----------
  const tag = (k: keyof typeof KIND) => h('span', { class: `cp-k ${k}`, title: KIND[k][1] }, KIND[k][0]);
  const line = (f: Finding) => h('li', null, tag(f.kind), h('div', null, h('p', null, f.text), h('p', { class: 'mut' }, f.from)));
  const idea = (i: Idea) => h('li', null, tag('idea'), h('div', null, h('p', null, i.text), i.test ? h('p', null, h('strong', null, 'Try it: '), i.test) : null, h('details', null, h('summary', null, 'Based on'), h('ul', null, i.based_on.map((b) => h('li', null, b))))));
  async function guess() {
    const key = ctx.getKey();
    if (!key || U.busy) return;
    const F = findings(input()), all = PARTS.flatMap(([p]) => F[p].map((f) => ({ ...f, part: p }))).map((f, i) => ({ n: i + 1, ...f }));
    Object.assign(U, { busy: true, error: '' }); ctx.rerender();
    const ai = await import('./claude.ts').catch(() => null);
    try {
      if (!ai) throw new Error('This part could not be loaded. Check your connection and try again.');
      const r = await ai.careerIdeas(await ai.makeClient(key), all);
      ctx.addSpend(r.usd);
      await ctx.career.setIdeas(r.ideas.map((i) => ({ ...i, based_on: i.based_on.flatMap((n) => all[n - 1]?.text ?? []) })));
      U.note = `Cost ${usd(r.usd)}.${r.ideas.length ? '' : ' It had nothing to add: there is too little to go on yet.'}`;
    } catch (err) {
      const paid = (err as PaidError | undefined)?.usd; if (paid) ctx.addSpend(paid);
      U.error = String(ai ? (await ai.describeError(err)).text : (err as Error).message).split(key).join('[key]');
    }
    U.busy = false; ctx.rerender();
  }
  function ideasBar(F: ReturnType<typeof findings>): Kid {
    const all = PARTS.flatMap(([p]) => F[p].map((f) => ({ ...f, part: p }))).map((f, i) => ({ n: i + 1, ...f })), saved = ctx.career.data.ideas, sig = JSON.stringify(all);
    if (all.length < 3) return null;
    if (ctx.getKey() && U.estFor !== sig) { U.estFor = sig; import('./claude.ts').then((m) => { U.est = m.ideasCost(all); ctx.rerender(); }, () => {}); }
    return h('div', { class: 'cp-ai' }, U.error ? h('p', { class: 'err', role: 'alert' }, U.error) : null,
      h('div', { class: 'row' }, ctx.getKey() ? h('button', { class: 'sg', type: 'button', disabled: U.busy, onclick: guess }, U.busy ? 'Thinking…' : saved ? '✦ Ask the AI again' : '✦ Ask the AI what it makes of this') : h('button', { class: 'sg', type: 'button', onclick: () => ctx.openKey() }, 'Add your AI key for guesses'),
        h('span', { class: 'mut' }, ctx.getKey() ? `${U.est ? `About ${usd(U.est)}. ` : ''}Sends the statements on this page to ${sentTo()}, not your files. ${U.note}` : 'Optional. Everything else here is worked out without AI.'),
        saved ? h('button', { class: 'lk', type: 'button', onclick: () => { U.note = ''; ctx.career.setIdeas(null); } }, `Remove the guesses of ${fmtDay(localDay(saved.at))}`) : null));
  }
  const goTo = (id: string) => { const el = root?.querySelector<HTMLElement>(`#${id}`); el?.scrollIntoView({ block: 'start' }); el?.focus({ preventScroll: true }); };
  /** Your whole profile in one row: each opens the part it is about. */
  function glance(): Kid {
    const apps = applications(ctx.tracker.data), won = apps.filter((a) => a.m.interview || a.m.offer).length, resumes = ctx.docs.list('resume').filter((d) => !d.forJob).length, P = profileOf(ctx.docs.list(), ctx.career.data), skillsN = [...P.values()].reduce((n, l) => n + l.length, 0), r = discPart.together();
    const go = (id: string) => () => goTo(id);
    const cell = (n: Kid, text: string, id: string, cls = '') => h('li', { class: cls }, h('button', { type: 'button', onclick: go(id) }, h('b', null, n), h('span', null, text)));
    return h('ul', { class: 'cp-glance', 'aria-label': 'At a glance' },
      cell(r?.shares ? styleName(r.style) : 'Not read yet', r?.shares ? 'How your words come across' : r ? 'Too little to say how you come across' : 'How your words come across', 'cp-disc', 'wide'),
      cell(skillsN, `skill${skillsN === 1 ? '' : 's'}`, 'cp-skills'), cell(apps.length, `application${apps.length === 1 ? '' : 's'}`, 'cp-search'), cell(won, `with an interview or offer`, 'cp-search'),
      cell(resumes, `résumé${resumes === 1 ? '' : 's'}${ctx.disc.data.linkedin ? ' and LinkedIn' : ''}`, 'cp-disc'));
  }
  function view(): HTMLElement {
    if (failed) return h('div', { class: 'intel' }, h('p', { class: 'mut' }, 'Your saved data could not be read. Reload the page to try again.'));
    if (!ready) return h('div', { class: 'loading' }, 'Loading…');
    readPostings();
    // On a phone the page is in a shadow root, which keeps its own focus.
    const at = root ? (root.getRootNode() as Document | ShadowRoot).activeElement : null, held = root && at && root.contains(at) ? at.id : '';
    if (!stale && root && at && root.contains(at) && /^(?:INPUT|SELECT|TEXTAREA)$/.test(at.tagName)) return root;
    if (held) requestAnimationFrame(() => root?.querySelector<HTMLElement>(`#${CSS.escape(held)}`)?.focus({ preventScroll: true }));
    stale = false;
    if (toAdd) { toAdd = false; requestAnimationFrame(() => root?.querySelector<HTMLElement>('.cp-add input')?.focus()); }
    const I = input(), F = findings(I), n = applications(ctx.tracker.data).length, ideas = ctx.career.data.ideas?.list ?? [], top = wantedIn(I), often = top.list.slice(0, 12);
    const part = (p: Part) => ideas.filter((i) => ({ strength: 'strengths', gap: 'gaps', opportunity: 'opportunities' })[i.kind] === p);
    if (section) { const id = section; section = ''; requestAnimationFrame(() => goTo(id)); }
    root = h('div', { class: 'intel cp' }, h('div', { class: 'cp-head' }, h('h2', null, 'Career profile'),
      h('p', { class: 'mut' }, `From ${n} application${n === 1 ? '' : 's'}, your résumés and letters, and your answers. Worked out in this browser and kept here only. It changes as you go.`),
      glance()),
    discPart.view(),
    skills(),
    insightsPart.view(),
    h('section', { class: 'cp-search', id: 'cp-search' }, h('h3', null, 'Your search so far'),
      h('p', null, 'A rejection is a signal, not proof. Most come without a reason, and many have nothing to do with you.'),
      h('ul', { class: 'cp-key' }, (Object.keys(KIND) as (keyof typeof KIND)[]).map((k) => h('li', null, tag(k), ' ', KIND[k][1])))),
    h('div', { class: 'cp-parts' }, PARTS.map(([p, title, about, empty]) => h('section', { class: `cp-part ${p}` }, h('h4', null, title), h('p', { class: 'mut' }, about),
      F[p].length || part(p).length ? h('ul', { class: 'cp-list' }, F[p].map(line), part(p).map(idea)) : h('p', { class: 'cp-empty' }, reading && p !== 'behavior' ? 'Reading the postings you applied to…' : empty)))),
    often.length ? h('section', { class: 'cp-want' }, h('h3', null, 'What your postings keep asking for'), h('p', { class: 'mut' }, `Read in ${top.read} of the ${n} postings you applied to.`),
      h('ul', null, often.map((w) => h('li', { class: w.have || w.said ? 'yes' : '' }, h('span', null, w.label), h('span', { class: 'dx-bar' }, h('i', { style: { width: `${Math.round(w.n / top.read * 100)}%` } })), h('span', { class: 'm' }, `${w.n} of ${top.read}`), h('span', { class: 'mut' }, w.have ? 'In your résumé' : w.said ? 'You have it; not in your résumé' : w.said === false ? 'Not yet' : 'Not in your résumé'),
        !w.have && w.said === null ? h('button', { class: 'lk', type: 'button', 'aria-label': `I have experience with ${w.label}`, onclick: () => ctx.career.setSkill(w.label, { have: true }) }, 'I have this') : h('span'))))) : null,
    ideasBar(F));
    for (const el of root.querySelectorAll<HTMLElement>('#cp-disc, #cp-skills, #cp-insights, #hw-ctl, #cp-search')) el.tabIndex = -1;
    return root;
  }
  /** The side panel (#403): what to do next, beside this page and beside Applications (#434). */
  function aside(onCareer: boolean): HTMLElement[] {
    if (!ready) return [h('div', { class: 'loading' }, failed ? 'Your saved data could not be read.' : 'Loading…')];
    const w = wantedIn(input());
    return careerAside(nextSteps(ctx.tracker.data, w.list), w.read, { ...ctx.side, onCareer, goTo,
      remind: (key, day) => { ctx.tracker.setFollowUp(key, day); fresh(); }, answer: (skill, have) => { ctx.career.setSkill(skill, { have }); } });
  }
  /** Shows the page from one of its parts on, by id: at once, or when it is drawn (#559). */
  const focusSection = (id: string) => { section = id; stale = true; };
  return { view, aside, focusSection };
}
