// ✦ Ask (#304): a panel beside the page that answers questions about it. It is there only when you
// have added an AI key. It looks things up with the read-only tools in copilot-tools.ts, shows
// what it looked at and what each answer cost, and links to companies and roles it really found.
// The conversation is kept in memory only and is gone when you reload.

import { h, usd, num } from './dom.ts';
import { hold } from './modes.ts';
import { createLookups, ask, readAnswer, toolsFor, CONTEXT, MAX_TURNS, TOOLS } from './copilot-tools.ts';
import { redact } from './redact.ts';
import type { AiTurn, PaidError } from './claude.ts';
import { noteAsk } from './search/metrics.ts';
import type { AnswerPart, LookupSource } from './copilot-tools.ts';
import type { Kid } from './dom.ts';

export interface CopilotContext {
  getKey(): string;
  addSpend(usd: number): unknown;
  /** The area of the app you are in. */
  area(): string;
  /** The company that is open. */
  selected(): { id: string; name: string } | null;
  openCompany(id: string): unknown;
  openPosting(id: number): unknown;
  src: LookupSource;
}
export type Copilot = ReturnType<typeof createCopilot>;
import { aiName, sentTo } from './llm/providers.ts';

const DOING: Record<string, string> = { query_companies: 'Looking through the companies…', get_company_detail: 'Reading a company’s page…', search_open_roles: 'Searching open roles…', find_roles: 'Searching by meaning…', get_user_context: 'Reading what you keep here…' };
/** Questions to start from, for the area you are in. company: the one that is open, if any. */
export function starters(area: string, company: string | null = null): string[] {
  const own = ({
    discover: ['Which fully remote companies with dated evidence are hiring the most right now?', 'Which companies accept US citizens living abroad and have support roles open?', 'Which startups here hire worldwide?'],
    watchlist: ['What changed at the companies I watch in the last 30 days?', 'Which company on my watchlist has the strongest evidence of hiring worldwide?', 'Suggest three companies like the ones I watch.'],
    opportunities: ['Which worldwide roles posted this week fit my skills?', 'Find worldwide roles one level below mine.', 'Which kinds of role have the most worldwide openings?'],
    applications: ['Which of my applications should I follow up on first?', 'What do the companies that replied to me have in common?', 'Find open roles like the ones I applied to.'],
    career: ['Which of my skills do worldwide roles ask for most?', 'Which roles match the work I have applied for so far?', 'Which companies are hiring for my skills right now?'],
    intelligence: ['Which companies opened the most roles in the last 30 days?', 'Which companies hire worldwide but have no open roles now?', 'Where is demand for my skills highest?'],
  } as Record<string, string[]>)[area] ?? [];
  return company ? [`Does ${company} really hire worldwide? What is the evidence?`, ...own.slice(0, 2)] : own;
}

/** ctx: { getKey(), addSpend(usd), area(), selected() → company or null, openCompany(id), openPosting(id), src } */
export function createCopilot(ctx: CopilotContext) {
  const dialog = h('dialog', { class: 'copilot', 'aria-label': 'Ask Borderless' });
  const log = h('div', { class: 'cp-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Answers' });
  const status = h('p', { class: 'cp-status mut', role: 'status', hidden: true });
  const chips = h('div', { class: 'cp-chips' });
  const input = h('textarea', { class: 'inp', rows: '2', maxlength: '2000', 'aria-label': 'Your question', placeholder: 'Ask about companies, roles or your own search',
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); } } });
  const go = h('button', { class: 'sg on', type: 'submit' }, 'Ask');
  const total = h('span', { class: 'mut hint' });
  let history: AiTurn[] = [], spent = 0, ctl: AbortController | null = null, lookups = createLookups(ctx.src), back: HTMLElement | null = null;

  function piece(x: AnswerPart): Kid {
    if (typeof x === 'string') return x;
    if (x.b) return h('strong', null, x.b);
    if (x.company) return h('button', { class: 'lk', type: 'button', title: 'Open this company', onclick: () => { ctx.openCompany(x.company); if (matchMedia('(max-width: 820px)').matches) dialog.close(); } }, x.name);
    return h('button', { class: 'lk', type: 'button', title: 'Read the posting', onclick: () => ctx.openPosting(Number(x.role)) }, x.name);
  }
  function drawAnswer(text: string) {
    const out: HTMLElement[] = [];
    let ul: HTMLUListElement | null = null;
    for (const b of readAnswer(text, lookups.known)) {
      if (b.kind === 'li') { if (!ul) out.push(ul = h('ul')); ul.append(h('li', null, b.parts.map(piece))); } else { ul = null; out.push(h('p', null, b.parts.map(piece))); }
    }
    return out;
  }
  const add = (cls: string, ...kids: Kid[]) => { const el = h('div', { class: `cp-m ${cls}` }, ...kids); log.append(el); el.scrollIntoView({ block: 'nearest' }); return el; };
  function drawChips() {
    const c = ctx.selected(), list = history.length || ctl ? [] : starters(ctx.area(), c?.name);
    chips.replaceChildren(...list.map((q) => h('button', { class: 'chip', type: 'button', onclick: () => send(q) }, q)));
  }
  /** A conversation is kept nowhere but here, so a reload asks first while there is one. */
  let release: (() => void) | null = null;
  function busy(on: boolean, text = '') {
    if (on || history.length) release ??= hold(); else { release?.(); release = null; }
    status.hidden = !on; status.textContent = text;
    go.textContent = on ? 'Stop' : 'Ask';
    total.textContent = spent ? `${usd(spent)} this conversation` : '';
  }
  async function send(q: string) {
    if (ctl) return;
    const question = String(q ?? '').trim(), key = ctx.getKey();
    if (!question) return;
    if (!key) { add('err', 'Your AI key was removed. Add it again in ✦ AI settings.'); return; }
    input.value = '';
    add('you', question);
    const mine = ctl = new AbortController();
    busy(true, 'Thinking…'); drawChips();
    // Started over meanwhile: what comes back belongs to the conversation that is gone, all but its cost (#358).
    const gone = () => ctl !== mine;
    let paid = 0, ai: typeof import('./claude.ts') | null = null;
    try {
      const c = ctx.selected();
      ai = await import('./claude.ts');
      const began = performance.now();
      if (mine.signal.aborted) throw new DOMException('Stopped', 'AbortError');
      const r = await ask(await ai.makeClient(key), {
        question, history, lookups, tools: toolsFor(ctx.src, TOOLS), signal: mine.signal, where: `${ctx.area()}${c ? `, with ${c.name} (company id ${c.id}) open` : ''}`,
        onStep: (s) => { paid = s.usd; if (ctl === mine) busy(true, `${s.tool ? DOING[s.tool] ?? 'Looking…' : 'Thinking…'} ${s.usd ? usd(s.usd) : ''}`); },
      });
      paid = r.usd;
      void noteAsk({ ms: performance.now() - began, ...r.tokens, usd: r.usd, tools: r.tools });
      if (gone()) return;
      history = r.history;
      add('ai', drawAnswer(r.text), h('p', { class: 'mut cp-meta' }, [`${usd(r.usd)}`, r.tools ? `${num(r.tools)} lookup${r.tools === 1 ? '' : 's'}` : 'nothing looked up', r.read.length ? `read ${r.read.map((k) => CONTEXT[k]).join(' and ')}` : null].filter(Boolean).join(' · ')));
    } catch (err) {
      paid = (err as PaidError | undefined)?.usd ?? paid;
      const why = mine.signal.aborted ? 'Stopped.' : redact(ai ? (await ai.describeError(err)).text : 'This part could not be loaded. Check your connection and try again.', [key]);
      if (!gone()) add('err', why);
    } finally {
      if (paid) ctx.addSpend(paid);
      if (!gone()) { spent += paid; ctl = null; busy(false); drawChips(); }
    }
  }
  function fresh() { ctl?.abort(); ctl = null; history = []; spent = 0; lookups = createLookups(ctx.src); log.replaceChildren(); busy(false); drawChips(); input.focus(); }

  function open() {
    if (dialog.open) return dialog.close();
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '✦ Ask Borderless'), h('span', { class: 'row' }, h('button', { class: 'jb', type: 'button', onclick: fresh }, 'Start over'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close'))),
      h('p', { class: 'mut hint cp-about' }, `${aiName()} answers with your key, from the data on this page. It can look, never change or send anything. Your question, what it looks up, and any of your own data it needs go to ${sentTo()}. An answer takes up to ${MAX_TURNS} requests, usually a few cents.`),
      log, chips, status,
      h('form', { class: 'cp-form', onsubmit: (e: SubmitEvent) => { e.preventDefault(); if (ctl) ctl.abort(); else send(input.value); } }, input, h('div', { class: 'row' }, go, total)));
    back = document.activeElement as HTMLElement | null;
    dialog.show(); // beside the page, not over it
    drawChips(); busy(!!ctl, 'Thinking…'); input.focus();
  }
  dialog.addEventListener('close', () => { back?.focus?.({ preventScroll: true }); back = null; });
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); dialog.close(); } });
  // It is beside the page, so the focus may be out there (#541). What lies over both closes first: a popup, a menu (nav.ts keeps the key), the explain mode.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog.open && !e.defaultPrevented && !document.querySelector('dialog:modal, html.helpmode')) dialog.close(); });
  return { dialog, open };
}
