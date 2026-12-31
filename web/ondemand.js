// A popup whose code loads the first time it is opened (#279), so the first visit downloads only
// what its screen needs. `load` resolves to { dialog, open }; the dialog is put in this one's
// place on the page. A failed download says so and the next press tries again.

import { h } from './dom.js';
import { toast } from './issue.js';

export function onDemand(load) {
  const slot = h('div', { class: 'on-demand' });
  let ready = null;
  const get = () => (ready ??= load().then((x) => { slot.append(x.dialog); return x; }).catch((err) => { ready = null; throw err; }));
  return {
    dialog: slot,
    async open(...args) {
      try { return await (await get()).open(...args); } catch (err) { console.warn(err); toast('This part could not be loaded. Check your connection and try again.', { ms: 6000 }); }
    },
  };
}
