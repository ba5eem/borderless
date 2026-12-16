// Bad listings reported from the app: the signed-in owner picks what is wrong with a role
// ("Hybrid", "Dead link", ...) and the server files a GitHub issue for it, labelled
// from-app, bad-listing and listing:<reason>.
//
//   GITHUB_TOKEN   a fine-grained token with Issues: read and write on the repository
//   GITHUB_REPO    owner/name (default ba5eem/borderless)
//
// Without a token nothing is filed and the app offers a pre-filled GitHub issue link instead.
// What the issue says about a tracked posting comes from the database, not from the browser:
// the location, workplace and remote limit the scanner recorded are what explain why it showed.

import { BadInput, NotFound } from './admin.js';

// Keep in step with REASONS in web/report.js.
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
export const LABELS = ['from-app', 'bad-listing'];

export class Unavailable extends Error {}

const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const httpUrl = (v) => { const s = clip(v, 600); return /^https?:\/\/[^\s<>"`]+$/i.test(s) ? s : ''; };
// Text from job boards and from the reporter is never trusted as markdown: shown as code, so
// it cannot add links, images, mentions or headings to the issue.
const code = (v) => (v ? '`' + String(v).replace(/`/g, "'").replace(/[\r\n|]+/g, ' ') + '`' : '–');

/** The issue for a report. `job` holds what is known about the role; pure, exported for tests. */
export function issueFor(job, reason, note, { site = '' } = {}) {
  const R = REASONS[reason];
  const who = job.companyName || job.company || 'unknown company';
  const rows = [
    ['Role', code(job.title)],
    ['Company', job.company ? `${code(job.companyName || job.company)} (id ${code(job.company)})` : code(job.companyName)],
    ['Posting', job.url ? `<${job.url}>` : '–'],
    ['Location on the board', code(job.location)],
    ['Workplace on the board', code(job.workplace)],
  ];
  if (job.id) {
    rows.push(['Job board', code([job.platform, job.token].filter(Boolean).join(' · '))]);
    rows.push(['Remote limit read', job.limit ? code(`${job.limit.where}: “${job.limit.quote ?? ''}”`) : 'none']);
    rows.push(['First seen', code(job.firstSeen)], ['Closed on', job.closedOn ? code(job.closedOn) : 'still open']);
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

export function createReports(db, { token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO || 'ba5eem/borderless', site = process.env.SITE_URL || '', fetchFn = fetch, log = console.error } = {}) {
  const configured = !!token && /^[\w.-]+\/[\w.-]+$/.test(repo);

  async function postingJob(id) {
    const { rows: [p] } = await db.query(
      `SELECT p.id, p.title, p.url, p.location, p.workplace, p.first_seen::text, p.closed_on::text, p.facts, b.platform, b.token,
              (SELECT array_agg(c.id || '|' || c.name ORDER BY c.id) FROM board_companies bc JOIN companies c ON c.id = bc.company_id WHERE bc.board_id = p.board_id) AS companies
         FROM postings p JOIN boards b ON b.id = p.board_id WHERE p.id = $1`, [id]);
    if (!p) throw new NotFound('No such posting');
    const cos = (p.companies ?? []).map((s) => s.split('|'));
    return {
      id: Number(p.id), title: p.title, url: httpUrl(p.url), location: p.location, workplace: p.workplace, platform: p.platform, token: p.token,
      firstSeen: p.first_seen, closedOn: p.closed_on, limit: p.facts?.limit ?? null,
      company: cos.map((c) => c[0]).join(', '), companyName: cos.map((c) => c[1]).join(' / '),
    };
  }

  /** Files the issue (or returns the one already filed for this role and reason). */
  async function report(session, input) {
    const reason = String(input?.reason ?? '');
    if (!Object.hasOwn(REASONS, reason)) throw new BadInput('Pick what is wrong with the listing');
    if (input.note !== undefined && typeof input.note !== 'string') throw new BadInput('note is text');
    const note = String(input.note ?? '').replace(/\r/g, '').trim().slice(0, 500);
    if (reason === 'other' && !note) throw new BadInput('Say what is wrong in the note');

    let job;
    if (input.id !== undefined && input.id !== null) {
      if (!/^\d{1,18}$/.test(String(input.id))) throw new BadInput('id is a posting id');
      job = await postingJob(String(input.id));
    } else {
      job = { title: clip(input.title, 200), url: httpUrl(input.url), company: /^[a-z0-9][a-z0-9-]{0,80}$/.test(input.company ?? '') ? input.company : '',
        companyName: clip(input.companyName, 120), location: clip(input.location, 200), workplace: clip(input.workplace, 40), source: clip(input.source, 40) };
      if (!job.title || !job.url) throw new BadInput('A role needs a title and a link to be reported');
    }
    const key = job.id ? `p:${job.id}` : `url:${job.url}`;
    const found = async () => (await db.query('SELECT issue_number AS number, issue_url AS url FROM listing_reports WHERE job_key = $1 AND reason = $2', [key, reason])).rows[0];
    const before = await found();
    if (before) return { issue: before, already: true };
    if (!configured) throw new Unavailable('Automatic reports are not set up on this server');

    const issue = issueFor(job, reason, note, { site });
    let res, data = null;
    try {
      res = await fetchFn(`https://api.github.com/repos/${repo}/issues`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'borderless-reports' },
        body: JSON.stringify(issue),
        signal: AbortSignal.timeout(15_000),
      });
      data = await res.json().catch(() => null);
    } catch (err) {
      log(`report: GitHub could not be reached: ${err.message}`);
      throw new Unavailable('GitHub could not be reached');
    }
    if (!res.ok || !data?.number) {
      log(`report: GitHub answered ${res.status}: ${String(data?.message ?? '').slice(0, 200)}`);
      throw new Unavailable(`GitHub refused the issue (${res.status})`);
    }
    await db.query(
      `INSERT INTO listing_reports (job_key, posting_id, reason, note, title, issue_number, issue_url, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (job_key, reason) DO NOTHING`,
      [key, job.id ?? null, reason, note, job.title, data.number, data.html_url, session?.userId ?? null]);
    return { issue: { number: data.number, url: data.html_url }, already: false };
  }

  return { report, configured };
}
