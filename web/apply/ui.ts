// ⚡ Quick apply (#415), a tab of Applications: roles you saved are made ready in one go, each with its
// hiring system's form, your details, the résumé that fits and the letter written for it. You read an
// application, answer what only you can, approve it, and send it on the employer's page, with every
// answer one press away. Borderless never sends an application itself and never answers for you:
// every hiring system it knows takes one only from you, or from the employer's own software.
//
// Everything about you stays in this browser (store.ts). The only requests are for a posting and its
// public form, by the posting's number. Loaded when the tab is first opened.

import { ext, h, fmtDay, safeUrl } from '../dom.ts';
import { toast } from '../issue.ts';
import { workspace } from '../applications.ts';
import { limitOf, limitText } from '../avoid.ts';
import { customizeResume, customizeTip } from '../jobui.ts';
import { agoText, jobKey, localDay } from '../tracker.ts';
import { DETAIL_FIELDS, detailsCount, detailsMissing, suggestDetails } from './details.ts';
import { FROM_LABEL, WORK, blocks, toSend, type Filled } from './fill.ts';
import { CHANNEL, cannotFill, packetOf, type FillReport, type FromExtension, type FromPage, type PacketFile } from './packet.ts';
import { followed, prepareMany, prepareOne, type PrepareContext } from './batch.ts';
import { STATUS, alreadyApplied, readiness, type Readiness, type Status } from './ready.ts';
import { logged, type ApplyStore } from './store.ts';
import { SYSTEMS } from './systems.ts';
import type { Documents } from '../documents.ts';
import type { Kid } from '../dom.ts';
import type { Tracker } from '../tracker.ts';
import type { Job, JobRecord, PostingDetail, PostingForm, SomeProfile } from '../types.ts';
import type { Details, Prepared } from './types.ts';

export interface QuickApplyContext {
  store: ApplyStore;
  tracker: Tracker;
  docs: Pick<Documents, 'load' | 'list' | 'get' | 'save' | 'open' | 'generals' | 'onChange' | 'fileOf'>;
  profile(): SomeProfile | null;
  companyName(id: string): string;
  openCover(job: Job): unknown;
  /** A posting's words you pasted in the workspace, when there are any. */
  postingOf(key: string): Promise<string>;
  /** Draws the place this is shown in again (the tab's count). */
  redraw(): void;
}
export type QuickApply = ReturnType<typeof createQuickApply>;

const MARK: Record<'ok' | 'todo' | 'note', [sign: string, word: string]> = { ok: ['✓', 'Done'], todo: ['!', 'To do'], note: ['·', 'To know'] };
const shown = (v: Filled['value']) => (Array.isArray(v) ? v.join(', ') : v ?? '');

export function createQuickApply(ctx: QuickApplyContext) {
  const el = h('div', { class: 'qa' });
  const U: { open: string | null; details: boolean; answers: boolean; picked: Set<string> | null; busy: { done: number; of: number } | null; stop: boolean; note: string; again: Set<string>; draft: Partial<Details> | null; sent: Record<string, string>; ready: boolean; failed: boolean } =
    { open: null, details: false, answers: false, picked: null, busy: null, stop: false, note: '', again: new Set(), draft: null, sent: {}, ready: false, failed: false };
  const { store, tracker, docs } = ctx;
  Promise.all([store.load(), docs.load()]).then(() => { U.ready = true; draw(); ctx.redraw(); }, () => { U.failed = true; draw(); });
  store.onChange(() => { draw(); ctx.redraw(); });
  docs.onChange(() => draw());
  tracker.onChange(() => { if (el.isConnected) draw(); });

  const jobOf = (r: JobRecord): Job => ({ key: r.key, id: r.id ?? null, title: r.title, company: r.company ?? null, companyName: r.companyName ?? (r.company ? ctx.companyName(r.company) : null), url: r.url, cats: r.cats ?? [], platform: r.platform ?? null, source: r.source, sourceName: r.sourceName, sourceLabel: r.sourceLabel, location: r.location ?? null });
  const nameOf = (p: Prepared) => p.job.title ?? 'A role';
  const coOf = (p: Prepared) => p.job.companyName ?? (p.job.company ? ctx.companyName(p.job.company) : '');
  const D = () => store.data;
  const stateOf = (p: Prepared): Readiness => readiness(p, { details: D().details, answers: D().answers, doc: (id) => (id ? docs.get(id) : null), applied: alreadyApplied(p.key, tracker.data.jobs) });

  // ---------- the extension that fills the employer's form (extension/, packet.ts) ----------
  // It says it is here with a window message; without it this part of the page never shows.
  let filler: string | null = null;
  const tell = (m: FromPage extends infer M ? (M extends { channel: string; from: string } ? Omit<M, 'channel' | 'from'> : never) : never) => window.postMessage({ channel: CHANNEL, from: 'page', ...m }, location.origin);
  const countOf = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  /** What the extension did on the form, for the application's own trail. */
  const reportText = (r: FillReport) => [`The extension filled ${countOf(r.filled.length, 'box', 'boxes')} on the form`,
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
  /** Hands an approved application to the extension. Only what you approved goes, and only to the form's own page, in this browser. */
  async function fillForMe(p: Prepared, s: Readiness) {
    const files: Record<string, PacketFile | null> = {};
    for (const id of [p.resume, p.cover]) if (id) files[id] = await docs.fileOf(id).catch(() => null);
    const packet = packetOf(p, s.filled, s.approved, files);
    if (!packet) { toast(cannotFill(p, s.approved) ?? 'This application cannot be handed to the extension.', { ms: 8000 }); return; }
    tracker.open(p.job as Job, 'apply');
    tell({ type: 'fill', packet });
  }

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
  const waiting = (): JobRecord[] => { const L = workspace(tracker.data); return [...L.saved, ...L.preparing].map((x) => x.r).filter((r) => !Object.hasOwn(D().prepared, r.key)); };
  async function prepare(jobs: Job[]) {
    if (U.busy || !jobs.length) return;
    U.busy = { done: 0, of: jobs.length }; U.stop = false; U.note = ''; draw();
    const n = await prepareMany(jobs, prep, { save: (p) => store.put(p), onStep: (s) => { U.busy = { done: s.done, of: s.of }; draw(); }, stopped: () => U.stop });
    U.busy = null; U.picked = null;
    U.note = n === jobs.length ? `${n} application${n === 1 ? '' : 's'} prepared. Each is in the list that says what it still needs.` : `${n} of ${jobs.length} prepared. The others stay in the list above: prepare them again when you like.`;
    draw();
  }
  /** Shows one role's application, making it ready first if it is not. */
  async function open(job?: Job | null) {
    if (!job) return draw();
    await store.load();
    const key = jobKey(job);
    U.open = key;
    if (!Object.hasOwn(D().prepared, key)) await prepare([job]); else draw();
    el.querySelector<HTMLElement>(`[data-app="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  const change = (key: string, what: string, fn: (p: Prepared) => Prepared) => store.change(key, (p) => logged(fn(p), what)).catch((err) => toast((err as Error).message, { ms: 8000 }));

  // ---------- your details, and the answers you saved ----------
  function detailsPanel() {
    const have = D().details, sug = suggestDetails(have, docs.generals(), ctx.profile());
    U.draft ??= { ...sug.values, ...have };
    const draft = U.draft;
    const box = (f: typeof DETAIL_FIELDS[number]) => {
      const id = `qa-d-${f.key}`, from = !have[f.key] && draft[f.key] === sug.values[f.key] ? sug.from[f.key] : null;
      const input = f.choices
        ? h('select', { class: 'inp', id, 'data-k': id, onchange: (e: Event & { target: HTMLSelectElement }) => { (draft as Record<string, string>)[f.key] = e.target.value; } }, f.choices.map(([v, l]) => h('option', { value: v, selected: (draft[f.key] ?? '') === v }, l)))
        : h('input', { class: 'inp', id, 'data-k': id, type: f.type ?? 'text', autocomplete: f.auto ?? 'off', maxlength: 300, value: draft[f.key] ?? '', oninput: (e: Event & { target: HTMLInputElement }) => { (draft as Record<string, string>)[f.key] = e.target.value; } });
      return h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, f.label), input, from ? h('span', { class: 'mut hint qa-from' }, `${from}. Check it: it is saved as yours when you save.`) : f.hint ? h('span', { class: 'mut hint' }, f.hint) : null);
    };
    const nDocs = docs.list('resume').length;
    return h('form', { class: 'qa-panel', 'aria-label': 'Your application details', onsubmit: async (e: SubmitEvent) => { e.preventDefault(); await store.setDetails(draft); U.draft = null; U.details = false; U.note = 'Your details are saved in this browser.'; draw(); } },
      h('p', { class: 'mut hint' }, 'What nearly every form asks again. Typed by you once, kept in this browser only, and part of a backup file. Nothing here is sent anywhere by Borderless: you put it into the employer’s form yourself.'),
      h('div', { class: 'qa-grid' }, DETAIL_FIELDS.map(box)),
      h('p', { class: 'mut hint' }, `Your work history, education and skills are not copied here. They stay in your résumés (${nDocs}) and on the Career page, and a résumé goes with every application.`),
      h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Save my details'), h('button', { class: 'sg', type: 'button', onclick: () => { U.draft = null; U.details = false; draw(); } }, 'Cancel')));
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
    if (!list.length) return h('p', { class: 'mut qa-pick' }, Object.keys(D().prepared).length ? 'Every role you saved is prepared. Save more with ☆ Save on any role.' : 'Save roles with ☆ Save on any role. Then they can be prepared here, all at once.');
    const picked = U.picked ??= new Set(list.map((r) => r.key));
    const n = list.filter((r) => picked.has(r.key)).length;
    return h('div', { class: 'qa-pick' },
      h('div', { class: 'row' }, h('strong', null, `${list.length} saved role${list.length === 1 ? '' : 's'} not prepared yet`),
        h('button', { class: 'sg sm on', type: 'button', disabled: !n, title: 'Reads each role’s application form and chooses a résumé and the letter for it. Nothing is sent to any employer.', onclick: () => prepare(list.filter((r) => picked.has(r.key)).map(jobOf)) }, `Prepare ${n} application${n === 1 ? '' : 's'}`),
        list.length > 1 ? h('button', { class: 'lk sm', type: 'button', onclick: () => { U.picked = n === list.length ? new Set() : new Set(list.map((r) => r.key)); draw(); } }, n === list.length ? 'Choose none' : 'Choose all') : null),
      h('ul', { class: 'qa-roles' }, list.map((r) => h('li', null, h('label', null,
        h('input', { type: 'checkbox', checked: picked.has(r.key), 'data-k': `qa-p-${r.key}`, onchange: (e: Event & { target: HTMLInputElement }) => { if (e.target.checked) picked.add(r.key); else picked.delete(r.key); draw(); } }),
        ' ', r.title ?? 'A role', r.companyName || r.company ? h('span', { class: 'mut' }, ` · ${r.companyName ?? ctx.companyName(r.company!)}`) : null)))));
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
      const empty = Array.isArray(value) ? !value.length : !value.trim();
      change(p.key, `${empty ? 'Cleared' : 'Answered'}: ${f.label}`, (q) => { const answers = { ...q.answers }; if (empty) delete answers[f.name]; else answers[f.name] = { ...answers[f.name], value, at: new Date().toISOString() }; return { ...q, answers }; });
    };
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
        x.from === 'inferred' && !locked ? h('button', { class: 'sg sm on', type: 'button', onclick: () => set(x.value!) }, `Yes, ${shown(x.value)}`) : null,
        x.value !== null && f.type !== 'file' && (x.from === 'verified' || x.from === 'generated') ? copy(shown(x.value), f.label) : null),
      h('div', { class: 'qa-src' }, h('span', { class: `qa-badge b-${free ? 'free' : x.from}`, title: tip }, badge), x.from === 'yours' || (f.type === 'file' && !x.value) ? null : h('span', { class: 'mut' }, free && x.why === 'Needs your answer' ? ' Not required. Answer it if you wish.' : ` ${x.why}`),
        keeps && given && !locked ? h('label', { class: 'qa-keep' }, h('input', { type: 'checkbox', checked: !given.once, 'data-k': `${id}-keep`, onchange: (e: Event & { target: HTMLInputElement }) => change(p.key, `${e.target.checked ? 'To keep' : 'Not to keep'}: ${f.label}`, (q) => ({ ...q, answers: { ...q.answers, [f.name]: { ...q.answers[f.name], once: !e.target.checked } } })) }), ' Keep for the same question') : null));
  }

  /** Your details and files, ready to copy, for a form that is not read here. */
  function packet(p: Prepared) {
    const d = D().details, full = [d.firstName, d.lastName].filter(Boolean).join(' '), place = [d.city, d.country].filter(Boolean).join(', ');
    const rows: [string, string | undefined][] = [['Name', full], ['Email', d.email], ['Phone', d.phone], ['Location', place], ['LinkedIn', d.linkedin], ['GitHub', d.github], ['Website', d.website], ['Current employer', d.company], ['Salary you expect', d.salary], ['Notice period or start', d.notice]];
    const have = rows.filter((r): r is [string, string] => !!r[1]);
    return h('div', { class: 'qa-packet' }, h('h4', { class: 'h' }, 'Ready to put in'),
      have.length ? h('ul', { class: 'qa-fields' }, have.map(([l, v]) => h('li', { class: 'qa-field f-verified' }, h('span', { class: 'qa-label' }, l), h('div', { class: 'qa-value' }, h('span', { class: 'qa-val' }, v), copy(v, l)), h('div', { class: 'qa-src' }, h('span', { class: 'qa-badge b-verified', title: FROM_LABEL.verified[1] }, FROM_LABEL.verified[0])))))
        : h('p', { class: 'mut' }, 'Nothing yet. Add your details above.'),
      h('p', { class: 'mut hint' }, 'The questions of this form are seen on the employer’s page. Nothing is answered for you here.'));
  }

  function filesRow(p: Prepared, locked: boolean) {
    const job = p.job as Job, resumes = docs.list('resume').filter((d) => d.text || d.id === p.resume), cover = p.cover ? docs.get(p.cover) : null;
    return h('div', { class: 'qa-files' },
      h('label', null, h('span', { class: 'lbl' }, 'Résumé '), resumes.length
        ? h('select', { class: 'se sm', disabled: locked, 'data-k': `qa-r-${p.key}`, 'aria-label': `Résumé for ${nameOf(p)}`, onchange: (e: Event & { target: HTMLSelectElement }) => change(p.key, `Résumé chosen: ${docs.get(e.target.value)?.name ?? 'none'}`, (q) => ({ ...q, resume: e.target.value || null, resumeWhy: e.target.value ? 'Chosen by you.' : '' })) },
          p.resume && docs.get(p.resume) ? null : h('option', { value: '' }, 'Choose…'), resumes.map((d) => h('option', { value: d.id, selected: d.id === p.resume }, d.forJob === p.key ? `${d.name} (made for this role)` : d.name)))
        : h('button', { class: 'lk', type: 'button', onclick: () => docs.open() }, 'Add a résumé')),
      fileOf(p.resume, 'Download résumé'),
      locked ? null : h('button', { class: 'jb', type: 'button', title: customizeTip(), onclick: () => customizeResume(job) }, 'Customize résumé'),
      cover ? [h('span', null, h('span', { class: 'lbl' }, 'Letter '), cover.name), fileOf(p.cover, 'Download letter')] : null,
      locked ? null : h('button', { class: 'jb', type: 'button', title: 'A letter for this role from your résumés and earlier letters, to change by hand. With your own AI key, or from a blank page without one.', onclick: () => ctx.openCover(job) }, cover ? '✦ Open the letter' : '✦ Write a cover letter'));
  }

  function actions(p: Prepared, s: Readiness) {
    const key = p.key, job = p.job as Job, url = safeUrl(p.url), applied = alreadyApplied(key, tracker.data.jobs);
    const limit = p.job.company ? limitOf(tracker, p.job.company) : null;
    const out: Kid[] = [];
    if (p.submitted) {
      return h('div', { class: 'qa-actions' }, h('p', null, h('strong', null, `Sent ${fmtDay(localDay(p.submitted.at))} on the employer’s page. `), p.submitted.confirmation ? `Confirmation: ${p.submitted.confirmation}. ` : '',
        h('span', { class: 'mut' }, 'Borderless cannot see the employer’s system: this is what you said. Follow it in the Submitted tab.')));
    }
    if (applied && !U.again.has(key)) {
      out.push(h('p', { class: 'qa-warn' }, h('strong', null, `You already applied to this role${applied.appliedAt && applied.appliedAt !== 'unknown' ? ` ${agoText(applied.appliedAt)}` : ''}. `), 'Sending it twice rarely helps. ',
        applied.key === key ? h('button', { class: 'sg sm', type: 'button', onclick: () => change(key, 'Moved to Sent: it was marked applied in Applications', (q) => ({ ...q, submitted: { at: applied.appliedAt && applied.appliedAt !== 'unknown' ? applied.appliedAt : new Date().toISOString(), method: 'on-the-employers-page' } })) }, 'It was this one: move it to Sent') : null,
        h('button', { class: 'lk', type: 'button', onclick: () => { U.again.add(key); draw(); } }, 'Apply again anyway')));
      return h('div', { class: 'qa-actions' }, out, tail(p));
    }
    if (limit?.full) out.push(h('p', { class: 'qa-warn' }, limitText(limit)));
    const canApprove = s.status === 'ready' || s.status === 'manual' || (s.status === 'unsupported' && !!url && p.noForm === 'unknown-system');
    if (!s.approved) {
      out.push(h('div', { class: 'row' },
        h('button', { class: 'sg on', type: 'button', disabled: !canApprove || s.checks.some((c) => c.state === 'todo' && (c.key === 'details' || c.key === 'resume')), title: canApprove ? 'You read it and it is right. Nothing is sent by this.' : 'Something above still needs you', onclick: () => approve(p, s) }, s.status === 'ready' ? 'Approve this application' : 'Approve what is ready'),
        h('span', { class: 'mut hint' }, s.status === 'ready' ? 'Nothing is sent by approving. After it you get the link to the form and every answer to copy.' : s.status === 'input' ? 'Answer what is marked above first.' : 'Your details and files only: the form’s own questions are answered on its page.')));
    } else {
      const note = h('input', { class: 'inp', 'data-k': `qa-c-${key}`, maxlength: 200, placeholder: 'Confirmation number or note (optional)', 'aria-label': `Confirmation for ${nameOf(p)}`, value: U.sent[key] ?? '', oninput: (e: Event & { target: HTMLInputElement }) => { U.sent[key] = e.target.value; } });
      out.push(h('p', { class: 'qa-ok' }, h('strong', null, `Approved ${agoText(p.approved!.at)}. `), 'Now send it on the employer’s page: open the form, put in what is above, attach the files, and press its own button.'),
        h('div', { class: 'row' },
          url ? h('a', { class: 'jb apply', href: url, target: '_blank', rel: 'noopener noreferrer', onclick: () => { tracker.open(job, 'apply'); change(key, 'Opened the application form', (q) => q); } }, 'Open the application form ↗') : h('span', { class: 'mut' }, 'No link to its form.'),
          fileOf(p.resume, 'Download résumé'), fileOf(p.cover, 'Download letter')),
        filler && !cannotFill(p, s.approved) ? h('div', { class: 'row qa-fill' },
          h('button', { class: 'sg', type: 'button', title: 'Opens the form and puts in what you approved. It does not press the form’s button.', onclick: () => fillForMe(p, s) }, 'Fill the form for me'),
          h('span', { class: 'mut hint' }, 'The Borderless extension opens the form and puts in what you approved. A file it attaches goes to the employer’s hiring system at once, as when you pick it yourself. It never presses the form’s button: you check it and send it.'))
          : !filler && !cannotFill(p, s.approved) && !matchMedia('(pointer: coarse)').matches ? h('p', { class: 'mut hint qa-fill' }, 'On a computer, the Borderless browser extension can put this into the form for you; it never presses the form’s button. ',
            h('a', { href: 'https://github.com/ba5eem/borderless/blob/main/docs/QUICK-APPLY.md#the-extension', target: '_blank', rel: 'noopener noreferrer' }, 'How to get it ↗')) : null,
        h('div', { class: 'row qa-sent' }, note, h('button', { class: 'sg on', type: 'button', title: 'Marks the role applied, with the résumé and letter that went with it', onclick: () => sent(p) }, 'I sent it'),
          h('button', { class: 'lk', type: 'button', onclick: () => change(key, 'Approval taken back', (q) => { const { approved: _, ...rest } = q; return rest; }) }, 'Take back approval')));
    }
    return h('div', { class: 'qa-actions' }, out, tail(p));
  }
  /** Preparing again, forgetting, and the trail of what happened. */
  function tail(p: Prepared) {
    return [h('div', { class: 'row qa-tail' },
      p.submitted ? null : h('button', { class: 'lk', type: 'button', disabled: !!U.busy, title: 'Reads the form again: it may have changed. Your answers are kept.', onclick: () => prepare([p.job as Job]) }, p.noForm === 'failed' ? 'Try again' : 'Prepare again'),
      h('button', { class: 'lk', type: 'button', title: 'Forgets what was prepared here. The role stays in your lists.', onclick: () => { if (confirm(`Forget what was prepared for ${nameOf(p)}? The role and its history stay in Applications.`)) store.remove(p.key); } }, 'Forget this preparation')),
    h('details', { class: 'qa-log' }, h('summary', null, `What happened · ${p.log.length}`), h('ol', null, p.log.map((l) => h('li', null, h('span', { class: 'm mut' }, l.at ? `${fmtDay(localDay(l.at))} ${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''), ' ', l.what))))];
  }
  async function approve(p: Prepared, s: Readiness) {
    // The answers you gave to its questions are kept for the same question elsewhere, unless you said not to.
    for (const x of s.filled) { const a = p.answers[x.field.name]; if (a && !a.once && (x.kind === 'question' || WORK.has(x.kind)) && x.from === 'verified' && x.value !== null) await store.saveAnswer(x.field.label, x.value); }
    await change(p.key, `Approved by you: ${toSend(s.filled).length || 'your details and'} ${s.filled.length ? 'fields' : 'files'}`, (q) => ({ ...q, approved: { at: new Date().toISOString(), mark: s.mark } }));
  }
  async function sent(p: Prepared) {
    const job = p.job as Job, confirmation = (U.sent[p.key] ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    tracker.setApplied(job, true);
    tracker.setDocs(p.key, { ...(p.resume ? { resume: p.resume } : {}), ...(p.cover ? { cover: p.cover } : {}) });
    delete U.sent[p.key];
    await change(p.key, `You said you sent it on the employer’s page${confirmation ? `: ${confirmation}` : ''}`, (q) => ({ ...q, submitted: { at: new Date().toISOString(), method: 'on-the-employers-page', ...(confirmation ? { confirmation } : {}) } }));
    U.note = `${nameOf(p)} is marked applied. Set a follow-up day for it in the Submitted tab.`;
    draw();
  }

  function row(p: Prepared, s: Readiness) {
    const isOpen = U.open === p.key, system = p.system && Object.hasOwn(SYSTEMS, p.system) ? SYSTEMS[p.system] : null, todo = s.checks.filter((c) => c.state === 'todo');
    const locked = !!p.submitted || s.approved;
    const main = s.filled.filter((x) => x.from !== 'yours'), theirs = s.filled.filter((x) => x.from === 'yours');
    return h('li', { class: `qa-app s-${s.status}${isOpen ? ' open' : ''}`, 'data-app': p.key },
      h('div', { class: 'qa-head' },
        h('button', { class: 'qa-title', type: 'button', 'aria-expanded': String(isOpen), onclick: () => { U.open = isOpen ? null : p.key; draw(); } }, h('strong', null, nameOf(p)), coOf(p) ? h('span', { class: 'mut' }, ` · ${coOf(p)}`) : null),
        system ? h('span', { class: 'tag unk', title: `Applications go in through ${system.name}. ${system.readsFrom}` }, system.name) : null,
        s.approved && !p.submitted ? h('span', { class: 'qa-badge b-verified' }, 'Approved') : null,
        h('span', { class: 'mut qa-sum' }, p.submitted ? `Sent ${fmtDay(localDay(p.submitted.at))}` : todo.length ? todo[0].text + (todo.length > 1 ? ` (+${todo.length - 1})` : '') : s.status === 'ready' ? (s.approved ? 'Send it on the employer’s page.' : 'Read it and approve it.') : s.checks.find((c) => c.key === 'form')?.text ?? '')),
      isOpen ? h('div', { class: 'qa-body' },
        h('ul', { class: 'qa-checks', 'aria-label': 'What is ready' }, s.checks.map((c) => h('li', { class: `c-${c.state}` }, h('span', { class: 'qa-mark', 'aria-hidden': 'true' }, MARK[c.state][0]), h('span', { class: 'vh' }, `${MARK[c.state][1]}: `), c.text))),
        filesRow(p, locked),
        p.form ? [h('h4', { class: 'h' }, `What the form asks · ${main.length}`), h('ul', { class: 'qa-fields' }, main.map((x) => fieldRow(p, x, locked))),
          theirs.length ? h('details', { class: 'qa-theirs' }, h('summary', null, `Left for you on the employer’s page · ${theirs.length}`), h('ul', { class: 'qa-fields' }, theirs.map((x) => fieldRow(p, x, locked)))) : null,
          h('p', { class: 'mut hint' }, `Read from ${system?.name ?? p.form.platform} ${agoText(p.form.readAt)}. `, system ? `${system.sends} ` : '', system?.sources[0] ? ext(system.sources[0].url, 'Source ↗') : null)]
          : packet(p),
        actions(p, s)) : null);
  }

  function draw() {
    const focus = (document.activeElement as HTMLElement | null)?.getAttribute?.('data-k'), inside = el.contains(document.activeElement);
    if (!U.ready) { el.replaceChildren(h('p', { class: U.failed ? 'err' : 'mut' }, U.failed ? 'Your browser did not let Borderless read what it keeps here. Reload the page and try again.' : 'Loading…')); return; }
    const all = Object.values(D().prepared).map((p) => ({ p, s: stateOf(p) })).sort((a, b) => String(b.p.preparedAt).localeCompare(String(a.p.preparedAt)));
    const [filled, of] = detailsCount(D().details), lack = detailsMissing(D().details), nAnswers = Object.keys(D().answers).length;
    const group = (st: Status, label: string, what: string) => {
      const list = all.filter((x) => x.s.status === st);
      if (!list.length) return null;
      const body = h('ul', { class: 'qa-apps' }, list.map((x) => row(x.p, x.s)));
      return h('section', { class: `qa-group g-${st}`, 'aria-label': label }, h('h3', { class: 'h' }, label, h('span', { class: 'n' }, ` ${list.length}`)), h('p', { class: 'mut hint' }, what), body);
    };
    el.replaceChildren(...([
      h('p', { class: 'qa-intro' }, 'Borderless makes each application ready: your details, the résumé that fits, the letter, and what the form asks. ', h('strong', null, 'You read it, approve it, and send it on the employer’s page.'), ' Nothing about you goes to the Borderless server, and nothing is answered for you.'),
      h('div', { class: 'row qa-bar' },
        h('button', { class: 'sg sm' + (U.details ? ' on' : '') + (lack.length ? ' due' : ''), type: 'button', 'aria-expanded': String(U.details), onclick: () => { U.details = !U.details; U.answers = false; U.draft = null; draw(); } }, `Your details · ${filled} of ${of}`),
        h('button', { class: 'sg sm' + (U.answers ? ' on' : ''), type: 'button', 'aria-expanded': String(U.answers), onclick: () => { U.answers = !U.answers; U.details = false; draw(); } }, `Saved answers · ${nAnswers}`),
        lack.length ? h('span', { class: 'mut hint' }, `No form can be sent without your ${lack.join(', ').toLowerCase()}.`) : null),
      U.details ? detailsPanel() : U.answers ? answersPanel() : null,
      U.note ? h('p', { class: 'snote', role: 'status' }, U.note) : null,
      pickPanel(),
      ...STATUS.map(([st, label, what]) => group(st, label, what))] as (Node | null)[]).filter((x): x is Node => !!x));
    if (inside && focus) el.querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`)?.focus();
  }

  /** How many prepared applications still wait for you. */
  const count = () => Object.values(D().prepared).filter((p) => !p.submitted).length;
  draw();
  return { el, draw, open, count, prepare };
}
