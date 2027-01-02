// What a first visit starts with, and whether it is offered the setup (setup.ts): needed before the setup itself is,
// which loads when it opens (#530).

import { h } from './dom.ts';
import * as store from './store.ts';
import type { Company, IsoTime } from './types.ts';

declare module './store.ts' {
  interface KvSchema {
    setup: { at: IsoTime; how?: string; steps?: string[] };
    tourSeen: IsoTime;
  }
}

/** Employers offered as examples. Never saved unless you choose them. */
export const SAMPLE_EMPLOYERS = ['gitlab', 'automattic', 'zapier'];

/**
 * The watchlist to start with when this browser has no saved one. Before #148 the samples were
 * watched for everyone and only written once something else changed, so a returning visitor
 * (one with a last visit or a finished tour) keeps them as real saves; a new one starts empty.
 */
export const startingWatch = ({ returning }: { returning: boolean }) => (returning ? [...SAMPLE_EMPLOYERS] : []);

/** Whether to offer the setup: never after it was done or skipped, or after the old tour. */
export const offerSetup = ({ setup, tourSeen, params = '', hash = '' }: { setup?: unknown; tourSeen?: unknown; params?: string; hash?: string }) => !setup && !tourSeen && !/(^|[?&])tour\b/.test(params) && hash !== '#owner';
export async function shouldOffer() {
  const [setup, tourSeen] = await Promise.all([store.get('kv', 'setup').catch(() => 'unknown'), store.get('kv', 'tourSeen').catch(() => 'unknown')]);
  return offerSetup({ setup, tourSeen, params: location.search, hash: location.hash });
}

/** Suggestions for an empty watchlist, labelled as such. */
export function suggest(C: Company[], watch: (id: string) => void) {
  const list = SAMPLE_EMPLOYERS.map((id) => C.find((c) => c.id === id)).filter((c) => c !== undefined);
  if (!list.length) return h('p', { class: 'mut note' }, 'Star a company (★ Watch) to follow it here.');
  return h('div', { class: 'mut note suggest' },
    h('span', { class: 'tag unk', title: 'Examples only: nothing is on your watchlist until you choose it' }, 'Suggestions'), ' ',
    list.map((c) => h('button', { class: 'jb', type: 'button', title: `Watch ${c.name}: adds it to your watchlist in this browser`, onclick: () => watch(c.id) }, '☆ ', c.name)),
    ' or star any company (★ Watch).');
}
