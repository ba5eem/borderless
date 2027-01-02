// "✦ Summary" on a company's news article (#206): shown only when you have saved a Claude key.
// Claude reads the article with Anthropic's web fetch tool and your key; nothing goes through
// Borderless. Summaries are kept for this visit, so opening the company again costs nothing.

import { h } from './dom.ts';
import { fetched } from './ondemand.ts';
import { redact } from './redact.ts';
import { sure } from './sure.ts';

/** What Claude says about an article. */
export interface ArticleSummary { summary: string; points?: string[]; fetched?: boolean; usd: number }
export interface SummaryOptions { getKey?: () => string | null | undefined; addSpend?: (usd: number) => unknown }

const cache = new Map<string, ArticleSummary | Promise<ArticleSummary>>(); // url → { summary, points, fetched, usd } or a pending Promise

/**
 * A button and the place its summary appears. `getKey()` returns the Claude key or ''; `addSpend(usd)`
 * counts what the summary cost, once, also when no usable answer came back.
 * Returns null without a key, so no button shows.
 */
export function summaryControl({ url, title, company }: { url: string | null | undefined; title: string; company: string }, { getKey, addSpend = () => {} }: SummaryOptions) {
  if (!getKey?.() || !url) return null;
  const out = h('span', { class: 'asum', hidden: true, 'aria-live': 'polite' });
  const btn = h('button', { class: 'lk sm asum-btn', type: 'button', 'aria-expanded': 'false', title: 'Claude reads the article and sums it up, with your own key (about $0.002)' }, '✦ Summary');
  const show = (r: ArticleSummary) => {
    out.replaceChildren(...[
      h('span', { class: 'asum-p' }, r.summary),
      r.points?.length ? h('ul', null, r.points.map((p) => h('li', null, p))) : null,
      h('span', { class: 'asum-p mut m' }, r.fetched === false ? 'Claude could not read the article.' : `Summary by Claude · $${r.usd.toFixed(4)}`)].filter(Boolean) as HTMLElement[]); // replaceChildren writes a null as the word (#316)
  };
  btn.onclick = async (e) => {
    e.preventDefault(); e.stopPropagation();
    const open = out.hidden;
    out.hidden = !open; btn.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const have = cache.get(url);
    if (have && !(have instanceof Promise)) return show(have);
    // Read once: the key can go while Claude is reading, and the one that was sent is the one to hide (#315).
    const key = getKey();
    if (!key && !have) { out.replaceChildren(h('span', { class: 'asum-p mut' }, 'Add your Claude key first: ☰ More → ✦ AI.')); return; }
    out.replaceChildren(h('span', { class: 'asum-p mut' }, 'Reading the article…'));
    btn.disabled = true;
    let ai: typeof import('./claude.ts') | null = null;
    try {
      const { makeClient, summarizeArticle } = ai = await fetched(import('./claude.ts'));
      const p = have ?? summarizeArticle(await makeClient(sure(key, 'your Claude key'), 'anthropic'), { url, title, company })
        .then((r) => { addSpend(r.usd); return r; }, (err: { usd?: number } | undefined) => { if (err?.usd) addSpend(err.usd); throw err; });
      cache.set(url, p);
      const r = await p;
      cache.set(url, r);
      show(r);
    } catch (err) {
      cache.delete(url);
      // The key never appears in what is shown.
      out.replaceChildren(h('span', { class: 'asum-p mut' }, redact(ai ? (await ai.describeError(err)).text : (err as Error).message, [key])));
    } finally { btn.disabled = false; }
  };
  return h('span', { class: 'asum-wrap' }, btn, out);
}
