// The "Which AI" part of the AI settings (#303): pick a service, give its key, pick its models.
import { h } from '../dom.ts';
import type { Kid } from '../dom.ts';
import { PROVIDERS, ANTHROPIC, NO_KEY } from './providers.ts';
import { makeClient, testKey, describeError } from '../claude.ts';
import { canSeal } from '../browser-safe.ts';
import { NO_HTTPS } from '../vault.ts';
import type { ModelSize, Price, Provider, ProviderConfig, ProviderId } from './providers.ts';
import type { Profile, Sealed } from '../types.ts';

/** The AI service chosen in Settings, and what was typed for each (ai-ui.ts). */
export interface LlmChoice { provider: ProviderId; services: Partial<Record<ProviderId, LlmService>> }
export interface LlmService { sealed?: Sealed; fast?: string; strong?: string; prices?: ProviderConfig['prices'] }
declare module '../store.ts' {
  interface KvSchema { llm: LlmChoice; }
}

/** What saveService changes: the service, and for one other than Claude its key, models and prices. */
export interface ServicePatch { provider: ProviderId; key?: string; session?: boolean; fast?: string; strong?: string; prices?: ProviderConfig['prices'] }
/** What was typed elsewhere in the settings and is not saved yet. */
export type SettingsDraft = Partial<Profile>;
export interface PickerContext {
  A: { llm: LlmChoice; keys: Partial<Record<string, string>>; apiKey: string };
  /** The service shown. */
  saved: ProviderId;
  pick(id: ProviderId): unknown;
  claude(): Kid;
  renderSettings(note: string, draft: SettingsDraft): unknown;
  readDraft(): SettingsDraft;
  /** → why the key is kept for less than asked, or ''. */
  saveService(patch: ServicePatch): Promise<string>;
  refresh(o: { auto: boolean }): unknown;
}

const WHAT = { fast: 'Fast model: checks where roles can be done from', strong: 'Strong model: scores, writes and answers' };
const priceText = (p: Price) => `$${p.in} in, $${p.out} out per million tokens`;

/** ctx: { A, saved (service shown), pick(id), claude() → nodes, renderSettings(note, draft), readDraft(), saveService(patch), refresh(o) } */
export function providerPicker({ A, saved: shown, pick, claude, renderSettings, readDraft, saveService, refresh }: PickerContext) {
  const inUse = A.llm.provider, pr = PROVIDERS[shown];
  const nameOf = (x: Provider) => x.name + (x.id === ANTHROPIC ? ' (recommended)' : x.local ? ' (on your computer)' : '') + (x.id === inUse && A.apiKey ? ' · in use' : '');
  const choose = h('select', { class: 'se', id: 'k-provider', onchange: (e: Event & { target: HTMLSelectElement }) => pick(e.target.value as ProviderId) },
    Object.values(PROVIDERS).map((x) => h('option', { value: x.id, selected: x.id === shown }, nameOf(x))));
  const head = [h('h3', { class: 'h' }, 'Which AI'), h('label', { class: 'fld', for: 'k-provider' }, h('span', { class: 'lbl' }, 'Service'), choose)];
  if (shown === ANTHROPIC) return h('section', null, head, claude());

  const cur = A.llm.services[shown] ?? {}, have = pr.noKey ? '' : A.keys[shown] ?? '';
  const key = h('input', { id: 'k-other', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: pr.keyHint ?? '', class: 'inp', 'aria-label': `${pr.name} API key` });
  const mode = h('select', { class: 'se', id: 'k-other-mode', 'aria-label': 'Where the key is kept' },
    h('option', { value: 'device', disabled: !canSeal() }, 'Remember on this device'), h('option', { value: 'session', selected: !canSeal() || !!have && !cur.sealed }, 'This tab only'));

  function field(size: ModelSize) {
    const id = `k-${size}`, price = h('span', { class: 'mut hint' });
    const input = h('input', { id, class: 'inp', list: `${id}-list`, autocomplete: 'off', spellcheck: 'false', value: cur[size] || pr[size], placeholder: pr.local ? 'a model from “ollama list”' : '' });
    const num = (dir: 'in' | 'out', label: string) => h('input', { class: 'inp k-price', type: 'number', min: '0', step: 'any', 'aria-label': `${label} price for the ${size} model`, value: cur.prices?.[size]?.[dir] ?? '' });
    const inP = num('in', 'Input'), outP = num('out', 'Output');
    const other = h('span', { class: 'row' }, 'Its price per million tokens: in $', inP, ' out $', outP);
    const show = () => {
      const m = input.value.trim(), p = pr.prices?.[m];
      price.textContent = pr.local ? 'Runs on your computer, so it costs nothing here.' : p ? priceText(p) : m ? 'Not one Borderless knows, so give its price for the spend counter.' : '';
      other.hidden = !!(pr.local || p || !m);
    };
    input.addEventListener('input', show);
    show();
    const typed = () => (other.hidden ? undefined : { in: Number(inP.value || NaN), out: Number(outP.value || NaN) });
    const el = h('div', { class: 'fld' }, h('label', { class: 'lbl', for: id }, WHAT[size]), input, h('datalist', { id: `${id}-list` }, Object.keys(pr.prices ?? {}).map((m) => h('option', { value: m }))), price, other);
    return { size, input, typed, el };
  }
  const models = [field('fast'), field('strong')];

  async function save() {
    const draft = readDraft(), k = key.value.trim() || have, prices: NonNullable<ServicePatch['prices']> = {};
    const say = (note: string) => { renderSettings(note, draft); };
    if (!pr.noKey && !k) return say('Paste a key first.');
    const patch: ServicePatch = { provider: shown, session: mode.value === 'session', prices };
    if (!pr.noKey) patch.key = k;
    for (const m of models) {
      patch[m.size] = m.input.value.trim();
      if (!patch[m.size]) return say(`Name a ${m.size} model first.`);
      const t = m.typed();
      if (t && !(t.in >= 0 && t.out >= 0)) return say(`Give the price of ${patch[m.size]}, or choose a listed model.`);
      if (t) prices[m.size] = t;
    }
    const why = await saveService(patch);
    renderSettings(`Saved. ${why} Checking it…`, draft);
    try {
      const note = await testKey(await makeClient(pr.noKey ? NO_KEY : k));
      renderSettings(`${note || `${pr.name} answers. It is used from now on.`} ${why}`, draft);
    } catch (err) { renderSettings((await describeError(err)).text, draft); }
    refresh({ auto: false });
  }
  async function forgetKey() {
    const draft = readDraft();
    await saveService({ provider: shown, key: '' });
    await saveService({ provider: ANTHROPIC });
    pick(ANTHROPIC);
    renderSettings(`${pr.name} key removed from this browser.`, draft);
    refresh({ auto: false });
  }

  return h('section', null, head,
    h('p', { class: 'mut hint' }, pr.local
      ? 'Nothing leaves your computer. Ollama must be running and must let this site in: start it with OLLAMA_ORIGINS set to this site’s address. Give the model a context of 32,000 tokens or more (OLLAMA_CONTEXT_LENGTH), or it silently forgets the start of a posting.'
      : `Your own key from ${pr.keyFrom}. It stays in this browser and is sent only to ${pr.host}, never to Borderless. Your profile, and your résumés when you ask for help with one, go to ${pr.company} under its terms.`),
    h('p', { class: 'mut hint' }, 'The prompts were written for Claude; other models may judge differently. Searching other job boards, article summaries and reading scanned PDFs work only with a Claude key.'),
    pr.noKey || canSeal() ? null : h('p', { class: 'mut hint' }, NO_HTTPS),
    pr.noKey ? null : h('div', { class: 'row' }, key, mode),
    models.map((m) => m.el),
    h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: save }, 'Save and test'),
      have ? h('button', { class: 'sg', type: 'button', onclick: forgetKey }, 'Remove') : null,
      h('span', { class: 'mut' }, pr.noKey ? '' : have ? `Saved ${cur.sealed ? 'on this device, encrypted' : 'for this tab'}: …${have.slice(-4)}` : 'No key saved.')));
}
