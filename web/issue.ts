// New issue (#176): a signed-in user writes a bug, idea or question in the app and the server
// files it as a GitHub issue with its own token (POST /api/issues, scanner/src/reports.ts).
// It opens from the More menu or with ⌥⇧I (Alt+Shift+I), and ⌘/Ctrl+Enter files it (#214).
// "Pick on the page" attaches the parts of the page the issue is about (#213, picker.ts), each with
// a picture of it, made without asking (#287, #292, redraw.ts). Once filed, the popup closes and a short notice slides in at the top right (#215).

import { newId } from './browser-safe.ts';
import { BABY_SHORTCUT } from './babymode.ts';
import { h } from './dom.ts';
import { startPicker, environment } from './picker.ts';
import { redraw } from './redraw.ts';
import { startCapture, canCapture, fromFile, MAX_PICTURES } from './capture.ts';
import type { Camera } from './capture.ts';
import type { Kid } from './dom.ts';
import type { Pick as Picked } from './picker.ts';

export interface IssueContext { signedIn(): boolean; page?(): string }
/** A picked part of the page, with what you wrote about it. */
type PagePick = Picked & { note?: string };
/** The issue being written. Pictures are data URLs. */
interface IssueDraft { kind: string; tags: string[]; /** Typed as a tag, not added yet. */ tagText: string; title: string; body: string; picks: PagePick[]; pictures: string[]; /** Names this draft to the server, so that pressing twice files it once. */ ref: string; /** It was sent before, and may have arrived. */ again: boolean }
type KeyPress = Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>;
type InputEventOf<E> = Event & { target: E };

// Keep in step with FEEDBACK_KINDS and FEEDBACK_TAGS in scanner/src/reports.ts.
export const KINDS: [key: string, label: string][] = [['bug', 'Bug'], ['feature', 'Feature'], ['enhancement', 'Enhancement'], ['idea', 'Idea'], ['question', 'Question']];
export const TAGS: [key: string, label: string][] = [['small issue', 'Small issue'], ['big issue', 'Big issue'], ['plan it', 'Plan it'], ['mockup', 'Mockup'], ['discussion', 'Discussion']];
export const MAX_TAGS = 8;
/** A tag of your own as the server keeps it, '' when nothing is left of it. */
export const cleanTag = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30).trim();
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** The shortcut, as it is written on this computer. */
export const SHORTCUT = mac ? '⌥⇧I' : 'Alt+Shift+I';
export const SUBMIT_SHORTCUT = mac ? '⌘↩' : 'Ctrl+Enter';

/** True for the key press that opens a new issue: Alt+Shift+I, which browsers leave alone. */
export const isIssueShortcut = (e: KeyPress) => e.code === 'KeyI' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey;

/** Alt+Shift+P: straight to picking on the page, from the form or from anywhere in the app (#259). */
export const PICK_SHORTCUT = mac ? '⌥⇧P' : 'Alt+Shift+P';
export const isPickShortcut = (e: KeyPress) => e.code === 'KeyP' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey;

/** A notice that slides in at the top right and slides away by itself (#215). */
export function toast(content: Kid, { ms = 3500 } = {}) {
  const el = h('div', { class: 'toast', role: 'status' }, content);
  // In the top layer, so it shows over an open dialog as well (#280).
  if (typeof el.showPopover === 'function') el.popover = 'manual';
  document.body.append(el);
  el.showPopover?.();
  requestAnimationFrame(() => el.classList.add('in'));
  let timer = setTimeout(go, ms);
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', () => { timer = setTimeout(go, 1200); });
  function go() { el.classList.remove('in'); el.addEventListener('transitionend', () => el.remove(), { once: true }); setTimeout(() => el.remove(), 600); }
  return el;
}

/** ctx: { signedIn() → bool, page() → where in the app, e.g. "matrix" or a company id }. */
export function createIssueForm(ctx: IssueContext) {
  const dialog = h('dialog', { class: 'settings issue-dlg', 'aria-label': 'New issue' });
  // Kept for the phone layout and older callers; the desktop opens the form from the menu.
  const button = h('button', { class: 'sg sm issue-btn', type: 'button', title: `Report a bug or suggest something (${SHORTCUT})`, hidden: true, onclick: () => open() }, '+ New issue');
  let busy = false;
  // What you have typed and picked stays while you pick, and until the issue is filed.
  const fresh = (): IssueDraft => ({ kind: 'bug', tags: [], tagText: '', title: '', body: '', picks: [], pictures: [], ref: newId(), again: false });
  let draft = fresh();
  const own: string[] = []; // tags you made, offered again until the page is left
  const room = () => MAX_PICTURES - draft.pictures.length - draft.picks.filter((p) => p.shot).length;

  function draw(note = '', { picked = false } = {}) {
    const kind = h('select', { class: 'inp', id: 'is-kind', 'aria-label': 'Kind', onchange: (e: InputEventOf<HTMLSelectElement>) => { draft.kind = e.target.value; } },
      KINDS.map(([k, t]) => h('option', { value: k, selected: draft.kind === k }, t)));
    const title = h('input', { class: 'inp', id: 'is-title', maxlength: 120, required: true, placeholder: 'Short summary', autocomplete: 'off', value: draft.title, oninput: (e: InputEventOf<HTMLInputElement>) => { draft.title = e.target.value; } });
    const body = h('textarea', { class: 'inp', id: 'is-body', rows: 6, maxlength: 5000, placeholder: 'What happened, what you expected, or what you would like', oninput: (e: InputEventOf<HTMLTextAreaElement>) => { draft.body = e.target.value; } });
    body.value = draft.body;
    // Tags (#424): pressed ones go with the issue as labels. Redrawn by themselves, so what you type elsewhere stays.
    const tagRow = h('div', { class: 'row tag-row', role: 'group', 'aria-label': 'Tags' });
    const ownTag = h('input', { class: 'inp sm', type: 'text', maxlength: 30, placeholder: 'Your own tag', 'aria-label': 'A tag of your own', autocomplete: 'off', value: draft.tagText, oninput: (e: InputEventOf<HTMLInputElement>) => { draft.tagText = e.target.value; },
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.isComposing) { e.preventDefault(); addOwn(); } } });
    const drawTags = () => {
      const full = draft.tags.length >= MAX_TAGS;
      tagRow.replaceChildren(...[...TAGS, ...own.map((t): [string, string] => [t, t])].map(([k, t]) => {
        const on = draft.tags.includes(k);
        return h('button', { class: 'sg sm' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), disabled: full && !on, onclick: () => {
          draft.tags = on ? draft.tags.filter((x) => x !== k) : [...draft.tags, k];
          drawTags();
          [...tagRow.querySelectorAll('button')].find((b) => b.textContent === t)?.focus();
        } }, t);
      }));
    };
    /** Takes what is typed as a tag. False when the issue has no room for it. */
    function addOwn(): boolean {
      const t = cleanTag(ownTag.value);
      if (t && !draft.tags.includes(t)) {
        if (draft.tags.length >= MAX_TAGS) { status.hidden = false; status.textContent = `An issue takes up to ${MAX_TAGS} tags.`; return false; }
        if (!own.includes(t) && !TAGS.some(([k]) => k === t)) own.push(t);
        draft.tags.push(t);
      }
      ownTag.value = draft.tagText = '';
      drawTags();
      return true;
    }
    drawTags();
    const status = h('p', { class: 'snote', role: 'status', hidden: !note }, note);
    const submit = h('button', { class: 'sg on', type: 'submit', title: `File it (${SUBMIT_SHORTCUT})` }, 'File issue');
    const add = async (files: Iterable<File>) => {
      let bad = '';
      for (const f of [...files]) { if (room() <= 0) { bad = `An issue holds ${MAX_PICTURES} pictures.`; break; } try { draft.pictures.push(await fromFile(f)); } catch (err) { bad = (err as Error).message; } }
      draw(bad);
    };
    const file = h('input', { type: 'file', class: 'vh', id: 'is-file', accept: 'image/*', multiple: true, disabled: room() <= 0, onchange: (e: InputEventOf<HTMLInputElement>) => add(e.target.files!) });
    const picture = (url: string, alt: string, remove: () => void) => h('figure', { class: 'pic' }, h('img', { src: url, alt }), h('button', { class: 'jb', type: 'button', 'aria-label': `Remove: ${alt}`, onclick: remove }, 'Remove picture'));
    const picks = h('div', { class: 'picks' },
      h('div', { class: 'row' },
        h('button', { class: 'sg', type: 'button', title: `Point at the button, chart or area the issue is about (${PICK_SHORTCUT}). Optional.`, onclick: () => pick() }, '◎ Pick on the page'),
        h('kbd', { 'aria-hidden': 'true' }, PICK_SHORTCUT),
        h('span', { class: 'mut hint' }, draft.picks.length ? `${draft.picks.length} picked` : 'Optional: click a part or drag over an area. A picture of it is added to the issue.'),
        canCapture() ? h('button', { class: 'lk', type: 'button', title: 'The usual picture is drawn from the page. This one is taken by the browser, which first asks to share this tab.', onclick: () => pick({ exact: true }) }, 'Exact screenshot') : null),
      draft.picks.length ? h('ol', { class: 'pick-list' }, draft.picks.map((p, i) => h('li', null,
        h('span', { class: 'pk' }, p.kind === 'area' ? `Area ${Math.round(p.rect.w)}×${Math.round(p.rect.h)}` : `${p.type}${p.label ? `: “${p.label}”` : ''}`),
        h('input', { class: 'inp sm', type: 'text', maxlength: 300, placeholder: 'What is wrong here? (optional)', 'aria-label': `Note for pick ${i + 1}`, value: p.note ?? '', oninput: (e: InputEventOf<HTMLInputElement>) => { p.note = e.target.value; } }),
        h('button', { class: 'jb', type: 'button', 'aria-label': `Remove pick ${i + 1}`, onclick: () => { draft.picks.splice(i, 1); draw(); } }, '×'),
        p.shot ? picture(p.shot, `Picture of pick ${i + 1}`, () => { delete p.shot; draw(); }) : null))) : null,
      h('div', { class: 'row' }, file, h('label', { class: 'sg' + (room() > 0 ? '' : ' off'), for: 'is-file' }, '🖼 Add a picture'), h('span', { class: 'mut hint' }, 'Or paste one here.')),
      draft.pictures.map((url, i) => picture(url, `Picture ${i + 1} you added`, () => { draft.pictures.splice(i, 1); draw(); })),
      draft.pictures.length || draft.picks.some((p) => p.shot) ? h('p', { class: 'mut hint pic-note' }, 'Pictures are public with the issue. Look them over and remove any that show something private.') : null);
    const form = h('form', { class: 'sform', onsubmit: async (e: SubmitEvent) => {
      e.preventDefault();
      if (busy || !addOwn()) return; // a tag typed but not added goes along
      busy = true; submit.disabled = true; status.hidden = false; status.textContent = 'Filing…';
      const mine = draft, again = draft.again;
      let lost = true; // no answer says what became of it, so it may have arrived (#492)
      try {
        const pictures = [...draft.pictures];
        const items = draft.picks.map(({ shot, shooting, ...p }) => (shot ? { ...p, picture: pictures.push(shot) - 1 } : p));
        const context = items.length || pictures.length ? { ...environment(), items } : null;
        const r = await fetch('/api/issues', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind: draft.kind, tags: draft.tags, title: draft.title, body: draft.body, page: ctx.page?.() ?? '', context, pictures, ref: draft.ref, again }) });
        const data = await r.json().catch(() => ({}));
        lost = r.status === 502 || r.status === 504;
        if (!r.ok) throw new Error(data.error || `The server answered ${r.status}`);
        draft = fresh();
        dialog.close();
        toast([h('strong', null, data.already ? `Your first try had arrived, as #${data.issue.number}` : `Filed as #${data.issue.number}`), ' ', h('a', { href: data.issue.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open ↗')]);
      } catch (err) {
        mine.again = again || lost;
        status.textContent = `${lost ? 'No answer' : 'Not filed'}: ${(err as Error).message}`;
        submit.disabled = false;
      } finally { busy = false; }
    }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); } },
    onpaste: (e: ClipboardEvent) => { const files = [...(e.clipboardData?.files ?? [])].filter((f) => /^image\//.test(f.type)); if (files.length) { e.preventDefault(); add(files); } } },
      status,
      h('section', null,
        h('label', { class: 'fld', for: 'is-kind' }, h('span', { class: 'lbl' }, 'Kind'), kind),
        h('div', { class: 'fld' }, h('span', { class: 'lbl' }, 'Tags (optional)'), tagRow,
          h('div', { class: 'row new-tag' }, ownTag, h('button', { class: 'sg sm', type: 'button', onclick: () => { addOwn(); ownTag.focus(); } }, 'Add tag'))),
        h('label', { class: 'fld', for: 'is-title' }, h('span', { class: 'lbl' }, 'Title'), title),
        h('label', { class: 'fld', for: 'is-body' }, h('span', { class: 'lbl' }, 'Description'), body),
        picks,
        h('div', { class: 'row' }, submit, h('span', { class: 'mut hint' }, `${SUBMIT_SHORTCUT} files it. Filed as a public GitHub issue; don’t include personal details.`))));
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, 'New issue'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      form);
    // After picking with a title written, Enter files it (#259): the File button has the focus.
    setTimeout(() => (!draft.title ? title : picked ? submit : body).focus({ preventScroll: true }), 0);
  }

  // The popup steps aside while you pick, then comes back with what you picked.
  // Each pick gets a picture drawn from the page. exact: your browser takes it, once you share the tab.
  let asking = false;
  async function pick({ exact = false } = {}) {
    if (asking) return;
    asking = true;
    let camera: Camera | null = null, note = '';
    if (exact) try { camera = await startCapture(); } catch (err) { note = (err as Error).message; }
    camera ??= { grab: (rect) => redraw(rect), stop() {} };
    asking = false;
    if (dialog.open) dialog.close();
    const back = () => reopen(note);
    startPicker({ picks: draft.picks, camera, maxShots: MAX_PICTURES - draft.pictures.length, done: (list) => { draft.picks = list; if (list.some((p) => p.noShot)) note ||= 'A picture could not be made of every pick. Add one yourself if it helps.'; for (const p of list) delete p.noShot; back(); }, cancel: back });
  }
  function reopen(note = '') { draw(note, { picked: true }); if (!dialog.open) dialog.showModal(); }

  function open() {
    if (!ctx.signedIn()) return;
    draw();
    if (!dialog.open) dialog.showModal();
  }
  // In the More menu, with its shortcut beside it; only while signed in.
  const menuItem = h('button', { class: 'sg sm menu-kbd', type: 'button', title: 'Report a bug or suggest something: filed as a GitHub issue', hidden: true, onclick: () => open() },
    '+ New issue', h('kbd', null, SHORTCUT));

  // ⌨ Keyboard shortcuts, also in the More menu (#214).
  const keys = h('dialog', { class: 'settings keys-dlg', 'aria-label': 'Keyboard shortcuts' });
  function openKeys() {
    const row = (k: string, t: string) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, t));
    keys.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '⌨ Keyboard shortcuts'), h('button', { class: 'jb', type: 'button', onclick: () => keys.close() }, 'Close')),
      h('div', { class: 'sform' }, h('section', null, h('table', { class: 'keys' }, h('tbody', null,
        ctx.signedIn() ? row(SHORTCUT, 'New issue') : null,
        ctx.signedIn() ? row(SUBMIT_SHORTCUT, 'File the issue (in the New issue popup)') : null,
        ctx.signedIn() ? row(PICK_SHORTCUT, 'Pick parts of the page for a new issue; click them, then press Enter') : null,
        row(BABY_SHORTCUT, 'Turn Baby mode on or off: use Borderless by voice'),
        row('Esc', 'Close a popup or menu; leave picking on the page'),
        row('Tab / Shift+Tab', 'Move between buttons and fields'))),
      ctx.signedIn() ? null : h('p', { class: 'mut hint' }, 'Sign in to file issues from the app.'))));
    keys.showModal();
  }
  const keysItem = h('button', { class: 'sg sm', type: 'button', title: 'The keyboard shortcuts', onclick: openKeys }, '⌨ Keyboard shortcuts');

  /** Shows the menu item and the phone layout's button only while signed in. */
  function sync() { button.hidden = !ctx.signedIn(); menuItem.hidden = !ctx.signedIn(); }

  // ⌥⇧I opens the form and ⌥⇧P starts picking, anywhere in the app while signed in (#214, #259).
  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', (e) => {
      if (!(isIssueShortcut(e) || isPickShortcut(e)) || !ctx.signedIn() || document.documentElement.classList.contains('picking')) return;
      e.preventDefault();
      if (isPickShortcut(e)) { pick(); return; }
      if (!dialog.open) open();
    });
  }

  return { button, menuItem, keysItem, keys, dialog, open, sync };
}
