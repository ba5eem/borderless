// Opens Research (research/research.ts), which loads the first time it is wanted.

import { reloadPulse } from './data.ts';
import { h, mountDialog } from './dom.ts';
import { ai, need, newJobs, owner } from './parts.ts';
import { render, shell } from './shell.ts';
import * as store from './store.ts';
import { toast } from './toast.ts';
import type { createResearch } from './research/research.ts';

// Research (#95): job boards searched through their MCP servers with your own Claude key. Open to
// everyone (#282). The signed-in owner's runs go through the server, with every provider; a
// visitor's stay in their browser, with the providers whose terms allow it (research/local.ts).
export const ownerSlot = h('span', { class: 'owner-slot' });
let research: ReturnType<typeof createResearch> | null = null;
let researchLoading: Promise<void> | null = null, researchError = '';
/** Opens Research, loading it first if it is not there yet (#254). */
export async function openResearch() {
  await loadResearch();
  if (research) research.open();
  else toast(`The job board search could not load: ${researchError || 'try again'}`, { ms: 6000 });
}
export const researchBtn = h('button', { class: 'sg sm research-open', type: 'button', title: 'Claude searches other job boards, like Himalayas and Jobicy, with your own Claude key. What it finds is listed here in Opportunities. Look around without a key.', onclick: () => openResearch() }, '🔎 More job boards');
function dropResearch() { if (research) { research.stop(); research.dialog.remove(); research = null; ownerSlot.replaceChildren(); } }
async function loadResearch() {
  if (!newJobs) return;
  if (researchLoading) await researchLoading;
  const visitor = !owner?.signedIn;
  if (research && research.visitor !== visitor) dropResearch(); // signed in or out since
  if (research) return;
  researchLoading = import('./research/research.ts').then(({ createResearch }) => {
    researchError = '';
    research = createResearch({ visitor, getKey: () => need('ai').claudeKey, profile: () => need('ai').profile, newJobs, onSpend: (usd: number) => ai?.addSpend(usd), onFound: render, showFound: () => shell?.show('opportunities'), openKey: () => need('ai').openSettings('claude'), onCompanies: () => setTimeout(() => reloadPulse().catch(() => {}), 1500) } as Parameters<typeof createResearch>[0]); // newJobs is there: checked above
    if (!visitor) ownerSlot.replaceChildren(research.button);
    mountDialog(research.dialog);
    return research.init();
  }).catch((err) => {
    // Said out loud (#254): a tool that quietly fails to load looks as if it had been removed.
    if (research) { console.error('Research:', err); return; }
    researchError = err?.message || String(err);
    if (!visitor) ownerSlot.replaceChildren(h('button', { class: 'sg sm', type: 'button', title: researchError, onclick: () => openResearch() }, '🔎 More job boards did not load · Retry'));
  }).finally(() => { researchLoading = null; });
  return researchLoading;
}
/** At start and when you sign in or out: loads Research for the owner, or for a visitor who set it to run by itself. */
export async function ownerTools(): Promise<void> {
  if (owner?.signedIn) return loadResearch();
  if (research && !research.visitor) dropResearch();
  if ((await store.get('kv', 'research').catch(() => null))?.on) return loadResearch();
}
