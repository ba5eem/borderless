// Something to read on a break (#411): the latest articles from the employers' own feeds (GET /api/news), each
// with the employer it is from and how many roles it has open. Part of Take a break (arcade.ts).

import { ext, fmtDay, h, num, safeUrl } from './dom.ts';
import type { Article, Company } from './types.ts';

export interface ArticlesContext {
  company(id: string): Pick<Company, 'id' | 'name' | 'open'> | null;
  /** Why none of its roles would be listed for you (#410), or null. */
  nothing(id: string): string | null;
  openCompany(id: string): void;
}
/** Draws into `host`. `leave` closes the break before a company opens. */
export function createArticles(host: HTMLElement, ctx: ArticlesContext, leave: () => void) {
  let list: Article[] | null = null, asking = false;
  async function show() {
    if (asking) return;
    if (!list) {
      asking = true;
      host.replaceChildren(h('p', { class: 'mut', role: 'status' }, 'Loading…'));
      try {
        const r = await fetch('/api/news');
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        list = ((await r.json()) as { articles: Article[] }).articles;
      } catch {
        host.replaceChildren(h('p', { role: 'alert' }, 'The articles could not be loaded. '), h('button', { class: 'sg', type: 'button', onclick: show }, 'Try again'));
        return;
      } finally { asking = false; }
    }
    const rows = list.flatMap((a) => { const c = ctx.company(a.company); return c && safeUrl(a.url) ? [{ a, c }] : []; });
    host.replaceChildren(h('p', { class: 'mut' }, 'The newest posts from the employers’ own blogs and news pages. An article opens on the employer’s site, in a new tab.'),
      rows.length ? h('ul', { class: 'art-list' }, rows.map(({ a, c }) => {
        const none = ctx.nothing(c.id);
        return h('li', null, h('div', null, ext(a.url, a.title), ' ', h('span', { class: 'm mut', title: a.approx ? 'Date first seen; the feed gives none' : 'Date published' }, fmtDay(a.day))),
          h('button', { class: 'lk', type: 'button', title: none ?? `Open ${c.name}`, onclick: () => { leave(); ctx.openCompany(c.id); } },
            `${c.name} · ${c.open === null ? 'open roles not known' : `${num(c.open)} open role${c.open === 1 ? '' : 's'}`}`), none ? h('span', { class: 'mut' }, ' · none to list for you') : null);
      })) : h('p', null, 'No articles yet.'));
  }
  return { show };
}
