// The ATS scanner's worker, for whoever scans: Customize résumé, Quick apply, the full report (ats-view.ts) and the free
// scanner (/ats-scanner). What is scanned goes to the worker and nowhere else.

import type { AtsAnswer, AtsAsk, AtsDigest } from './ats-worker.ts';

const SCAN_MS = 60_000, IDLE_MS = 120_000;
/**
 * The scanner, in a worker started when first needed and stopped when nothing was scanned for two minutes: its
 * word lists are large (#555). One scan at a time, so one that takes too long is the only one that fails.
 */
export function scanner() {
  interface Scan { msg: Omit<AtsAsk, 'id'>; ok(x: AtsDigest): void; bad(e: Error): void }
  let worker: Worker | null = null, id = 0, now: Scan | null = null, timer: ReturnType<typeof setTimeout> | undefined;
  const queue: Scan[] = [];
  const stop = () => { worker?.terminate(); worker = null; };
  const end = (settle: (s: Scan) => void) => { const s = now; now = null; clearTimeout(timer); if (s) settle(s); next(); };
  function next() {
    if (now) return;
    clearTimeout(timer);
    now = queue.shift() ?? null;
    if (!now) { timer = setTimeout(stop, IDLE_MS); return; }
    timer = setTimeout(() => { stop(); end((s) => s.bad(new Error('The scan took too long.'))); }, SCAN_MS);
    if (!worker) {
      worker = new Worker(new URL('./ats-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<AtsAnswer>) => { if (data.id === id) end((s) => { if (data.out && !data.error) s.ok(data.out); else s.bad(new Error(data.error || 'The scan gave no answer.')); }); };
      worker.onerror = () => { stop(); for (const s of queue.splice(0)) s.bad(new Error('The scanner could not start.')); end((s) => s.bad(new Error('The scanner could not start.'))); };
    }
    worker.postMessage({ id: ++id, ...now.msg });
  }
  return (msg: Omit<AtsAsk, 'id'>) => new Promise<AtsDigest>((ok, bad) => { queue.push({ msg, ok, bad }); try { next(); } catch (err) { end((s) => s.bad(err as Error)); } });
}
