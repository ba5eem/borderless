// Telling one opening from another across boards and providers (issue #166). Runs in the
// browser only: research results never go to the server to be compared.
//
// Two results are the same opening when they share an authoritative key:
//   - the requisition ID an applicant tracking system puts in its link (Greenhouse, Lever,
//     Ashby, Workable, SmartRecruiters, Workday, ...), or one the employer states;
//   - the application link itself, without tracking parameters.
// The same title at the same employer is only a hint for review: two openings with different
// requisition IDs or links (another team, another country) stay apart.

const TRACKING = /^(utm_.*|ref|refs?rc|referr?er|source|src|gh_src|lever-(source|origin|via)|fbclid|gclid|dclid|msclkid|mc_[ce]id|_hs(enc|mi)|hsa_.*|igshid|trk|trkinfo|trackingid|tracking_id|campaign|cmp|share|si|feature|li_fat_id|via|from|origin|channel|medium|_ga|_gl)$/i;
// Hosts that list other employers' jobs: their link is a copy, not the employer's own posting.
const BOARD = /(^|\.)(himalayas\.app|jobicy\.com|hiringcafe\.com|jobradar\.ai|jobs\.workable\.com|devglobaljobs\.com|linkedin\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|remoteok\.com|weworkremotely\.com|remotive\.com|wellfound\.com|otta\.com|welcometothejungle\.com|builtin\.com|dice\.com)$/i;

const squash = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');

/** The application link without tracking parameters, fragment, "www." or a trailing /apply. */
export function canonicalLink(u) {
  try {
    const x = new URL(String(u).trim());
    if (!/^https?:$/.test(x.protocol)) return null;
    x.hash = '';
    x.protocol = 'https:';
    x.hostname = x.hostname.toLowerCase().replace(/^www\./, '');
    for (const k of [...x.searchParams.keys()]) if (TRACKING.test(k)) x.searchParams.delete(k);
    x.searchParams.sort();
    x.pathname = x.pathname.replace(/\/+$/, '').replace(/\/apply$/i, '') || '/';
    return x.href.replace(/\/(\?|$)/, '$1');
  } catch { return null; }
}

/** The requisition an ATS link points at, as "ats:id", or null. */
export function requisitionKey(u) {
  let x;
  try { x = new URL(String(u).trim()); } catch { return null; }
  const host = x.hostname.toLowerCase().replace(/^www\./, '');
  const path = x.pathname;
  const q = (k) => x.searchParams.get(k);
  let m;
  if (q('gh_jid') && /^\d+$/.test(q('gh_jid'))) return `greenhouse:${q('gh_jid')}`;
  if (/(^|\.)greenhouse\.io$/.test(host) && (m = /\/jobs\/(\d+)/.exec(path))) return `greenhouse:${m[1]}`;
  if (host === 'jobs.lever.co' && (m = /^\/[^/]+\/([0-9a-f-]{36})/i.exec(path))) return `lever:${m[1].toLowerCase()}`;
  if (host === 'jobs.ashbyhq.com' && (m = /^\/[^/]+\/([0-9a-f-]{36})/i.exec(path))) return `ashby:${m[1].toLowerCase()}`;
  if (host === 'apply.workable.com' && (m = /^\/([^/]+)\/j\/([0-9A-Z]{6,12})/i.exec(path))) return `workable:${m[1].toLowerCase()}:${m[2].toUpperCase()}`;
  if (host === 'jobs.smartrecruiters.com' && (m = /^\/([^/]+)\/(\d{6,})/.exec(path))) return `smartrecruiters:${m[1].toLowerCase()}:${m[2]}`;
  if (/\.myworkdayjobs\.com$/.test(host) && (m = /_((?:JR|R|REQ)?-?\d{3,}(?:-\d+)?)(?:-\d+)?$/i.exec(path.replace(/\/+$/, '')))) return `workday:${host.split('.')[0]}:${m[1].toUpperCase()}`;
  if (/\.bamboohr\.com$/.test(host) && (m = /\/(?:careers|jobs)\/(?:view\.php)?(\d+)?/.exec(path)) && (m[1] || q('id'))) return `bamboohr:${host.split('.')[0]}:${m[1] ?? q('id')}`;
  if (/\.recruitee\.com$/.test(host) && (m = /^\/o\/([^/]+)/.exec(path))) return `recruitee:${host.split('.')[0]}:${m[1].toLowerCase()}`;
  if (/\.teamtailor\.com$/.test(host) && (m = /\/jobs\/(\d+)/.exec(path))) return `teamtailor:${host.split('.')[0]}:${m[1]}`;
  if (/\.breezy\.hr$/.test(host) && (m = /^\/p\/([0-9a-f]{8,})/i.exec(path))) return `breezy:${m[1].toLowerCase()}`;
  return null;
}

/**
 * Every key that identifies an opening: { url, companyName | company, requisitionId }.
 * A stated requisition ID counts only together with the employer.
 */
export function dedupeKeys(p) {
  const keys = [];
  const req = requisitionKey(p?.url);
  if (req) keys.push(`req:${req}`);
  const rid = squash(p?.requisitionId);
  const co = squash(p?.companyName ?? p?.company);
  if (rid && co && rid.length >= 3) keys.push(`rid:${co}:${rid}`);
  const link = canonicalLink(p?.url);
  if (link) keys.push(`link:${link}`);
  return keys;
}

/** Same employer and title: a hint that two openings may be one, never proof. */
export const similarKey = (company, title) => `${squash(company)}|${squash(title)}`;

/** 2 for the employer's own posting (its site or its ATS), 1 for a job board's copy. */
export function linkRank(u) {
  try { return BOARD.test(new URL(u).hostname.toLowerCase()) ? 1 : 2; } catch { return 0; }
}

/**
 * Splits rows into groups of the same opening: rows sharing any key are one group. The result
 * does not depend on the order rows arrive in (groups are sorted by their smallest key).
 * keysOf(row) → string[].
 */
export function groupRows(rows, keysOf) {
  const parent = rows.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const owner = new Map();
  rows.forEach((r, i) => {
    for (const k of keysOf(r)) {
      if (!owner.has(k)) owner.set(k, i);
      else { const a = find(i), b = find(owner.get(k)); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); }
    }
  });
  const by = new Map();
  rows.forEach((r, i) => { const g = find(i); if (!by.has(g)) by.set(g, []); by.get(g).push(r); });
  const min = (g) => g.flatMap(keysOf).sort()[0] ?? '';
  return [...by.values()].sort((a, b) => (min(a) < min(b) ? -1 : min(a) > min(b) ? 1 : 0));
}

/**
 * The source an item shows first: the employer's own posting over a board's copy, then the
 * longest-kept, then by name, so the choice does not depend on which provider answered first.
 */
const endOf = (s) => (s.expiresAt ? Date.parse(s.expiresAt) || Infinity : Infinity);
export function primarySource(sources) {
  return [...sources].sort((a, b) => (linkRank(b.url) - linkRank(a.url))
    || (endOf(b) === endOf(a) ? 0 : endOf(b) > endOf(a) ? 1 : -1)
    || String(a.source).localeCompare(String(b.source)))[0];
}

/** An item shown as its primary source, with every source's credit, link, rule and expiry kept. */
export function withSources(item, sources) {
  const p = primarySource(sources);
  const ends = sources.map((s) => Date.parse(s.expiresAt ?? '')).filter(Number.isFinite);
  return {
    ...item, sources,
    url: p.url, source: p.source, sourceName: p.sourceName, sourceLabel: p.sourceLabel, platform: p.platform ?? item.platform,
    // The item lasts as long as its longest-kept source; each source goes on its own date.
    expiresAt: ends.length === sources.length ? new Date(Math.max(...ends)).toISOString() : null,
  };
}

/** Drops the sources whose retention ran out; null when none is left. Items without sources pass. */
export function pruneSources(item, now = Date.now()) {
  if (!Array.isArray(item?.sources) || !item.sources.length) return item;
  const live = item.sources.filter((s) => !s.expiresAt || Date.parse(s.expiresAt) > now);
  if (!live.length) return null;
  return live.length === item.sources.length ? item : withSources(item, live);
}
