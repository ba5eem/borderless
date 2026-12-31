// "Customize résumé" (#288): your general résumé rewritten for one posting. It runs only when you
// press the button. Claude (Sonnet, your own key) writes a draft; the ATS scanner that came with
// Éleve scores the Word file, here in the browser; Claude gets the scanner's notes and tries again,
// at most three times, until the score is 90. The result is a file to check, download (Word or PDF) and send.
//
// Everything in it must already be in your résumé. Code checks that too, not only the prompt: a
// skill you do not list is taken out, and numbers, employers or schools that are new are pointed
// out. When a posting asks for things you have not done, 90 is out of reach, and the box says so.

import { h, usd, fmtDay } from './dom.js';
import { jobKey } from './tracker.js';
import { matchSkills } from './workspace.js';
import { resumeDocx, resumeText, DOCX } from './resume-file.js';
import { toast } from './issue.js';

export const TARGET = 90, ROUNDS = 3;

const squash = (s) => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '');
const numbers = (s) => (String(s ?? '').match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]+$/, '').replace(/,/g, ''));

/** Takes out empty parts, and skills your résumé does not mention. → { resume, dropped } Pure. */
export function onlyYours(r, original) {
  const has = squash(original), dropped = [], t = (v) => String(v ?? '').trim(), list = (xs) => (xs ?? []).map(t).filter(Boolean);
  const skills = (r.skills ?? []).map((g) => ({ group: t(g.group), items: list(g.items).filter((s) => { const ok = has.includes(squash(s)); if (!ok) dropped.push(s); return ok; }) })).filter((g) => g.items.length);
  return { dropped, resume: {
    name: t(r.name), headline: t(r.headline), contact: list(r.contact), summary: t(r.summary), skills, education: list(r.education),
    experience: (r.experience ?? []).map((e) => ({ role: t(e.role), company: t(e.company), location: t(e.location), dates: t(e.dates), bullets: list(e.bullets) })),
    other: (r.other ?? []).map((s) => ({ title: t(s.title), items: list(s.items) })).filter((s) => s.items.length),
  } };
}
/** What a draft says that your résumé does not: numbers, employers, titles, schools and known skills. Pure. */
export function notInResume(r, original, posting = '') {
  const has = squash(original), nums = new Set(numbers(original)), out = [], text = resumeText(r);
  for (const n of new Set(numbers(text))) if (!nums.has(n)) out.push(`the number ${n}`);
  for (const e of r.experience) for (const [k, v] of [['employer', e.company], ['job title', e.role]]) if (v && !has.includes(squash(v))) out.push(`the ${k} “${v}”`);
  for (const s of r.education) for (const w of s.match(/\p{Lu}[\p{L}]{3,}/gu) ?? []) if (!has.includes(squash(w))) { out.push(`“${w}” in “${s}”`); break; }
  const before = new Set(matchSkills({ posting, resume: original }).rows.filter((x) => !x.have).map((x) => x.key));
  for (const x of matchSkills({ posting, resume: text }).rows) if (x.have && before.has(x.key)) out.push(`the skill ${x.label}`);
  return out;
}

/**
 * The rounds. write(earlier) → { resume, missing, usd }; score({ file } | { text }) → { score, missing, notes }.
 * → { resume, file, score, before, missing, extra, dropped, rounds, usd }. The best draft wins: nothing
 * made up counts before the score. A later round that fails leaves the earlier draft standing.
 */
export async function fit({ write, score, original, posting, target = TARGET, rounds = ROUNDS, onStep = () => {} }) {
  const scan = async (x) => { try { return await score(x); } catch (err) { console.warn('ATS scan:', err); return { score: null, missing: [], notes: [] }; } };
  const before = (await scan({ text: original })).score;
  let best = null, last = null, spent = 0, n = 0;
  const better = (a, b) => !b || a.extra.length < b.extra.length || (a.extra.length === b.extra.length && (a.score ?? -1) > (b.score ?? -1));
  while (n < rounds) {
    n++;
    onStep({ step: 'write', round: n, score: last?.score ?? null });
    let out;
    try { out = await write(last && { draft: last.resume, score: last.score, notes: last.notes, not_in_resume: [...last.extra, ...last.dropped.map((s) => `the skill ${s}`)] }); }
    catch (err) { spent += err?.usd ?? 0; if (!best || err?.name === 'AbortError') throw Object.assign(err, { usd: spent }); break; }
    spent += out.usd;
    const { resume, dropped } = onlyYours(out.resume, original), file = resumeDocx(resume);
    onStep({ step: 'score', round: n, score: last?.score ?? null });
    const s = await scan({ file });
    last = { resume, file, dropped, score: s.score, notes: s.notes, missing: [...new Set([...out.missing, ...s.missing])], extra: notInResume(resume, original, posting) };
    if (better(last, best)) best = last;
    // Without a score there is nothing to improve towards.
    if (!last.extra.length && (last.score === null || last.score >= target)) break;
  }
  return { ...best, before, rounds: n, usd: spent };
}

/** A file name people can tell apart: "Name - Role - Employer.docx". */
export const fileName = (r, job) => `${[r.name || 'Resume', job.title, job.companyName].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.docx`;

/** The scanner, in a worker started when first needed. */
function scanner() {
  let worker = null, id = 0;
  const waiting = new Map();
  const drop = (err) => { for (const w of waiting.values()) w.bad(err); waiting.clear(); worker?.terminate(); worker = null; };
  return (msg) => new Promise((ok, bad) => {
    if (!worker) {
      worker = new Worker(new URL('./ats-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.bad(new Error(data.error)); else w?.ok(data.out); };
      worker.onerror = () => drop(new Error('The scanner could not start.'));
    }
    const mine = ++id, timer = setTimeout(() => { if (waiting.has(mine)) drop(new Error('The scan took too long.')); }, 60_000);
    waiting.set(mine, { ok: (x) => { clearTimeout(timer); ok(x); }, bad: (e) => { clearTimeout(timer); bad(e); } });
    worker.postMessage({ id: mine, ...msg });
  });
}

/** ctx: { docs, tracker, getKey(), addSpend(usd), openKey(), openWork(job), companyName(id), onChange() } */
export function createCustomize(ctx) {
  const dialog = h('dialog', { class: 'settings customize', 'aria-label': 'Customize résumé' });
  const all = new Map(); // job key → what is going on with it
  const scan = scanner();
  let shown = null;
  const close = () => dialog.close();
  dialog.addEventListener('close', () => { shown = null; });

  async function open(job) {
    const key = jobKey(job);
    let S = all.get(key);
    if (!S) all.set(key, S = { key, job, state: 'loading', posting: job.jd ?? '' });
    shown = S;
    render();
    if (!dialog.open) dialog.showModal();
    if (S.state === 'loading' || S.state === 'error' || S.state === 'need') await prepare(S);
  }
  /** Finds the posting and your general résumé; starts at once when nothing is missing and nothing was made before. */
  async function prepare(S) {
    S.state = 'loading'; render(S);
    await ctx.docs.load();
    const { job } = S;
    if (!S.posting && job.id !== null && job.id !== undefined && !job.source) {
      try {
        const r = await fetch(`/api/postings/${encodeURIComponent(job.id)}`);
        if (r.ok) { const d = await r.json(); S.posting = d.description ?? ''; S.job = { ...job, title: job.title ?? d.title, url: job.url ?? d.url, companyName: job.companyName || (d.companies ?? []).map(ctx.companyName).join(' / ') }; }
      } catch { /* you can paste it */ }
    }
    const made = ctx.docs.list('resume').find((d) => d.forJob === S.key);
    if (made) { S.state = 'made'; S.doc = made; return render(S); }
    if (S.state !== 'loading') return;
    const own = ctx.docs.generals();
    // With several résumés and none chosen yet, you pick before anything is spent.
    if (!ctx.getKey() || !own.length || !S.posting.trim() || (own.length > 1 && !own[0].general)) { S.state = 'need'; return render(S); }
    start(S);
  }

  async function start(S) {
    const base = ctx.docs.generals()[0], key = ctx.getKey();
    if (!base || !key || S.state === 'running') return;
    Object.assign(S, { state: 'running', step: { step: 'write', round: 1 }, error: '', ctl: new AbortController() });
    render(S);
    const claude = await import('./claude.js').catch(() => null);
    try {
      if (!claude) throw new Error('This part could not be loaded. Check your connection and try again.');
      const client = await claude.makeClient(key), day = new Date().toISOString().slice(0, 10), { title, companyName, url } = S.job;
      const jobText = `${title ?? ''}\n\n${S.posting}`;
      const R = await fit({
        original: base.text, posting: S.posting,
        write: (earlier) => claude.customizeResume(client, { title, company: companyName, posting: S.posting.slice(0, 60_000), resume: base.text, earlier }, { signal: S.ctl.signal }),
        score: (x) => scan({ ...x, jobText, jobUrl: url ?? undefined, day }),
        onStep: (step) => { S.step = step; render(S); },
      });
      ctx.addSpend(R.usd);
      const doc = await ctx.docs.addFile(new File([R.file], fileName(R.resume, S.job), { type: DOCX }), 'resume', { forJob: S.key, score: R.score, resume: R.resume });
      Object.assign(S, { state: 'ready', R, doc, base: base.name });
      ctx.tracker.open(S.job, 'resume');
      ctx.tracker.setDocs(S.key, { resume: doc.id });
      ctx.onChange?.();
      if (shown !== S) toast(h('span', null, `Your résumé for ${title} is ready. `, ctx.docs.saveButtons(doc, 'lk').flatMap((b) => [b, ' '])), { ms: 8000 });
    } catch (err) {
      if (err?.usd) ctx.addSpend(err.usd);
      if (err?.name === 'AbortError' || S.ctl.signal.aborted) S.state = 'need';
      else {
        // Your key never shows in an error message.
        S.state = 'error'; S.error = String(claude ? (await claude.describeError(err)).text : err.message).split(key).join('[key]');
        if (shown !== S) toast(`The résumé for ${S.job.title} could not be made: ${S.error}`, { ms: 8000 });
      }
    }
    render(S);
  }

  // ---------- view ----------
  const button = (text, onclick, cls = 'sg') => h('button', { class: cls, type: 'button', onclick }, text);
  const again = (S, text = 'Make a new one') => button(text, () => start(S));
  function scoreLine(R) {
    if (R.score === null) return h('p', { class: 'mut' }, 'The ATS scanner could not score this one.');
    return h('div', { class: 'cz-score' }, h('b', { class: `cz-n${R.score >= TARGET ? ' good' : ''}` }, String(R.score)), h('div', null, h('strong', null, 'ATS score out of 100'),
      h('p', { class: 'mut hint' }, `${R.before === null || R.before === undefined ? '' : `Your general résumé scores ${R.before} for this posting. `}It is this scanner’s estimate of how a hiring system reads the file against the posting, not a promise from any employer.`)));
  }
  function basePick(S) {
    const own = ctx.docs.generals();
    if (own.length < 2) return null;
    return h('label', { class: 'fld' }, h('span', { class: 'lbl' }, 'Your general résumé'),
      h('select', { class: 'inp', id: 'cz-base', onchange: async (e) => { if (e.target.value) { await ctx.docs.setGeneral(e.target.value); render(S); } } },
        own[0].general ? null : h('option', { value: '' }, 'Choose one…'), own.map((d) => h('option', { value: d.id, selected: !!d.general }, d.name))));
  }
  function body(S) {
    if (S.state === 'loading') return h('p', { class: 'mut', role: 'status' }, 'Loading…');
    if (S.state === 'running') {
      const { step, round, score } = S.step;
      return h('div', { class: 'cz-run' }, h('span', { class: 'cz-spin', 'aria-hidden': 'true' }), h('div', null,
        h('p', { role: 'status' }, h('strong', null, step === 'score' ? 'Scoring the file against the posting…' : round === 1 ? 'Claude is writing your résumé for this posting…' : 'Claude is improving the draft…')),
        h('p', { class: 'mut' }, `Round ${round} of up to ${ROUNDS}${score === null || score === undefined ? '' : ` · last score ${score}, aiming for ${TARGET}`}. You can close this and carry on; a message tells you when it is ready.`),
        button('Stop', () => { S.ctl.abort(); })));
    }
    if (S.state === 'ready' || S.state === 'made') {
      const R = S.R ?? (typeof S.doc.score === 'number' ? { score: S.doc.score } : null);
      return [
        h('div', { class: 'cz-ready' }, h('p', { role: 'status' }, h('strong', null, S.state === 'ready' ? 'Your résumé is ready.' : `You made one for this role on ${fmtDay(S.doc.addedAt)}.`)), h('div', { class: 'row' }, ctx.docs.saveButtons(S.doc, 'sg on')),
          S.doc.resume ? h('p', { class: 'mut hint' }, 'Same words in both. Send the one the employer asks for; if they don’t say, Word is the one that was scored.') : null),
        R ? scoreLine(R) : null,
        S.R?.extra.length ? h('div', { class: 'cz-warn', role: 'note' }, h('strong', null, 'Check these before you send it. '), 'Your general résumé does not say: ', S.R.extra.join('; '), '.') : null,
        S.R && S.R.score !== null && S.R.score < TARGET ? h('p', null, `It stopped at ${S.R.score} after ${S.R.rounds} round${S.R.rounds === 1 ? '' : 's'}: going higher would mean claiming things your résumé does not show.`) : null,
        S.R?.missing.length ? h('p', null, h('strong', null, 'The posting asks for, and your résumé does not show: '), S.R.missing.slice(0, 12).join(', '), '. ', h('span', { class: 'mut' }, 'If you have done any of these, add it to your general résumé and make a new one.')) : null,
        h('details', { class: 'cz-text', open: S.state === 'ready' }, h('summary', null, 'Read it before you send it'), h('pre', { tabindex: '0' }, S.doc.text ?? '')),
        basePick(S),
        h('div', { class: 'row' }, button('Edit it in the workspace', () => { close(); ctx.openWork(S.job); }), S.posting.trim() && ctx.getKey() && ctx.docs.generals().length ? again(S) : null,
          h('span', { class: 'mut hint' }, `${S.R ? `Cost ${usd(S.R.usd)}. ` : ''}Kept in 📄 Résumés & letters, in this browser only, and set as the résumé for this role.`)),
      ];
    }
    const own = ctx.docs.generals(), key = ctx.getKey();
    const paste = h('textarea', { class: 'inp', id: 'cz-post', rows: '8', placeholder: 'Paste the job description here', oninput: () => { S.posting = paste.value; go.disabled = !ready(); } });
    paste.value = S.posting;
    const ready = () => !!(key && own.length && S.posting.trim() && (own.length === 1 || own[0].general));
    const go = button('Customize my résumé', () => start(S), 'sg on');
    go.disabled = !ready();
    return [
      S.error ? h('p', { class: 'err', role: 'alert' }, S.error) : null,
      h('p', null, 'Claude rewrites your general résumé for this posting, using only what your résumé already says. An ATS scanner scores the file, and Claude improves it, up to three rounds, aiming for 90. You get it as Word or PDF, to check and send.'),
      key ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs your Claude API key. '), 'The key stays in this browser. Your résumé and the posting go to Anthropic, not to Borderless.'), button('Add your Claude key', () => { close(); ctx.openKey(); })),
      own.length ? null : h('div', { class: 'cz-need' }, h('p', null, h('strong', null, 'It needs your general résumé. '), ctx.docs.list('resume').some((d) => !d.forJob) ? 'The one you added has no text yet: open it and press “Add its text”, or let Claude read the PDF.' : 'Add a Word or text file. It stays in this browser.'), button('📄 Résumés & letters', () => { close(); ctx.docs.open(); })),
      basePick(S),
      h('label', { class: 'fld', for: 'cz-post' }, h('span', { class: 'lbl' }, 'The job description'), paste),
      h('div', { class: 'row' }, go, h('span', { class: 'mut hint' }, 'Uses Sonnet with your key, usually well under half a dollar.')),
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
