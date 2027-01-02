// A popup whose code loads the first time it is opened (#279), so the first visit downloads only
// what its screen needs. `load` resolves to { dialog, open }; the dialog is then put with the
// others (mountDialog in dom.ts). A failed download says so and the next press tries again. Views are in later.ts.

import { mountDialog } from './dom.ts';
import { toast } from './toast.ts';

/** What `load` gives, beside how to open it. */
interface Popup { /** Left out by one that puts its own dialog on the page. */ dialog?: HTMLDialogElement }

const SAY = 'This part could not be loaded. Check your connection and try again.';
/** Code fetched in the middle of something that shows its own errors: what went wrong in words, not the browser's. */
export const fetched = <T>(code: Promise<T>): Promise<T> => code.catch((err) => { console.warn(err); throw new Error(SAY); });

export function onDemand<P extends Popup, A extends unknown[], R>(load: () => Promise<P & { open(...args: A): R }>) {
  let ready: ReturnType<typeof load> | null = null;
  const get = () => (ready ??= load().then((x) => { if (x.dialog) mountDialog(x.dialog); return x; }).catch((err) => { ready = null; throw err; }));
  return {
    /** The part itself, for what is more than opening it. It rejects when the download fails. */
    get,
    async open(...args: A): Promise<Awaited<R> | undefined> {
      try { return await (await get()).open(...args); } catch (err) { console.warn(err); toast(SAY, { ms: 6000 }); return undefined; }
    },
  };
}
