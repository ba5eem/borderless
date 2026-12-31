// A popup whose code loads the first time it is opened (#279), so the first visit downloads only
// what its screen needs. `load` resolves to { dialog, open }; the dialog is put in this one's
// place on the page. A failed download says so and the next press tries again.

import { h } from './dom.ts';
import { toast } from './issue.ts';

/** What `load` gives: a popup and how to open it. */
interface Popup { dialog: HTMLElement; open(...args: never[]): unknown }

export function onDemand<P extends Popup>(load: () => Promise<P>) {
  const slot = h('div', { class: 'on-demand' });
  let ready: Promise<P> | null = null;
  const get = () => (ready ??= load().then((x) => { slot.append(x.dialog); return x; }).catch((err) => { ready = null; throw err; }));
  return {
    dialog: slot,
    async open(...args: Parameters<P['open']>): Promise<Awaited<ReturnType<P['open']>> | undefined> {
      try { return await ((await get()) as unknown as { open(...a: Parameters<P['open']>): ReturnType<P['open']> }).open(...args); } catch (err) { console.warn(err); toast('This part could not be loaded. Check your connection and try again.', { ms: 6000 }); }
    },
  };
}
