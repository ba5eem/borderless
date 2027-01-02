// Chat and ✦ Ask: what both may look up, and their buttons. Both load when they are first opened.

import { beginsInChat, createChatHost } from './chat/host.ts';
import { C, companyName, companyOf, details, keptOrNot, P } from './data.ts';
import { h } from './dom.ts';
import { mine, tracker } from './mine.ts';
import { onDemand } from './ondemand.ts';
import { ai, need, themes } from './parts.ts';
import { addSpend, claudeKey, closeness, cover, customize, docs, drafts, insightsStore, prep, search } from './popups.ts';
import { render, shell } from './shell.ts';
import { toast } from './toast.ts';
import type { LookupSource } from './copilot-tools.ts';
import type { PostingText } from './types.ts';

/** What an AI may look up when you ask it something: ✦ Ask and Chat. */
const lookupSource: LookupSource = { get asOf() { return P.asOf; }, companies: () => C, user: () => ({ profile: need('ai').profile, tracker: tracker.data, mine }),
    roles: () => (need('ai').data.open ?? []).map((r) => ({ ...r, label: need('ai').labelOf(r.id) ?? null })),
    detail: (id) => (details.get(id) ? Promise.resolve(details.get(id)) : fetch(`/api/companies/${encodeURIComponent(id)}`, keptOrNot()).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })),
  search: search.lookup,
  // For Chat only: postings are public, and the résumé never leaves this browser but to the AI you chose.
  postings: async (ids) => { const r = await fetch(`/api/postings?ids=${ids.join(',')}`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return ((await r.json()) as { postings: PostingText[] }).postings; },
  resume: async () => { await docs.load(); const use = docs.sources().use; return use.length ? { name: use.map((d) => d.name).join(', '), text: use.map((d) => d.text).join('\n\n') } : null; } };
// Questions about the page, answered from its own data (#304). The button shows only with an AI key.
export const copilot = onDemand(() => import('./copilot.ts').then((m) => m.createCopilot({
  getKey: claudeKey, addSpend, area: () => shell?.area() ?? 'discover', selected: () => companyOf(shell?.company()),
  openCompany: (id) => shell?.open(id), openPosting: (id) => need('ai').openPosting(id),
  src: lookupSource,
})));
// Chat (#418): the jobs as conversations, over the same data. Loads when it is first opened.
const loadChat = () => Promise.all([import('./chat/ui.ts'), import('./apply/store.ts'), insightsStore()]).then(([m, s, insights]) => m.createChat({
  ai: need('ai'), tracker, docs, insights, applyStore: s.applyStore(), src: lookupSource, drafts, places: (roles) => closeness.order(roles), hiddenHere: (id) => !!mine.hidden[id],
  companyName, asOf: () => P.asOf, getKey: claudeKey, addSpend, openPrefs: () => need('prefs').open(),
  openPrep: (job) => prep.open(job), openCover: (job) => cover.open(job), customize: (job) => customize.open(job), openThemes: themes ? () => need('themes').open() : null, leave: () => chat.leave(),
}));
export const chat = createChatHost({ load: loadChat, redraw: render, failed: () => toast('Chat could not be loaded. Check your connection and try again.', { ms: 6000 }) });
if (beginsInChat) { import('./chat/ui.ts').catch(() => {}); }
export const chatBtn = h('button', { class: 'sg sm chat-btn', type: 'button', title: 'The simple way: every job is a conversation. What you keep and send shows in both.', onclick: () => chat.enter() }, 'Chat');
export const askBtn = h('button', { class: 'sg sm ask-btn', type: 'button', hidden: true, title: 'Ask about companies, roles and your own search. Uses your AI key.', onclick: () => copilot.open() }, '✦ Ask');
export const showAsk = () => { askBtn.hidden = !ai?.hasKey(); };
