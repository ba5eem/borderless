// ✦ Settings → Your data and Reset everything (#158): what this browser keeps, a backup with a
// preview before anything is restored, and what a reset does and does not touch. The checks
// and merging are in backup.ts; reading and writing in store.ts.

import { h, num } from './dom.ts';
import * as store from './store.ts';
import { summarize, validateBackup, mergeKv, STORES, CONFLICT_LABEL } from './backup.ts';
import type { BackupCheck, BackupFile, Prefer, StoreDump } from './backup.ts';
import type { ImportOptions } from './store.ts';
import type { Mine } from './types.ts';

const when = (iso: string | null | undefined) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? new Date(t).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'an unknown date'; };
const UNAVAILABLE = 'This browser is not letting Borderless keep data right now (private browsing, storage turned off for this site, or the disk is full). Your watchlist and applications will not be kept after you close the page. Allow site data for this site, or leave private browsing, then reload. If a backup file exists, import it once storage works again.';

async function snapshot() {
  const d: StoreDump = {};
  for (const s of STORES) d[s] = Object.fromEntries(await store.all(s));
  return d;
}

/** What Reset everything deletes, for its two warnings (store.clearAll). */
export const RESETS = 'watchlist, applications, saved roles and follow-ups, résumés and cover letters, “Work on it” drafts, stats, notes, profile and preferences, layout, saved views, saved searches, Focus settings, your AI keys and the service you chose, and every AI result';

export interface DataUIOptions {
  apiKey?: () => string;
  getMine?: () => Partial<Mine> | null;
  restoreKey?: ImportOptions['restoreKey'];
}
/** A backup file waiting to be restored. */
interface Preview { data: BackupFile | null; check: BackupCheck; here: StoreDump | null; name: string; mode: 'merge' | 'replace'; prefer: Prefer }
/**
 * The two settings sections. ctx: { apiKey(), getMine(), restoreKey(key, mode) }. Returns
 * { sections(clearResults), exportData }: sections() builds fresh elements each time the settings
 * dialog renders; the summary fills in when storage answers.
 */
export function createDataUI({ apiKey = () => '', getMine = () => null, restoreKey = null }: DataUIOptions) {
  let clearResults: (() => void) | null = null;
  let preview: Preview | null = null; // { data, check, here, name } while a file waits to be restored
  let msg = '';
  let host: HTMLElement | null = null;

  async function exportData(withKey = false) {
    if (withKey && apiKey() && !confirm('The backup file will hold your Claude API key in plain text. Anyone who gets the file can spend on your Anthropic account. Keep it private, or export without the key.\n\nExport with the key?')) return false;
    const data = await store.exportAll({ apiKey: withKey ? apiKey() : '' });
    const mine = getMine();
    if (mine) data.kv.mine = { ...mine };
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: `borderless-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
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
    if (p.mode === 'replace' && !confirm('Replace the data in this browser with the backup? What is here and not in the file will be gone.')) return;
    try {
      const n = await store.importAll(p.data, { restoreKey, mode: p.mode, prefer: p.prefer, tabKey: !!apiKey(), lock: true });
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
      h('p', { class: 'mut hint' }, 'All of this is kept only in this browser, on this device. It is never sent to the Borderless server, and other browsers and devices have their own. Back it up so clearing the browser loses nothing.'),
      err ? h('p', { class: 'store-warn', role: 'alert' }, UNAVAILABLE) : null,
      d ? (S.length ? h('table', { class: 'data-sum', 'aria-label': 'What this browser keeps' }, h('tbody', null, S.map(([, label, n]) => h('tr', null, h('td', null, label), h('td', { class: 'm' }, num(n))))))
        : h('p', { class: 'mut' }, 'Nothing kept yet.')) : null,
      h('p', { class: 'mut hint' }, 'Never in a backup: this browser’s own encryption key, keys for AI services other than Claude, and the tokens for research servers. Your Claude key only if you tick “include API key”. The colour theme stays with this browser.'),
      msg ? h('p', { class: 'snote', role: 'status' }, msg) : null,
      preview ? previewEl() : null,
      h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: () => exportData(includeKey.checked) }, 'Export backup'), h('label', { class: 'chk', for: 'd-key' }, includeKey, ' include API key'),
        h('label', { class: 'sg', for: 'd-file', role: 'button', tabindex: '0', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } }, 'Import backup…'), file),
      clearResults ? h('button', { class: 'sg', type: 'button', onclick: clearResults }, 'Clear Claude results') : null].filter(Boolean) as HTMLElement[]);
  }

  const resetAll = async () => {
    if (!confirm(`Delete everything Borderless keeps in this browser?\n\n${RESETS[0].toUpperCase()}${RESETS.slice(1)} will be gone from this browser. Other devices and the Borderless server are not touched. This cannot be undone, so export a backup first if you may want any of it.`)) return;
    if (prompt('Type RESET to confirm.') !== 'RESET') return;
    await store.clearAll();
    location.reload();
  };

  function sections(clear: (() => void) | null = null) {
    clearResults = clear;
    host = h('div', { class: 'data-host' }, h('p', { class: 'mut' }, 'Reading what this browser keeps…'));
    fill();
    return [
      h('section', null, h('h3', { class: 'h' }, 'Your data'), host),
      h('section', { class: 'danger' },
        h('h3', { class: 'h' }, 'Reset everything'),
        h('p', { class: 'mut hint' }, `Deletes everything Borderless keeps in this browser: ${RESETS}. Other open Borderless tabs reload empty.`),
        h('p', { class: 'mut hint' }, 'It does not touch other browsers or devices, or anything on the Borderless server, and it does not sign the owner out (Admin → Sign out does that, and signing out keeps all of this).'),
        h('div', { class: 'row' },
          h('button', { class: 'sg', type: 'button', onclick: () => exportData(false) }, 'Export a backup first'),
          h('button', { class: 'sg reset-btn', type: 'button', onclick: resetAll }, 'Reset everything…'))),
    ];
  }

  return { sections, exportData };
}
