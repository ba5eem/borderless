// One company's coverage, monthly activity and supporting roles (/api/companies/:id/history),
// fetched once per company and window and shared by Trends, Skills, Compare and the company
// panel. Public data only: the requests name one public company id each, the same as opening
// a company, and nothing personal goes with them.

import type { CompanyHistory } from './types.ts';

export type HistoryCache = ReturnType<typeof createHistory>;
export function createHistory({ onLoad, keptOrNot }: { onLoad?: (id: string, days: number) => void; keptOrNot?: () => RequestInit } = {}) {
  const data = new Map<string, CompanyHistory | null>();   // key -> payload, or null while loading
  const failed = new Set<string>();
  const key = (id: string, days: number) => `${id}|${days}`;

  async function load(id: string, days: number) {
    const k = key(id, days);
    if (data.has(k) || failed.has(k)) return;
    data.set(k, null);
    try {
      const r = await fetch(`/api/companies/${encodeURIComponent(id)}/history?days=${days}`, keptOrNot?.());
      if (!r.ok) throw new Error(String(r.status));
      data.set(k, await r.json());
    } catch {
      data.delete(k);
      failed.add(k);
    }
    onLoad?.(id, days);
  }

  /** The payload, or null while it loads (and starts loading it). */
  function get(id: string, days = 180): CompanyHistory | null {
    const k = key(id, days);
    if (!data.has(k) && !failed.has(k)) load(id, days);
    return data.get(k) ?? null;
  }
  /** 'ok', 'loading' or 'failed'. */
  const state = (id: string, days = 180): 'ok' | 'loading' | 'failed' => (data.get(key(id, days)) ? 'ok' : failed.has(key(id, days)) ? 'failed' : 'loading');
  /** Loads many, a few at a time, so a long watchlist does not open dozens of requests at once. */
  async function loadMany(ids: string[], days = 180, at = 4) {
    const todo = ids.filter((id) => !data.has(key(id, days)) && !failed.has(key(id, days)));
    const left = todo.values(); // one list for all of them: each takes the next
    await Promise.all(Array.from({ length: Math.min(at, todo.length) }, async () => { for (const id of left) await load(id, days); }));
  }
  function retry(id: string, days = 180) { failed.delete(key(id, days)); return load(id, days); }
  return { get, state, loadMany, retry, clear: () => { data.clear(); failed.clear(); } };
}
