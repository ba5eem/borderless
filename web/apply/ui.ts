// ⚡ Quick apply (#415, #430). One role at a time, from wherever it is listed, in a dialog of three steps: the
// résumé, what the employer's form asks with your details filled in, and sending it on the employer's page.
// Its tab in Applications lists the roles you prepared and can prepare the ones you saved all at once.
// Borderless never sends an application itself and never answers for you: every hiring system it knows
// takes one only from you, or from the employer's own software.
//
// Everything about you stays in this browser (store.ts). The only requests are for a posting and its
// public form, by the posting's number. Loaded when it is first used.

import { ext, h, fmtDay, safeUrl, mountDialog } from '../dom.ts';
import { toast } from '../toast.ts';
import { workspace } from '../app-lists.ts';
import { limitOf, limitText } from '../avoid.ts';
import { customizeResume, customizeTip } from '../jobui.ts';
import { agoText, jobKey, localDay } from '../tracker.ts';
import { DIMS, DIM_KEYS, analyze, besidePosting, besideWords, inputOf, styleName } from '../disc.ts';
import { NOTE } from '../disc-ui.ts';
import { textDocx } from '../resume-file.ts';
import { atsPanel, kept } from '../ats-view.ts';
import { fromBase64 } from '../documents.ts';
import { DETAIL_FIELDS, LINK_NAME, detailsCount, detailsMissing, knownDetails, suggestDetails, wrongLinks } from './details.ts';
import { FROM_LABEL, WORK, blocks, learned, toSend, type Filled } from './fill.ts';
import { CHANNEL, FILLS, cannotFill, packetOf, type FillReport, type FromExtension, type FromPage, type PacketFile } from './packet.ts';
import { followed, prepareMany, prepareOne, type PrepareContext } from './batch.ts';
import { STATUS, alreadyApplied, nextStep, readiness, type Check, type NextStep, type Readiness, type Status } from './ready.ts';
import { logged, type ApplyStore } from './store.ts';
import { SYSTEMS } from './systems.ts';
import { besidePaste } from '../posting-link.ts';
import type { DiscResult } from '../disc.ts';
import type { Documents } from '../documents.ts';
import type { Kid } from '../dom.ts';
import type { Tracker } from '../tracker.ts';
import type { Doc, Job, JobRecord, PostingDetail, PostingForm, SomeProfile } from '../types.ts';
import type { Details, HowTo, Prepared } from './types.ts';

export interface QuickApplyContext {
  store: ApplyStore;
  tracker: Tracker;
  docs: Pick<Documents, 'load' | 'list' | 'get' | 'save' | 'open' | 'generals' | 'onChange' | 'fileOf'>;
  profile(): SomeProfile | null;
  companyName(id: string): string;
  openCover(job: Job): unknown;
  /** A posting's words you pasted in the workspace, when there are any. */
  postingOf(key: string): Promise<string>;
  /** Keeps what you pasted, for every box that asks for it (#567), and tells when it was pasted anywhere. */
  keepPosting(job: Job, text: string): void;
  onPasted(fn: () => void): void;
  /** Where the employer lists its roles, when the posting's own page is not known. */
  careersOf(job: Job): string | null;
  /** Draws the place this is shown in again (the tab's count). */
  redraw(): void;
}
export type QuickApply = ReturnType<typeof createQuickApply>;

const MARK: Record<'ok' | 'todo' | 'note', [sign: string, word: string]> = { ok: ['✓', 'Done'], todo: ['!', 'To do'], note: ['·', 'To know'] };
const LABEL = Object.fromEntries(DETAIL_FIELDS.map((f) => [f.key, f.label])) as Record<keyof Details, string>;
const shown = (v: Filled['value']) => (Array.isArray(v) ? v.join(', ') : v ?? '');

/** What the scan of a résumé against a posting said. */
type Scan = 'busy' | 'failed' | 'no-posting' | { score: number | null; missing: string[] };
const STEPS: [1 | 2 | 3, string][] = [[1, 'Your résumé'], [2, 'What the form asks'], [3, 'Submit on their page']];

export function createQuickApply(ctx: QuickApplyContext) {
  const el = h('div', { class: 'qa' });
  const dialog = h('dialog', { class: 'settings qa-dlg', 'aria-label': 'Quick apply' });
  mountDialog(dialog);
  // details: where the details form is open, on the page or in the application of this key. walk: the role in the dialog.
  const U: { walk: Job | null; reading: boolean; details: string; answers: boolean; picked: Set<string> | null; busy: { done: number; of: number } | null; stop: boolean; note: string; again: Set<string>; draft: Partial<Details> | null; sent: Record<string, string>; ready: boolean; failed: boolean } =
    { walk: null, reading: false, details: '', answers: false, picked: null, busy: null, stop: false, note: '', again: new Set(), draft: null, sent: {}, ready: false, failed: false };
  const { store, tracker, docs } = ctx;
  const PAGE = 'the page';
  const loaded = Promise.all([store.load(), docs.load()]).then(() => { U.ready = true; draw(); ctx.redraw(); }, () => { U.failed = true; draw(); });
  store.onChange(() => { draw(); ctx.redraw(); });
  docs.onChange(() => { attachMade(); draw(); });
  tracker.onChange(() => { saidApplied(); if (el.isConnected || dialog.open) draw(); });
  dialog.addEventListener('close', () => { U.walk = null; U.details = U.details === PAGE ? PAGE : ''; draw(); });

  // A press that leaves a box saves what was typed, which draws everything again. That waits until the press is over:
  // the button under it would be gone before it was let go, and nothing would happen (#429).
  let pressed = false, later = false, typing: string | null = null, writing: Promise<unknown> = Promise.resolve();
  for (const root of [el, dialog]) {
    root.addEventListener('pointerdown', () => { pressed = true; });
    root.addEventListener('input', (e) => { const t = e.target as HTMLElement; typing = t.matches('input:not([type=checkbox]), textarea') ? t.getAttribute('data-k') : null; });
    root.addEventListener('change', () => { typing = null; });
  }
  for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { if (pressed) setTimeout(() => { pressed = false; if (later) draw(); }); }, true);

  const jobOf = (r: JobRecord): Job => ({ key: r.key, id: r.id ?? null, title: r.title, company: r.company ?? null, companyName: r.companyName ?? (r.company ? ctx.companyName(r.company) : null), url: r.url, cats: r.cats ?? [], platform: r.platform ?? null, source: r.source, sourceName: r.sourceName, sourceLabel: r.sourceLabel, location: r.location ?? null });
  const nameOf = (p: Prepared) => p.job.title ?? 'A role';
  const coOf = (p: Prepared) => p.job.companyName ?? (p.job.company ? ctx.companyName(p.job.company) : '');
  const D = () => store.data;
  /** Your main résumés; without one, any résumé of yours, the newest first. */
  const mine = () => { const g = docs.generals(); return g.length ? g : docs.list('resume').filter((d) => d.text); };
  const known = () => knownDetails(D().details, mine(), ctx.profile());
  const stateOf = (p: Prepared): Readiness => readiness(p, { ...known(), answers: D().answers, doc: (id) => (id ? docs.get(id) : null), applied: alreadyApplied(p.key, tracker.data.jobs) });

  // ---------- the extension that fills the employer's form (extension/, packet.ts) ----------
  // It says it is here with a window message; without it this part of the page never shows.
  let filler: string | null = null;
  const tell = (m: FromPage extends infer M ? (M extends { channel: string; from: string } ? Omit<M, 'channel' | 'from'> : never) : never) => window.postMessage({ channel: CHANNEL, from: 'page', ...m }, location.origin);
  const countOf = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  /** What the extension did on the form, for the application's own trail. */
  const FILLED = 'The extension filled ', FILL_TIP = 'Opens the form and puts in what you approved. It does not press the form’s button.';
  const reportText = (r: FillReport) => [`${FILLED}${countOf(r.filled.length, 'box', 'boxes')} on the form`,
    r.failed.length ? `${r.failed.length} not filled: ${r.failed.map((f) => f.label).join(', ')}` : '', r.left.length ? `${r.left.length} left for you` : '', 'nothing was sent'].filter(Boolean).join('; ').slice(0, 600);
  window.addEventListener('message', (e: MessageEvent) => {
    const m = e.data as Partial<FromExtension> | null;
    if (e.source !== window || e.origin !== location.origin || !m || m.channel !== CHANNEL || m.from !== 'extension') return;
    if (m.type === 'here' && typeof m.version === 'string') { if (filler !== m.version) { filler = m.version; draw(); } return; }
    if (m.type === 'opened' && typeof m.key === 'string' && D().prepared[m.key]) change(m.key, 'The extension opened the form to fill in what you approved', (q) => q);
    if (m.type === 'refused' && typeof m.why === 'string') toast(m.why, { ms: 9000 });
    if (m.type === 'filled' && m.report && D().prepared[m.report.key]) change(m.report.key, reportText(m.report), (q) => q);
  });
  tell({ type: 'hello' });
  /** Hands an application to the extension. Pressing it is your approval, where there is none yet: only what you approved goes, and only to the form's own page, in this browser. */
  async function fillForMe(key: string) {
    await writing; // a box you were in when you pressed is saved first, and is part of what you approve
    let p = D().prepared[key], s = p && stateOf(p);
    if (!p || !s) return;
    if (!s.approved) {
      if (nextStep(p, s).do !== 'send') return draw();
      await approve(p, s, 'The extension fills the form.');
      p = D().prepared[key];
      if (!p) return;
      s = stateOf(p);
    } else tracker.open(p.job as Job, 'apply');
    const files: Record<string, PacketFile | null> = {};
    for (const id of [p.resume, p.cover]) if (id) files[id] = await docs.fileOf(id).catch(() => null);
    const packet = packetOf(p, s.filled, s.approved, files);
    if (!packet) { toast(cannotFill(p, s.approved) ?? 'This application cannot be handed to the extension.', { ms: 8000 }); return; }
    tell({ type: 'fill', packet });
  }

  // ---------- what happens once the form opens (#506) ----------
  const GET_IT = 'https://github.com/ba5eem/borderless/blob/main/docs/QUICK-APPLY.md#installing-it', onPhone = () => matchMedia('(pointer: coarse)').matches;
  const systemOf = (p: Prepared) => ((p.system && Object.hasOwn(SYSTEMS, p.system) && SYSTEMS[p.system]?.name) || 'this employer');
  const FORMS = FILLS.map((k) => SYSTEMS[k]?.name ?? k).join(' and ');
  /** Why the form opens empty, in words; null where the extension fills it. */
  function byHand(p: Prepared): Kid {
    if (!cannotFill(p, true)) return filler || onPhone() ? null : ['The Borderless browser extension can fill this form for you, and it is not in this browser. ', h('a', { href: GET_IT, target: '_blank', rel: 'noopener noreferrer' }, 'How to get it ↗')];
    if (p.form || (p.system && !(FILLS as readonly string[]).includes(p.system))) return `The form of ${systemOf(p)} opens empty: ${filler ? `the Borderless extension fills only ${FORMS} forms, so its button does nothing there` : `nothing can fill it for you, as the Borderless extension knows only ${FORMS} forms`}.`;
    return 'This form opens empty: it could not be read here, so nothing can fill it for you.';
  }
  const how = h('dialog', { class: 'settings qa-how', 'aria-label': 'What happens next' });
  mountDialog(how);
  /** The steps from here to an application that is sent, and the button that starts them. go: what that button does; href: where it leads, when you fill the form yourself. */
  function showSteps(p: Prepared, kind: HowTo, go: () => unknown, href: string | null) {
    const steps: Kid[] = kind === 'fill' ? [
      ['Press ', h('strong', null, 'Open the form and fill it'), '. It opens in a new tab.'],
      'Wait a few seconds there. The extension puts your answers in by itself: you need not press its icon.',
      'A box in the corner says what it filled, and what is left for you. Read the form and do the rest.',
      ['Press the form’s own ', h('strong', null, 'Submit'), ' button. Borderless never does.'],
      ['Come back here and press ', h('strong', null, 'I sent it'), '.'],
    ] : [
      ['Press ', h('strong', null, 'Open the form'), '. It opens in a new tab, empty.'],
      [onPhone() ? 'Go back and forth between the two' : 'Put the two side by side', ': here, each answer has ', h('strong', null, 'Copy'), ' beside it; paste it into its box there.'],
      ['Attach your résumé there. ', h('strong', null, 'Download'), ' is at the bottom here once the form is open.'],
      ['Press the form’s own ', h('strong', null, 'Submit'), ' button. Borderless never does.'],
      ['Come back here and press ', h('strong', null, 'I sent it'), '.'],
    ];
    const done = () => { how.close(); go(); };
    const hide = h('input', { type: 'checkbox', checked: !!D().quiet?.includes(kind), onchange: (e: Event & { target: HTMLInputElement }) => { void store.setQuiet(kind, e.target.checked); } });
    how.replaceChildren(h('div', { class: 'shead' }, h('h2', { class: 'h' }, kind === 'fill' ? 'The extension fills the form' : 'You fill in the form'), h('button', { class: 'jb', type: 'button', onclick: () => how.close() }, 'Close')),
      h('div', { class: 'sform' }, kind === 'hand' ? h('p', { class: 'qa-why' }, byHand(p) ?? 'You fill this one in yourself.') : null,
        h('ol', { class: 'qa-todo' }, steps.map((x) => h('li', null, x))),
        h('div', { class: 'row' }, href ? h('a', { class: 'sg on', href, target: '_blank', rel: 'noopener noreferrer', onclick: done }, 'Open the form ↗') : h('button', { class: 'sg on', type: 'button', onclick: done }, 'Open the form and fill it'),
          h('label', { class: 'chk' }, hide, ' Don’t show this again'))));
    how.showModal();
    how.querySelector<HTMLElement>('.sg.on')?.focus();
  }
  const quiet = (kind: HowTo) => !!D().quiet?.includes(kind);

  // ---------- making them ready ----------
  const prep: PrepareContext = {
    async formOf(id) {
      const r = await fetch(`/api/postings/${encodeURIComponent(id)}/form`);
      // A posting the server no longer has is a role that closed long ago.
      if (r.status === 404) return { id, platform: '', url: '', closed: true, form: null, why: 'closed' } satisfies PostingForm;
      return r.ok ? await r.json() as PostingForm : null;
    },
    async postingOf(job) {
      const pasted = await ctx.postingOf(jobKey(job)).catch(() => '');
      if (pasted || !followed(job)) return pasted;
      const r = await fetch(`/api/postings/${encodeURIComponent(job.id)}`);
      return r.ok ? ((await r.json()) as PostingDetail).description ?? '' : '';
    },
    docs,
    record: (job) => tracker.get(job),
    old: (key) => D().prepared[key],
  };
  /** The roles you saved or are preparing that are not made ready yet. */
  const waiting = (): JobRecord[] => { const L = workspace(tracker.data); return [...L.saved, ...L.preparing].map((x) => x.r).filter((r) => !Object.hasOwn(D().prepared, r.key) && !Object.hasOwn(D().out, r.key)); };
  async function prepare(jobs: Job[]) {
    if (U.busy || !jobs.length) return;
    U.busy = { done: 0, of: jobs.length }; U.stop = false; U.note = ''; draw();
    const n = await prepareMany(jobs, prep, { save: (p) => store.put(p), onStep: (s) => { U.busy = { done: s.done, of: s.of }; draw(); }, stopped: () => U.stop });
    U.busy = null; U.picked = null;
    U.note = n === jobs.length ? `${n} application${n === 1 ? '' : 's'} prepared. Each is in the list that says what it still needs.` : `${n} of ${jobs.length} prepared. The others stay in the list above: prepare them again when you like.`;
    draw();
  }
  /** Walks through one role's application (#430), making it ready first if it is not. */
  async function open(job: Job) {
    const key = jobKey(job);
    U.walk = { ...job, key }; U.details = '';
    dialog.scrollTop = 0;
    draw();
    if (!dialog.open) dialog.showModal();
    await loaded;
    if (U.ready && !Object.hasOwn(D().prepared, key)) await again(job);
  }
  /** Reads the form of one role (again). Answers given before are kept. */
  async function again(job: Job) {
    if (U.reading) return;
    U.reading = true; draw();
    try { await store.put(await prepareOne(job, prep)); } catch (err) { toast((err as Error).message, { ms: 8000 }); }
    U.reading = false;
    draw();
  }
  const change = (key: string, what: string, fn: (p: Prepared) => Prepared) => (writing = store.change(key, (p) => logged(fn(p), what)).catch((err) => toast((err as Error).message, { ms: 8000 })));
  /** A résumé or letter made for a role goes with its application at once, unless you chose another one since. */
  const attached = new Set<string>();
  function attachMade() {
    for (const p of Object.values(D().prepared)) {
      if (p.submitted || p.approved) continue;
      for (const kind of ['resume', 'cover'] as const) {
        const made = docs.list(kind).filter((d) => d.forJob === p.key).sort((a, b) => b.addedAt.localeCompare(a.addedAt))[0], since = kind === 'resume' && p.resumeAt ? p.resumeAt : p.preparedAt;
        if (!made || made.id === p[kind] || made.addedAt < since || attached.has(made.id)) continue;
        attached.add(made.id);
        change(p.key, `${kind === 'resume' ? 'Résumé' : 'Letter'} made for this role: ${made.name}`, (q) => ({ ...q, [kind]: made.id, ...(kind === 'resume' ? { resumeWhy: 'Made for this role.' } : {}) }));
      }
    }
  }
  /** You opened the form from here and then said elsewhere that you applied ("Did you apply?"): that is the same as “I sent it”. */
  function saidApplied() {
    for (const p of Object.values(D().prepared)) {
      const at = tracker.data.jobs[p.key]?.appliedAt;
      if (!at || !p.approved || p.submitted || U.again.has(p.key)) continue;
      change(p.key, 'You said you applied', (q) => (q.submitted ? q : { ...q, submitted: { at: at === 'unknown' ? new Date().toISOString() : at, method: 'on-the-employers-page' } }));
    }
  }
  /** Takes a role out of Quick apply (#430). It stays in your other lists. */
  async function remove(key: string, title: string) {
    const old = D().prepared[key];
    if (dialog.open) dialog.close();
    await store.remove(key);
    const t = toast([`${title} is out of Quick apply. It stays in your other lists. `, h('button', { class: 'lk', type: 'button', onclick: async () => { t.remove(); await store.putBack(key, old); } }, 'Undo')], { ms: 9000 });
  }

  // ---------- your details, and the answers you saved ----------
  function detailsPanel() {
    const have = D().details, wrong = wrongLinks(have), sug = suggestDetails(have, mine(), ctx.profile());
    U.draft ??= { ...sug.values, ...have };
    const draft = U.draft;
    const isWrong = (k: keyof Details): k is keyof typeof LINK_NAME => (wrong as string[]).includes(k);
    const box = (f: typeof DETAIL_FIELDS[number]) => {
      const id = `qa-d-${f.key}`, from = !have[f.key] && draft[f.key] === sug.values[f.key] ? sug.from[f.key] : null;
      const input = f.choices
        ? h('select', { class: 'inp', id, 'data-k': id, onchange: (e: Event & { target: HTMLSelectElement }) => { (draft as Record<string, string>)[f.key] = e.target.value; } }, f.choices.map(([v, l]) => h('option', { value: v, selected: (draft[f.key] ?? '') === v }, l)))
        : h('input', { class: 'inp', id, 'data-k': id, type: f.type === 'url' ? 'text' : f.type ?? 'text', inputmode: f.type === 'url' ? 'url' : null, 'aria-describedby': isWrong(f.key) ? `${id}-w` : null, autocomplete: f.auto ?? 'off', maxlength: 300, value: draft[f.key] ?? '', oninput: (e: Event & { target: HTMLInputElement }) => { (draft as Record<string, string>)[f.key] = e.target.value; } });
      return h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, f.label), input, isWrong(f.key) ? h('span', { class: 'err hint', id: `${id}-w` }, `This is not ${LINK_NAME[f.key]}, so it is put into no form. Correct it or empty it.`) : from ? h('span', { class: 'mut hint qa-from' }, `${from}. Check it: it is saved as yours when you save.`) : f.hint ? h('span', { class: 'mut hint' }, f.hint) : null);
    };
    const nDocs = docs.list('resume').length;
    return h('form', { class: 'qa-panel', 'aria-label': 'Your application details', onsubmit: async (e: SubmitEvent) => { e.preventDefault(); await store.setDetails(draft); U.draft = null; U.details = ''; draw(); const no = wrongLinks(D().details); toast(`Your details are saved in this browser.${no.map((k) => ` What is under ${LABEL[k]} is not ${LINK_NAME[k]}, so it is put into no form.`).join('')}`, no.length ? { ms: 9000 } : undefined); } },
      h('p', { class: 'mut hint' }, 'What nearly every form asks again. What your résumé and profile say is filled in already. Kept in this browser only, and part of a backup file. Nothing here is sent anywhere by Borderless: you put it into the employer’s form yourself.'),
      h('div', { class: 'qa-grid' }, DETAIL_FIELDS.map(box)),
      h('p', { class: 'mut hint' }, `Your work history, education and skills are not copied here. They stay in your résumés (${nDocs}) and on the Career page, and a résumé goes with every application.`),
      h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Save my details'), h('button', { class: 'sg', type: 'button', onclick: () => { U.draft = null; U.details = ''; draw(); } }, 'Cancel')));
  }
  function answersPanel() {
    const list = Object.entries(D().answers).sort((a, b) => a[1].q.localeCompare(b[1].q));
    return h('div', { class: 'qa-panel', role: 'group', 'aria-label': 'Answers you saved' },
      h('p', { class: 'mut hint' }, 'Answers you approved in an application. Each is used again only where a form asks the same question in the same words, and only if the form has that choice. An answer about your right to work is only ever suggested again, for you to confirm.'),
      list.length ? h('ul', { class: 'qa-answers' }, list.map(([k, a]) => h('li', null, h('span', { class: 'qa-q' }, a.q),
        Array.isArray(a.a) ? h('span', null, a.a.join(', ')) : h('input', { class: 'inp', 'data-k': `qa-a-${k}`, value: a.a, 'aria-label': `Your answer to: ${a.q}`, onchange: (e: Event & { target: HTMLInputElement }) => store.saveAnswer(a.q, e.target.value) }),
        h('button', { class: 'lk sm', type: 'button', 'aria-label': `Forget the answer to: ${a.q}`, onclick: () => store.removeAnswer(k) }, 'Forget'))))
        : h('p', { class: 'mut' }, 'None yet. When you answer a question in an application and approve it, the answer is kept here.'));
  }

  // ---------- choosing what to prepare ----------
  function pickPanel() {
    const list = waiting();
    if (U.busy) {
      return h('div', { class: 'qa-pick', role: 'status' }, h('strong', null, `Preparing ${Math.min(U.busy.done + 1, U.busy.of)} of ${U.busy.of}…`), h('progress', { max: U.busy.of, value: U.busy.done }),
        U.busy.of > 1 ? h('button', { class: 'sg sm', type: 'button', disabled: U.stop, onclick: () => { U.stop = true; draw(); } }, U.stop ? 'Stopping…' : 'Stop') : null);
    }
    if (!list.length) return h('p', { class: 'mut qa-pick' }, Object.keys(D().prepared).length ? 'To add another, press ⚡ Quick apply on any role. Roles you ☆ Save can also be prepared here, all at once.' : 'Press ⚡ Quick apply on any role to start. Roles you ☆ Save can also be prepared here, all at once.');
    const picked = U.picked ??= new Set(list.map((r) => r.key));
    const n = list.filter((r) => picked.has(r.key)).length;
    return h('div', { class: 'qa-pick' },
      h('div', { class: 'row' }, h('strong', null, `${list.length} saved role${list.length === 1 ? '' : 's'} not prepared yet`),
        h('button', { class: 'sg sm on', type: 'button', disabled: !n, title: 'Reads each role’s application form and chooses a résumé and the letter for it. Nothing is sent to any employer.', onclick: () => prepare(list.filter((r) => picked.has(r.key)).map(jobOf)) }, `Prepare ${n} application${n === 1 ? '' : 's'}`),
        list.length > 1 ? h('button', { class: 'lk sm', type: 'button', onclick: () => { U.picked = n === list.length ? new Set() : new Set(list.map((r) => r.key)); draw(); } }, n === list.length ? 'Choose none' : 'Choose all') : null),
      h('ul', { class: 'qa-roles' }, list.map((r) => h('li', null, h('label', null,
        h('input', { type: 'checkbox', checked: picked.has(r.key), 'data-k': `qa-p-${r.key}`, onchange: (e: Event & { target: HTMLInputElement }) => { if (e.target.checked) picked.add(r.key); else picked.delete(r.key); draw(); } }),
        ' ', r.title ?? 'A role', r.companyName || r.company ? h('span', { class: 'mut' }, ` · ${r.companyName ?? (r.company ? ctx.companyName(r.company) : '')}`) : null),
        ' ', h('button', { class: 'lk sm', type: 'button', 'aria-label': `Remove ${r.title ?? 'this role'} from Quick apply`, title: 'Takes it out of this list. It stays in Saved.', onclick: () => remove(r.key, r.title ?? 'The role') }, 'Remove')))));
  }

  // ---------- one application ----------
  const copy = (text: string, what: string) => h('button', { class: 'lk sm qa-copy', type: 'button', 'aria-label': `Copy ${what}`, onclick: async () => { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('Your browser did not allow copying. Select the text and copy it.'); } } }, 'Copy');
  const fileOf = (id: string | null | undefined, what: string) => { const d = id ? docs.get(id) : null; return d ? h('button', { class: 'lk sm', type: 'button', title: `Download ${d.name}, to attach on the employer’s page`, onclick: () => docs.save(d) }, `↓ ${what}`) : null; };

  /** The box for one field: what is in it, where that came from, and the way to change it. */
  function fieldRow(p: Prepared, x: Filled, locked: boolean) {
    const f = x.field, id = `qa-f-${p.key}-${f.name}`;
    // A box the form does not require, and nothing is known for: empty, and said so without asking for it.
    const free = x.from === 'missing' && !blocks(x), [badge, tip] = free ? ['Empty', 'The form does not require it. Nothing is guessed for it.'] : FROM_LABEL[x.from];
    const set = (value: string | string[]) => {
      const empty = !(typeof value === 'string' ? value.trim() : value).length;
      if (empty) value = Array.isArray(value) ? [] : '';
      if (JSON.stringify(p.answers[f.name]?.value) === JSON.stringify(value)) return;
      // Your name or email typed here is typed once: it goes to your details too, when they do not have it.
      const fresh = empty ? {} : learned(x.kind, value, D().details);
      if (Object.keys(fresh).length) store.setDetails({ ...D().details, ...fresh }).catch(() => {});
      change(p.key, `${empty ? 'Cleared' : 'Answered'}: ${f.label}`, (q) => { const answers = { ...q.answers }; answers[f.name] = { ...answers[f.name], value, at: new Date().toISOString() }; return { ...q, answers }; });
    };
    /** The way back from a box you emptied (#467). */
    const putBack = () => change(p.key, `Put back: ${f.label}`, (q) => { const { [f.name]: _, ...answers } = q.answers; return { ...q, answers }; });
    const keeps = x.kind === 'question' || WORK.has(x.kind);
    let control: Kid;
    if (x.from === 'yours') control = h('span', { class: 'mut' }, x.why);
    else if (f.type === 'file') control = x.value ? [h('span', null, shown(x.value)), ' ', fileOf(x.doc, 'Download')] : h('span', { class: 'mut' }, x.why);
    else if (locked) control = h('span', { class: 'qa-val' }, shown(x.value) || '—');
    else if (f.type === 'select') control = h('select', { class: 'inp', id, 'data-k': id, onchange: (e: Event & { target: HTMLSelectElement }) => set(e.target.value) }, h('option', { value: '' }, 'Choose…'), (f.options ?? []).map((o) => h('option', { value: o, selected: o === x.value }, o)));
    else if (f.type === 'multiselect') {
      const on = new Set(Array.isArray(x.value) ? x.value : []);
      control = h('span', { class: 'qa-multi', role: 'group', 'aria-label': f.label }, (f.options ?? []).map((o, i) => h('label', null, h('input', { type: 'checkbox', checked: on.has(o), 'data-k': `${id}-${i}`, onchange: (e: Event & { target: HTMLInputElement }) => { if (e.target.checked) on.add(o); else on.delete(o); set((f.options ?? []).filter((y) => on.has(y))); } }), ' ', o)));
    } else if (f.type === 'textarea') { const t = h('textarea', { class: 'inp', id, 'data-k': id, rows: 3, maxlength: 4000, onchange: (e: Event & { target: HTMLTextAreaElement }) => set(e.target.value) }); t.value = shown(x.value); control = t; }
    else control = h('input', { class: 'inp', id, 'data-k': id, maxlength: 600, value: shown(x.value), onchange: (e: Event & { target: HTMLInputElement }) => set(e.target.value) });
    const given = p.answers[f.name];
    return h('li', { class: `qa-field f-${x.from}${blocks(x) ? ' open' : ''}` },
      h('label', { class: 'qa-label', for: id }, f.label, f.required ? h('span', { class: 'qa-req', title: 'The form requires it' }, ' *') : null, f.help ? h('span', { class: 'mut hint' }, f.help) : null),
      h('div', { class: 'qa-value' }, control,
        x.from === 'inferred' && !locked ? h('button', { class: 'sg sm on', type: 'button', onclick: () => { if (x.value !== null) set(x.value); } }, 'Confirm: ', h('span', { 'data-private': '' }, shown(x.value))) : null,
        x.held !== undefined && !locked ? h('button', { class: 'lk sm', type: 'button', title: shown(x.held), 'aria-label': `Put it back: ${f.label}`, onclick: putBack }, 'Put it back') : null,
        x.value !== null && f.type !== 'file' && (x.from === 'verified' || x.from === 'found' || x.from === 'generated') ? copy(shown(x.value), f.label) : null),
      h('div', { class: 'qa-src' }, h('span', { class: `qa-badge b-${free ? 'free' : x.from}`, title: tip }, badge), x.from === 'yours' || (f.type === 'file' && !x.value) ? null : h('span', { class: 'mut' }, free && x.why === 'Needs your answer' ? ' Not required. Answer it if you wish.' : ` ${x.why}`),
        keeps && given?.value.length && !locked ? h('label', { class: 'qa-keep' }, h('input', { type: 'checkbox', checked: !given.once, 'data-k': `${id}-keep`, onchange: (e: Event & { target: HTMLInputElement }) => change(p.key, `${e.target.checked ? 'To keep' : 'Not to keep'}: ${f.label}`, (q) => { const was = q.answers[f.name]; return was ? { ...q, answers: { ...q.answers, [f.name]: { ...was, once: !e.target.checked } } } : q; }) }), ' Keep for the same question') : null));
  }

  /** Your details and files, ready to copy, for a form that is not read here. */
  function packet() {
    const { details: d, found } = known(), full = [d.firstName, d.lastName].filter(Boolean).join(' '), place = [d.city, d.country].filter(Boolean).join(', ');
    const rows: [string, string | undefined, ...(keyof Details)[]][] = [['Name', full, 'firstName', 'lastName'], ['Email', d.email, 'email'], ['Phone', d.phone, 'phone'], ['Location', place, 'city', 'country'], ['LinkedIn', d.linkedin, 'linkedin'], ['GitHub', d.github, 'github'], ['Website', d.website, 'website'], ['Current employer', d.company, 'company'], ['Salary you expect', d.salary, 'salary'], ['Notice period or start', d.notice, 'notice']];
    const wrong = wrongLinks(d), have = rows.flatMap(([l, v, ...keys]) => (v && !wrong.some((k) => keys.includes(k)) ? [{ l, v, from: keys.some((k) => found[k]) ? 'found' as const : 'verified' as const }] : []));
    return h('div', { class: 'qa-packet' }, h('h4', { class: 'h' }, 'Ready to put in'),
      wrong.length ? h('p', { class: 'err hint' }, `Left out, to correct in your details: ${wrong.map((w) => `“${d[w]}” is not ${LINK_NAME[w]}`).join(', ')}.`) : null,
      have.length ? h('ul', { class: 'qa-fields' }, have.map(({ l, v, from }) => h('li', { class: `qa-field f-${from}` }, h('span', { class: 'qa-label' }, l), h('div', { class: 'qa-value' }, h('span', { class: 'qa-val' }, v), copy(v, l)), h('div', { class: 'qa-src' }, h('span', { class: `qa-badge b-${from}`, title: FROM_LABEL[from][1] }, FROM_LABEL[from][0])))))
        : h('p', { class: 'mut' }, 'Nothing yet. Add your details.'),
      h('p', { class: 'mut hint' }, 'The questions of this form are seen on the employer’s page. Nothing is answered for you here.'));
  }

  // ---------- step 1: the résumé, how it scores and how it comes across ----------
  const scans = new Map<string, Scan>();
  /** The words of each posting, by role; '' when they are not known. */
  const words = new Map<string, string>();
  const asking = new Map<string, Promise<string>>();
  const posting = (p: Prepared) => { const going = asking.get(p.key) ?? prep.postingOf(p.job as Job).then((t) => { words.set(p.key, t); return t; }); asking.set(p.key, going); return going; };
  let scanner: Promise<ReturnType<typeof import('../ats-scan.ts').scanner>> | null = null;
  /** The postings being pasted here, by role: what is in the box. */
  const pasting = new Map<string, string>();
  /** One report for each résumé and posting, kept while the popup is drawn again around it. */
  const reports = new Map<string, HTMLElement>();
  ctx.onPasted(() => { reports.clear(); scans.clear(); words.clear(); asking.clear(); draw(); });
  /** Where the words of a posting are not known: its page, and a box for them. */
  function pasteBox(p: Prepared) {
    const job = p.job as Job, text = pasting.get(p.key);
    if (text === undefined) return h('button', { class: 'lk', type: 'button', 'data-k': `qa-paste-${p.key}`, onclick: () => { pasting.set(p.key, ''); draw(); dialog.querySelector<HTMLElement>('.qa-paste textarea')?.focus(); } }, 'Paste them');
    const box = h('textarea', { class: 'inp', rows: 5, 'data-k': `qa-words-${p.key}`, 'aria-label': `The posting of ${nameOf(p)}`, oninput: () => { pasting.set(p.key, box.value); } });
    box.value = text;
    return h('div', { class: 'qa-paste' }, besidePaste({ url: job.url ?? p.url, sharedUrl: job.sharedUrl }, ctx.careersOf(job)), box,
      h('button', { class: 'sg sm', type: 'button', onclick: () => { if (!box.value.trim()) return; pasting.delete(p.key); ctx.keepPosting(job, box.value); } }, 'Use these words'));
  }
  const scanKey = (p: Prepared, d: Doc) => `${p.key}|${d.id}|${d.updatedAt}`;
  /** Scores a résumé against the posting with the same scanner as Customize résumé: in this browser, no AI, no cost. */
  async function scan(p: Prepared, d: Doc) {
    const k = scanKey(p, d);
    if (scans.has(k)) return;
    scans.set(k, 'busy');
    try {
      const text = await posting(p);
      if (!text) scans.set(k, 'no-posting');
      else {
        const ask = await (scanner ??= import('../ats-scan.ts').then((m) => m.scanner()));
        const out = await ask({ file: textDocx(d.text), jobText: `${p.job.title ?? ''}\n\n${text}`, jobUrl: p.job.url ?? undefined, day: localDay() });
        scans.set(k, { score: out.score, missing: out.missing });
      }
    } catch (err) { console.warn('Quick apply:', err); scanner = null; scans.set(k, 'failed'); }
    draw();
  }
  /** The ATS score for this posting, and the DISC reading, of the résumé on the application. */
  function readings(p: Prepared, d: Doc | null) {
    if (!d?.text) return d ? h('p', { class: 'mut hint' }, 'The text of this file is not known here, so it cannot be scored. Add its text in Résumés & letters.') : null;
    // One made for this role was scored when it was made.
    const own = d.forJob === p.key && typeof d.score === 'number' ? { score: d.score, missing: d.missing ?? [] } : null;
    if (!own) void scan(p, d);
    else if (!asking.has(p.key)) posting(p).then(draw, () => {});
    const x = own ?? scans.get(scanKey(p, d)), disc = analyze(inputOf('resume', d.text)), shares = disc.shares;
    const said = typeof x === 'object' ? (x.score === null ? 'not enough to go by' : [h('strong', null, `${x.score} of 100`), ' for this posting']) : x === 'no-posting' ? 'the words of this posting are not known here' : x === 'failed' ? 'it could not be scored just now' : 'scoring it against the posting…';
    const key = scanKey(p, d), panel = reports.get(key) ?? atsPanel(async () => {
      const text = await posting(p), f = own ? await docs.fileOf(d.id) : null; // the same file the score is of
      return { ...(f ? { file: fromBase64(f.data), fileName: f.name } : { file: textDocx(d.text ?? '') }), jobText: text ? `${p.job.title ?? ''}\n\n${text}` : '', jobUrl: p.job.url ?? undefined };
    });
    reports.set(key, panel);
    return [h('ul', { class: 'qa-read' },
      h('li', null, h('span', { class: 'lbl' }, 'ATS score'), ' ', h('span', null, said), x === 'no-posting' ? [' ', pasteBox(p)] : null, typeof x === 'object' && x.missing.length ? h('span', { class: 'mut' }, ` · Asked for, and not found in it: ${x.missing.slice(0, 6).join(', ')}${x.missing.length > 6 ? ` and ${x.missing.length - 6} more` : ''}`) : null),
      h('li', { title: NOTE }, h('span', { class: 'lbl' }, 'DISC'), ' ', h('span', null, disc.style === null ? 'not enough in it to say how it comes across' : ['it comes across as ', h('strong', null, styleName(disc.style))]), shares ? h('span', { class: 'mut' }, ` · ${DIM_KEYS.map((k) => `${DIMS[k]} ${shares[k]}%`).join(', ')}. An estimate from its words.`) : null), besideLine(p, disc, !!own)), kept(panel)];
  }
  /** What the posting's words ask more of than this résumé shows (#568), in a line. */
  function besideLine(p: Prepared, r: DiscResult, own: boolean) {
    const text = words.get(p.key);
    if (text === undefined || !r.shares || (!text && !own)) return null; // not looked up yet, or said in a line above
    const x = text ? besidePosting(r, text) : null, say = x && besideWords(x), q = x?.more?.traits[0]?.quotes[0];
    return h('li', { title: NOTE }, h('span', { class: 'lbl' }, 'Posting'), ' ', say ? h('span', null, say.asks) : ['its words are not known here ', pasteBox(p)],
      say?.own ? h('span', { class: 'mut' }, `${q ? ` It says “${q.length > 160 ? `${q.slice(0, 157)}…` : q}”.` : ''} ${say.own}. Show more only where it is true.`) : null);
  }
  function resumeStep(p: Prepared, locked: boolean) {
    const job = p.job as Job, resumes = docs.list('resume').filter((d) => d.text || d.id === p.resume), cover = p.cover ? docs.get(p.cover) : null, on = p.resume ? docs.get(p.resume) : null;
    const made = docs.list('resume').some((d) => d.forJob === p.key);
    return [h('div', { class: 'qa-files' },
      resumes.length ? h('label', null, h('span', { class: 'lbl' }, 'Résumé '), h('select', { class: 'se sm', disabled: locked, 'data-k': `qa-r-${p.key}`, 'aria-label': `Résumé for ${nameOf(p)}`, onchange: (e: Event & { target: HTMLSelectElement }) => { const id = e.target.value; change(p.key, `Résumé chosen: ${docs.get(id)?.name ?? 'none'}`, (q) => ({ ...q, resume: id || null, resumeWhy: id ? 'Chosen by you.' : '', resumeAt: new Date().toISOString() })); } },
        on ? null : h('option', { value: '' }, 'Choose…'), resumes.map((d) => h('option', { value: d.id, selected: d.id === p.resume }, d.forJob === p.key ? `${d.name} (made for this role)` : d.name))))
        : h('button', { class: 'sg sm', type: 'button', onclick: () => docs.open() }, 'Add a résumé'),
      fileOf(p.resume, 'Download résumé'),
      locked || !resumes.length ? null : h('button', { class: `sg sm${made ? '' : ' on'}`, type: 'button', title: customizeTip(), onclick: () => customizeResume(job) }, made ? '✦ Open the résumé made for it' : '✦ Build a résumé for this role')),
    readings(p, on),
    h('div', { class: 'qa-files' },
      cover ? [h('span', null, h('span', { class: 'lbl' }, 'Letter '), cover.name), fileOf(p.cover, 'Download letter')] : null,
      locked ? null : h('button', { class: 'sg sm', type: 'button', 'data-k': `qa-l-${p.key}`, title: 'A letter for this role from your résumés and earlier letters, to change by hand. With your own AI key, or from a blank page without one.', onclick: () => ctx.openCover(job) }, cover ? '✦ Open the letter' : '✦ Write a cover letter'))];
  }

  // ---------- step 3, and the way there: always in sight at the bottom ----------
  /** Takes you to what is next. Worked out again when pressed: leaving a box just before may have answered it. */
  async function go(key: string) {
    await writing;
    const p = D().prepared[key];
    if (!p) return;
    const n = nextStep(p, stateOf(p)), to = (k: string) => { const x = dialog.querySelector<HTMLElement>(`[data-k="${CSS.escape(k)}"]`) ?? dialog.querySelector<HTMLElement>(`[data-k^="${CSS.escape(k)}-"]`); x?.scrollIntoView({ block: 'center' }); x?.focus({ preventScroll: true }); };
    if (n.do === 'resume') { if (docs.list('resume').some((d) => d.text)) to(`qa-r-${key}`); else docs.open(); }
    else if (n.do === 'cover') ctx.openCover(p.job as Job);
    else if (n.do === 'details') { U.details = key; U.draft = null; draw(); to(`qa-d-${DETAIL_FIELDS.find((f) => detailsMissing(known().details).includes(f.label))?.key ?? 'firstName'}`); }
    else if (n.do === 'field') to(`qa-f-${key}-${n.field}`);
    else { draw(); dialog.querySelector<HTMLElement>('.qa-bar3 a')?.focus(); }
  }
  /** You read it and go to the employer's form: that is your approval, with a mark of what it covered. */
  async function approve(p: Prepared, s: Readiness, how = 'You opened the application form.') {
    tracker.open(p.job as Job, 'apply');
    await change(p.key, `Approved by you: ${s.filled.length ? `${toSend(s.filled).length} fields` : 'your details and files'}. ${how}`, (q) => ({ ...q, approved: { at: new Date().toISOString(), mark: s.mark } }));
    // The answers you gave to its questions are kept for the same question elsewhere, unless you said not to.
    for (const x of s.filled) { const a = p.answers[x.field.name]; if (a && !a.once && (x.kind === 'question' || WORK.has(x.kind)) && x.from === 'verified' && x.value !== null) await store.saveAnswer(x.field.label, x.value); }
  }
  async function sent(p: Prepared) {
    const job = p.job as Job, confirmation = (U.sent[p.key] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    delete U.sent[p.key];
    await change(p.key, `You said you sent it on the employer’s page${confirmation ? `: ${confirmation}` : ''}`, (q) => ({ ...q, submitted: { at: new Date().toISOString(), method: 'on-the-employers-page', ...(confirmation ? { confirmation } : {}) } }));
    tracker.setApplied(job, true);
    tracker.setDocs(p.key, { ...(p.resume ? { resume: p.resume } : {}), ...(p.cover ? { cover: p.cover } : {}) });
  }
  function bar(p: Prepared, s: Readiness, n: NextStep) {
    const key = p.key, url = safeUrl(p.url), applied = alreadyApplied(key, tracker.data.jobs), limit = p.job.company ? limitOf(tracker, p.job.company) : null;
    const box = (...kids: Kid[]) => h('div', { class: 'qa-bar3', role: 'group', 'aria-label': 'Next step' }, ...kids);
    if (p.submitted) return box(h('p', null, h('strong', null, `Sent ${fmtDay(localDay(p.submitted.at))} on the employer’s page. `), p.submitted.confirmation ? `Confirmation: ${p.submitted.confirmation}. ` : '', h('span', { class: 'mut' }, 'This is what you said: Borderless cannot see the employer’s system. Set a follow-up day in Applications, under Submitted.')));
    if (applied && !U.again.has(key)) {
      return box(h('p', { class: 'qa-warn' }, h('strong', null, `You already applied to this role${applied.appliedAt && applied.appliedAt !== 'unknown' ? ` ${agoText(applied.appliedAt)}` : ''}. `), 'Sending it twice rarely helps. ',
        applied.key === key ? h('button', { class: 'sg sm', type: 'button', onclick: () => change(key, 'Moved to Sent: it was marked applied in Applications', (q) => ({ ...q, submitted: { at: applied.appliedAt && applied.appliedAt !== 'unknown' ? applied.appliedAt : new Date().toISOString(), method: 'on-the-employers-page' } })) }, 'It was this one: move it to Sent') : null,
        h('button', { class: 'lk', type: 'button', onclick: () => { U.again.add(key); draw(); } }, 'Apply again anyway')));
    }
    const warn = limit?.full ? h('p', { class: 'qa-warn' }, limitText(limit)) : null;
    if (n.do === 'none' || !url) return box(warn, h('p', null, s.checks.find((c) => c.key === 'form')?.text ?? 'There is no link to its application page.', ' It cannot be applied to from here.'));
    const formLink = (cls: string, text: string, onclick: () => unknown) => h('a', { class: cls, href: url, target: '_blank', rel: 'noopener noreferrer', onclick }, text);
    // With the extension here, and a form it knows, it can put all of this in for you (packet.ts).
    const fits = !cannotFill(p, true), fills = fits && !!filler;
    const steps = (kind: HowTo) => h('button', { class: 'lk', type: 'button', onclick: () => (kind === 'fill' ? showSteps(p, kind, () => fillForMe(key), null) : showSteps(p, kind, () => (s.approved ? change(key, 'Opened the application form again', (q) => q) : approve(p, s)), url)) }, 'How this works');
    /** The link to the form. The first time, the steps come before it. */
    const openIt = (cls: string, text: string) => h('a', { class: cls, href: url, target: '_blank', rel: 'noopener noreferrer', onclick: (e: MouseEvent) => { if (quiet('hand')) { approve(p, s); return; } e.preventDefault(); showSteps(p, 'hand', () => approve(p, s), url); } }, text);
    if (s.approved) {
      const since = p.approved?.at, filled = since ? [...p.log].reverse().find((l) => l.what.startsWith(FILLED) && l.at >= since) : undefined;
      const note = h('input', { class: 'inp', 'data-k': `qa-c-${key}`, maxlength: 200, placeholder: 'Confirmation number (optional)', 'aria-label': `Confirmation for ${nameOf(p)}`, value: U.sent[key] ?? '', oninput: (e: Event & { target: HTMLInputElement }) => { U.sent[key] = e.target.value; } });
      return box(warn, filled ? h('p', null, h('strong', null, `${filled.what}. `), 'Read the form in its tab, do what is left, and press its own Submit button. Then come back:')
        : h('p', null, h('strong', null, 'The form is open in another tab. '), 'Put in what is above (Copy is beside each answer), attach your files, and press its own Submit button. Then come back:'),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', title: 'Marks the role applied, with the résumé and letter that went with it', onclick: () => sent(p) }, 'I sent it'), note,
          fills ? h('button', { class: 'sg', type: 'button', title: FILL_TIP, onclick: () => fillForMe(key) }, filled ? 'Fill it again' : 'Fill the form for me') : null,
          steps(fills ? 'fill' : 'hand'), formLink('lk', 'Open the form again ↗', () => change(key, 'Opened the application form again', (q) => q)), fileOf(p.resume, 'Résumé'), fileOf(p.cover, 'Letter'),
          h('button', { class: 'lk', type: 'button', title: 'Unlocks the boxes', onclick: () => change(key, 'Approval taken back', (q) => { const { approved: _, ...rest } = q; return rest; }) }, 'Change something')),
        filled || fills || !byHand(p) ? null : h('p', { class: 'mut hint qa-fill' }, byHand(p)));
    }
    if (n.do !== 'send') return box(warn, h('div', { class: 'row' }, h('button', { class: 'sg on qa-next', type: 'button', onclick: () => go(key) }, n.text), h('span', { class: 'mut hint' }, `${n.left} ${n.left === 1 ? 'thing is' : 'things are'} still yours to do.`)));
    if (fills) {
      return box(warn, h('div', { class: 'row qa-fill' }, h('button', { class: 'sg on qa-next', type: 'button', title: FILL_TIP, onclick: () => (quiet('fill') ? fillForMe(key) : showSteps(p, 'fill', () => fillForMe(key), null)) }, 'Looks right: fill the form for me'),
        openIt('lk', 'Open the form and fill it yourself ↗'), steps('fill'),
        h('span', { class: 'mut hint' }, 'The Borderless extension opens the form and puts this in. A file it attaches goes to the employer’s hiring system at once, as when you pick it yourself. It never presses the form’s button: you check it and send it.')));
    }
    return box(warn, h('div', { class: 'row' }, openIt('sg on qa-next', n.text), steps('hand'),
      h('span', { class: 'mut hint' }, p.form ? 'Opens in a new tab, where you put this in and press Submit. Nothing is sent from here. ' : 'Its own questions are on that page. Nothing is sent from here. ', byHand(p))));
  }
  /** Preparing again, taking it out, and the trail of what happened. */
  function tail(p: Prepared) {
    return [h('div', { class: 'row qa-tail' },
      p.submitted ? null : h('button', { class: 'lk', type: 'button', disabled: U.reading, title: 'Reads the form again: it may have changed. Your answers are kept.', onclick: () => again(p.job as Job) }, p.noForm === 'failed' ? 'Try again' : 'Read the form again'),
      h('button', { class: 'lk', type: 'button', title: 'Forgets what was prepared here. The role and its history stay in your other lists.', onclick: () => remove(p.key, nameOf(p)) }, 'Remove from Quick apply')),
    h('details', { class: 'qa-log' }, h('summary', null, `What happened · ${p.log.length}`), h('ol', null, p.log.map((l) => h('li', null, h('span', { class: 'm mut' }, l.at ? `${fmtDay(localDay(l.at))} ${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''), ' ', l.what))))];
  }

  // ---------- one application, step by step ----------
  const checksOf = (s: Readiness, keys: Check['key'][]) => { const list = s.checks.filter((c) => keys.includes(c.key)); return list.length ? h('ul', { class: 'qa-checks' }, list.map((c) => h('li', { class: `c-${c.state}` }, h('span', { class: 'qa-mark', 'aria-hidden': 'true' }, MARK[c.state][0]), h('span', { class: 'vh' }, `${MARK[c.state][1]}: `), c.text))) : null; };
  function walk(p: Prepared): Kid {
    const s = stateOf(p), n = nextStep(p, s), system = p.system && Object.hasOwn(SYSTEMS, p.system) ? SYSTEMS[p.system] : null, locked = !!p.submitted || s.approved;
    const main = s.filled.filter((x) => x.from !== 'yours'), theirs = s.filled.filter((x) => x.from === 'yours');
    // Where the form cannot be read here, its questions are not known: that step is about your details only.
    const names = STEPS.map(([i, t]) => (i === 2 && !p.form ? 'Your details' : t));
    const done = (i: 1 | 2 | 3) => (i === 1 ? !s.checks.some((c) => c.state === 'todo' && (c.key === 'resume' || c.key === 'cover')) : i === 2 ? !s.checks.some((c) => c.state === 'todo' && !['resume', 'cover', 'applied'].includes(c.key)) : !!p.submitted);
    return [
      h('ol', { class: 'qa-steps', 'aria-label': 'Steps' }, STEPS.map(([i]) => h('li', { class: done(i) ? 'done' : i === n.step ? 'now' : '', ...(i === n.step && !p.submitted ? { 'aria-current': 'step' } : {}) }, h('b', { 'aria-hidden': 'true' }, done(i) ? '✓' : String(i)), ' ', names[i - 1], done(i) ? h('span', { class: 'vh' }, ', done') : null))),
      h('section', { class: 'qa-step', 'aria-label': names[0] }, h('h3', { class: 'h' }, `1 · ${names[0]}`), checksOf(s, ['resume', 'cover']), resumeStep(p, locked)),
      h('section', { class: 'qa-step', 'aria-label': names[1] }, h('h3', { class: 'h' }, `2 · ${names[1]}`), checksOf(s, ['details', 'questions', 'work', 'form']),
        locked ? null : U.details === p.key ? detailsPanel() : h('button', { class: 'lk sm', type: 'button', onclick: () => { U.details = p.key; U.draft = null; draw(); } }, 'See or change your details'),
        p.form ? [h('ul', { class: 'qa-fields' }, main.filter((x) => x.kind !== 'resume' && x.kind !== 'cover').map((x) => fieldRow(p, x, locked))),
          theirs.length ? h('details', { class: 'qa-theirs', open: theirsOpen, ontoggle: (e: Event & { currentTarget: HTMLDetailsElement }) => { theirsOpen = e.currentTarget.open; } }, h('summary', null, `Left for you on the employer’s page · ${theirs.length}`), h('ul', { class: 'qa-fields' }, theirs.map((x) => fieldRow(p, x, locked)))) : null,
          h('p', { class: 'mut hint' }, `Read from ${system?.name ?? p.form.platform} ${agoText(p.form.readAt)}. `, system ? `${system.sends} ` : '', system?.sources[0] ? ext(system.sources[0].url, 'Source ↗') : null)]
          : packet()),
      tail(p), bar(p, s, n)];
  }
  let theirsOpen = false;
  function drawDialog() {
    const job = U.walk;
    if (!job) return dialog.replaceChildren();
    const p = job.key && Object.hasOwn(D().prepared, job.key) ? D().prepared[job.key] : null, co = job.companyName ?? (job.company ? ctx.companyName(job.company) : '');
    dialog.replaceChildren(h('div', { class: 'shead' }, h('h2', { class: 'h' }, '⚡ Quick apply'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('p', { class: 'qa-for' }, h('strong', null, job.title ?? 'A role'), co ? h('span', { class: 'mut' }, ` · ${co}`) : null),
      ...([U.failed ? h('p', { class: 'err' }, 'Your browser did not let Borderless read what it keeps here. Reload the page and try again.')
        : U.reading || !U.ready ? h('p', { class: 'qa-wait', role: 'status' }, 'Reading what its form asks…', h('progress', { 'aria-label': 'Reading the form' }))
          : p ? walk(p) : h('p', { class: 'mut' }, 'It could not be prepared. ', h('button', { class: 'lk', type: 'button', onclick: () => again(job) }, 'Try again'))] as Kid[]).flat(9).filter((x): x is Node => x instanceof Node));
  }

  // ---------- the tab: every application, by what it still needs ----------
  function row(p: Prepared, s: Readiness) {
    const system = p.system && Object.hasOwn(SYSTEMS, p.system) ? SYSTEMS[p.system] : null, n = nextStep(p, s), already = s.checks.find((c) => c.key === 'applied');
    return h('li', { class: `qa-app s-${s.status}`, 'data-app': p.key },
      h('div', { class: 'qa-head' },
        h('button', { class: 'qa-title', type: 'button', title: 'Open it, step by step', onclick: () => open(p.job as Job) }, h('strong', null, nameOf(p)), coOf(p) ? h('span', { class: 'mut' }, ` · ${coOf(p)}`) : null),
        system ? h('span', { class: 'tag unk', title: `Applications go in through ${system.name}. ${system.readsFrom}` }, system.name) : null,
        h('span', { class: 'mut qa-sum' }, p.submitted ? `Sent ${fmtDay(localDay(p.submitted.at))}` : already ? already.text : s.approved ? 'You opened its form. Did you send it?' : n.do === 'none' ? s.checks.find((c) => c.key === 'form')?.text ?? '' : n.do === 'send' ? 'Ready: read it, then open its form.' : `${n.text}${n.left > 1 ? ` (+${n.left - 1})` : ''}`),
        h('button', { class: 'lk sm', type: 'button', 'aria-label': `Remove ${nameOf(p)} from Quick apply`, title: 'Takes it out of this list and forgets what was prepared. The role and its history stay in your other lists.', onclick: () => remove(p.key, nameOf(p)) }, 'Remove')));
  }

  function draw() {
    if (pressed) { later = true; return; }
    later = false;
    // What you are in the middle of typing stays, with the cursor where it is, and is saved when you leave the box.
    const at = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null, focus = at?.getAttribute?.('data-k'), root = [el, dialog].find((x) => x.contains(at));
    const half = focus && typing === focus && at ? { value: at.value, from: at.selectionStart, to: at.selectionEnd } : null;
    const had = at?.value, from = at && focus ? at.selectionStart : null, to = at && focus ? at.selectionEnd : null;
    drawPage();
    drawDialog();
    const now = root && focus ? root.querySelector<HTMLInputElement>(`[data-k="${CSS.escape(focus)}"]`) : null;
    if (!now) return;
    now.focus({ preventScroll: true });
    // What you selected stays selected too.
    if (!half) { if (typeof from === 'number' && now.value === had) now.setSelectionRange(from, to); return; }
    now.value = half.value;
    try { now.setSelectionRange(half.from, half.to); } catch { /* an email box has no cursor to set */ }
    now.addEventListener('blur', () => now.dispatchEvent(new Event('change', { bubbles: true })), { once: true });
  }
  function drawPage() {
    if (!U.ready) { el.replaceChildren(h('p', { class: U.failed ? 'err' : 'mut' }, U.failed ? 'Your browser did not let Borderless read what it keeps here. Reload the page and try again.' : 'Loading…')); return; }
    const all = Object.values(D().prepared).map((p) => ({ p, s: stateOf(p) })).sort((a, b) => String(b.p.preparedAt).localeCompare(String(a.p.preparedAt)));
    const k = known(), [filled, of] = detailsCount(k.details), lack = detailsMissing(k.details), wrong = wrongLinks(D().details), read = Object.keys(k.found).length, nAnswers = Object.keys(D().answers).length;
    const group = (st: Status, label: string, what: string) => {
      const list = all.filter((x) => x.s.status === st);
      if (!list.length) return null;
      const body = h('ul', { class: 'qa-apps' }, list.map((x) => row(x.p, x.s)));
      return h('section', { class: `qa-group g-${st}`, 'aria-label': label }, h('h3', { class: 'h' }, label, h('span', { class: 'n' }, ` ${list.length}`)), h('p', { class: 'mut hint' }, what), body);
    };
    el.replaceChildren(...([
      h('p', { class: 'qa-intro' }, 'Borderless makes each application ready: the résumé, your details, and what the form asks. ', h('strong', null, 'You read it and send it on the employer’s page.'), ' Nothing about you goes to the Borderless server, and nothing is answered for you.'),
      h('div', { class: 'row qa-bar' },
        h('button', { class: 'sg sm' + (U.details === PAGE ? ' on' : '') + (lack.length || wrong.length ? ' due' : ''), type: 'button', 'aria-expanded': String(U.details === PAGE), onclick: () => { U.details = U.details === PAGE ? '' : PAGE; U.answers = false; U.draft = null; draw(); } }, `Your details · ${filled} of ${of}`),
        h('button', { class: 'sg sm' + (U.answers ? ' on' : ''), type: 'button', 'aria-expanded': String(U.answers), onclick: () => { U.answers = !U.answers; U.details = ''; draw(); } }, `Saved answers · ${nAnswers}`),
        lack.length ? h('span', { class: 'mut hint' }, `Every form asks for your ${lack.join(', ').toLowerCase()}.`) : read ? h('span', { class: 'mut hint' }, `${read} read from your résumé and profile.`) : null,
        wrong.length ? h('span', { class: 'err hint' }, `To correct in your details: ${wrong.map((w) => `“${D().details[w]}” is not ${LINK_NAME[w]}`).join(', ')}.`) : null),
      U.details === PAGE ? detailsPanel() : U.answers ? answersPanel() : null,
      U.note ? h('p', { class: 'snote', role: 'status' }, U.note) : null,
      pickPanel(),
      ...STATUS.map(([st, label, what]) => group(st, label, what))] as (Node | null)[]).filter((x): x is Node => !!x));
  }

  /** How many prepared applications still wait for you. */
  const count = () => Object.values(D().prepared).filter((p) => !p.submitted).length;
  draw();
  return { el, draw, open, count };
}
