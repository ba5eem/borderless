// Reads the open roles listed on a careers page, without AI. Companies with no readable job
// board only have a careers page; before this, their roles were only known if a visitor ran
// Claude on the page. Four plain readings, in order of trust:
//
//   zoho         the list Zoho Recruit puts in its pages, which says which roles are remote (#503)
//   jsonld       schema.org JobPosting data in the page (what Google Jobs reads)
//   apply-links  "Apply" buttons, each named by the nearest heading above it
//   job-links    links to job detail pages (/jobs/<slug>, /careers/<slug>, /positions/…)
//
// and one negative reading: the page says it has no openings ("none-phrase").
// When none of them applies the result is { roles: null }: unknown, not zero.

import { htmlToText, decodeEntities, elements, stripTags } from './text.ts';
import { itemAt } from './sure.ts';
import type { Day } from '../../web/types.ts';

/** A role read off a careers page. */
export interface ReadRole { title: string; url: string | null; posted?: Day | null }
export type RoleMethod = 'zoho' | 'jsonld' | 'apply-links' | 'job-links' | 'none-phrase';
/** roles null: nothing could be read, which is not the same as no openings. */
export interface PageRoles { roles: ReadRole[] | null; none: boolean; method: RoleMethod | null }

const MAX_ROLES = 200;
/** A role opened longer ago than this is a page nobody tends, not an opening (#503). */
export const OLD_ROLE_DAYS = 365;
/** The roles of a stored list that still count on `today`. One with no date stays: unknown is not old. */
export function currentRoles<R extends { posted?: Day | null }>(roles: R[] | null, today: Day): R[] | null {
  const oldest = new Date(Date.parse(today) - OLD_ROLE_DAYS * 86_400_000).toISOString().slice(0, 10);
  return roles && roles.filter((r) => !r?.posted || r.posted >= oldest);
}
const dayIn = (v: unknown): Day | null => { const d = /^\d{4}-\d{2}-\d{2}/.exec(typeof v === 'string' ? v : '')?.[0]; return d && Number.isFinite(Date.parse(d)) ? d : null; };
const NONE = /\b(?:(?:we\s+)?(?:do not|don['’]t|currently\s+(?:do not|don['’]t))\s+(?:currently\s+)?have\s+any\s+(?:open\s+)?(?:openings|positions|roles|vacancies|jobs)|no\s+(?:current\s+)?(?:open\s+)?(?:openings|positions|roles|vacancies|jobs)\s+(?:at the moment|right now|currently|available|at this time|open)|there\s+are\s+(?:currently\s+)?no\s+(?:open\s+)?(?:openings|positions|roles|vacancies|jobs)|not\s+(?:currently\s+)?hiring|no\s+open\s+(?:positions|roles))\b/i;
const APPLY = /^\s*(apply(\s+(here|now|today|for this (job|role|position)))?|view (job|role|position|opening)|see (job|role|details)|learn more and apply)\s*[›»→>]*\s*$/i;
const JOB_PATH = /\/(jobs?|careers?|positions?|openings?|vacanc(y|ies)|roles?|join-us|o)\/[^/?#]*[a-z][^/?#]{3,}/i;
const NOT_A_ROLE = /^(apply|apply here|apply now|careers?|jobs?|all jobs|open (roles|positions)|view all|see all|benefits|our (team|values|culture)|about( us)?|contact( us)?|home|blog|faq|life at .*|perks|learn more|read more|join us|join our team|why .*|how we .*|privacy.*|terms.*|cookie.*|log ?in|sign ?(in|up)|menu|search|english|français|deutsch|español)$/i;

// A job title names a role. Navigation ("Engineering jobs", "Meet our people", "Browse jobs") does not.
const ROLE_WORD = /\b(engineers?|developers?|programmers?|architects?|designers?|managers?|management|lead|head of|director|vp|vice president|chief|officer|specialist|analyst|scientist|researcher|writer|editor|marketer|marketing|sales|representative|executive|account|consultant|coordinator|associate|assistant|administrator|admin|advocate|recruiter|recruiting|accountant|controller|auditor|counsel|lawyer|paralegal|investigator|strategist|owner|agent|technician|operator|trainer|teacher|tutor|instructor|tester|qa|support|success|intern|apprentice|fellow|partner|producer|illustrator|animator|devops|sre|cto|cfo|coo|ceo|nurse|physician|clinical|cra|moderator|annotator|translator|copywriter|photographer|videographer|planner|buyer|bookkeeper|receptionist|secretary|generalist|expert|professional|staff|principal|senior|junior)\b/i;
const PERSON = /\b(engineers?|developers?|programmers?|architects?|designers?|managers?|lead|head of|director|vp|vice president|chief|officer|specialist|analyst|scientist|researcher|writer|editor|marketer|representative|consultant|coordinator|associate|assistant|administrator|advocate|recruiter|accountant|controller|auditor|counsel|investigator|strategist|owner|agent|technician|operator|trainer|teacher|tutor|instructor|tester|intern|apprentice|producer|illustrator|animator|devops|sre|cto|cfo|coo|nurse|physician|cra|moderator|annotator|translator|copywriter|planner|buyer|bookkeeper|generalist|expert|executive)\b/i;
const NAV = /(^(explore|browse|search|see|view|meet|discover|find|learn|read|download|join|save|our|life|why|how|what|the|a|an|your)\b)|\bteam$|work from home|\bjobs?$|\bcareers?\b|\bopen (positions|roles)\b|\{\{|^(remote|hybrid|on-?site|full[- ]time|part[- ]time)$/i;
const roleLike = (t: string) => PERSON.test(t) && !NAV.test(t);

const clean = (s: unknown) => decodeEntities(stripTags(String(s ?? ''))).replace(/\s+/g, ' ').trim();
const plausible = (t: string) => t.length >= 2 && t.length <= 90 && !NOT_A_ROLE.test(t) && /[a-z]/i.test(t) && !/[.!?]$/.test(t) && t.split(' ').length <= 12;

/** A link's address, from the attributes of its tag. */
const hrefIn = (attrs: string) => [...attrs.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].at(-1)?.[1];

function absolute(href: unknown, base: string) {
  try {
    const u = new URL(decodeEntities(href), base);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch { return null; }
}

function dedupe(roles: ReadRole[]) {
  const seen = new Set<string>(), out: ReadRole[] = [];
  for (const r of roles) {
    const k = r.title.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
    if (out.length >= MAX_ROLES) break;
  }
  return out;
}

const ZOHO_HOST = /(^|\.)zohorecruit\.[a-z.]+$/i;
/**
 * The published remote roles of a Zoho Recruit careers site. Its page holds every role as data, the office ones too,
 * while its links say nothing about that. null: this is no such page; unread: it is one, but its list could not be read.
 */
function fromZoho(html: string, base: string): ReadRole[] | 'unread' | null {
  let site: URL;
  try { site = new URL(base); } catch { return null; }
  const data = /<input\b[^>]*?\bvalue="(\[\{&#34;[^"]*&#34;Remote_Job&#34;[^"]*|\[\{&#34;Remote_Job&#34;[^"]*)"[^>]*\bid="jobs"/i.exec(html)?.[1];
  if (!ZOHO_HOST.test(site.hostname)) return null;
  if (!data) return /id="jobs"/.test(html) ? 'unread' : null;
  let list: unknown;
  try { list = JSON.parse(decodeEntities(data)); } catch { return 'unread'; }
  if (!Array.isArray(list)) return 'unread';
  // /jobs/Careers, also where the page is one role's own: /jobs/Careers/<id>/<title>.
  const at = /^\/(?:jobs\/)?[^/]+/.exec(site.pathname)?.[0];
  // The page's own link where it has one, so a role you marked before keeps its address.
  const links = new Map<string, string>();
  for (const m of html.matchAll(/\bhref="([^"]*\/(\d{10,})(?:\/[^"]*)?)"/g)) if (!links.has(itemAt(m, 2))) links.set(itemAt(m, 2), itemAt(m, 1));
  return list.flatMap((x): ReadRole[] => {
    const o = (x ?? {}) as Record<string, unknown>, title = clean(o.Posting_Title ?? o.Job_Opening_Name);
    if (o.Remote_Job !== true || o.Publish === false || !title) return [];
    const posted = dayIn(o.Date_Opened);
    const id = String(o.id ?? '');
    return [{ title, url: absolute(links.get(id) ?? (at && /^\d+$/.test(id) ? `${at}/${id}` : ''), base), ...(posted && { posted }) }];
  });
}
/** Whether a role's own page may say when it was opened: Zoho's list leaves the day out. */
export const datedByItsPage = (r: ReadRole): boolean => { try { return !!r.url && ZOHO_HOST.test(new URL(r.url).hostname); } catch { return false; } };
/** The day on a Zoho role's own page: \x22Date_Opened\x22:\x222024\-07\-30\x22 in its script. */
export function zohoDate(html: string): Day | null {
  const m = /Date_Opened(?:\\x22|&#34;|&quot;|\\?")\s*:\s*(?:\\x22|&#34;|&quot;|\\?")(\d{4})\\?-(\d{2})\\?-(\d{2})/.exec(html);
  return m && dayIn(`${m[1]}-${m[2]}-${m[3]}`);
}

/** schema.org JobPosting objects anywhere in the page's JSON-LD blocks, but for those whose last day has passed. */
function fromJsonLd(html: string, base: string, today: Day) {
  const roles: ReadRole[] = [];
  const visit = (n: any): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(visit);
    const type = ([] as unknown[]).concat(n['@type'] ?? []).map(String);
    if (type.includes('JobPosting') && typeof n.title === 'string') {
      const until = dayIn(n.validThrough), posted = dayIn(n.datePosted);
      if (!until || until >= today) roles.push({ title: clean(n.title), url: absolute(n.url ?? '', base), ...(posted && { posted }) });
    }
    for (const v of Object.values(n)) if (v && typeof v === 'object') visit(v);
  };
  for (const s of elements(html, 'script', (_, attrs) => /type\s*=\s*["']application\/ld\+json["']/i.test(attrs))) {
    try { visit(JSON.parse(s.inner.trim())); } catch { /* not JSON */ }
  }
  return roles.filter((r) => plausible(r.title));
}

/** "Apply" links, each named by the closest heading before it. */
function fromApplyLinks(html: string, base: string) {
  const tokens: ({ kind: 'h'; text: string } | { kind: 'a'; href: string; text: string })[] = [];
  for (const e of elements(html, 'h[1-5]|a', (name, attrs) => name !== 'a' || !!hrefIn(attrs))) {
    if (e.name !== 'a') tokens.push({ kind: 'h', text: clean(e.inner) });
    else { const href = hrefIn(e.attrs); if (href) tokens.push({ kind: 'a', href, text: clean(e.inner) }); }
  }
  const roles: ReadRole[] = [];
  let heading: string | null = null, used = new Set<string>();
  for (const t of tokens) {
    if (t.kind === 'h') { heading = t.text; continue; }
    if (!APPLY.test(t.text) || !heading || used.has(heading) || !plausible(heading) || NAV.test(heading)) continue;
    // Next to an Apply button a short heading ("Marketing") is a role; a long one must say so.
    if (heading.split(' ').length > 3 && !ROLE_WORD.test(heading)) continue;
    used.add(heading);
    roles.push({ title: heading, url: absolute(t.href, base) });
  }
  return roles;
}

/** Links whose address looks like one job's page and whose text looks like a job title. */
function fromJobLinks(html: string, base: string) {
  let baseUrl: URL;
  try { baseUrl = new URL(base); } catch { return []; }
  const roles: ReadRole[] = [];
  for (const a of elements(html, 'a', (_, attrs) => !!hrefIn(attrs))) {
    const url = absolute(hrefIn(a.attrs), base);
    if (!url) continue;
    const u = new URL(url);
    if (u.host !== baseUrl.host || u.pathname.replace(/\/$/, '') === baseUrl.pathname.replace(/\/$/, '')) continue;
    if (!JOB_PATH.test(u.pathname)) continue;
    // Link text: the first line of it, since cards often hold title + location + team.
    const text = clean(htmlToText(a.inner).split('\n').map((s) => s.trim()).filter(Boolean)[0] ?? '');
    if (!plausible(text) || APPLY.test(text) || !roleLike(text)) continue;
    roles.push({ title: text, url });
  }
  return roles;
}

export function extractPageRoles(html: string | null | undefined, baseUrl: string, today: Day = new Date().toISOString().slice(0, 10)): PageRoles {
  const page = String(html ?? ''), zoho = fromZoho(page, baseUrl);
  // No remote role there is an answer too: its links would only bring the office roles back.
  if (zoho === 'unread') return { roles: null, none: false, method: null };
  if (zoho) return { roles: dedupe(zoho), none: false, method: 'zoho' };
  for (const [method, fn] of [['jsonld', fromJsonLd], ['apply-links', fromApplyLinks], ['job-links', fromJobLinks]] as const) {
    const roles = dedupe(fn(page, baseUrl, today));
    // One job link alone is often "See all jobs"-like navigation; trust it only from the first two readings.
    if (roles.length >= (method === 'job-links' ? 2 : 1)) return { roles, none: false, method };
  }
  if (NONE.test(htmlToText(page))) return { roles: [], none: true, method: 'none-phrase' };
  return { roles: null, none: false, method: null };
}

// The front page, also in a language or country folder: /, /en, /en-us, /in/en, /index.html.
const ROOT = (p: string) => p.replace(/\/+$/, '') === '' || /^\/(index\.html?|home)\/?$/i.test(p) || /^(\/[a-z]{2}([-_][a-z]{2})?){1,2}\/?$/i.test(p);
// careers.example.com/ is a careers site, not a front page.
const CAREERS_HOST = /(^|[.-])(careers?|jobs?|talent|hiring|join|work|apply|recruit\w*|life-?at\w*)([.-])/i;

/** True when the URL is a company's front page rather than a careers page. */
export function isHomepage(url: string): boolean {
  try {
    const u = new URL(url);
    return ROOT(u.pathname) && !CAREERS_HOST.test(u.hostname + '.');
  } catch { return false; }
}

/** True when `url` asked for a careers page but the site sent `finalUrl`, its front page. */
export function redirectedHome(url: string, finalUrl: string): boolean {
  try {
    return !ROOT(new URL(url).pathname) && isHomepage(finalUrl);
  } catch { return false; }
}

/** Where hiring systems keep every customer's jobs: their own front page is nobody's careers page. */
const SHARED_JOBS_HOST = /^(?:(?:jobs|careers)\.smartrecruiters\.com|(?:job-boards|boards)(?:\.eu)?\.greenhouse\.io|jobs(?:\.eu)?\.lever\.co|jobs\.ashbyhq\.com|apply\.workable\.com)$/i;

/**
 * Where a careers address led, as the link to show; null when that is not this employer's page (#497): a hiring
 * system's front page, or a stop on the way that names the address it came from, such as a sign-in.
 */
export function landedOn(url: string, finalUrl: string): string | null {
  try {
    const to = new URL(finalUrl), from = new URL(url);
    if (SHARED_JOBS_HOST.test(to.hostname) && ROOT(to.pathname)) return null;
    return to.hostname !== from.hostname && decodeURIComponent(to.search + to.hash).includes(`//${from.hostname}`) ? null : finalUrl;
  } catch { return finalUrl; }
}

/** True when the URL's address says it is a careers page (/careers, /jobs, careers.example.com…). */
export function careersAddress(url: string): boolean {
  try {
    const u = new URL(url);
    if (CAREERS_HOST.test(u.hostname + '.')) return true;
    const last = u.pathname.split('/').filter(Boolean).pop() ?? '';
    return /^(careers?|jobs?|join[-_]?us|join[-_]our[-_]team|join[-_]the[-_]team|vacanc(y|ies)|openings|open[-_](positions|roles)|work[-_](with|for)[-_]us|we[-_]are[-_]hiring|hiring|positions|team#?jobs?)$/i.test(last);
  } catch { return false; }
}
