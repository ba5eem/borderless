#!/usr/bin/env node
// Counts this repository's GitHub issues again for the /quality page: writes web/data/quality.json
// (the timeline), the numbers and the table in web/quality.html, and the numbers in web/security.html.
//
//   node scripts/quality.ts                 reads the public GitHub API (GITHUB_TOKEN if set)
//   node scripts/quality.ts issues.json     reads a saved list of issues instead
//
// Issues filed after the last wave go into it. Start a new wave below when a new kind of review begins.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = 'ba5eem/borderless';
const DATA = new URL('../web/data/quality.json', import.meta.url), PAGES = ['quality', 'security'].map((p) => new URL(`../web/${p}.html`, import.meta.url));
const NOT_ISSUES = [270]; // the off switch of the job board loop, open on purpose

// Issues up to #229 keep the wave they were given when the page was made. After that, by number.
export const WAVES: { name: string; by: string; from?: number; to?: number }[] = [
  { name: 'Code audit, milestones 1 to 6', by: 'Review agent, Dec 15: scanner, database, deploy scripts, API, Claude layer, sign-in' },
  { name: 'ATS scanner audit', by: 'Review agent, Dec 16: parsers, redaction, eligibility rules' },
  { name: 'First requests from using it', by: 'The developer, Dec 16: layout, role types, themes, stats' },
  { name: 'Desktop and MCP audit', by: 'Review agent, Dec 16 to 17: web app, SSRF, migrations, research connectors' },
  { name: 'Product review and roadmap', by: 'Review agent, Dec 17: every area checked in a browser against one commit' },
  { name: 'Using it every day', by: 'Dec 17 to 18: 14 filed from inside the app, the rest by the developer' },
  { name: 'The iPhone app, in the hand', by: 'Dec 18 to 19: slow screens and a stray shape over the tab bar', from: 233 },
  { name: 'Live data audit', by: 'Dec 22: the live site’s numbers, discovery, caching, accessibility', from: 237 },
  { name: 'Using it, round two', by: 'Dec 30 to 31, mostly filed from inside the app: résumés, applications, search, picking on the page', from: 254 },
  { name: 'Check of version 1.2', by: 'Dec 31: country names, two open tabs, sign-in', from: 271, to: 275 },
  { name: 'AI features', by: 'Dec 31: MCP server, other AI services, interview prep, evals, Ask', from: 298, to: 304 },
  { name: 'Full code audit', by: 'Dec 31: sign-in, server, deploy scripts, web, iOS, data scripts', from: 308 },
  // What fits no later wave is from using it: the audits below were filed in one go, between these.
  { name: 'Using it, round three', by: 'Dec 31 to Jan 2, mostly filed from inside the app: cover letters, career profile, Quick apply, breaks, Baby mode', from: 325 },
  { name: 'Load, security and data audit', by: 'Jan 1: rate limits, time limits, deploys, filters, AI costs, the iPhone app', from: 340, to: 395 },
  { name: 'Full audit of version 1.18', by: 'Jan 1: each defect shown to happen before it was filed', from: 449, to: 498 },
  { name: 'Structure and performance audit', by: 'Jan 2: layout shifts, two open tabs, the phone layout, stricter types', from: 522, to: 563 },
  { name: 'Security and privacy audit', by: 'Jan 2: links, pictures for issues, cover letters, the extension, MCP, limits', from: 577, to: 582 },
];

/** One of GitHub's issues, as far as it is read here. */
export interface GitHubIssue { number: number; title: string; created_at: string; closed_at: string | null; labels: { name: string }[]; pull_request?: unknown }
/** Number, opened, closed, wave, title. */
export type IssueRow = [number, string, string | null, number, string];
export interface Quality {
  asOf: string; total: number; open: number; medianHours: number | null; fromApp: number;
  /** The issues labelled security. */
  security: { total: number; open: number; medianHours: number | null };
  waves: { name: string; by: string; count: number; open: number; bugs: number; security: number; medianHours: number | null; first: string }[];
  issues: IssueRow[];
}

const waveOf = (n: number) => {
  const fits = WAVES.map((w, i) => [w, i] as const).filter(([w]) => w.from !== undefined && n >= w.from && (w.to === undefined || n <= w.to));
  return fits.at(-1)?.[1] ?? null;
};

const median = (list: number[]) => { const s = [...list].sort((a, b) => a - b), high = s[s.length >> 1], low = s[(s.length - 1) >> 1]; return high === undefined || low === undefined ? null : (low + high) / 2; };
const took = (list: IssueRow[]) => { const m = median(list.flatMap(([, opened, closed]) => (closed ? [(Date.parse(closed) - Date.parse(opened)) / 36e5] : []))); return m === null ? null : Math.round(m * 10) / 10; };

/** The page's data from GitHub's list of issues. `old` keeps the waves already given. */
export function count(list: GitHubIssue[], old: Pick<Quality, 'issues'>, asOf: string): Quality {
  const before = new Map(old.issues.map((i) => [i[0], i[3]]));
  const real = list.filter((i) => !i.pull_request && !NOT_ISSUES.includes(i.number)).sort((a, b) => a.number - b.number);
  const issues = real.map((i): IssueRow => {
    const wave = i.number < 233 ? before.get(i.number) : waveOf(i.number);
    if (wave === undefined || wave === null) throw new Error(`#${i.number} is in no wave`);
    return [i.number, i.created_at, i.closed_at, wave, i.title];
  });
  const has = (label: string) => new Set(real.filter((i) => i.labels.some((l) => l.name === label)).map((i) => i.number));
  const bug = has('bug'), security = has('security'), app = has('from-app'), guarded = issues.filter((i) => security.has(i[0]));
  return {
    asOf, total: issues.length, open: issues.filter((i) => !i[2]).length, medianHours: took(issues), fromApp: app.size,
    security: { total: security.size, open: guarded.filter((i) => !i[2]).length, medianHours: took(guarded) },
    waves: WAVES.map(({ name, by }, w) => {
      // A wave just added may have no issues yet: it starts on the day of the count.
      const mine = issues.filter((i) => i[3] === w), n = (set: Set<number>) => mine.filter((i) => set.has(i[0])).length;
      return { name, by, count: mine.length, open: mine.filter((i) => !i[2]).length, bugs: n(bug), security: n(security), medianHours: took(mine), first: mine[0]?.[1] ?? asOf };
    }),
    issues,
  };
}

/** A time to close, or a dash while nothing is closed. */
const hours = (h: number | null) => (h === null ? '–' : `${h} h`);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
/** The page with its numbers (data-q) and its table taken from the data. */
export function fill(html: string, q: Quality) {
  const day = new Date(q.asOf).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const num = (v: string | number) => `<td class="num">${v}</td>`;
  const values: Record<string, string | number> = {
    total: q.total, closed: q.total - q.open, open: q.open, median: hours(q.medianHours), day, app: q.fromApp, waves: WORDS[q.waves.length] ?? q.waves.length,
    sec: q.security.total, secOpen: q.security.open, secMedian: hours(q.security.medianHours),
    rows: `\n${q.waves.map((w, i) => `          <tr class="w${i}"><td><span class="wv"><i></i>${esc(w.name)}</span><span class="by">${esc(w.by)}</span></td>${num(w.count)}${num(w.bugs)}${num(w.security)}${num(w.open)}${num(hours(w.medianHours))}</tr>`).join('\n')}\n        `,
  };
  return html.replace(/(<(\w+)[^>]* data-q="(\w+)"[^>]*>)([\s\S]*?)(<\/\2>)/g, (_, open: string, tag: string, k: string, inner: string, close: string) => {
    // The first closing tag would be the inner one's, and the rest of the old text would stay.
    if (new RegExp(`<${tag}[\\s>]`, 'i').test(inner)) throw new Error(`data-q="${k}" holds another <${tag}>`);
    if (!(k in values)) throw new Error(`data-q="${k}"`);
    return open + values[k] + close;
  });
}

/** Far more than there are. A list that never ends is an error, not a short count. */
const MAX_PAGES = 100;
export async function fromGitHub() {
  const out: GitHubIssue[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await fetch(`https://api.github.com/repos/${REPO}/issues?state=all&per_page=100&page=${page}`, { headers: { accept: 'application/vnd.github+json', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) } });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const list = await r.json() as GitHubIssue[];
    out.push(...list);
    if (list.length < 100) return out;
  }
  throw new Error(`GitHub still had more issues after ${MAX_PAGES} pages`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : await fromGitHub();
  const q = count(list, JSON.parse(fs.readFileSync(DATA, 'utf8')), new Date().toISOString());
  fs.writeFileSync(DATA, JSON.stringify(q) + '\n');
  for (const page of PAGES) fs.writeFileSync(page, fill(fs.readFileSync(page, 'utf8'), q));
  console.log(`${q.total} issues, ${q.total - q.open} closed, ${q.open} open, median ${hours(q.medianHours)}`);
}
