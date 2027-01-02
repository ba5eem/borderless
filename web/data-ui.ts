// ☰ More → ⇅ Your data (#158, #409): what this browser keeps, everything in one file to take along, an import
// with a preview before anything is changed, and erasing all of it, which first asks whether to export. The
// checks and merging are in backup.ts; reading and writing in backup-io.ts.

import { h, num } from './dom.ts';
import { confirmAction } from './ask.ts';
import { localDay } from './browser-safe.ts';
import * as store from './store.ts';
import { exportAll, importAll } from './backup-io.ts';
import { summarize, validateBackup, mergeKv, CONFLICT_LABEL } from './backup.ts';
import type { BackupCheck, BackupFile, Prefer, StoreDump } from './backup.ts';
import type { ImportOptions } from './backup-io.ts';
import type { Mine } from './types.ts';

const when = (iso: string | null | undefined) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? new Date(t).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'an unknown date'; };
const UNAVAILABLE = 'This browser is not letting Borderless keep data right now (private browsing, storage turned off for this site, or the disk is full). Your watchlist and applications will not be kept after you close the page. Allow site data for this site, or leave private browsing, then reload. If a backup file exists, import it once storage works again.';

async function snapshot() {
  const d: StoreDump = {};
  for (const s of store.STORES) d[s] = Object.fromEntries(await store.all(s));
  return d;
}

/** What Erase everything deletes (store.clearAll). */
export const RESETS = 'watchlist, applications, saved roles and follow-ups, résumés and cover letters, “Work on it” drafts, your conversations in Chat, your application details, saved answers and the applications made ready in Quick apply, stats, notes, profile and preferences, layout, saved views, saved searches, Focus settings and break habits, suggestions and what they noticed, your AI keys and the service you chose, and every AI result';

export interface DataUIOptions {
  apiKey?: () => string;
  getMine?: () => Partial<Mine> | null;
  restoreKey?: ImportOptions['restoreKey'];
}
/** A backup file waiting to be restored. */
interface Preview { data: BackupFile | null; check: BackupCheck; here: StoreDump | null; name: string; mode: 'merge' | 'replace'; prefer: Prefer }
/** The popup. ctx: { apiKey(), getMine(), restoreKey(key, mode) }. The summary fills in when storage answers. */
export function createDataUI({ apiKey = () => '', getMine = () => null, restoreKey = null }: DataUIOptions) {
  const dialog = h('dialog', { class: 'settings', 'aria-label': 'Your data' });
  /** Where erasing has got to: not asked, whether to export first, or the last word. */
  let erase: '' | 'ask' | 'sure' = '', saved = '';
  let preview: Preview | null = null; // { data, check, here, name } while a file waits to be restored
  let msg = '';
  let host: HTMLElement | null = null;

  async function exportData(withKey = false) {
    if (withKey && apiKey() && !await confirmAction('Export with your API key?', { detail: 'The backup file will hold your Claude API key in plain text. Anyone who gets the file can spend on your Anthropic account. Keep it private, or export without the key.', yes: 'Export with the key', danger: true })) return false;
    const data = await exportAll({ apiKey: withKey ? apiKey() : '' });
    const mine = getMine();
    if (mine) data.kv.mine = { ...data.kv.mine, ...mine };
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: `borderless-backup-${localDay()}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return a.download;
  }

  async function pick(fl: File) {
    let data: BackupFile | null = null, check: BackupCheck;
    try { data = JSON.parse(await fl.text()); check = validateBackup(data); } catch {
      check = { ok: false, errors: ['The file could not be read. It may be cut off or not a backup: nothing was changed.'], warnings: [] } as unknown as BackupCheck; // no version: nothing of it is shown
    }
    let here: StoreDump | null = null;
    try { here = await snapshot(); } catch { check = { ...check, ok: false, errors: [...check.errors, UNAVAILABLE] }; }
    preview = { data, check, here, name: fl.name, mode: 'merge', prefer: 'backup' };
    msg = '';
    fill();
  }

  async function restore() {
    const p = preview;
    if (!p?.check.ok) return;
    if (p.mode === 'replace' && !await confirmAction('Replace the data in this browser with the backup?', { detail: 'What is here and not in the file will be gone.', yes: 'Replace it', danger: true })) return;
    if (preview !== p || !p.check.ok) return; // put away, or another file picked, meanwhile
    try {
      const n = await importAll(p.data, { restoreKey, mode: p.mode, prefer: p.prefer, tabKey: !!apiKey(), lock: true });
      preview = null; msg = `Restored ${num(n)} entries. Reloading…`; fill();
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      // Validated and written in one go: a failure here changed nothing.
      msg = `Could not restore, and nothing was changed: ${(err as Error).message}`; fill();
    }
  }

  function previewEl() {
    const p = preview!, { check } = p;
    const inFile = p.data && check.ok ? summarize(p.data) : null, here = p.here ? summarize(p.here) : null;
    const conflicts = p.data && check.ok && p.here ? mergeKv(p.here.kv!, p.data.kv ?? {}, 'backup').conflicts : {};
    const confText = Object.entries(conflicts).map(([k, n]) => `${n} ${CONFLICT_LABEL[k] ?? k}`).join(', ');
    const radio = <V extends string>(name: string, value: V, cur: string, label: string, set: (v: V) => void) => h('label', { class: 'chk' }, h('input', { type: 'radio', name, value, checked: cur === value, onchange: () => { set(value); fill(); } }), ' ', label);
    return h('div', { class: 'restore-preview', role: 'region', 'aria-label': 'Backup preview' },
      h('h4', null, `Backup: ${p.name}`),
      check.ok ? h('p', { class: 'mut' }, `Made ${when(check.exportedAt)} · format version ${check.version}. Nothing has been changed yet.`) : null,
      check.errors.length ? h('ul', { class: 'bad' }, check.errors.map((e) => h('li', null, e))) : null,
      inFile ? h('table', { class: 'data-sum' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'm' }, 'In the file'), h('th', { class: 'm' }, 'Here now'))),
        h('tbody', null, inFile.map(([k, label, n], i) => [k, label, n, here?.[i][2]] as const).filter(([, , n, m]) => n || m).map(([k, label, n, m]) => h('tr', { class: conflicts[k === 'applied' ? 'applications' : k] ? 'conf' : '' }, h('td', null, label), h('td', { class: 'm' }, num(n)), h('td', { class: 'm' }, m === undefined ? '–' : num(m)))))) : null,
      check.warnings.length && check.ok ? h('ul', null, check.warnings.map((w) => h('li', null, w))) : null,
      check.ok ? [
        confText ? h('p', null, `Both have different versions of ${confText}.`) : h('p', { class: 'mut' }, 'Nothing in the file differs from an entry here: it only adds.'),
        radio('r-mode', 'merge', p.mode, 'Add the backup to what is here (keeps everything in this browser)', (v) => { p.mode = v; }),
        p.mode === 'merge' && confText ? h('div', { style: { paddingLeft: '22px' } },
          radio('r-pref', 'backup', p.prefer, 'Where both differ, use the backup’s', (v) => { p.prefer = v; }),
          radio('r-pref', 'local', p.prefer, 'Where both differ, keep this browser’s', (v) => { p.prefer = v; })) : null,
        radio('r-mode', 'replace', p.mode, 'Replace this browser’s data with the backup', (v) => { p.mode = v; }),
      ] : null,
      h('div', { class: 'row' },
        check.ok ? h('button', { class: 'sg', type: 'button', title: 'Save what is in this browser now, before restoring', onclick: () => exportData(false) }, 'Export this browser’s data first') : null,
        check.ok ? h('button', { class: 'sg on', type: 'button', onclick: restore }, 'Restore') : null,
        h('button', { class: 'sg', type: 'button', onclick: () => { preview = null; fill(); } }, check.ok ? 'Cancel' : 'Close')));
  }

  async function fill() {
    if (!host) return;
    const el = host;
    let d: StoreDump | null = null, err = false;
    try { d = await snapshot(); } catch { err = true; }
    if (el !== host) return;
    const S = d ? summarize(d).filter(([, , n]) => n) : [];
    const includeKey = h('input', { type: 'checkbox', id: 'd-key' });
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'vh', id: 'd-file', onchange: (e: Event & { target: HTMLInputElement }) => { const fl = e.target.files![0]; e.target.value = ''; if (fl) pick(fl); } });
    el.replaceChildren(...[
      h('p', { class: 'mut hint' }, 'All of this is kept only in this browser, on this device. It is never sent to the Borderless server, and other browsers and devices have their own. Export everything to one file to keep a copy, or to move to another browser and import it there.'),
      err ? h('p', { class: 'store-warn', role: 'alert' }, UNAVAILABLE) : null,
      d ? (S.length ? h('table', { class: 'data-sum', 'aria-label': 'What this browser keeps' }, h('tbody', null, S.map(([, label, n]) => h('tr', null, h('td', null, label), h('td', { class: 'm' }, num(n))))))
        : h('p', { class: 'mut' }, 'Nothing kept yet.')) : null,
      h('p', { class: 'mut hint' }, 'Never in the file: this browser’s own encryption key, keys for AI services other than Claude, and the tokens for research servers. Your Claude key only if you tick “include API key”. The colour theme stays with this browser.'),
      msg ? h('p', { class: 'snote', role: 'status' }, msg) : null,
      preview ? previewEl() : null,
      h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: () => exportData(includeKey.checked) }, 'Export everything'), h('label', { class: 'chk', for: 'd-key' }, includeKey, ' include API key'),
        h('label', { class: 'sg', for: 'd-file', role: 'button', tabindex: '0', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } }, 'Import a file…'), file)].filter(Boolean) as HTMLElement[]);
  }

  const word = 'ERASE';
  /** Erasing, one question at a time (#409). Nothing is deleted before the last button. */
  function eraser(): HTMLElement {
    const to = (step: typeof erase) => { erase = step; draw(); };
    const row = (...k: HTMLElement[]) => h('div', { class: 'row' }, ...k), no = () => h('button', { class: 'sg', type: 'button', onclick: () => { saved = ''; to(''); } }, 'Cancel');
    if (erase === 'ask') return h('div', { class: 'erase', role: 'group', 'aria-label': 'Before you erase' },
      h('p', null, h('strong', null, 'This is supposed to delete everything. Do you want to export it first?')),
      h('p', { class: 'mut hint' }, 'Import brings it back from the file. AI keys and the colour theme are not in it.'),
      row(h('button', { class: 'sg on', type: 'button', onclick: async () => { try { saved = await exportData(false) || ''; to('sure'); } catch (err) { msg = `Could not export, and nothing was erased: ${(err as Error).message}`; to(''); } } }, 'Export it first'),
        h('button', { class: 'sg', type: 'button', onclick: () => { saved = ''; to('sure'); } }, 'Erase without a copy'), no()));
    if (erase === 'sure') {
      const go = h('button', { class: 'sg reset-btn', type: 'submit', disabled: true }, 'Erase everything now');
      const typed = h('input', { class: 'inp', id: 'd-sure', autocomplete: 'off', spellcheck: 'false', oninput: () => { go.disabled = typed.value.trim().toUpperCase() !== word; } });
      return h('form', { class: 'erase', 'aria-label': 'Erase everything', onsubmit: async (e: SubmitEvent) => {
        e.preventDefault();
        if (go.disabled) return;
        go.disabled = true;
        try { await store.clearAll(); } catch (err) { msg = `Could not erase: ${(err as Error).message}`; to(''); return; }
        location.reload();
      } },
        h('p', { role: 'status' }, saved ? `Exported as ${saved}. Check that it is in your downloads before you go on.` : 'No copy is made.', ' This cannot be undone.'),
        h('label', { class: 'fld', for: 'd-sure' }, h('span', { class: 'lbl' }, `Type ${word} to confirm`), typed), row(go, no()));
    }
    return row(h('button', { class: 'sg reset-btn', type: 'button', onclick: () => to('ask') }, 'Erase everything…'));
  }

  function draw() {
    host ??= h('div', { class: 'data-host' }, h('p', { class: 'mut' }, 'Reading what this browser keeps…'));
    dialog.replaceChildren(h('div', { class: 'sform' },
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '⇅ Your data'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('section', null, host),
      h('section', { class: 'danger' },
        h('h3', { class: 'h' }, 'Erase and start over'),
        h('p', { class: 'mut hint' }, `Deletes everything Borderless keeps in this browser: ${RESETS}. Other open Borderless tabs reload empty.`),
        h('p', { class: 'mut hint' }, 'It does not touch other browsers or devices, or anything on the Borderless server, and it does not sign the owner out (Admin → Sign out does that, and signing out keeps all of this).'),
        eraser())));
    fill();
    if (erase) dialog.querySelector<HTMLElement>('.erase input, .erase .sg.on')?.focus();
  }
  function open() {
    erase = ''; saved = ''; msg = ''; preview = null; host = null;
    draw();
    if (!dialog.open) dialog.showModal();
  }
  return { dialog, open, exportData };
}
