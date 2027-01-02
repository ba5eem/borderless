// “Enhance with AI” on the free scanners: your own key, one request when you press the button, and nothing kept. The key is
// in the box and in memory until the page is left; it is never saved, and goes only to the service you choose. Loaded when
// the section is opened, so a scan without AI loads none of it.

import { h, usd } from './dom.ts';
import { ANTHROPIC, NO_KEY, PROVIDERS, activeConfig, activeProvider, setActive } from './llm/providers.ts';
import { adviceCost, adviseText, describeError, makeClient } from './claude.ts';
import { SONNET, priceKnown } from './llm/price.ts';
import { honest, withoutContact } from './advice.ts';
import { redact } from './redact.ts';
import type { AdviceAsk, AiClient } from './claude.ts';
import type { ProviderId } from './llm/providers.ts';
import type { Kid } from './dom.ts';

/** ask: the scan on the page when the button is pressed. more: another reading with the same key, such as a closer DISC one; drawn above the advice. */
export interface AiPanel { what: string; ask(): AdviceAsk; more?(client: AiClient, signal: AbortSignal): Promise<{ usd: number; show: Kid }>; moreCost?(): number }

/** Claude with the model you typed, where the rest of the code names its own. */
const withModel = (client: AiClient, model: string): AiClient => (!model ? client : Object.assign(Object.create(client) as AiClient, { messages: Object.assign(Object.create(client.messages) as AiClient['messages'], { create: (p: Parameters<AiClient['messages']['create']>[0], o?: Parameters<AiClient['messages']['create']>[1]) => client.messages.create({ ...p, model }, o) }) }));

export function aiPanel({ what, ask, more, moreCost }: AiPanel): HTMLElement {
  const service = h('select', { id: 'ai-service', onchange: () => { key.value = ''; model.value = ''; agree.checked = false; about(); } }, Object.values(PROVIDERS).map((p) => h('option', { value: p.id }, p.local ? `${p.name} (on your computer)` : p.name)));
  const key = h('input', { id: 'ai-key', type: 'password', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' });
  const model = h('input', { id: 'ai-model', type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', oninput: () => price() });
  const agree = h('input', { id: 'ai-ok', type: 'checkbox' }), agreed = h('span', null), keyHint = h('p', { class: 'hint' }), cost = h('p', { class: 'hint' });
  const keyRow = h('div', { class: 'sc-f' }, h('label', { for: 'ai-key' }, 'API key'), key, keyHint);
  const say = h('p', { class: 'sc-err', role: 'alert', hidden: true }), out = h('div', { class: 'ai-out', 'aria-live': 'polite' });
  let ctl: AbortController | null = null;

  const choose = () => { const provider = service.value as ProviderId; setActive({ provider, ...(provider !== ANTHROPIC && model.value.trim() ? { fast: model.value.trim(), strong: model.value.trim() } : {}) }); return activeProvider(); };
  function price() {
    const p = choose(), typed = model.value.trim(), known = p.id === ANTHROPIC ? !typed : priceKnown(SONNET);
    cost.textContent = p.local ? 'Runs on your own computer, so it costs nothing.' : `${p.company} may charge your account for this. ${known ? `About ${usd(adviceCost(ask()) + (moreCost?.() ?? 0))} at its list price.` : 'The price of this model is not known here.'}`;
  }
  function about() {
    const p = choose();
    keyRow.hidden = !!p.noKey; key.placeholder = p.keyHint ?? '';
    keyHint.textContent = p.noKey ? '' : `From ${p.keyFrom}. Used from this page only and never saved: it is gone when you close the tab.`;
    model.placeholder = p.local ? 'The model you have, such as llama3.2' : p.id === ANTHROPIC ? SONNET : activeConfig().strong || p.strong || '';
    agreed.textContent = p.local ? `Send ${what} to Ollama on this computer.` : `Send ${what} to ${p.company}. Email addresses, phone numbers and links are taken out first. It goes straight from your browser, not through Borderless.`;
    price();
  }
  const fail = (text: string, at?: HTMLElement) => { say.textContent = text; say.hidden = !text; at?.focus(); };

  async function run() {
    if (ctl) { ctl.abort(); return; }
    const p = choose(), secret = p.noKey ? NO_KEY : key.value.trim();
    if (!secret) return fail('Add your API key first.', key);
    if (p.local && !model.value.trim()) return fail('Type the name of the model you have in Ollama.', model);
    if (!agree.checked) return fail(`Tick the box to agree that the text goes to ${p.local ? 'Ollama' : p.company}.`, agree);
    fail('');
    const mine = ctl = new AbortController(), a = ask(), sent = { ...a, text: withoutContact(a.text), ...(a.posting ? { posting: withoutContact(a.posting) } : {}) };
    go.textContent = 'Stop'; out.replaceChildren(h('p', { class: 'sc-wait', role: 'status' }, `${p.name} is reading it. This can take up to a minute.`));
    for (const x of [service, key, model, agree]) x.disabled = true;
    try {
      const client = withModel(await makeClient(secret), p.id === ANTHROPIC ? model.value.trim() : '');
      const [extra, r] = await Promise.all([more?.(client, mine.signal) ?? null, adviseText(client, sent, { signal: mine.signal })]);
      const lines = honest(sent.text, r.rewrites), dropped = r.rewrites.length - lines.length;
      out.replaceChildren(h('div', { class: 'ai-r' }, h('h3', { tabindex: '-1' }, `What ${p.name} adds`), h('p', null, r.overview),
        r.steps.length ? h('ol', { class: 'at-fixes' }, r.steps.map((s) => h('li', null, h('strong', null, s.title), h('p', null, s.text)))) : null,
        lines.length ? [h('h4', null, 'Lines you could write better'), h('ul', { class: 'ai-lines' }, lines.map((l) => h('li', null, h('p', { class: 'was' }, l.before), h('p', null, h('strong', null, l.after)), h('p', { class: 'mut' }, l.why))))] : null,
        dropped ? h('p', { class: 'mut' }, `${dropped} suggested line${dropped === 1 ? ' was' : 's were'} left out: ${dropped === 1 ? 'it' : 'they'} said something your text does not.`) : null,
        extra?.show, h('p', { class: 'mut' }, `Written by ${p.name}${p.local || (p.id === ANTHROPIC ? model.value.trim() : !priceKnown(SONNET)) ? '' : ` for about ${usd(r.usd + (extra?.usd ?? 0))}`}. An AI can be wrong: use only what is true of you.`)));
      out.querySelector<HTMLElement>('h3')?.focus();
    } catch (err) {
      out.replaceChildren();
      fail(mine.signal.aborted ? 'Stopped.' : redact((await describeError(err)).text, [secret]).replace(' Check it in Settings.', ' Check it and try again.'));
      mine.abort(); // one of two requests failed: the other need not go on
    }
    ctl = null; go.textContent = label;
    for (const x of [service, key, model, agree]) x.disabled = false;
  }
  const label = 'Get AI suggestions', go = h('button', { class: 'btn', type: 'button', onclick: run }, label);
  about();
  return h('div', { class: 'ai' }, h('p', null, 'The scan above is complete without this. With your own key, an AI can add a closer look: what matters most, and better wording for your own lines.'),
    h('div', { class: 'ai-row' }, h('div', { class: 'sc-f' }, h('label', { for: 'ai-service' }, 'AI service'), service), keyRow, h('div', { class: 'sc-f' }, h('label', { for: 'ai-model' }, 'Model (optional)'), model)),
    h('label', { class: 'ai-ok', for: 'ai-ok' }, agree, agreed), cost, say, go, out);
}
