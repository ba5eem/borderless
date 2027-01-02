// ✦ Your AI: the key, which service, what Claude reads about you, when it may start by itself, and what it cost.
// ai-ui.ts has the results and the runs, and loads this dialog when it is first opened (#530).

import { h, usd } from './dom.ts';
import { confirmAction } from './ask.ts';
import * as store from './store.ts';
import * as vault from './vault.ts';
import { canSeal, tab } from './browser-safe.ts';
import { CONFIRM_JOBS, CONFIRM_USD } from './run.ts';
import { describeError, makeClient, testKey } from './claude.ts';
import { edited } from './keeper.ts';
import { lostText, LOST_WHY } from './llm/lost.ts';
import { providerPicker } from './llm/settings.ts';
import { PROVIDERS, ANTHROPIC, sentTo } from './llm/providers.ts';
import { SESSION_KEY } from './ai-ui.ts';
import type { AIContext, AIState } from './ai-ui.ts';
import type { Kid } from './dom.ts';
import type { ProviderId } from './llm/providers.ts';
import type { ServicePatch } from './llm/settings.ts';
import type { Profile, Settings, StatusError } from './types.ts';

/** What the dialog needs of the AI layer (ai-ui.ts). */
export interface AiSettingsContext {
  A: AIState;
  openPrefs: AIContext['openPrefs'];
  openData(): unknown;
  saveSettings(patch: Partial<Settings>): Promise<unknown>;
  /** → why the key is kept for less than asked, or ''. */
  saveService(patch: ServicePatch): Promise<string>;
  applyService(): void;
  setProfile(patch: Partial<Profile>): Promise<unknown>;
  refresh(o?: { auto?: boolean }): unknown;
}

export function createAiSettings({ A, openPrefs, openData, saveSettings, saveService, applyService, setProfile, refresh }: AiSettingsContext) {
  const dialog = h('dialog', { class: 'settings', 'aria-label': 'AI settings' });
  let picked: ProviderId | null = null; // the service whose settings are shown; saving is what switches to it
  function openSettings(focus?: string) {
    picked = focus === 'claude' ? ANTHROPIC : null; renderSettings();
    if (!dialog.open) dialog.showModal();
    if (focus) dialog.querySelector<HTMLElement>('#k-key, #k-other')?.focus();
  }
  function renderSettings(note = '', draftProfile: Partial<Profile> | null = null) {
    const pf = { ...A.profile, ...draftProfile };
    const field = (id: string, label: string, input: Kid, hint?: string) => h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), input, hint ? h('span', { class: 'mut hint' }, hint) : null);
    const keyStatus = h('span', { class: 'mut' }, A.claudeKey ? `Saved ${A.settings.apiKeySealed ? 'on this device, encrypted' : tab.lasts(SESSION_KEY) ? 'for this tab' : 'until you reload this page'}: ${A.claudeKey.slice(0, 10)}…${A.claudeKey.slice(-4)}` : 'No key saved.');
    const keyInput = h('input', { id: 'k-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', class: 'inp' });
    const mode = h('select', { class: 'se', id: 'k-mode' }, h('option', { value: 'device', disabled: !canSeal(), selected: canSeal() && A.settings.keyMode !== 'session' }, 'Remember on this device'), h('option', { value: 'session', selected: !canSeal() || A.settings.keyMode === 'session' }, 'This tab only'));
    const f = {
      about: h('textarea', { id: 'p-about', rows: '7', class: 'inp', placeholder: 'Paste your résumé summary: years of experience, the stack you are strongest in, the kind of role you want, anything that rules a job out.', value: pf.about }),
      scoreUnclear: h('input', { id: 'p-unclear', type: 'checkbox', checked: pf.scoreUnclear }),
    };
    // Where you work, roles, title words and skills are free preferences (prefs.ts, #148).
    const readDraft = () => ({ about: f.about.value, scoreUnclear: f.scoreUnclear.checked });
    const saved = { about: A.profile.about, scoreUnclear: A.profile.scoreUnclear };
    const saveKey = async () => {
      const draft = readDraft();
      const k = keyInput.value.trim() || A.claudeKey;
      if (!k) return renderSettings('Paste a key first.', draft);
      const { sealed, why } = await vault.keepSecret(SESSION_KEY, k, mode.value !== 'session');
      await saveSettings({ keyMode: sealed ? 'device' : 'session', apiKey: undefined, apiKeySealed: sealed });
      A.claudeKey = k;
      await saveService({ provider: ANTHROPIC });
      renderSettings(`Saved. ${why} Checking it…`, draft);
      try { await testKey(await makeClient(k)); renderSettings(`Key works. ${why}`, draft); } catch (err) { renderSettings((await describeError(err as StatusError)).text, draft); }
      refresh({ auto: false });
    };
    const removeKey = async () => {
      const draft = readDraft();
      tab.del(SESSION_KEY);
      await saveSettings({ apiKey: undefined, apiKeySealed: undefined });
      A.claudeKey = ''; applyService(); renderSettings('Key removed from this browser.', draft); refresh();
    };
    const saveProfile = async () => {
      await setProfile(edited(readDraft(), saved));
      renderSettings('Profile saved. Scores made for an earlier version of it are kept but not shown.');
      refresh({ auto: false });
    };
    const clearResults = async () => {
      if (!await confirmAction('Delete every AI result saved in this browser?', { detail: 'Every worldwide check, fit score and careers-page reading goes. They cost money to redo.', yes: 'Delete them', danger: true })) return;
      for (const s of ['labels', 'fits', 'pages'] as const) { for (const k of (await store.all(s)).keys()) await store.del(s, k); }
      A.labels.clear(); A.fits.clear(); A.pages.clear();
      renderSettings('Cleared.', readDraft()); refresh({ auto: false });
    };
    const months = Object.entries(A.spend).sort().reverse().slice(0, 6);

    dialog.replaceChildren(h('form', { method: 'dialog', class: 'sform', onsubmit: (e: SubmitEvent) => e.preventDefault() },
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '✦ Your AI (optional)'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      note ? h('p', { class: 'snote' }, note) : null,
      // What this is for, said plainly (#197).
      h('section', { class: 'claude-intro' },
        h('p', null, h('strong', null, 'Optional. '), 'Borderless works fully without this. If you add your own API key, an AI (Claude, unless you choose another below) reads each job posting for you and:'),
        h('ul', null,
          h('li', null, 'checks where the role can really be done from (the full text often narrows “Remote” to a country or time zone), and'),
          h('li', null, 'scores how well it fits you, with a short reason, using your Preferences and the “About you” text below.')),
        h('p', { class: 'mut hint' }, 'You pay the AI service directly for what it reads; this page shows the spend. Your skills, role types and location live in ',
          openPrefs ? h('button', { class: 'lk', type: 'button', onclick: () => { dialog.close(); openPrefs({ back: { label: 'Back to AI settings', go: () => openSettings() } }); } }, '⚙ Preferences') : 'Preferences', ', not here.')),
      providerPicker({
        A, renderSettings, readDraft, saveService, refresh, saved: (picked && PROVIDERS[picked]?.id) ?? A.llm.provider, pick: (id: ProviderId) => { picked = id; renderSettings('', readDraft()); },
        claude: () => [
          h('p', { class: 'mut hint' }, 'Your own key from console.anthropic.com. It stays in this browser and is sent only to api.anthropic.com, never to Borderless.'),
          canSeal() ? null : h('p', { class: 'mut hint' }, vault.NO_HTTPS),
          h('div', { class: 'row' }, keyInput), h('div', { class: 'row' }, h('label', { for: 'k-mode' }, 'How your key is kept'), mode), h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: saveKey }, 'Save and test'), A.claudeKey ? h('button', { class: 'sg', type: 'button', onclick: removeKey }, 'Remove') : null,
            A.claudeKey && A.llm.provider !== ANTHROPIC ? h('button', { class: 'sg', type: 'button', onclick: async () => { const d = readDraft(); await saveService({ provider: ANTHROPIC }); renderSettings('Claude is used from now on.', d); refresh({ auto: false }); } }, 'Use Claude') : null, keyStatus)],
      }),
      h('section', null,
        h('h3', { class: 'h' }, 'Your profile'),
        h('p', { class: 'mut hint' }, `Sent to ${sentTo()} with roles to score, with your preferences. Kept in this browser only.`),
        field('p-about', 'About you', f.about),
        h('label', { class: 'chk' }, f.scoreUnclear, ' Also score roles whose posting does not say where you can work from'),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: saveProfile }, 'Save profile'),
          openPrefs ? h('button', { class: 'lk', type: 'button', onclick: () => { dialog.close(); openPrefs({ back: { label: 'Back to AI settings', go: () => openSettings() } }); } }, 'Edit your skills, roles and location in ⚙ Preferences →') : null)),
      h('section', null,
        h('h3', { class: 'h' }, 'Before a run'),
        h('p', { class: 'mut hint' }, 'The bar shows how many roles and what it will cost, and waits for you to press Run.'),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'k-auto', checked: A.settings.autoRun === true, onchange: (e: Event & { target: HTMLInputElement }) => { saveSettings({ autoRun: e.target.checked }).catch((err) => console.warn('Saving the settings:', err)); } }),
          ` Start small runs by themselves when I open Borderless: up to ${usd(CONFIRM_USD)} and ${CONFIRM_JOBS} roles each, and never with a model whose price is not known`)),
      h('section', null,
        h('h3', { class: 'h' }, 'Spend'),
        h('p', { class: 'mut hint' }, 'Worked out from token counts the API returns, at list prices. Your AI service has the exact bill.'),
        months.length ? h('div', { class: 'spend m' }, months.map(([m, v]) => h('div', null, h('span', null, m), h('span', null, usd(v), A.lost[m] ? h('span', { class: 'mut', title: LOST_WHY }, ` + ${lostText(A.lost, m)}`) : null)))) : h('p', { class: 'mut' }, 'Nothing spent yet.')),
      h('section', null,
        h('h3', { class: 'h' }, 'What is kept'),
        h('p', { class: 'mut hint' }, 'Results are kept in this browser, so you do not pay for the same thing twice.'),
        h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: clearResults }, 'Clear AI results'),
          h('button', { class: 'lk', type: 'button', onclick: () => { dialog.close(); openData(); } }, 'Export, import or erase everything →')))));
  }

  return { dialog, open: openSettings };
}
