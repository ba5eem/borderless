// Bad listings reported from the app: the signed-in owner picks what is wrong with a role
// ("Hybrid", "Dead link", ...) and the server files a GitHub issue for it, labelled
// from-app, bad-listing and listing:<reason>.
//
//   GITHUB_TOKEN   a fine-grained token with Issues: read and write on the repository
//   GITHUB_REPO    owner/name (default ba5eem/borderless)
//   SITE_URL       this site's address, for the pictures in an issue
//
// Without a token nothing is filed and the app offers a pre-filled GitHub issue link instead.
// What the issue says about a tracked posting comes from the database, not from the browser:
// the location, workplace and remote limit the scanner recorded are what explain why it showed.

import { createHash, randomBytes } from 'node:crypto';
import { BadInput, NotFound } from './admin.ts';
import { TRACKED_UNTIL } from './api.ts';
import type { Day, RemoteLimit, Workplace } from '../../web/types.ts';
import type { JsonBody, Queryable } from './types.ts';

// Keep in step with REASONS in web/report.ts.
export const REASONS = {
  hybrid: { label: 'Hybrid, not fully remote', check: 'The role asks for office days. Check the workplace and location the board reported, and whether the description says hybrid while the board says remote.' },
  onsite: { label: 'Office or on-site', check: 'The role is office-based. Check the workplace and location the board reported.' },
  country_limited: { label: 'Remote, but only in one country or region', check: 'The role is remote but restricted. Check whether the remote limit was read from the location or description.' },
  closed: { label: 'Closed or dead link', check: 'The posting is gone or its link is broken. Check whether the board still lists it and whether the link is built correctly.' },
  duplicate: { label: 'Duplicate of another role', check: 'The same role is listed more than once. Check for repeated postings on the board or across shared boards.' },
  not_a_job: { label: 'Not a real job', check: 'This is not a job posting (a talent pool, a general application, a navigation link, spam).' },
  wrong_category: { label: 'Wrong role type', check: 'The role type read from the title is wrong. Check the category patterns.' },
  other: { label: 'Something else', check: 'See the note.' },
};
export type Reason = keyof typeof REASONS;
export const LABELS = ['from-app', 'bad-listing'];
export const DEFAULT_REPO = 'ba5eem/borderless';
// owner/name as GitHub allows them; no '.' or '..' that could step out of the path.
const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.\.?$)[\w.-]{1,100}$/;
// Links are kept whole: cutting one could make two roles one (issue #141). Longer ones are refused.
export const MAX_URL = 2000;

export class Unavailable extends Error {}
/** GitHub was asked and no clear answer came: the issue may be there. */
export class Unanswered extends Unavailable {}

/** What is known about a reported role: a tracked posting (with an id), or what the browser sent about another. */
export interface ReportedJob {
  id?: number;
  title: string;
  url: string;
  company?: string;
  companyName?: string;
  location?: string | null;
  workplace?: string | null;
  source?: string;
  /** Its link was held back: found with someone's own search (#578). */
  linkLeftOut?: boolean;
  platform?: string;
  token?: string;
  firstSeen?: Day;
  closedOn?: Day | null;
  /** The last day it was seen, when its board is not read any more (#487). */
  trackedUntil?: Day | null;
  limit?: RemoteLimit | null;
}
export interface GithubIssue { title: string; body: string; labels: string[] }
export interface IssueRef { number: number; url: string }
export interface Picture { type: string; data: Buffer }

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const httpUrl = (v: unknown) => { const s = typeof v === 'string' ? v.trim() : ''; return s.length <= MAX_URL && /^https?:\/\/[^\s<>"`]+$/i.test(s) ? s : ''; };
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const norm = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * What a report is deduplicated by. Postings by id; other roles by employer, source, title and the
 * full link, since roles on one careers page share its link (issue #141). Where the link is left out (#578),
 * the location tells two roles of one name apart. Pure, exported for tests.
 */
export const reportKey = (job: ReportedJob) => (job.id ? `p:${job.id}` : `role:${digest([job.company || norm(job.companyName), job.source ?? '', norm(job.title), job.url || norm(job.location)].join('\n'))}`);
/** A mark in the issue body, so an issue whose creation was not confirmed can be found again. */
export const reportMarker = (key: string, reason: string) => `borderless-report:${digest(`${key}\n${reason}`).slice(0, 24)}`;
// Text from job boards and from the reporter is never trusted as markdown: shown as code, so
// it cannot add links, images, mentions or headings to the issue.
const code = (v: unknown) => (v ? '`' + String(v).replace(/`/g, "'").replace(/[\r\n|]+/g, ' ') + '`' : '–');

/** The issue for a report. `job` holds what is known about the role; pure, exported for tests. */
export function issueFor(job: ReportedJob, reason: Reason, note: string, { site = '' } = {}): GithubIssue {
  const R = REASONS[reason];
  const who = job.companyName || job.company || 'unknown company';
  const rows = [
    ['Role', code(job.title)],
    ['Company', job.company ? `${code(job.companyName || job.company)} (id ${code(job.company)})` : code(job.companyName)],
    ['Posting', job.url ? `<${job.url}>` : job.linkLeftOut ? 'link left out (a private search result)' : '–'],
    ['Location on the board', code(job.location)],
    ['Workplace on the board', code(job.workplace)],
  ];
  if (job.id) {
    rows.push(['Job board', code([job.platform, job.token].filter(Boolean).join(' · '))]);
    rows.push(['Remote limit read', job.limit ? code(`${job.limit.where}: “${job.limit.quote ?? ''}”`) : 'none']);
    rows.push(['First seen', code(job.firstSeen)], ['Closed on', job.closedOn ? code(job.closedOn) : job.trackedUntil ? `not known: its board is not read any more, last seen ${code(job.trackedUntil)}` : 'still open']);
    rows.push(['Borderless posting', site ? `<${site}/api/postings/${job.id}>` : code(`/api/postings/${job.id}`)]);
  } else {
    rows.push(['Source', code(job.source || 'not a tracked posting (careers page or outside search)')]);
  }
  const body = [
    `Reported from the app as **${R.label}**.`,
    '',
    '| | |', '|---|---|', ...rows.map(([k, v]) => `| ${k} | ${v} |`),
    '',
    note ? `Note from the reporter:\n\n\`\`\`text\n${note.replace(/`/g, "'")}\n\`\`\`` : '_No note._',
    '',
    `**What to check:** ${R.check}`,
  ].join('\n');
  return {
    title: `Bad listing (${reason.replace(/_/g, ' ')}): ${clip(job.title, 120) || 'untitled role'} at ${clip(who, 80)}`,
    body,
    labels: [...LABELS, `listing:${reason}`],
  };
}

// Keep in step with KINDS and TAGS in web/issue.ts (feedback.test.ts compares them).
export const FEEDBACK_KINDS = { bug: 'Bug', feature: 'Feature', enhancement: 'Enhancement', idea: 'Idea', question: 'Question' };
export const FEEDBACK_TAGS = ['small issue', 'big issue', 'plan it', 'mockup', 'discussion'];
export const MAX_TAGS = 8;
/**
 * The labels for the tags of a new issue (#424). One of your own gets "tag:" in front: some labels start a workflow
 * (run-evals, .github/workflows/loop.yml) or mean something to the scripts, and a tag must never be one of those.
 */
function tagLabels(tags: unknown): string[] {
  if (tags === undefined || tags === null) return [];
  if (!Array.isArray(tags) || tags.length > MAX_TAGS || tags.some((t) => typeof t !== 'string')) throw new BadInput(`An issue takes up to ${MAX_TAGS} tags`);
  const names = tags.map((t: string) => t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30).trim()).filter(Boolean);
  return [...new Set(names.map((t) => (FEEDBACK_TAGS.includes(t) ? t : `tag:${t}`)))];
}
export const MAX_FEEDBACK = 5000;

// What the app may attach to a new issue (#213): the parts of the page you picked, as plain
// facts. Every value is cut short, stripped of backticks and shown in a code span, so nothing
// in it can format or link the issue; notes lose < and >.
const MAX_PICKS = 10;
const codeSpan = (v: unknown, n = 120) => {
  const t = clip(v, n).replace(/`/g, '');
  return t ? `\`${t}\`` : '';
};
const whole = (v: unknown) => (Number.isFinite(+(v as number)) ? Math.round(+(v as number)) : 0);
/**
 * What someone typed, as GitHub should show it (#343). The issue is filed under the server's own name, so the
 * text may not call people (@name), fetch a picture, hide a link behind other words or hold HTML: it is
 * shown as it was written. A zero-width space does it, in code too; lists, code and plain links still work.
 */
export const plainly = (text: string) => text
  .replace(/(?<![a-z0-9]|(?<=^|[\s(*~_])https?:\/\/[\w.-]+\.[a-z]{2,}\/[^\s<]*)@(?=\w)|(?<=!)(?=\[)|(?<=<)(?=[a-z/!?])|(?<=\])(?=[(:[])|(?<=&)(?=#|commat)/gi, (at) => `${at}\u200b`);

/** What the app says about the page an issue was written on. It comes from a browser, so no value is trusted. */
interface PageContext {
  items?: { kind?: unknown; type?: unknown; label?: unknown; contains?: unknown; selector?: unknown; section?: unknown; shadow?: unknown; note?: unknown; picture?: unknown; rect?: { x?: unknown; y?: unknown; w?: unknown; h?: unknown } }[];
  url?: unknown;
  viewport?: { w?: unknown; h?: unknown; dpr?: unknown };
  browser?: unknown;
}

/** The "Selected on the page" part of an issue, or '' when nothing was picked. `urls`: where its pictures are (#287). Pure. */
export function contextText(c: PageContext | null | undefined, urls: string[] = []): string {
  if (!c || typeof c !== 'object') return '';
  const items = Array.isArray(c.items) ? c.items.slice(0, MAX_PICKS).filter((x) => x && typeof x === 'object') : [];
  const loose = urls.filter((u, i) => u && !items.some((x) => x.picture === i));
  if (!items.length && !loose.length) return '';
  const out = items.length ? ['### Selected on the page', ''] : [];
  items.forEach((x, i) => {
    const r = x.rect ?? {};
    const where = `${whole(r.w)}×${whole(r.h)} at ${whole(r.x)},${whole(r.y)}`;
    const head = x.kind === 'area' ? `**${i + 1}. Area** ${where}` : `**${i + 1}. ${clip(x.type, 30).replace(/[^\w -]/g, '') || 'Element'}** ${codeSpan(x.label, 80)}`;
    out.push(head);
    const facts = [
      x.kind === 'area' ? (Array.isArray(x.contains) && x.contains.length ? `contains ${x.contains.slice(0, 6).map((t) => codeSpan(t, 60)).filter(Boolean).join(', ')}` : '') : '',
      x.selector ? `selector ${codeSpan(x.selector, 200)}` : '',
      x.section ? `in ${codeSpan(x.section, 60)}` : '',
      x.kind === 'area' ? '' : `box ${where}`,
      x.shadow ? 'inside the phone layout (shadow DOM)' : '',
    ].filter(Boolean);
    if (facts.length) out.push(`- ${facts.join(' · ')}`);
    const note = plainly(clip(x.note, 300).replace(/[<>]/g, ''));
    if (note) out.push(`- Note: ${note}`);
    const url = Number.isInteger(x.picture) ? urls[x.picture as number] : null;
    if (url) out.push('', `![Picture of pick ${i + 1}](${url})`);
    out.push('');
  });
  if (loose.length) out.push('### Pictures', '', ...loose.map((u, i) => `![Picture ${i + 1}](${u})`), '');
  const env = [
    c.url ? `page ${codeSpan(c.url, 200)}` : '',
    c.viewport ? `viewport ${whole(c.viewport.w)}×${whole(c.viewport.h)} @${Math.round((+(c.viewport.dpr as number) || 1) * 100) / 100}x` : '',
    c.browser ? `browser ${codeSpan(c.browser, 120)}` : '',
  ].filter(Boolean);
  if (env.length) out.push(`<sub>${env.join(' · ')}</sub>`);
  return out.join('\n').trim();
}

// ---------- pictures (#287) ----------
export const MAX_PICTURES = 4, MAX_PICTURE = 1024 * 1024;
const KEEP_PICTURES = 1000; // the oldest go first, so the table cannot grow without end
const SHOWN = 32; // kept in memory, so at most 32 MB
const LOCAL = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n',
};
export const PICTURE_ID = /^[0-9a-f]{32}$/;

/** The pictures of a new issue, as { type, data }. Throws BadInput for anything but small WebP, JPEG or PNG files. Pure. */
export function readPictures(list: unknown): Picture[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > MAX_PICTURES) throw new BadInput(`An issue holds up to ${MAX_PICTURES} pictures`);
  return list.map((u) => {
    const m = typeof u === 'string' ? /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(u) : null;
    const type = m?.[1], data = m?.[2] ? Buffer.from(m[2], 'base64') : null;
    if (!type || !data || !MAGIC[type]?.(data)) throw new BadInput('A picture is a WebP, JPEG or PNG file');
    if (data.length > MAX_PICTURE) throw new BadInput('A picture is too large');
    return { type, data };
  });
}

/** The GitHub issue for a new issue written in the app (#176). Pure; throws BadInput. */
export function feedbackIssue(input: JsonBody, urls: string[] = []): GithubIssue {
  const title = clip(input?.title, 120);
  if (title.length < 4) throw new BadInput('Give the issue a short title');
  if (input.body !== undefined && typeof input.body !== 'string') throw new BadInput('body is text');
  const text = String(input.body ?? '').replace(/\r/g, '').trim();
  if (text.length > MAX_FEEDBACK) throw new BadInput(`Keep the description under ${MAX_FEEDBACK} characters`);
  const kind = Object.hasOwn(FEEDBACK_KINDS, input.kind as string) ? input.kind as keyof typeof FEEDBACK_KINDS : 'idea';
  const page = clip(input.page, 200).replace(/[`<>]/g, '');
  const ctx = contextText((input.context as PageContext | null | undefined) ?? (urls.length ? {} : null), urls);
  const body = [
    plainly(text) || '_No description._',
    ...(ctx ? ['', ctx] : []),
    '',
    '---',
    `Filed from the app (${FEEDBACK_KINDS[kind].toLowerCase()})${page ? ` on \`${page}\`` : ''} by a signed-in user.`,
  ].join('\n');
  return { title, body, labels: ['from-app', 'feedback', `feedback:${kind}`, ...tagLabels(input.tags)] };
}

export interface ReportsOptions {
  token?: string;
  repo?: string;
  site?: string;
  fetchFn?: typeof fetch;
  log?: (line: string) => void;
  waitMs?: number;
  pollMs?: number;
  staleMs?: number;
}
/** Who files: only the user's id is kept, with a bad listing. */
type Reporter = { userId?: string | number | null } | null | undefined;
/** A report's row while it is being filed; `recover` when an earlier try may have reached GitHub. */
interface Claim { id: string; attempt: number; created_at: Date; recover?: boolean }
/** The part of GitHub's answers read here. */
interface GithubAnswer { number?: number; html_url: string; message?: string }
export interface Filed { issue: IssueRef; already: boolean }

export function createReports(db: Queryable, { token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO || DEFAULT_REPO, site = process.env.SITE_URL || '', fetchFn = fetch, log = console.error, waitMs = 20_000, pollMs = 250, staleMs = 60_000 }: ReportsOptions = {}) {
  const shown = new Map<string, Picture>();
  const configured = !!token && REPO_RE.test(repo);
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'borderless-reports' };

  async function postingJob(id: string): Promise<ReportedJob> {
    const { rows: [p] } = await db.query<{ id: string; title: string; url: string; location: string | null; workplace: Workplace | null; first_seen: Day; closed_on: Day | null; tracked_until: Day | null; facts: { limit?: RemoteLimit | null } | null; platform: string; token: string; companies: [id: string, name: string][] | null }>(
      `SELECT p.id, p.title, p.url, p.location, p.workplace, p.first_seen::text, p.closed_on::text, ${TRACKED_UNTIL} AS tracked_until, p.facts, b.platform, b.token,
              (SELECT jsonb_agg(jsonb_build_array(c.id, c.name) ORDER BY c.id) FROM board_companies bc JOIN companies c ON c.id = bc.company_id WHERE bc.board_id = p.board_id) AS companies
         FROM postings p JOIN boards b ON b.id = p.board_id WHERE p.id = $1`, [id]);
    if (!p) throw new NotFound('No such posting');
    const cos = p.companies ?? [];
    return {
      id: Number(p.id), title: p.title, url: httpUrl(p.url), location: p.location, workplace: p.workplace, platform: p.platform, token: p.token,
      firstSeen: p.first_seen, closedOn: p.closed_on, trackedUntil: p.tracked_until, limit: p.facts?.limit ?? null,
      company: cos.map((c) => c[0]).join(', '), companyName: cos.map((c) => c[1]).join(' / '),
    };
  }

  /** The issue carrying `marker`, if GitHub has one: how a lost answer is recovered without filing again. */
  async function findFiled(marker: string, label: string, since?: Date): Promise<IssueRef | null> {
    const q = new URLSearchParams({ state: 'all', labels: label, per_page: '100', ...(since ? { since: new Date(since.getTime() - 60_000).toISOString() } : {}) });
    const res = await fetchFn(`https://api.github.com/repos/${repo}/issues?${q}`, { headers, signal: AbortSignal.timeout(15_000) });
    const list = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(list)) throw new Error(`GitHub answered ${res.status}`);
    const i = (list as { number: number; html_url: string; body?: unknown; pull_request?: unknown }[]).find((x) => !x?.pull_request && typeof x?.body === 'string' && x.body.includes(marker));
    return i ? { number: i.number, url: i.html_url } : null;
  }

  /**
   * Files the issue (or returns the one already filed for this role and reason). The role and
   * reason are claimed in the database before GitHub is asked, so simultaneous reports wait for
   * the first and get its issue (issue #142). A lost answer (timeout, GitHub 5xx, the database
   * failing after GitHub said yes) leaves the claim; the next report looks for the issue by its
   * marker before filing again. A definite refusal frees the claim.
   */
  async function report(session: Reporter, input: JsonBody): Promise<Filed> {
    const reason = String(input?.reason ?? '') as Reason;
    if (!Object.hasOwn(REASONS, reason)) throw new BadInput('Pick what is wrong with the listing');
    if (input.note !== undefined && typeof input.note !== 'string') throw new BadInput('note is text');
    const note = String(input.note ?? '').replace(/\r/g, '').trim().slice(0, 500);
    if (reason === 'other' && !note) throw new BadInput('Say what is wrong in the note');

    let job: ReportedJob;
    if (input.id !== undefined && input.id !== null) {
      if (!/^\d{1,18}$/.test(String(input.id))) throw new BadInput('id is a posting id');
      job = await postingJob(String(input.id));
    } else {
      if (typeof input.url === 'string' && input.url.trim().length > MAX_URL) throw new BadInput(`The link is longer than ${MAX_URL} characters`);
      job = { title: clip(input.title, 200), url: httpUrl(input.url), company: /^[a-z0-9][a-z0-9-]{0,80}$/.test((input.company as string) ?? '') ? input.company as string : '',
        companyName: clip(input.companyName, 120), location: clip(input.location, 200), workplace: clip(input.workplace, 40), source: clip(input.source, 40) };
      // What someone's own search found is theirs: its address is published only when they said so, not because a page sent it (#578).
      if (job.source && input.shareLink !== true) { job.url = ''; job.linkLeftOut = true; }
      if (!job.title || !(job.url || job.linkLeftOut)) throw new BadInput('A role needs a title and a link to be reported');
    }
    const key = reportKey(job);
    // Reports from before #141 were keyed by link alone: the same link and title is the same role.
    if (!job.id && job.url && job.url.length <= 600) {
      const { rows } = await db.query<IssueRef & { title: string | null }>(`SELECT issue_number AS number, issue_url AS url, title FROM listing_reports WHERE job_key = $1 AND reason = $2 AND status = 'filed'`, [`url:${job.url}`, reason]);
      if (rows[0] && norm(rows[0].title) === norm(job.title)) return { issue: { number: rows[0].number, url: rows[0].url }, already: true };
    }
    const marker = reportMarker(key, reason);
    const deadline = Date.now() + waitMs;

    for (;;) {
      const { rows: [r] } = await db.query<Claim & IssueRef & { status: string; stale: boolean }>(
        `SELECT id, status, attempt, issue_number AS number, issue_url AS url, created_at, claimed_at < now() - $3 * interval '1 millisecond' AS stale
           FROM listing_reports WHERE job_key = $1 AND reason = $2`, [key, reason, staleMs]);
      if (r?.status === 'filed') return { issue: { number: r.number, url: r.url }, already: true };
      if (!configured) throw new Unavailable('Automatic reports are not set up on this server');

      let claim: Claim | undefined;
      if (!r) {
        ({ rows: [claim] } = await db.query<Claim>(
          `INSERT INTO listing_reports (job_key, posting_id, reason, note, title, user_id, status) VALUES ($1, $2, $3, $4, $5, $6, 'pending')
           ON CONFLICT (job_key, reason) DO NOTHING RETURNING id, attempt, created_at`,
          [key, job.id ?? null, reason, note, job.title, session?.userId ?? null]));
        if (!claim) continue; // someone else claimed it first: wait for theirs
      } else if (r.status === 'unknown' || r.stale) {
        ({ rows: [claim] } = await db.query<Claim>(
          `UPDATE listing_reports SET status = 'pending', attempt = attempt + 1, claimed_at = now() WHERE id = $1 AND attempt = $2 AND status <> 'filed' RETURNING id, attempt, created_at`, [r.id, r.attempt]));
        if (!claim) continue;
        claim.recover = true;
      } else {
        if (Date.now() >= deadline) throw new Unavailable('This role is already being reported. Try again in a minute.');
        await new Promise((res) => setTimeout(res, pollMs));
        continue;
      }
      return file(claim);
    }

    async function file(claim: Claim): Promise<Filed> {
      const lost = async (why: string) => {
        log(`report: ${why}`);
        await db.query(`UPDATE listing_reports SET status = 'unknown' WHERE id = $1 AND attempt = $2 AND status = 'pending'`, [claim.id, claim.attempt]).catch(() => {});
      };
      const filed = async (issue: IssueRef, already: boolean) => {
        try {
          await db.query(`UPDATE listing_reports SET status = 'filed', issue_number = $3, issue_url = $4 WHERE id = $1 AND attempt = $2`, [claim.id, claim.attempt, issue.number, issue.url]);
        } catch (err) {
          // The issue exists; the claim goes stale and the next report finds it by its marker.
          log(`report: issue #${issue.number} filed but not recorded: ${(err as Error).message}`);
        }
        return { issue, already };
      };

      if (claim.recover) {
        let found;
        try { found = await findFiled(marker, `listing:${reason}`, claim.created_at); } catch (err) {
          await lost(`could not check GitHub for an earlier issue: ${(err as Error).message}`);
          throw new Unavailable('GitHub could not be reached');
        }
        if (found) return filed(found, true);
      }

      const issue = issueFor(job, reason, note, { site });
      issue.body += `\n\n<!-- ${marker} -->`;
      let res: Response, data: GithubAnswer | null = null;
      try {
        res = await fetchFn(`https://api.github.com/repos/${repo}/issues`, {
          method: 'POST',
          headers: { ...headers, 'content-type': 'application/json' },
          body: JSON.stringify(issue),
          signal: AbortSignal.timeout(15_000),
        });
        data = await res.json().catch(() => null) as GithubAnswer | null;
      } catch (err) {
        await lost(`GitHub could not be reached: ${(err as Error).message}`);
        throw new Unavailable('GitHub could not be reached');
      }
      if (res.ok && data?.number) return filed({ number: data.number, url: data.html_url }, false);
      if (res.ok || res.status >= 500) {
        await lost(`GitHub answered ${res.status} without an issue: ${String(data?.message ?? '').slice(0, 200)}`);
      } else {
        log(`report: GitHub answered ${res.status}: ${String(data?.message ?? '').slice(0, 200)}`);
        await db.query(`DELETE FROM listing_reports WHERE id = $1 AND attempt = $2 AND status = 'pending'`, [claim.id, claim.attempt]);
      }
      throw new Unavailable(`GitHub refused the issue (${res.status})`);
    }
  }

  /**
   * A new issue written in the app by a signed-in user (#176): a title, a description and the
   * page it was written from. Filed with the server's token, so the token never reaches a browser.
   * `ref`, an id the browser made for this draft, goes in the issue as a mark. `again`: the app pressed on after an
   * answer that never came, so the issue is looked for first (#492), as listing reports do (#142).
   */
  async function feedback(session: Reporter, input: JsonBody, { origin = '' } = {}): Promise<{ issue: IssueRef; already?: true }> {
    feedbackIssue(input); // refuses a bad title or text before anything is kept
    const pictures = readPictures(input.pictures);
    if (!configured) throw new Unavailable('Filing issues is not set up on this server');
    // The address people reach this server at, for the pictures in the issue: from the settings, because what
    // the request says could be another site (#343). Someone trying it on their own computer needs none.
    const base = (site || (LOCAL.test(origin) ? origin : '')).replace(/\/+$/, '');
    if (pictures.length && !base) throw new Unavailable('This server cannot show pictures in an issue yet (SITE_URL is not set). Send it without pictures.');
    const ref = typeof input.ref === 'string' && /^[0-9a-f-]{36}$/.test(input.ref) ? digest(`${session?.userId ?? ''}\n${input.ref}`).slice(0, 24) : null;
    const marker = ref && `borderless-feedback:${ref}`;
    if (marker && input.again === true) {
      let found: IssueRef | null;
      try { found = await findFiled(marker, 'feedback'); } catch (err) {
        log(`feedback: could not check GitHub for an earlier issue: ${(err as Error).message}`);
        throw new Unanswered('GitHub could not be reached, so it is not known whether your first try arrived. Try again in a minute: it will not be filed twice');
      }
      if (found) return { issue: found, already: true };
    }
    const ids = pictures.map(() => randomBytes(16).toString('hex'));
    let filed: { issue: IssueRef };
    try {
      for (const [i, p] of pictures.entries()) await db.query('INSERT INTO issue_pictures (id, type, data) VALUES ($1, $2, $3)', [ids[i], p.type, p.data]);
      const issue = feedbackIssue(input, ids.map((id) => `${base}/api/issue-pictures/${id}`));
      if (marker) issue.body += `\n\n<!-- ${marker} -->`;
      filed = await file(issue);
    } catch (err) {
      // While nobody knows whether the issue is there, its pictures stay: it may show them.
      if (ids.length && !(err instanceof Unanswered)) await db.query('DELETE FROM issue_pictures WHERE id = ANY($1) AND issue IS NULL', [ids]).catch(() => {});
      throw err;
    }
    // The issue is there, whatever happens to the notes about its pictures.
    if (ids.length) await (async () => {
      await db.query('UPDATE issue_pictures SET issue = $2 WHERE id = ANY($1)', [ids, filed.issue.number]);
      await db.query('DELETE FROM issue_pictures WHERE id IN (SELECT id FROM issue_pictures ORDER BY created_at DESC OFFSET $1)', [KEEP_PICTURES]);
    })().catch((err) => log(`feedback: issue #${filed.issue.number} filed, its pictures not noted: ${err.message}`));
    return filed;
  }
  /** One picture, or null. Public, as the issue is. */
  async function picture(id: string): Promise<Picture | null> {
    if (!PICTURE_ID.test(id)) return null;
    // A picture never changes, so the last ones asked for are kept in memory (#346).
    let pic = shown.get(id) ?? null;
    if (pic) shown.delete(id);
    else {
      pic = (await db.query<Picture>('SELECT type, data FROM issue_pictures WHERE id = $1', [id])).rows[0] ?? null;
      if (!pic) return null;
    }
    shown.set(id, pic);
    const [oldest] = shown.keys();
    if (shown.size > SHOWN && oldest !== undefined) shown.delete(oldest);
    return pic;
  }

  async function file(issue: GithubIssue): Promise<{ issue: IssueRef }> {
    let res: Response, data: GithubAnswer | null = null;
    try {
      res = await fetchFn(`https://api.github.com/repos/${repo}/issues`, {
        method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(issue), signal: AbortSignal.timeout(15_000),
      });
      data = await res.json().catch(() => null) as GithubAnswer | null;
    } catch (err) {
      log(`feedback: GitHub could not be reached: ${(err as Error).message}`);
      throw new Unanswered('GitHub did not answer in time, so the issue may be there or not. File it again: it will not be filed twice');
    }
    if (res.ok && data?.number) return { issue: { number: data.number, url: data.html_url } };
    log(`feedback: GitHub answered ${res.status}: ${String(data?.message ?? '').slice(0, 200)}`);
    if (res.ok || res.status >= 500) throw new Unanswered(`GitHub answered ${res.status}, so the issue may be there or not. File it again: it will not be filed twice`);
    throw new Unavailable(`GitHub refused the issue (${res.status})`);
  }

  // The repository the app's pre-filled issues go to: the configured one when it is valid.
  return { report, feedback, picture, configured, repo: REPO_RE.test(repo) ? repo : DEFAULT_REPO };
}
export type Reports = ReturnType<typeof createReports>;
