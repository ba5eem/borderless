// The job workspace (#264): the posting on one side and your résumé or letter on the other, so you
// can review, tailor and save a version for the role without leaving Borderless. Which of the
// posting's skills your text names, and a quick scan for things that trip résumé parsers, are
// worked out here with fixed rules. Claude suggests lines only if you press its button.
//
//   kv 'workspace'  { [jobKey]: { resume: { base, text }, cover: { base, text }, posting?, at } }   unsaved edits

import { h, safeUrl } from './dom.ts';
import { confirmAction } from './ask.ts';
import * as store from './store.ts';
import { skillsIn, SKILL_BY_KEY } from './skillwords.ts';
import { jobKey } from './tracker.ts';
import { download, tidy } from './documents.ts';
import { activeProvider, aiName, sentTo } from './llm/providers.ts';
import { redact } from './redact.ts';
import { discCard } from './disc-ui.ts';
import { besidePaste } from './posting-link.ts';
import type { tailorResume } from './claude.ts';
import type { Documents } from './documents.ts';
import type { Tracker } from './tracker.ts';
import type { DocKind, Draft, DraftPart, Job, PostingDetail } from './types.ts';

declare module './store.ts' {
  interface KvSchema { workspace: Record<string, Draft>; }
}

export const MAX_DRAFTS = 40;

const draftsIn = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, Draft> : {});
/**
 * Saves the draft of one role, also as made from the one that is there, or removes it (null). The others are read again in the same
 * transaction, so what another tab saved in the meantime stays (#272).
 */
export const saveDraft = (db: Pick<typeof store, 'update'>, key: string, to: Draft | null | ((was: Draft | undefined) => Draft)) => db.update('kv', 'workspace', (now) => {
  const all = { ...draftsIn(now) }, draft = typeof to === 'function' ? to(all[key]) : to;
  if (draft) all[key] = draft; else delete all[key];
  const keys = Object.keys(all).sort((a, b) => String(all[b]?.at).localeCompare(String(all[a]?.at)));
  for (const k of keys.slice(MAX_DRAFTS)) delete all[k];
  return all;
});

// In a résumé a bare name in a list is the skill; a posting needs the context (skillwords.ts).
const LOOSE: [key: string, re: RegExp][] = [['node', /\bnode\b/i], ['go', /(?:^|[,;|•-]\s*)Go(?=\s*(?:[,;|•]|$))/m], ['excel', /\bExcel\b/], ['rust', /\bRust\b/], ['swift', /\bSwift\b/]];

/** The posting's skills, each with the sentence that names it and whether your text names it too. */
export function matchSkills({ title = '', posting = '', resume = '' }: { title?: string; posting?: string; resume?: string }) {
  const have = new Set(skillsIn('', resume).map(([k]) => k));
  for (const [k, re] of LOOSE) if (re.test(resume)) have.add(k);
  const rows = skillsIn(title, posting).map(([k, quote]) => ({ key: k, label: SKILL_BY_KEY.get(k)?.label ?? k, quote, have: have.has(k) }));
  return { rows, have: rows.filter((r) => r.have).length, total: rows.length };
}

/** A quick scan of résumé text: [{ ok, label, tip }]. Rules of thumb, not any system's score. */
export function scanResume(text: string | null | undefined, { title = '' } = {}) {
  const t = String(text ?? ''), words = (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’.+#-]*/gu) ?? []).length;
  const head = (re: string) => new RegExp(`^[\\s#*•-]*(?:${re})\\b[^\\n]{0,30}$`, 'im').test(t);
  const words3 = title.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9+#]+/).filter((w) => w.length > 2 && !/^(senior|junior|lead|staff|remote|the|and|for)$/.test(w));
  const inText = words3.filter((w) => t.toLowerCase().includes(w));
  return [
    { ok: /[\w.+-]+@[\w-]+\.[\w.-]+/.test(t), label: 'Email address', tip: 'Put it near the top, as plain text.' },
    { ok: /(?:\+|\b)\d[\d\s().-]{7,}\d\b/.test(t), label: 'Phone number', tip: 'With the country code, since you apply across borders.' },
    { ok: head('(?:work |professional |relevant )?experience|employment(?: history)?|work history'), label: 'An “Experience” heading', tip: 'Parsers look for the usual words: Experience, Education, Skills.' },
    { ok: head('education|qualifications|certifications?|training'), label: 'An “Education” heading', tip: 'Even one line under it is enough.' },
    { ok: head('(?:technical |core |key )?skills|technologies|tools|competenc(?:y|ies)'), label: 'A “Skills” heading', tip: 'A plain list with the names the posting uses.' },
    { ok: /\b(?:19|20)\d\d\b/.test(t), label: 'Dates with years', tip: 'Month and year for each job, in one style.' },
    { ok: words >= 200 && words <= 1100, label: `Length: ${words} words`, tip: words < 200 ? 'Short: add what you did and what came of it.' : 'Over about two pages: cut the oldest work first.' },
    { ok: /\d+\s?(?:%|\+|x\b|k\b|m\b|percent|users|customers|people|tickets|hours|days)|[$€£]\s?\d/i.test(t), label: 'Results with numbers', tip: 'One number per job, if it is true and you can explain it.' },
    { ok: !/[│┃║█▪■◆★☆✓✔➤➢]|\t.*\t/.test(t), label: 'No tables, columns or symbols', tip: 'Tables, columns and drawn symbols often come out scrambled. Use plain lines and “-”.' },
    ...(words3.length ? [{ ok: inText.length >= Math.ceil(words3.length / 2), label: 'Words of the job title', tip: `The title is “${title}”. If you did that work, use its words.` }] : []),
  ];
}

export interface WorkspaceContext {
  docs: Pick<Documents, 'load' | 'list' | 'get' | 'open' | 'saveText'>;
  tracker: Tracker;
  getKey: () => string;
  addSpend: (usd: number) => void;
  companyName: (id: string) => string;
  openPrep?: (job: Job) => void;
  openCover?: (job: Job) => void;
  /** Where the employer lists its roles, for a posting that has to be pasted. */
  careersOf?: (job: Job) => string | null;
  /** You changed the résumé for this role (#414). */
  onEdit?: (job: Job) => unknown;
}
export type Workspace = ReturnType<typeof createWorkspace>;
/** The application being worked on. */
interface Work {
  key: string;
  job: Job & { title: string; companyName: string };
  posting: string;
  /** The posting is one you paste, since it could not be read here. */
  pasted: boolean;
  failed: boolean;
  kind: DocKind;
  resume: DraftPart;
  cover: DraftPart;
  ai: Awaited<ReturnType<typeof tailorResume>> | null;
  busy: boolean;
}
export function createWorkspace(ctx: WorkspaceContext) {
  const dialog = h('dialog', { class: 'settings workspace', 'aria-label': 'Work on an application' });
  let W: Work | null = null, timer: ReturnType<typeof setTimeout> | null = null, req = 0, edited = false;

  // Read again each time the workspace opens: another tab may have saved since.
  const drafts = () => store.get('kv', 'workspace').then(draftsIn, (): Record<string, Draft> => ({}));
  function keep() {
    clearTimeout(timer ?? undefined);
    timer = setTimeout(flush, 400);
  }
  function flush() {
    clearTimeout(timer ?? undefined); timer = null;
    if (!W) return;
    if (edited) ctx.onEdit?.(W.job);
    edited = false;
    const draft = W.resume.text || W.cover.text || W.pasted ? { resume: { ...W.resume }, cover: { ...W.cover }, ...(W.pasted ? { posting: W.posting } : {}), at: new Date().toISOString() } : null;
    saveDraft(store, W.key, draft).catch(() => { if (W) say('Could not save your edits: this browser is not keeping data. Copy your text before you close.'); });
  }
  dialog.addEventListener('close', () => { if (timer) flush(); req++; });
  const say = (t: string) => { const el = dialog.querySelector<HTMLElement>('.ws-note'); if (el) { el.textContent = t; el.hidden = !t; } };

  /** job: a job as the job buttons take it. A tracked one brings its posting; others take a paste. */
  async function open(job: Job) {
    const mine = ++req;
    const key = jobKey(job);
    dialog.replaceChildren(h('div', { class: 'shead' }, h('h2', null, 'Loading…'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')));
    if (!dialog.open) dialog.showModal();
    const [d] = await Promise.all([drafts(), ctx.docs.load()]);
    let posting = job.jd ?? '', info: PostingDetail | null = null, failed = false;
    if (job.id !== null && job.id !== undefined) {
      try { const r = await fetch(`/api/postings/${job.id}`); if (!r.ok) throw new Error(); info = await r.json() as PostingDetail; posting = info.description ?? posting; } catch { failed = true; }
    }
    if (mine !== req || !dialog.open) return;
    const saved = d[key], rec = ctx.tracker.get(job);
    const part = (k: DocKind): DraftPart => saved?.[k] ?? { base: rec?.docs?.[k] ?? null, text: '' };
    W = { key, job: { ...job, title: job.title ?? info?.title ?? 'This role', companyName: job.companyName ?? (info?.companies ?? []).map(ctx.companyName).join(' / '), url: job.url ?? info?.url },
      posting: posting || saved?.posting || '', pasted: !posting, failed, kind: 'resume', resume: { ...part('resume') }, cover: { ...part('cover') }, ai: null, busy: false };
    // Start from the résumé you used last, so there is something to compare at once.
    if (!W.resume.text) use(W, 'resume', W.resume.base ?? ctx.docs.list('resume').find((x) => x.text)?.id ?? null);
    if (!W.cover.text && W.cover.base) use(W, 'cover', W.cover.base);
    render();
  }
  function use(w: Work, kind: DocKind, id: string | null) { const doc = id ? ctx.docs.get(id) : null; w[kind] = { base: doc?.id ?? null, text: doc?.text ?? '' }; }

  function render() {
    if (!W) return;
    // What the buttons below work on, also when they take a while: by then another role or document may be open.
    const w = W, J = w.job, kind = w.kind, cur = w[kind], isResume = kind === 'resume';
    const editor = h('textarea', { class: 'inp ws-edit', 'aria-label': isResume ? 'Your résumé text' : 'Your cover letter', spellcheck: 'true',
      placeholder: isResume ? 'Pick a résumé above, or paste its text here' : 'Write your letter here, or pick one above to start from', oninput: (e: Event & { target: HTMLTextAreaElement }) => { cur.text = e.target.value; edited = isResume; keep(); checks(); } });
    editor.value = cur.text;
    const paste = w.pasted ? h('textarea', { class: 'inp ws-post', 'aria-label': 'The posting', placeholder: 'Paste the posting here to compare it with your résumé', oninput: (e: Event & { target: HTMLTextAreaElement }) => { w.posting = e.target.value; keep(); checks(); } }) : null;
    if (paste) paste.value = w.posting;
    const post = paste ?? h('div', { class: 'ws-post desc', tabindex: '0', role: 'region', 'aria-label': 'The posting' }, w.posting);
    const insert = (text: string) => {
      const at = editor.selectionStart ?? editor.value.length, to = editor.selectionEnd ?? at;
      editor.setRangeText(text, at, to, 'end'); cur.text = editor.value; edited = isResume; keep(); checks(); editor.focus();
    };
    /** What is selected in the posting: kept as you leave it, since pressing a button can clear it. */
    let picked = '';
    const readSel = () => { picked = paste ? paste.value.slice(paste.selectionStart, paste.selectionEnd) : (post.contains(getSelection()?.anchorNode ?? null) ? String(getSelection()) : ''); };
    for (const t of ['pointerup', 'keyup', 'pointerleave', 'select']) post.addEventListener(t, readSel);

    const side = h('div', { class: 'ws-checks', 'aria-live': 'polite' }), across = h('div', null), folds = new Set<string>();
    function checks() {
      const m = matchSkills({ title: J.title, posting: w.posting, resume: cur.text });
      const scan = isResume && cur.text.trim() ? scanResume(cur.text, { title: J.title }) : null;
      side.replaceChildren(...[
        h('h3', { class: 'h' }, m.total ? `Skills it names · ${m.have} of ${m.total} in your ${isResume ? 'résumé' : 'letter'}` : 'Skills it names'),
        m.total ? h('div', { class: 'ws-skills' }, m.rows.map((s) => h('button', { class: 'chip' + (s.have ? ' yes' : ''), type: 'button', title: `“${s.quote}”`, onclick: () => { say(`${s.label}: “${s.quote}”${s.have ? '' : '. Not in your text: add it only if it is true.'}`); } }, s.have ? '✓ ' : '+ ', s.label)))
          : h('p', { class: 'mut' }, w.posting.trim() ? 'None of the skills Borderless knows are named in it.' : 'Add the posting to compare.'),
        scan ? h('h3', { class: 'h' }, `Quick scan · ${scan.filter((x) => x.ok).length} of ${scan.length} fine`) : null,
        scan ? h('ul', { class: 'ws-scan' }, scan.map((x) => h('li', { class: x.ok ? 'ok' : 'no' }, h('span', null, x.ok ? '✓ ' : '! ', x.label), x.ok ? null : h('span', { class: 'mut' }, ` ${x.tip}`)))) : null,
        scan ? h('p', { class: 'mut hint' }, 'Rules of thumb read from the text. No employer’s system publishes a score, so none is made up here.') : null].filter(Boolean) as HTMLElement[]);
      across.replaceChildren(...(isResume && cur.text.trim() ? [discCard(cur.text, folds, { posting: w.posting })] : []));
    }

    const docs = ctx.docs.list(w.kind);
    const pick = h('select', { class: 'se', 'aria-label': isResume ? 'Start from a résumé' : 'Start from a letter', onchange: async (e: Event & { target: HTMLSelectElement }) => {
      if (e.target.value === '+') { e.target.value = cur.base ?? ''; ctx.docs.open(); return; }
      const base = cur.base ? ctx.docs.get(cur.base)?.text ?? '' : '';
      const id = e.target.value, text = cur.text, el = e.target;
      // Not when another text came into its place while this was asked.
      if (cur.text.trim() && cur.text !== base && (!await confirmAction('Replace the text you edited here?', { yes: 'Replace it', danger: true }) || W !== w || w[kind] !== cur || cur.text !== text)) { el.value = cur.base ?? ''; return; }
      use(w, kind, id); keep(); render();
    } }, h('option', { value: '' }, isResume ? 'Pick a résumé…' : 'Pick a letter…'), docs.map((x) => h('option', { value: x.id, selected: x.id === cur.base }, x.name + (x.text ? '' : ' (no text yet)'))), h('option', { value: '+' }, 'Add or manage files…'));
    const verName = `${J.companyName || J.title} · ${isResume ? 'résumé' : 'cover letter'}`;
    const saveVersion = async () => {
      if (!cur.text.trim()) return say('There is nothing to save yet.');
      try {
        const have = ctx.docs.list(kind).find((x) => x.name === verName && x.textFrom === 'you');
        const rec = await ctx.docs.saveText({ id: have?.id ?? null, name: verName, kind, text: cur.text });
        ctx.tracker.touch(J);
        if (!ctx.tracker.get(J)?.appliedAt) ctx.tracker.setSaved(J, true);
        ctx.tracker.setDocs(w.key, { [kind]: rec.id });
        cur.base = rec.id;
        if (W === w) { flush(); render(); say(`Saved as “${verName}” and linked to this role in Applications.`); }
      } catch (err) { say((err as Error).message); }
    };

    const suggest = async () => {
      if (w.busy) return;
      const key = ctx.getKey(); // read once: it can go while the answer is on its way (#315)
      if (!key) { render(); say('Add your AI key first: ☰ More → ✦ AI.'); return; }
      w.busy = true; render(); say(aiName() + ' is comparing your résumé with the posting…');
      const claude = await import('./claude.ts');
      let msg = '';
      try {
        w.ai = await claude.tailorResume(await claude.makeClient(key), { title: J.title, company: J.companyName, posting: w.posting, resume: w.resume.text });
        ctx.addSpend(w.ai.usd);
      } catch (err) { msg = redact((await claude.describeError(err)).text, [key]); }
      w.busy = false;
      if (W === w && dialog.open) { render(); say(msg); }
    };
    const ai = !isResume ? (ctx.openCover ? h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', title: 'A letter for this posting from your résumés and earlier letters, to change by hand', onclick: () => { flush(); dialog.close(); ctx.openCover?.(J); } }, '✦ Write one for this posting')) : null) : !ctx.getKey() ? h('p', { class: 'mut hint' }, 'With your own AI key (☰ More → ✦ AI), it can also suggest lines.')
      : h('div', { class: 'ws-ai' }, h('button', { class: 'sg', type: 'button', disabled: w.busy || !cur.text.trim() || !w.posting.trim(), title: activeProvider().local ? `${aiName()} reads this résumé text and the posting on your own computer` : `Sends this résumé text and the posting to ${sentTo()} with your own key (a few cents at most)`, onclick: suggest }, w.busy ? 'Working…' : '✦ Suggest lines'),
        w.ai ? [h('ul', null, w.ai.suggestions.map((s: { before: string; after: string; reason: string }, i: number) => h('li', null, s.before ? h('p', { class: 'was' }, s.before) : null, h('p', null, s.after), h('p', { class: 'mut' }, s.reason),
          h('button', { class: 'jb', type: 'button', onclick: () => {
            if (s.before && cur.text.includes(s.before)) { cur.text = cur.text.replace(s.before, () => s.after); w.ai?.suggestions.splice(i, 1); keep(); render(); } else { insert(`${s.after}\n`); }
          } }, s.before ? 'Use this line' : 'Add this line')))),
        w.ai.missing.length ? h('p', { class: 'mut' }, `Asked for and not in your résumé: ${w.ai.missing.join(', ')}.`) : null,
        h('p', { class: 'mut hint' }, `Written by ${aiName()} · $${w.ai.usd.toFixed(4)}. Keep only what is true.`)] : null);

    const tab = (k: DocKind, t: string) => h('button', { class: 'sg sm' + (w.kind === k ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(w.kind === k), onclick: () => { w.kind = k; render(); } }, t);
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('div', { class: 'ws-t' }, h('h2', null, J.title), h('span', { class: 'mut' }, J.companyName ?? '')),
        safeUrl(J.url) ? h('a', { class: 'jb', href: safeUrl(J.url), target: '_blank', rel: 'noopener noreferrer', onclick: () => ctx.tracker.open(J, 'apply') }, 'Open posting ↗') : null,
        ctx.openPrep ? h('button', { class: 'jb', type: 'button', onclick: () => { flush(); dialog.close(); ctx.openPrep?.(J); } }, '✦ Interview prep') : null,
        h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('p', { class: 'ws-note snote', role: 'status', hidden: true }),
      h('div', { class: 'ws' },
        h('section', { class: 'ws-l' }, h('div', { class: 'ws-bar' }, h('h3', { class: 'h' }, 'The posting'),
          h('button', { class: 'sg sm', type: 'button', title: 'Puts the part of the posting you selected into your text, to rewrite in your words', onmousedown: readSel, onclick: () => { if (picked.trim()) insert(picked.trim()); else say('Select some words in the posting first.'); } }, 'Copy selection →')),
        w.failed ? h('p', { class: 'mut' }, 'The posting could not be loaded. Paste it here instead.') : null, w.pasted ? besidePaste(J, ctx.careersOf?.(J)) : null, post),
        h('section', { class: 'ws-r' }, h('div', { class: 'ws-bar' }, h('span', { class: 'segs', role: 'tablist', 'aria-label': 'What to work on' }, tab('resume', 'Résumé'), tab('cover', 'Cover letter')), pick),
          editor,
          h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: saveVersion }, 'Save for this role'),
            h('button', { class: 'sg', type: 'button', onclick: () => navigator.clipboard.writeText(cur.text).then(() => say('Copied.'), () => { editor.select(); say('Press Ctrl or ⌘ + C to copy.'); }) }, 'Copy all'),
            h('button', { class: 'sg', type: 'button', onclick: () => download(`${verName.replace(/[\\/:*?"<>|]+/g, ' ')}.txt`, tidy(cur.text)) }, 'Download .txt')),
          h('p', { class: 'mut hint' }, 'Everything here stays in this browser. Your edits are kept as you type.'),
          ai, side, across)));
    checks();
  }

  return { dialog, open };
}
