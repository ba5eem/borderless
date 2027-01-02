// The Insights tab of Applications (#416): what your applications say together. The funnel, where it seems to
// stop, what to look at first, when the rejections came, what the postings asked for beside what you have, how
// each group did, and the changes you are trying out. Worked out here by apps-insight.ts, without AI and sent nowhere.
// Every line says what it is: a fact, a pattern, a possible explanation, or something an employer told you.
// With your own AI key, and only when you press the button, the statements of the page (never your files, the
// postings or an employer's name) go to the AI service you chose, and its guesses are shown as guesses.

import { ENOUGH, kindLabel } from './bullets.ts';
import { fmtDay, h, usd } from './dom.ts';
import { confirmAction } from './ask.ts';
import { MIN_SAY, TIMING, compare, groupsOf, insights, statementsOf } from './apps-insight.ts';
import { sentTo } from './llm/providers.ts';
import { localDay } from './tracker.ts';
import type { CareerStore, Idea } from './career.ts';
import type { PaidError } from './claude.ts';
import type { Documents } from './documents.ts';
import type { Kid } from './dom.ts';
import type { Basis, Confidence, Cut, Gap, Group, Insights, Rec, Side, TimingKey } from './apps-insight.ts';
import type { Experiment, InsightStore } from './apps-insight-store.ts';
import type { Tracker } from './tracker.ts';
import type { Day } from './types.ts';

export interface InsightViewContext {
  tracker: Tracker;
  docs: Pick<Documents, 'load' | 'list' | 'onChange'>;
  career: CareerStore;
  store: InsightStore;
  /** Reads the postings that have no words kept yet; `busy` while it does. */
  capture: { run(records: { key: string; appliedAt?: string }[]): Promise<number>; readonly busy: number };
  /** Your AI key, if you added one: then the page offers the AI's guesses too. '' without. */
  getKey(): string;
  addSpend(usd: number): unknown;
  openKey(): unknown;
  redraw(): void;
  addApplication(): void;
  importCsv(): void;
}

export const BASIS: Record<Basis, [tag: string, means: string]> = {
  fact: ['Fact', 'Counted or read from your own records.'],
  pattern: ['Pattern', 'It repeats across your applications. Happening together is not a cause.'],
  possible: ['Possible', 'One explanation that would fit. Test it before you believe it.'],
  confirmed: ['Employer said', 'What an employer told you, as you noted it.'],
};
const CONF: Record<Confidence, string> = { low: 'Low', medium: 'Medium', high: 'High' };
const CUTS: [Cut, string][] = [['kind', 'Kind of job'], ['seniority', 'Level'], ['workplace', 'Remote or on site'], ['resume', 'Résumé sent'], ['origin', 'Where the record came from'], ['via', 'Where you applied']];
const STATE: Record<Gap['state'], string> = { shown: 'In your résumé', unshown: 'You have it; not in your résumé', no: 'You said: not yet', unknown: 'Not in your résumé' };
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (n: number, of: number) => (of ? Math.round(n / of * 100) : 0);

export function createInsightView(ctx: InsightViewContext) {
  const U: { cut: Cut; allGaps: boolean; form: { name: string; change: string; start: Day; kind: string } | null; error: string; ai: { busy: boolean; error: string; note: string; est: number; estFor: string } } = { cut: 'kind', allGaps: false, form: null, error: '', ai: { busy: false, error: '', note: '', est: 0, estFor: '' } };
  let ready = false, failed = false;
  Promise.all([ctx.store.load(), ctx.docs.load(), ctx.career.load()]).then(() => { ready = true; ctx.redraw(); }, () => { failed = true; ctx.redraw(); });
  ctx.store.onChange(ctx.redraw); ctx.career.onChange(ctx.redraw);

  const tag = (b: Basis) => h('span', { class: `ins-k ${b}`, title: BASIS[b][1] }, BASIS[b][0]);
  const bar = (n: number, of: number, cls = '') => h('span', { class: `ins-bar ${cls}`, 'aria-hidden': 'true' }, h('i', { style: { width: `${pct(n, of)}%` } }));
  const sec = (id: string, title: string, about: Kid, ...kids: Kid[]) => h('section', { class: `ins-sec ${id}`, 'aria-labelledby': `ins-${id}` }, h('h3', { id: `ins-${id}` }, title), about ? h('p', { class: 'mut' }, about) : null, ...kids);
  const little = (text: string) => h('p', { class: 'ins-little', role: 'note' }, h('strong', null, 'Too little to go on yet. '), text);
  const askSkill = (label: string) => h('span', { class: 'ins-ask' }, 'Have you used it? ', h('button', { class: 'lk', type: 'button', 'aria-label': `I have used ${label}`, onclick: () => ctx.career.setSkill(label, { have: true }) }, 'I have'), ' · ',
    h('button', { class: 'lk', type: 'button', 'aria-label': `I have not used ${label} yet`, onclick: () => ctx.career.setSkill(label, { have: false }) }, 'Not yet'));

  // ---------- overview ----------
  function overview(I: Insights): Kid {
    const F = I.funnel, row = (label: string, n: number, note = '', cls = '') => h('li', { class: cls }, h('span', null, label), bar(n, F.total, cls), h('b', { class: 'm' }, n), h('span', { class: 'mut' }, note));
    return sec('overview', 'Overview', `From ${s(F.total, 'application')}. Each is counted once, at the furthest it got.`,
      h('ul', { class: 'ins-funnel', 'aria-label': 'Your applications by what came back' },
        row('Sent', F.total, F.undated ? `${F.undated} with no day` : ''),
        row('Waiting', F.waiting, 'No answer noted yet'),
        row('No reply', F.noReply, 'You marked them as unanswered'),
        row('Turned down', F.rejected, F.outside ? `${F.outside} for your region, a permit, pay or a closed role: not about you, and left out of the rate` : '', 'no'),
        row('Interviews', F.interviews, F.interviewRate === null ? `Too few answers for a rate: ${F.answered} of ${MIN_SAY}` : `${pct(F.interviews, F.answered)}% of the ${F.answered} with an answer`, 'yes'),
        row('Offers', F.offers, '', 'yes'),
        F.withdrawn ? row('Withdrawn', F.withdrawn, 'You took them back') : null),
      h('div', { class: 'ins-stop' }, h('h4', null, 'Where it seems to stop'), h('p', null, tag(I.stops.stage === 'unknown' ? 'fact' : 'pattern'), ' ', I.stops.text), h('p', { class: 'mut' }, I.stops.from)));
  }

  // ---------- recommendations ----------
  const rec = (r: Rec) => h('li', { class: `ins-rec ${r.basis}` }, h('div', { class: 'ins-rec-h' }, tag(r.basis), h('h4', null, r.pattern)),
    h('dl', null,
      h('div', null, h('dt', null, 'What it rests on'), h('dd', null, h('ul', null, r.evidence.map((e) => h('li', null, e))))),
      h('div', null, h('dt', null, 'Confidence'), h('dd', null, h('span', { class: `ins-conf ${r.confidence}` }, CONF[r.confidence]), ` · ${s(r.n, 'application')} behind it`)),
      h('div', null, h('dt', null, 'Why it might matter'), h('dd', null, r.why)),
      h('div', null, h('dt', null, 'What to try'), h('dd', null, r.next, r.skill && r.id.startsWith('skill-') ? [' ', askSkill(r.skill)] : null))));
  function recs(I: Insights): Kid {
    return sec('recs', 'What to look at first', 'The best supported first. None of these is the reason an employer said no: only an employer knows that.',
      !I.enough ? little(`${s(I.rows.length, 'application')} so far. Recommendations start at ${MIN_SAY}, so that one unlucky answer is not read as a pattern.`)
        : I.recs.length ? h('ol', { class: 'ins-recs' }, I.recs.map(rec))
          : h('p', { class: 'ins-none' }, 'Nothing stands out in your records so far. ', I.missing.length ? 'What is missing below would let this page say more.' : 'That is an answer too: no single thing explains your results.'));
  }

  // ---------- the AI's guesses, when you ask (your own key) ----------
  const KIND: Record<Idea['kind'], string> = { strength: 'May be working', gap: 'May be holding you back', opportunity: 'Worth trying' };
  async function guess(I: Insights) {
    const key = ctx.getKey(), A = U.ai, all = statementsOf(I);
    if (!key || A.busy) return;
    Object.assign(A, { busy: true, error: '', note: '' }); ctx.redraw();
    const ai = await import('./claude.ts').catch(() => null);
    try {
      if (!ai) throw new Error('This part could not be loaded. Check your connection and try again.');
      const r = await ai.careerIdeas(await ai.makeClient(key), all);
      ctx.addSpend(r.usd);
      await ctx.store.setIdeas(r.ideas.map((i) => ({ ...i, based_on: i.based_on.flatMap((n) => all[n - 1]?.text ?? []) })));
      A.note = `Cost ${usd(r.usd)}.${r.ideas.length ? '' : ' It had nothing to add: there is too little to go on yet.'}`;
    } catch (err) {
      const paid = (err as PaidError | undefined)?.usd; if (paid) ctx.addSpend(paid);
      A.error = String(ai ? (await ai.describeError(err)).text : (err as Error).message).split(key).join('[key]');
    }
    A.busy = false; ctx.redraw();
  }
  function aiPart(I: Insights): Kid {
    const A = U.ai, all = statementsOf(I), saved = ctx.store.ideas, key = ctx.getKey(), sig = JSON.stringify(all);
    const idea = (i: Idea) => h('li', { class: 'ins-rec idea' }, h('div', { class: 'ins-rec-h' }, h('span', { class: 'ins-k idea', title: 'A hypothesis by the AI. Test it before you believe it.' }, 'AI guess'), h('h4', null, i.text)),
      h('dl', null, h('div', null, h('dt', null, 'Kind'), h('dd', null, KIND[i.kind])), i.test ? h('div', null, h('dt', null, 'Try it'), h('dd', null, i.test)) : null,
        h('div', null, h('dt', null, 'Based on'), h('dd', null, h('ul', null, i.based_on.map((b) => h('li', null, b)))))));
    if (all.length < 3) return sec('ai', 'What an AI makes of it', null, little(`The AI is only asked once there are ${MIN_SAY} applications: from less, a guess would be made up.`));
    if (key && A.estFor !== sig) { A.estFor = sig; import('./claude.ts').then((m) => { A.est = m.ideasCost(all); ctx.redraw(); }, () => {}); }
    return sec('ai', 'What an AI makes of it', 'Guesses, each with the statements of this page it rests on and a way to test it. The counts above stay as they are: the AI adds to them, and changes none.',
      A.error ? h('p', { class: 'err', role: 'alert' }, A.error) : null,
      saved?.list.length ? h('ol', { class: 'ins-recs' }, saved.list.map(idea)) : null,
      h('div', { class: 'row' }, key ? h('button', { class: 'sg', type: 'button', disabled: A.busy, onclick: () => guess(I) }, A.busy ? 'Thinking…' : saved ? '✦ Ask the AI again' : '✦ Ask the AI what it makes of this') : h('button', { class: 'sg', type: 'button', onclick: () => ctx.openKey() }, 'Add your AI key for guesses'),
        h('span', { class: 'mut' }, key ? `${A.est ? `About ${usd(A.est)}. ` : ''}Sends the ${all.length} statements of this page to ${sentTo()}: counts and patterns, no employer’s name, no posting, none of your files. ${A.note}` : 'Optional. Everything else here is worked out without AI.'),
        saved ? h('button', { class: 'lk', type: 'button', onclick: () => { A.note = ''; ctx.store.setIdeas(null); } }, `Remove the guesses of ${fmtDay(localDay(saved.at))}`) : null));
  }

  // ---------- rejections ----------
  function rejections(I: Insights): Kid {
    const T = I.timing, keys: TimingKey[] = ['early', 'days', 'weeks', 'interview', 'undated'];
    if (!T.total) return sec('no', 'Rejections', null, h('p', { class: 'ins-none' }, 'No rejection noted. When one comes, set “What came back” on the application, with the day and the reason if they gave one.'));
    return sec('no', 'Rejections', `${s(T.total, 'rejection')}. How long each took is counted from the days you noted.`,
      h('ul', { class: 'ins-funnel', 'aria-label': 'Rejections by how long they took' }, keys.filter((k) => T.by[k] || k !== 'interview').map((k) => h('li', null, h('span', null, TIMING[k]), bar(T.by[k], T.total), h('b', { class: 'm' }, T.by[k]), h('span', { class: 'mut' }, `${pct(T.by[k], T.total)}%`)))),
      h('p', null, tag('fact'), ' ', T.median === null ? `Too few dated rejections for a middle wait: ${T.dated} of 3.` : `The middle wait was ${T.median ? s(T.median, 'day') : 'less than a day'}, from ${T.dated} rejections with both days and no interview.`),
      h('p', { class: 'mut' }, 'How fast a no came is a hint, not proof. It does not show whether a person or a program read your application: that is only known when an employer says so.'),
      I.reasons.length ? h('div', null, h('h4', null, 'Reasons employers gave'), h('ul', { class: 'ins-told' }, I.reasons.map(([, label, n]) => h('li', null, tag('confirmed'), ' ', `${label}: ${n}`)))) : null,
      I.feedback.length ? h('div', null, h('h4', null, 'What employers told you'), h('ul', { class: 'ins-told' }, I.feedback.slice(0, 8).map((r) => h('li', null, tag('confirmed'), ' ', h('strong', null, r.company || r.title), ': ', r.feedback)))) : null);
  }

  // ---------- what the postings ask for ----------
  function gaps(I: Insights): Kid {
    const G = I.gaps, of = G.unsuccessfulRead, all = G.list.filter((g) => g.n >= 2 || G.read < MIN_SAY), list = U.allGaps ? all : all.slice(0, 12), reading = ctx.capture.busy;
    const about = `Read in ${G.read} of your ${s(I.rows.length, 'posting')}${reading ? `; reading ${reading} more…` : ''}. ${of ? `Behind applications that went nowhere (a no or silence, with no interview): ${of}.` : ''}`;
    if (!G.read) return sec('gaps', 'What these jobs ask for', null, h('p', { class: 'ins-none' }, reading ? 'Reading the postings you applied to…' : 'No posting text is kept for your applications yet. Borderless keeps it when you apply to a role found here. For the others, paste it with Edit on the application.'));
    return sec('gaps', 'What these jobs ask for', about,
      G.read < MIN_SAY ? little(`${s(G.read, 'posting')} read. The counts are shown; nothing is made of them before ${MIN_SAY}.`) : null,
      h('table', { class: 'ins-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Skill'), h('th', { scope: 'col', class: 'm' }, 'Went nowhere'), h('th', { scope: 'col', class: 'm' }, 'All read'), h('th', { scope: 'col', class: 'm' }, 'Required'), h('th', { scope: 'col' }, 'You'))),
        h('tbody', null, list.map((g) => h('tr', { class: g.state }, h('th', { scope: 'row' }, g.label), h('td', { class: 'm' }, of ? `${g.unsuccessful} of ${of}` : '—'), h('td', { class: 'm' }, `${g.n} of ${G.read}`), h('td', { class: 'm', title: 'Asked for as a requirement; the rest call it a plus' }, `${g.required} of ${g.n}`),
          h('td', null, STATE[g.state], g.state === 'unknown' ? [' · ', askSkill(g.label)] : null))))),
      all.length > 12 ? h('button', { class: 'lk', type: 'button', onclick: () => { U.allGaps = !U.allGaps; ctx.redraw(); } }, U.allGaps ? 'Show the first 12' : `Show all ${all.length}`) : null,
      h('p', { class: 'mut' }, 'A skill is never added to a résumé because a posting asks for it: only what your files and your answers say goes in.'));
  }

  // ---------- groups ----------
  function groups(I: Insights): Kid {
    const docs = ctx.docs.list(), cuts = CUTS.filter(([k]) => k !== 'via' || I.rows.some((r) => r.via)), G = groupsOf(I.rows, U.cut, (id) => docs.find((d) => d.id === id)?.name ?? null);
    const beside = (g: Group): Kid => (g.beside ? [tag('pattern'), ' ', g.beside === 'better' ? 'More interviews than the rest' : 'Fewer interviews than the rest'] : g.key ? h('span', { class: 'mut' }, g.answered < ENOUGH ? `Too few answers: ${g.answered} of ${ENOUGH}` : 'No clear difference') : h('span', { class: 'mut' }, '—'));
    return sec('groups', 'How each group did', `A group is compared with the rest only when both have ${ENOUGH} answers, and only a clear difference is named.`,
      h('label', { class: 'ins-cut' }, 'Group by ', h('select', { class: 'se sm', 'aria-label': 'Group applications by', onchange: (e: Event & { target: HTMLSelectElement }) => { U.cut = e.target.value as Cut; ctx.redraw(); } }, cuts.map(([k, t]) => h('option', { value: k, selected: k === U.cut }, t)))),
      h('table', { class: 'ins-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, CUTS.find(([k]) => k === U.cut)?.[1]), ...['Sent', 'Answered', 'Interviews', 'Turned down', 'Waiting'].map((t) => h('th', { scope: 'col', class: 'm' }, t)), h('th', { scope: 'col' }, 'Beside the rest'))),
        h('tbody', null, G.map((g) => h('tr', null, h('th', { scope: 'row' }, g.label), ...[g.n, g.answered, g.interviews, g.rejected, g.waiting].map((n) => h('td', { class: 'm' }, n)), h('td', null, beside(g)))))));
  }

  // ---------- experiments ----------
  function experiment(I: Insights, x: Experiment): Kid {
    const c = compare(I.rows, x), side = (name: string, v: Side) => h('tr', null, h('th', { scope: 'row' }, name), ...[v.sent, v.answered, v.interviews, v.rejected, v.waiting].map((n) => h('td', { class: 'm' }, n)));
    return h('li', { class: `ins-exp ${c.verdict}` }, h('h4', null, x.name), h('p', { class: 'mut' }, `Since ${fmtDay(x.start)} ${x.start.slice(0, 4)}${x.end ? ` to ${fmtDay(x.end)}` : ''}${x.kind ? ` · ${kindLabel(x.kind)} only` : ''}${x.change ? ` · ${x.change}` : ''}`),
      h('table', { class: 'ins-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, ''), ...['Sent', 'Answered', 'Interviews', 'Turned down', 'Waiting'].map((t) => h('th', { scope: 'col', class: 'm' }, t)))), h('tbody', null, side('Before', c.before), side(x.end ? 'During' : 'Since', c.after))),
      h('p', null, tag(c.verdict === 'early' || c.verdict === 'same' ? 'fact' : 'pattern'), ' ', c.text, c.left ? ` ${s(c.left, 'application')} with no day ${c.left === 1 ? 'is' : 'are'} on neither side.` : ''),
      h('div', { class: 'row' }, x.end ? null : h('button', { class: 'sg sm', type: 'button', 'aria-label': `End ${x.name} today`, onclick: () => ctx.store.saveExperiment({ ...x, end: localDay() }) }, 'End it today'),
        h('button', { class: 'lk', type: 'button', 'aria-label': `Remove ${x.name}`, onclick: async () => { if (await confirmAction('Remove this experiment?', { detail: 'Your applications stay.', yes: 'Remove', danger: true })) ctx.store.removeExperiment(x.id); } }, 'Remove')));
  }
  function experiments(I: Insights): Kid {
    const list = ctx.store.experiments, kinds = groupsOf(I.rows, 'kind').filter((g) => g.key), f = U.form;
    const field = (id: string, label: string, el: HTMLElement) => h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), el);
    const form = f ? h('form', { class: 'ins-form', onsubmit: async (e: SubmitEvent) => {
      e.preventDefault();
      if (!f.name.trim()) { U.error = 'Give it a name.'; ctx.redraw(); return; }
      U.form = null; U.error = '';
      await ctx.store.saveExperiment({ name: f.name, change: f.change, start: f.start, ...(f.kind ? { kind: f.kind } : {}) });
    } }, U.error ? h('p', { class: 'err', role: 'alert' }, U.error) : null,
    field('ins-x-name', 'What you are trying', h('input', { class: 'inp', id: 'ins-x-name', type: 'text', maxlength: 120, required: true, value: f.name, placeholder: 'A résumé made for each role', oninput: (e: Event & { target: HTMLInputElement }) => { f.name = e.target.value; } })),
    field('ins-x-change', 'What changed, in a line (optional)', h('input', { class: 'inp', id: 'ins-x-change', type: 'text', maxlength: 600, value: f.change, oninput: (e: Event & { target: HTMLInputElement }) => { f.change = e.target.value; } })),
    field('ins-x-start', 'From which day', h('input', { class: 'inp', id: 'ins-x-start', type: 'date', required: true, max: localDay(), value: f.start, onchange: (e: Event & { target: HTMLInputElement }) => { if (e.target.value) f.start = e.target.value; } })),
    kinds.length > 1 ? field('ins-x-kind', 'Compare only', h('select', { class: 'inp', id: 'ins-x-kind', onchange: (e: Event & { target: HTMLSelectElement }) => { f.kind = e.target.value; } }, h('option', { value: '' }, 'All kinds of jobs'), kinds.map((g) => h('option', { value: g.key, selected: g.key === f.kind }, `${g.label} (${g.n})`)))) : null,
    h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Start'), h('button', { class: 'lk', type: 'button', onclick: () => { U.form = null; U.error = ''; ctx.redraw(); } }, 'Cancel'))) : null;
    return sec('exp', 'Experiments', `Change one thing, then see whether the applications after it do better than the ones before. Nothing is said until each side has ${ENOUGH} answers.`,
      list.length ? h('ul', { class: 'ins-exps' }, list.map((x) => experiment(I, x))) : f ? null : h('p', { class: 'ins-none' }, 'No experiment yet. Your applications so far are the baseline: start one when you change something, such as the résumé you send, the kind of job, or the level.'),
      form ?? h('button', { class: 'sg', type: 'button', onclick: () => { U.form = { name: '', change: '', start: localDay(), kind: '' }; ctx.redraw(); requestAnimationFrame(() => document.getElementById('ins-x-name')?.focus()); } }, '+ Start an experiment'));
  }

  function view(): HTMLElement {
    if (failed) return h('div', { class: 'ins' }, h('p', { class: 'mut' }, 'Your saved data could not be read. Reload the page to try again.'));
    if (!ready) return h('div', { class: 'loading' }, 'Loading…');
    const T = ctx.tracker.data, records = Object.values(T.jobs ?? {}).filter((r) => r.appliedAt);
    // The words of postings not read yet: the page draws again as they come in.
    ctx.capture.run(records).then((n) => { if (n) ctx.redraw(); }, () => {});
    const postings = new Map(Object.entries(ctx.store.snapshots).map(([k, v]) => [k, v.text]));
    const I = insights({ T, docs: ctx.docs.list(), career: ctx.career.data, postings });
    const head = h('div', { class: 'ins-head' }, h('h2', null, 'Application insights'),
      h('p', null, 'What your applications say together, worked out in this browser and kept here only. Nobody here knows why an employer said no, so each line says what it is:'),
      h('ul', { class: 'ins-key' }, (Object.keys(BASIS) as Basis[]).map((b) => h('li', null, tag(b), ' ', BASIS[b][1]))));
    if (!I.rows.length) return h('div', { class: 'ins' }, head, h('div', { class: 'ins-start' }, h('p', null, 'No applications yet. Mark a role as applied, or bring in the ones you sent before: rejections count too, also when there was never an interview.'),
      h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: () => ctx.addApplication() }, '+ Add an application'), h('button', { class: 'sg', type: 'button', onclick: () => ctx.importCsv() }, 'Import a CSV file'))));
    return h('div', { class: 'ins' }, head,
      !I.enough ? little(`${s(I.rows.length, 'application')} so far. What was counted is shown below; patterns and recommendations start at ${MIN_SAY}. Applied elsewhere before? Add those, or import them from a file.`) : null,
      overview(I), recs(I), aiPart(I), rejections(I), gaps(I), groups(I), experiments(I),
      I.missing.length ? sec('missing', 'What is missing', 'Nothing is guessed for these. Filling them in lets the page say more.', h('ul', null, I.missing.map((m) => h('li', null, m))),
        h('div', { class: 'row' }, h('button', { class: 'lk', type: 'button', onclick: () => ctx.importCsv() }, 'Import applications from a CSV file'))) : null);
  }
  return { view };
}
