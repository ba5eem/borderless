// The box of the free scanners (/ats-scanner, /disc): a file or pasted text, and one Scan button. The markup is in the
// pages, so that it is there at once and nothing moves; this gives it life. Nothing typed or chosen is saved or sent.

import { h } from './dom.ts';
import { MAX_FILE, ext } from './file-text.ts';

export interface Picked { file: File | null; text: string; posting: string }
export interface ScanForm {
  /** The endings of the files it takes, and what to say of others. */
  takes: string[]; wrong: string;
  /** Called once, when somebody starts: a good moment to load what a scan needs. */
  warm?(): void;
  /** Scans, and gives the results as elements. Throws with a reason a person can read. */
  scan(p: Picked): Promise<HTMLElement>;
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export function scanForm({ takes, wrong, warm, scan }: ScanForm) {
  const input = $<HTMLInputElement>('file'), text = $<HTMLTextAreaElement>('text'), posting = $<HTMLTextAreaElement>('posting'), drop = $('drop'), chosen = $('chosen'), say = $('say'), go = $<HTMLButtonElement>('go'), results = $('results'), after = $('after'), label = go.textContent ?? 'Scan';
  let file: File | null = null, warmed = false, run = 0;
  const start = () => { if (!warmed) { warmed = true; warm?.(); } };
  const fail = (t: string) => { say.textContent = t; say.hidden = !t; };
  function take(f: File | null) {
    fail('');
    if (f && !takes.includes(ext(f.name))) { fail(wrong); return; }
    if (f && !f.size) { fail(`${f.name} is empty.`); return; }
    if (f && f.size > MAX_FILE && ext(f.name) !== 'zip') { fail(`${f.name} is ${size(f.size)}. The limit is ${size(MAX_FILE)}: save it with smaller pictures, or paste the text instead.`); return; }
    file = f; input.value = '';
    if (f) { text.value = ''; start(); }
    drop.classList.toggle('has', !!f);
    chosen.replaceChildren(...(f ? [h('span', null, h('strong', null, f.name), ` ${size(f.size)}`), h('button', { type: 'button', class: 'sc-x', 'aria-label': `Remove ${f.name}`, onclick: () => { take(null); $('pick').focus(); } }, 'Remove')] : []));
    if (f) go.focus();
  }
  $('pick').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const f = input.files?.[0]; if (f) take(f); });
  for (const t of ['dragenter', 'dragover']) drop.addEventListener(t, (e) => { if (!(e as DragEvent).dataTransfer?.types.includes('Files')) return; e.preventDefault(); drop.classList.add('over'); });
  for (const t of ['dragleave', 'drop']) drop.addEventListener(t, () => drop.classList.remove('over'));
  // A file let go beside the box must not open in place of the page.
  for (const t of ['dragover', 'drop']) document.addEventListener(t, (e) => { if ((e as DragEvent).dataTransfer?.types.includes('Files')) e.preventDefault(); });
  drop.addEventListener('drop', (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); take(f); } });
  for (const x of [text, posting]) x.addEventListener('input', () => { start(); fail(''); });

  async function press() {
    const mine = ++run;
    fail('');
    if (!file && !text.value.trim()) { fail('Choose a file or paste some text first.'); text.focus(); return; }
    go.disabled = true; go.textContent = 'Scanning…'; results.setAttribute('aria-busy', 'true');
    try {
      const el = await scan({ file, text: file ? '' : text.value, posting: posting.value });
      if (mine !== run) return;
      const head = h('h2', { tabindex: '-1' }, 'Your results');
      results.replaceChildren(head, el);
      after.hidden = false;
      head.focus({ preventScroll: true });
      head.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    } catch (err) { results.replaceChildren(); after.hidden = true; fail((err as Error).message || 'The scan did not work. Try again.'); }
    finally { go.disabled = false; go.textContent = label; results.removeAttribute('aria-busy'); }
  }
  go.addEventListener('click', press);
  go.disabled = false;
}

/** The “Enhance with AI” section: its code loads when it is opened, and is made anew for each scan. → call after every scan */
export function aiSection(make: () => Promise<HTMLElement>) {
  const box = $<HTMLDetailsElement>('ai'), body = $('ai-body');
  const open = async () => {
    if (!box.open || body.firstChild) return;
    const wait = h('p', { class: 'sc-wait', role: 'status' }, 'Loading…');
    body.append(wait);
    try { wait.replaceWith(await make()); } catch { wait.replaceWith(h('p', { class: 'sc-err', role: 'alert' }, 'This part did not load. Check your connection, then close and open it again.')); box.addEventListener('toggle', () => body.replaceChildren(), { once: true }); }
  };
  box.addEventListener('toggle', open);
  return () => { box.open = false; body.replaceChildren(); };
}
