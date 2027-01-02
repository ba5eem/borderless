// The owner's sign-in and admin (milestone 6), loaded by sign-in.ts when it is needed. Visitors never need it: everything public works
// without signing in. The owner signs in with a code emailed to the address in the server's
// config; the session lives in an HttpOnly cookie this page cannot read.
//
// Signed in, the owner can rescan, add and remove companies, re-check a company's job board,
// correct worldwide labels, and save this browser's Claude worldwide checks to the server so
// no visitor pays for them again.

import { h, fmtDay, num, safeUrl } from './dom.ts';
import { confirmAction, promptInput } from './ask.ts';
import { api } from './sign-in.ts';
import { keepFocus } from './keepfocus.ts';
import { sure } from './sure.ts';
import type { Attrs, Kid } from './dom.ts';
import type { OwnerContext, Session, SignIn } from './sign-in.ts';
import type { ReviewQueue } from './owner/review.ts';
import type { AiLabel, CompanyFacts, Day, IsoTime, StatusError } from './types.ts';

export interface ScanJob { kind: string; company: string | null; startedAt: IsoTime }
/** A company's job board being looked for, or how that went. */
export interface BoardCheck {
  state: string; error?: string; warning?: string; at: IsoTime;
  boards?: { platform: string; token: string }[];
  page?: unknown;
  why?: string;
  scan?: { state: 'read'; seen: number; errors: number } | { state: 'waiting' } | { state: 'failed'; error: string };
}
/** How far what a button started has got, or how it went. */
export interface Outcome { state: 'busy' | 'done' | 'failed'; text: string }
export interface ActOptions<T> {
  /** Said at once, while the server is asked. */
  wait?: string;
  done?: string | ((r: T) => string);
  /** Loads the public list again: this changed it. */
  reload?: boolean;
  /** For work that goes on after the answer: how far it is, asked again with each reading of the overview. */
  follow?: (r: T) => () => Outcome;
}
export type Act = <T>(key: string, fn: () => Promise<T>, opts?: ActOptions<T>) => Promise<void>;
export interface ScanRunRow {
  id: number;
  day: Day;
  status: string;
  started_by: string;
  only_companies: string[] | null;
  started_at: IsoTime;
  finished_at: IsoTime | null;
  stats: { seen?: number; opened?: number; closed?: number; board_errors?: number; error?: string } | null;
}
export interface BoardProblem { platform: string; token: string; last_status: string | null; consecutive_errors: number; consecutive_empty: number; error: string | null; companies: string[] | null }
/** What the owner changed about one company. */
export interface CompanyChange {
  id: string;
  name: string | null;
  added: boolean;
  removed_at: IsoTime | null;
  worldwide: { status: string; confidence: string } | null;
  boards: { platform: string; token: string }[] | null;
  page: unknown;
  updated_at: IsoTime;
}
/** /api/admin/overview (scanner/src/admin.ts). */
export interface Overview {
  job: ScanJob | null;
  lastJob: (ScanJob & { finishedAt: IsoTime; error?: string; stats?: { seen?: number; board_errors?: number; page_errors?: number } | null }) | null;
  checks: Record<string, BoardCheck>;
  runs: ScanRunRow[];
  attention: BoardProblem[];
  edits: CompanyChange[];
  labels: Record<string, { labels: number; postings: number }>;
  log: { at: IsoTime; action: string; target: string | null }[];
  excluded: { id: string; name: string; website: string | null; excluded: string }[];
  /** How the MCP server does (scanner/src/mcp-counts.ts). */
  mcp?: { day: McpTool[]; month: McpTool[]; degraded: string[] };
}
interface McpTool { tool: string; calls: number; outcomes: Partial<Record<string, number>>; medianMs: number | null; p95Ms: number | null; over: boolean; meanBytes: number | null }
export type Admin = ReturnType<typeof createAdmin>;
type ReviewModule = typeof import('./owner/review.ts');
interface CompanyDraft { name: string; website: string; careers: string; jobs: string; status: string; evidence: string; note: string }
interface OwnerState extends Session {
  step: 'email' | 'code';
  email: string;
  note: string;
  overview: Overview | null;
  poll: ReturnType<typeof setTimeout> | null;
  review?: ReviewQueue | null;
  reviewUi?: ReviewModule | null;
  wasBusy?: boolean;
  addDraft?: CompanyDraft | null;
}

const STATUS_TEXT: Record<string, string> = {
  source_verified_worldwide: 'Source-verified worldwide',
  requires_verification: 'Requires verification',
  likely_region_restricted: 'Likely region-restricted',
};
const CONF_TEXT: Record<string, string> = { high: 'High: the company’s own careers page or job post', medium: 'Medium', low: 'Low', unverified: 'Unverified' };
const SCOPE_TEXT = { worldwide: 'Worldwide', regional: 'Regional', single_country: 'One country', onsite_or_hybrid: 'Office or hybrid', unclear: 'Not stated' };

/** What the re-check of a company's board has come to, in words (#570). Pure. */
export function checkOutcome(name: string, c: BoardCheck | null | undefined): Outcome {
  if (!c) return { state: 'failed', text: `The server no longer knows how this went: it was started again meanwhile. Look at ${name}, or press it again.` };
  if (c.state === 'checking') return { state: 'busy', text: `Looking for ${name}’s job board on its site…` };
  if (c.state === 'failed') return { state: 'failed', text: `The check failed: ${c.error ?? 'no reason given'}` };
  const boards = (c.boards ?? []).map((b) => `${b.platform}/${b.token}`).join(', ');
  const found = c.warning ?? (boards ? `Found ${boards}.` : c.page ? 'No job board found; its careers page is read instead.' : `No job board or careers page found${c.why ? `: ${c.why}` : ''}.`);
  const any = !!(boards || c.page), s = c.scan;
  if (c.state === 'scanning') return { state: 'busy', text: `${found} ${any ? 'Reading its roles…' : 'Finishing…'}` };
  const bad = !!c.warning || !any || s?.state === 'failed' || (s?.state === 'read' && s.errors > 0);
  const read = !any || !s ? '' : s.state === 'waiting' ? ' Another scan is running, so its roles are read by the next hourly one.' : s.state === 'failed' ? ` Reading its roles failed: ${s.error}`
    : s.errors ? ' Reading it failed again; the reason is with the board.' : ` ${num(s.seen)} role${s.seen === 1 ? '' : 's'} read.`;
  return { state: bad ? 'failed' : 'done', text: found + read };
}

/** What became of a scan the owner asked for: of one company, or of all (null). Another's scan says nothing about it. Pure. */
export function scanOutcome(o: Pick<Overview, 'job' | 'lastJob'> | null, company: string | null): Outcome {
  if (!o || o.job?.company === company) return { state: 'busy', text: 'Started. A full scan takes about 3 minutes.' };
  const l = o.lastJob;
  if (!l || l.company !== company) return { state: 'failed', text: 'It is not known how this went: the server was started again or went on with another scan. Look at “Scans” in Admin, or press it again.' };
  if (l.error) return { state: 'failed', text: l.error };
  const seen = l.stats?.seen, bad = (l.stats?.board_errors ?? 0) + (l.stats?.page_errors ?? 0), read = seen === undefined ? 'Done.' : `Done: ${num(seen)} role${seen === 1 ? '' : 's'} read.`;
  if (!bad) return { state: 'done', text: read };
  return company === null ? { state: 'done', text: `${read} ${num(bad)} job board${bad === 1 ? '' : 's'} or page${bad === 1 ? '' : 's'} could not be read.` } : { state: 'failed', text: 'Its job board could not be read.' };
}

export function createAdmin({ companyName, selectCompany, reloadPulse, uploadLabels, onChange, openResearch = null }: OwnerContext, { session, renderButton, check }: SignIn) {
  const O: OwnerState = Object.assign(session, { step: 'email', email: '', note: '', overview: null, poll: null } as const);
  const dialog = h('dialog', { class: 'settings owner-dlg', 'aria-label': 'Owner' });

  function open() {
    render();
    if (!dialog.open) dialog.showModal();
    if (O.signedIn) loadOverview();
  }
  dialog.addEventListener('close', () => {
    for (const [key, d] of doing) if (d.state !== 'busy' && !key.startsWith('co:')) doing.delete(key);
    gone.clear();
    if (pending()) return; // what was asked for from a company's panel is still told there
    clearTimeout(O.poll ?? undefined); O.poll = null;
  });

  const field = (id: string, label: string, input: Kid, hint?: string) => h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), input, hint ? h('span', { class: 'mut hint' }, hint) : null);
  // ---------- what a button does, said beside it (#570) ----------
  interface Doing extends Outcome { follow?: () => Outcome }
  /** By the key of its button: outlives every drawing of the dialog. */
  const doing = new Map<string, Doing>();
  const pending = () => [...doing.values()].some((d) => d.state === 'busy' && d.follow);
  const isBusy = (key: string) => doing.get(key)?.state === 'busy';
  let last = '';
  // The top of the dialog, which is always in view, says it when the button is no longer there. To a screen reader it says all of it.
  const live = h('p', { class: 'olive vh', role: 'status' }), title = h('h2', { class: 'h' });
  const headEl = h('div', { class: 'shead' }, title, live, h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close'));
  const head = (text: string) => { title.textContent = text; return headEl; };
  const beside = (root: ParentNode, key: string) => [...root.querySelectorAll<HTMLElement>('[data-says]')].filter((el) => el.dataset.says === key);
  const sayClass = (d?: Outcome) => `osay${d ? ` ${d.state}` : ''}`;
  function shout() {
    const d = doing.get(last), text = d?.text ?? '';
    if (live.textContent !== text) live.textContent = text;
    live.className = `olive${d && !beside(dialog, last).some((el) => el.checkVisibility()) ? ` ${d.state}` : ' vh'}`;
  }
  /** Says it where the button is, without drawing anything again. */
  function tell(key: string, d: Doing | null) {
    if (d) { doing.set(key, d); last = key; } else doing.delete(key);
    for (const el of beside(document, key)) { el.className = sayClass(d ?? undefined); el.textContent = d?.text ?? ''; }
    for (const b of document.querySelectorAll<HTMLElement>('[data-press]')) if (b.dataset.press === key) { if (d?.state === 'busy') b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
    shout();
  }
  /** Where the button with this key says what it does. */
  const says = (key: string) => { const d = doing.get(key); return h('span', { class: sayClass(d), 'data-says': key }, d?.text ?? ''); };
  /** A button that is pressed once at a time. Not `disabled`: it would lose the keyboard. */
  const press = (key: string, label: string, onclick: (() => unknown) | null, attrs: Attrs = {}) => h('button', { class: 'jb', type: onclick ? 'button' : 'submit', 'data-press': key, 'aria-disabled': isBusy(key) ? 'true' : null,
    onclick: (e: MouseEvent & { currentTarget: HTMLElement }) => { if (e.currentTarget.getAttribute('aria-disabled') === 'true') e.preventDefault(); else onclick?.(); }, ...attrs }, label);
  const say = (text: string) => { O.note = text; render(); };
  /** Runs an admin call for the button with this key, says how it goes beside it, and reloads what it changed. */
  const act: Act = async (key, fn, { wait = 'Working…', done = '', reload = true, follow } = {}) => {
    if (isBusy(key)) return;
    tell(key, { state: 'busy', text: wait });
    let ok = false;
    try {
      const r = await fn(), text = typeof done === 'function' ? done(r) : done;
      tell(key, follow ? { state: 'busy', text: wait, follow: follow(r) } : { state: 'done', text });
      ok = true;
    } catch (err) {
      const { status, message } = err as StatusError;
      if (status === 401) { O.signedIn = false; O.note = message; renderButton(); }
      tell(key, { state: 'failed', text: status ? message : `The server did not answer (${message}). Try again.` }); // what was typed stays, to be put right
    }
    // What was filled in is done with once it worked.
    if (dialog.open) refresh(ok ? partOf(key) : undefined);
    if (O.signedIn) void loadOverview();
    if (ok && reload) await reloadPulse().catch(() => {}); // it was done all the same
    onChange();
  };
  /** Follows the work on a company's board. */
  const board = (id: string, name: string, before = '') => () => {
    const c = O.overview?.checks, x = checkOutcome(name, c && Object.hasOwn(c, id) ? c[id] : null); // an id can be "constructor" (#471)
    return { ...x, text: before + x.text };
  };
  const scanned = (company: string | null = null): Outcome => scanOutcome(O.overview, company);

  // ---------- sign-in ----------
  function signInForm() {
    const noAccounts = h('p', { class: 'mut hint' }, 'Visitors don’t need an account: your watchlist, applications, stats and Claude key stay in this browser. To move them to another browser, use ⇅ Your data: Export everything here, then Import there.');
    if (O.me && !O.available) return h('section', null,
      h('p', null, 'Owner sign-in is off on this server. It is only for whoever runs the server, to rescan and edit companies; it turns on when ADMIN_EMAIL is set in the server config (see deploy/README.md). Signed in, the owner also gets owner-only tools such as HiringCafe search.'),
      noAccounts);
    const email = h('input', { id: 'o-email', class: 'inp', type: 'email', autocomplete: 'email', value: O.email, required: true });
    const code = h('input', { id: 'o-code', class: 'inp', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9](?:[\\s\\-]*[0-9]){11}', maxlength: '20', placeholder: '1234 5678 9012', title: '12 digits. Spaces and hyphens are fine.' });
    const ask = async (e: SubmitEvent) => {
      e.preventDefault();
      if (isBusy('sign')) return;
      tell('sign', { state: 'busy', text: 'Sending the code…' });
      O.email = email.value.trim();
      try {
        const r = await api<{ message: string }>('POST', '/api/auth/request', { email: O.email });
        tell('sign', null); O.step = 'code'; say(r.message);
        dialog.querySelector<HTMLInputElement>('#o-code')?.focus();
      } catch (err) { tell('sign', null); say((err as Error).message); }
    };
    const verify = async (e: SubmitEvent) => {
      e.preventDefault();
      if (isBusy('sign')) return;
      tell('sign', { state: 'busy', text: 'Signing in…' });
      try {
        await api('POST', '/api/auth/verify', { email: O.email, code: code.value.trim() });
        O.signedIn = true; O.step = 'email'; O.note = 'Signed in.';
        renderButton(); await check(); tell('sign', null); render(); loadOverview(); onChange();
      } catch (err) { tell('sign', null); say((err as Error).message); }
    };
    return h('section', null,
      h('p', { class: 'mut hint' }, 'Only the owner of this server has an account, to rescan and edit companies.'),
      noAccounts,
      O.step === 'email'
        ? h('form', { onsubmit: ask }, field('o-email', 'Email', email), press('sign', 'Email me a code', null, { class: 'sg on' }), says('sign'))
        : h('form', { onsubmit: verify }, h('p', null, 'Code sent to ', h('strong', null, O.email), ' if it may sign in.'), field('o-code', 'Code', code, '12 digits, from the newest email. It works once, for as long as the email says.'),
          h('div', { class: 'row' }, press('sign', 'Sign in', null, { class: 'sg on' }), h('button', { class: 'sg', type: 'button', onclick: () => { O.step = 'email'; say(''); } }, 'Use another address'), says('sign'))));
  }

  // ---------- admin ----------
  let asked = 0;
  async function loadOverview() {
    clearTimeout(O.poll ?? undefined);
    // An older answer may come after a newer one, and only an answer asked for after the button's own knows of its work.
    const n = ++asked, followed = [...doing].filter(([, d]) => d.state === 'busy' && d.follow);
    try {
      // The review queue (#144, #162) is an owner-only module, loaded once signed in.
      const got = await Promise.all([api<Overview>('GET', '/api/admin/overview'), api<ReviewQueue>('GET', '/api/admin/review').catch(() => null)]);
      O.reviewUi ??= await import('./owner/review.ts').catch(() => null);
      if (n !== asked) return;
      [O.overview, O.review] = got;
      tell('overview', null);
      for (const [key, d] of followed) {
        if (doing.get(key) !== d || !d.follow) continue;
        const now = d.follow();
        if (now.state !== d.state || now.text !== d.text) tell(key, { ...now, follow: d.follow });
      }
    } catch (err) {
      if (n !== asked) return;
      if ((err as StatusError).status === 401) { O.signedIn = false; O.note = (err as Error).message; renderButton(); } else tell('overview', { state: 'failed', text: `What is shown here may be old: ${(err as Error).message}` });
    }
    if (dialog.open) refresh();
    // Follow background work until it ends, then reload Pulse once.
    const busy = O.overview && (O.overview.job || Object.values(O.overview.checks).some((c) => c.state === 'checking' || c.state === 'scanning')
      || O.review?.culture?.job || O.review?.groups.some((g) => g.kind === 'employer' && g.cause === 'Being checked'));
    if (O.signedIn && ((busy && dialog.open) || pending())) { O.wasBusy = true; O.poll = setTimeout(loadOverview, 2500); } else if (O.wasBusy) { O.wasBusy = false; reloadPulse().then(onChange); }
  }

  const runText = (r: ScanRunRow) => {
    const s = r.stats ?? {};
    const scope = r.only_companies ? r.only_companies.map(companyName).join(', ') : 'everything';
    const what = r.status === 'done' ? `${num(s.seen ?? 0)} roles seen, +${s.opened ?? 0} / −${s.closed ?? 0}, ${s.board_errors ?? 0} board errors` : r.status === 'failed' ? `failed: ${s.error ?? ''}` : 'running…';
    return h('div', { class: 'arow' }, h('span', { class: 'm' }, r.day), h('span', null, `${r.started_by === 'owner' ? 'you' : 'scheduled'} · ${scope}`), h('span', { class: 'mut' }, what));
  };

  /** The owner's other tools, so they are found from here too (#254). */
  function toolsSection() {
    if (!openResearch) return null;
    return h('section', null, h('h3', { class: 'h' }, 'Job search services'),
      h('p', { class: 'mut hint' }, 'HiringCafe and the other providers, searched with your own Claude key. Finds go to Matches; new employers wait in Review below.'),
      h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: () => { dialog.close(); openResearch(); } }, '🔎 Open More job boards')));
  }

  function scanSection(o: Overview) {
    const job = o.job, last = o.lastJob;
    return h('section', null,
      h('h3', { class: 'h' }, 'Scans'),
      job ? h('p', null, h('span', { class: 'beat', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), ` Scanning ${job.company ? companyName(job.company) : 'everything'} since ${new Date(job.startedAt).toLocaleTimeString()}…`)
        : last ? h('p', { class: 'mut' }, `Last scan you started: ${last.company ? companyName(last.company) : 'everything'}, ${last.error ? 'failed: ' + last.error : 'done'}.`) : null,
      h('div', { class: 'row' }, press('rescan', 'Rescan everything', () => act('rescan', () => api('POST', '/api/admin/rescan', {}), { wait: 'Starting…', reload: false, follow: () => () => scanned() }), { class: 'sg on', ...(job ? { 'aria-disabled': 'true' } : {}) }), says('rescan'),
        h('span', { class: 'mut hint' }, 'The hourly scan runs anyway; this is for checking a fix now.')),
      h('div', { class: 'alist' }, o.runs.slice(0, 8).map(runText)));
  }

  /** Boards re-checked from here that need no attention any more: the row stays until the dialog closes, to say how it went. */
  const gone = new Map<string, { b: BoardProblem; at: number }>();
  const boardKey = (b: BoardProblem) => `${b.platform}/${b.token}`;
  function attentionSection(o: Overview) {
    const list = [...o.attention], still = new Set(list.map(boardKey));
    for (const [k, x] of gone) if (!still.has(k)) list.splice(x.at, 0, x.b);
    if (!list.length) return h('section', null, h('h3', { class: 'h' }, 'Boards needing attention'), h('p', { class: 'mut' }, 'None. Every board read cleanly last time.'));
    return h('section', null,
      h('h3', { class: 'h' }, `Boards needing attention · ${o.attention.length}`),
      h('p', { class: 'mut hint' }, 'Errors, suspiciously empty boards and lists that were cut short. Re-checking finds the company’s board again from its careers page.'),
      h('div', { class: 'alist' }, list.map((b, at) => h('div', { class: 'arow', 'data-scope': boardKey(b) },
        h('span', null, (b.companies ?? []).map((id) => h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(id); } }, companyName(id)))),
        h('span', { class: 'm', title: b.error ?? '' }, `${boardKey(b)} · ${still.has(boardKey(b)) ? `${b.last_status}${b.consecutive_errors ? ` ×${b.consecutive_errors}` : ''}` : 'no longer needs attention'}`),
        (b.companies ?? []).slice(0, 1).map((id) => {
          const key = `recheck:${boardKey(b)}`;
          return [press(key, 'Re-check board', () => { gone.set(boardKey(b), { b, at }); return act(key, () => api('POST', `/api/admin/companies/${encodeURIComponent(id)}/recheck`, {}), { wait: `Asking for a re-check of ${companyName(id)}…`, reload: false, follow: () => board(id, companyName(id)) }); }), says(key)];
        })))));
  }

  function addSection() {
    const d = O.addDraft ?? (O.addDraft = { name: '', website: '', careers: '', jobs: '', status: 'requires_verification', evidence: '', note: '' });
    const bind = (k: keyof CompanyDraft) => (e: Event & { target: HTMLInputElement | HTMLSelectElement }) => { d[k] = e.target.value; };
    const f = {
      name: h('input', { id: 'a-name', class: 'inp', required: true, value: d.name, oninput: bind('name') }),
      website: h('input', { id: 'a-site', class: 'inp', type: 'url', placeholder: 'https://', required: true, value: d.website, oninput: bind('website') }),
      careers: h('input', { id: 'a-careers', class: 'inp', type: 'url', placeholder: 'https://', value: d.careers, oninput: bind('careers') }),
      jobs: h('input', { id: 'a-jobs', class: 'inp', type: 'url', placeholder: 'e.g. https://jobs.ashbyhq.com/name', value: d.jobs, oninput: bind('jobs') }),
      status: h('select', { id: 'a-status', class: 'se', onchange: bind('status') }, Object.entries(STATUS_TEXT).map(([v, t]) => h('option', { value: v, selected: v === d.status }, t))),
      evidence: h('input', { id: 'a-ev', class: 'inp', type: 'url', placeholder: 'Where it says they hire worldwide', value: d.evidence, oninput: bind('evidence') }),
      note: h('input', { id: 'a-note', class: 'inp', value: d.note, oninput: bind('note') }),
    };
    const submit = (e: SubmitEvent) => {
      e.preventDefault();
      const name = f.name.value;
      act('add', () => api<{ id: string }>('POST', '/api/admin/companies', { name, website: f.website.value, careers_url: f.careers.value, jobs_url: f.jobs.value, status: f.status.value, evidence_url: f.evidence.value, note: f.note.value }),
        { wait: `Adding ${name}…`, follow: (r) => { O.addDraft = null; return board(r.id, name, `Added ${name}. `); } });
    };
    return h('section', null,
      h('h3', { class: 'h' }, 'Add a company'),
      h('form', { onsubmit: submit },
        h('div', { class: 'two' }, field('a-name', 'Name', f.name), field('a-site', 'Website', f.website)),
        h('div', { class: 'two' }, field('a-careers', 'Careers page', f.careers), field('a-jobs', 'Job board URL', f.jobs, 'Optional; found from the careers page otherwise.')),
        h('div', { class: 'two' }, field('a-status', 'Worldwide status', f.status), field('a-ev', 'Evidence URL', f.evidence)),
        field('a-note', 'Note', f.note),
        h('div', { class: 'row' }, press('add', 'Add and find its job board', null, { class: 'sg on' }), says('add'))));
  }

  function editsSection(o: Overview) {
    if (!o.edits.length) return null;
    return h('section', null,
      h('h3', { class: 'h' }, 'Your changes'),
      h('div', { class: 'alist' }, o.edits.map((e) => {
        const check = Object.hasOwn(o.checks, e.id) ? o.checks[e.id] : null; // an id can be "constructor" (#471)
        const bits = [
          e.added ? 'added' : null,
          e.removed_at ? `removed ${fmtDay(String(e.removed_at))}` : null,
          e.worldwide ? `checked: ${STATUS_TEXT[e.worldwide.status] ?? e.worldwide.status}, ${e.worldwide.confidence}` : null,
          e.boards ? (e.boards.length ? `board ${e.boards.map((b) => `${b.platform}/${b.token}`).join(', ')}` : e.page ? 'careers page only' : 'no board found') : null,
          check && check.state !== 'done' ? (check.state === 'failed' ? `check failed: ${check.error}` : `${check.state}…`) : null,
          check?.warning ?? null,
        ].filter(Boolean).join(' · ');
        const id = encodeURIComponent(e.id);
        return h('div', { class: 'arow', 'data-scope': e.id },
          e.removed_at ? h('span', null, e.name ?? e.id) : h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(e.id); } }, e.name ?? e.id),
          h('span', { class: 'mut' }, bits),
          h('span', { class: 'acts' },
            e.removed_at ? press(`restore:${e.id}`, 'Restore', () => act(`restore:${e.id}`, () => api('POST', `/api/admin/companies/${id}/restore`, {}), { wait: 'Restoring…', done: `Restored ${e.name ?? e.id}.` })) : null,
            e.worldwide ? press(`undo:${e.id}`, 'Undo check', () => act(`undo:${e.id}`, () => api('POST', `/api/admin/companies/${id}/worldwide-clear`, {}), { wait: 'Undoing…', done: 'Your check was undone; the original evidence shows again.' })) : null),
          says(`restore:${e.id}`), says(`undo:${e.id}`));
      })));
  }

  // Companies Borderless leaves out by rule or by hand (scanner/src/curate.ts, data/company_exclusions.json).
  function excludedSection(o: Overview) {
    if (!o.excluded?.length) return null;
    const by: Record<string, Overview['excluded']> = {};
    for (const c of o.excluded) (by[c.excluded] ??= []).push(c);
    return h('section', null,
      h('h3', { class: 'h' }, `Left out · ${o.excluded.length}`),
      h('p', { class: 'mut hint' }, 'Hybrid companies, companies with no job board or careers page, and companies listed in data/company_exclusions.json. They are not scanned or shown. A company comes back by itself once the weekly re-check finds its job board or careers page; to force it, add a board in data/job_board_overrides.json.'),
      Object.entries(by).map(([why, list]) => h('details', null, h('summary', null, `${why} · ${list.length}`),
        h('p', { class: 'mut' }, list.map((c, i) => [i ? ', ' : '', safeUrl(c.website) ? h('a', { href: safeUrl(c.website), target: '_blank', rel: 'noopener noreferrer' }, c.name) : c.name])))));
  }

  /** The MCP server in totals: nothing about who asked or what is counted. */
  function mcpSection(o: Overview) {
    if (!o.mcp) return null;
    const { day, month, degraded } = o.mcp, TOOL: Record<string, string> = { door: 'Turned away before a tool', unknown: 'A tool that does not exist' };
    const ENDED: [string, string][] = [['failed', 'failed'], ['busy', 'told “busy”'], ['limited', 'over the limit of their address'], ['refused', 'refused with a reason'], ['arguments', 'wrong arguments']];
    const line = (t: McpTool) => h('p', null, h('b', null, TOOL[t.tool] ?? t.tool), ` ${num(t.calls)} call${t.calls === 1 ? '' : 's'}`,
      t.medianMs === null || t.p95Ms === null ? '' : ` · half within about ${num(t.medianMs)} ms, 95% within ${t.over ? 'more than' : 'about'} ${num(t.p95Ms)} ms`,
      t.meanBytes === null ? '' : ` · ${num(Math.max(1, Math.round(t.meanBytes / 1024)))} KB each`,
      ENDED.filter(([k]) => t.outcomes[k]).map(([k, text]) => ` · ${num(t.outcomes[k] ?? 0)} ${text}`));
    const span = (title: string, list: McpTool[]) => [h('p', { class: 'mut' }, title), list.length ? list.map(line) : h('p', null, 'No calls.')];
    return h('section', null,
      h('h3', { class: 'h' }, `MCP server${degraded.length ? ' · degraded' : ''}`),
      degraded.length ? h('p', { class: 'snote' }, `In each of the last three hours with 20 calls or more, ${degraded.join(', and ')}. What to do: `, h('a', { href: '/ai-infrastructure#mcp-server' }, 'How it works')) : null,
      h('p', { class: 'mut hint' }, 'Totals by hour, up to a minute old. What was asked, and by whom, is not counted.'),
      span('Last 24 hours', day), h('details', null, h('summary', null, 'Last 30 days'), span('Since the counting began, at most 30 days', month)));
  }

  const reviewSection = () => (O.review && O.reviewUi ? O.reviewUi.reviewSection(O.review, {
    api, act, press, says, board, queue: () => O.review, selectCompany, field, STATUS_TEXT, CONF_TEXT, close: () => dialog.close(), rerender: () => refresh('review'),
  }) : null);

  function labelsSection(o: Overview) {
    const L = o.labels;
    const save = () => act('labels', uploadLabels, { wait: 'Saving this browser’s worldwide checks…', reload: false,
      done: (r) => (r.received ? `Sent ${num(r.received)} checks; ${num(r.saved)} were new to the server.` : 'Nothing to send: the server already has every check made in this browser.') });
    return h('section', null,
      h('h3', { class: 'h' }, 'Worldwide labels on the server'),
      h('p', { class: 'mut hint' }, 'Checks your browser makes with Claude are saved here while you are signed in, so visitors get them free. Your own corrections win over Claude’s.'),
      h('p', null, `${num(L.claude?.postings ?? 0)} roles checked by Claude · ${num(L.owner?.postings ?? 0)} corrected by you`),
      h('div', { class: 'row' }, press('labels', 'Send every check in this browser', save, { class: 'sg' }), says('labels')));
  }

  function accountSection() {
    const s = O.me?.sessions ?? [];
    const finishSignOut = (msg: string) => {
      clearTimeout(O.poll ?? undefined); O.poll = null; O.wasBusy = false;
      O.signedIn = false; O.overview = null; doing.clear(); shout(); renderButton(); say(msg); onChange();
    };
    const signOut = async (path: string, msg: string) => { if (isBusy('out')) return; tell('out', { state: 'busy', text: 'Signing out…' }); await api('POST', path, {}).catch(() => {}); finishSignOut(msg); };
    return h('section', null,
      h('h3', { class: 'h' }, 'Sessions'),
      h('div', { class: 'alist' }, s.map((x) => h('div', { class: 'arow' }, h('span', null, x.agent || 'Browser', x.id === O.me?.session?.id ? h('span', { class: 'mut' }, ' (this one)') : null),
        h('span', { class: 'mut' }, `signed in ${fmtDay(String(x.created_at))}, last seen ${fmtDay(String(x.last_seen_at))}`)))),
      h('div', { class: 'row' },
        press('out', 'Sign out', () => signOut('/api/auth/signout', 'Signed out.'), { class: 'sg' }),
        press('out', 'Sign out everywhere', async () => { if (await confirmAction('Sign out on every device?', { yes: 'Sign out everywhere' })) await signOut('/api/auth/signout-everywhere', 'Signed out everywhere.'); }, { class: 'sg' }), says('out')));
  }

  function logSection(o: Overview) {
    if (!o.log.length) return null;
    return h('section', null, h('h3', { class: 'h' }, 'Recent changes'),
      h('div', { class: 'alist' }, o.log.slice(0, 12).map((l) => h('div', { class: 'arow' }, h('span', { class: 'm' }, new Date(l.at).toLocaleString()), h('span', null, l.action.replace(/_/g, ' ')), h('span', { class: 'mut' }, l.target ?? '')))));
  }

  /** The parts of the dialog from top to bottom, by name: null where there is nothing to show. */
  function parts(): Record<string, HTMLElement | null> {
    const o = O.overview;
    return {
      head: head(O.signedIn ? 'Owner admin' : 'Owner sign-in'),
      note: O.note ? h('p', { class: 'snote', role: 'status' }, O.note) : null,
      ...(!O.signedIn ? { signIn: signInForm() }
        : !o ? { loading: h('section', null, h('p', { class: 'mut' }, 'Loading…')) }
          : { tools: toolsSection(), scans: scanSection(o), review: reviewSection(), attention: attentionSection(o), add: addSection(), edits: editsSection(o), excluded: excludedSection(o), labels: labelsSection(o), mcp: mcpSection(o), log: logSection(o), account: accountSection() }),
    };
  }
  /** What is on show: each part, and how it looked when it was made. */
  let shown: Record<string, { el: HTMLElement; html: string } | null> = {};
  function render() {
    shown = Object.fromEntries(Object.entries(parts()).map(([k, el]) => [k, el && { el, html: el.outerHTML }]));
    keepFocus([dialog], () => dialog.replaceChildren(h('div', { class: 'sform' }, Object.values(shown).map((x) => x?.el))));
    shout();
  }
  /** The part the button with this key is in. */
  const partOf = (key: string) => Object.keys(shown).find((k) => { const x = shown[k]; return !!x && beside(x.el, key).length > 0; });
  /** Draws, and keeps what you look at where it is: the button pressed last, or else the first part in view. */
  function steady(draw: () => void) {
    const top = dialog.getBoundingClientRect().top + headEl.offsetHeight, seen = (el: Element | undefined) => { const r = el?.getBoundingClientRect(); return !!r && r.height > 0 && r.bottom > top && r.top < innerHeight; };
    const button = () => [...dialog.querySelectorAll<HTMLElement>('[data-press]')].find((b) => b.dataset.press === last), part = Object.keys(shown).find((k) => k !== 'head' && seen(shown[k]?.el));
    const at = seen(button()) ? button : () => (part ? shown[part]?.el : undefined), was = at()?.getBoundingClientRect().top;
    keepFocus([dialog], draw);
    const now = at();
    if (was !== undefined && now?.isConnected) dialog.scrollTop += now.getBoundingClientRect().top - was;
  }
  const changed = (x: Element) => (x instanceof HTMLSelectElement ? [...x.options].some((y) => y.selected !== y.defaultSelected) : (x as HTMLInputElement | HTMLTextAreaElement).value !== (x as HTMLInputElement | HTMLTextAreaElement).defaultValue);
  /** A form in it is open, has the focus or holds something typed. */
  const inUse = (el: HTMLElement) => !!el.querySelector('details.otools[open], input:focus, select:focus, textarea:focus') || [...el.querySelectorAll('input, select, textarea')].some(changed);
  /**
   * Shows what is new without touching the rest (#493): while a scan runs this comes every 2.5 seconds, and a
   * form must not close or lose its text. A part that is in use waits until it is not, unless it is `over`: its form was sent.
   */
  function refresh(over?: string) { steady(() => redraw(over)); shout(); }
  function redraw(over?: string) {
    const next = parts();
    if (Object.keys(next).join() !== Object.keys(shown).join()) return render(); // signed in or out, or loaded just now
    let before: HTMLElement | null = null;
    for (const [k, el] of Object.entries(next)) {
      const was = shown[k], html = el?.outerHTML;
      if (el && el === was?.el) { before = el; continue; } // the head, which stays
      if (k === over ? was?.el.outerHTML !== html || (was && inUse(was.el)) : was?.html !== html && was?.el.outerHTML !== html && !(was && inUse(was.el))) {
        if (el && was) was.el.replaceWith(el);
        else if (el) sure(before, 'the part above it').after(el); // the head is always there
        else was?.el.remove();
        shown[k] = el && html !== undefined ? { el, html } : null;
      }
      before = shown[k]?.el ?? before;
    }
  }

  // ---------- tools in the company panel and the posting dialog ----------
  /** The owner's tools for one company, or null for visitors. */
  function companyTools(c: Pick<CompanyFacts, 'id' | 'name' | 'status' | 'conf' | 'ownerCheck'>) {
    if (!O.signedIn) return null;
    const id = encodeURIComponent(c.id);
    const f = {
      status: h('select', { class: 'se', id: 'w-status' }, Object.entries(STATUS_TEXT).map(([v, t]) => h('option', { value: v, selected: v === c.status }, t))),
      conf: h('select', { class: 'se', id: 'w-conf' }, Object.entries(CONF_TEXT).map(([v, t]) => h('option', { value: v, selected: v === (c.conf ?? 'low') }, t))),
      ev: h('input', { class: 'inp', id: 'w-ev', type: 'url', placeholder: 'Careers page or job post that says so' }),
      quote: h('input', { class: 'inp', id: 'w-quote', placeholder: 'The words that decide it' }),
      note: h('input', { class: 'inp', id: 'w-note' }),
    };
    const check = h('details', { class: 'otools' }, h('summary', null, 'Check worldwide status'),
      h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); act(`co:check:${c.id}`, () => api('POST', `/api/admin/companies/${id}/worldwide`, { status: f.status.value, confidence: f.conf.value, evidence_url: f.ev.value, quote: f.quote.value, note: f.note.value }), { wait: 'Saving…', done: `Saved your check of ${c.name}.` }); } },
        h('div', { class: 'two' }, field('w-status', 'Status', f.status), field('w-conf', 'Confidence', f.conf)),
        field('w-ev', 'Evidence URL', f.ev), field('w-quote', 'Quote', f.quote), field('w-note', 'Note', f.note),
        h('div', { class: 'row' }, press(`co:check:${c.id}`, 'Save check', null, { class: 'sg on' }),
          c.ownerCheck ? press(`co:check:${c.id}`, 'Undo my check', () => act(`co:check:${c.id}`, () => api('POST', `/api/admin/companies/${id}/worldwide-clear`, {}), { wait: 'Undoing…', done: 'Your check was undone.' }), { class: 'sg' }) : null)));
    const showDialog = () => { render(); if (!dialog.open) dialog.showModal(); };
    return h('section', { class: 'owner' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Owner'), c.ownerCheck ? h('span', { class: 'tag real' }, `Checked ${fmtDay(c.ownerCheck.on)}`) : null),
      h('div', { class: 'row' },
        press(`co:rescan:${c.id}`, 'Rescan', () => { showDialog(); return act(`co:rescan:${c.id}`, () => api('POST', '/api/admin/rescan', { company: c.id }), { wait: `Rescanning ${c.name}…`, reload: false, follow: () => () => { const x = scanned(c.id); return { ...x, text: x.state === 'busy' ? `Rescanning ${c.name}…` : `${c.name}: ${x.text}` }; } }); }),
        press(`co:recheck:${c.id}`, 'Re-check job board', () => { showDialog(); return act(`co:recheck:${c.id}`, () => api('POST', `/api/admin/companies/${id}/recheck`, {}), { wait: `Looking for ${c.name}’s job board again…`, reload: false, follow: () => board(c.id, c.name, `${c.name}: `) }); }),
        press(`co:remove:${c.id}`, 'Remove', async () => { const why = await promptInput(`Remove ${c.name} from Borderless?`, { detail: 'Its history is kept and you can restore it from Admin.', label: 'Reason (optional)', yes: 'Remove' }); if (why === null) return; open(); await act(`co:remove:${c.id}`, () => api('POST', `/api/admin/companies/${id}/remove`, { reason: why }), { wait: `Removing ${c.name}…`, done: `Removed ${c.name}. Restore it below under “Your changes”.` }); })),
      ['rescan', 'recheck', 'remove', 'check'].map((k) => says(`co:${k}:${c.id}`)),
      check);
  }

  /** The owner's correction form for one posting's worldwide label, or null for visitors. */
  function postingTools(postingId: number, label: Partial<AiLabel> | null | undefined, onSaved?: () => unknown) {
    if (!O.signedIn) return null;
    const f = {
      scope: h('select', { class: 'se', id: 'l-scope' }, Object.entries(SCOPE_TEXT).map(([v, t]) => h('option', { value: v, selected: v === (label?.scope ?? 'unclear') }, t))),
      regions: h('input', { class: 'inp', id: 'l-regions', value: (label?.regions ?? []).join(', '), placeholder: 'e.g. United States, Canada' }),
      tz: h('input', { class: 'inp', id: 'l-tz', value: label?.timezone ?? '' }),
      evidence: h('input', { class: 'inp', id: 'l-ev', value: label?.evidence ?? '' }),
      note: h('input', { class: 'inp', id: 'l-note' }),
    };
    const msg = h('span', { class: 'mut', role: 'status' });
    let busy = false;
    const run = async (fn: () => Promise<unknown>, text: string) => {
      if (busy) return;
      busy = true; msg.textContent = 'Saving…';
      try { await fn(); msg.textContent = text; await onSaved?.(); } catch (err) { msg.textContent = (err as Error).message; } finally { busy = false; }
    };
    return h('details', { class: 'otools' }, h('summary', null, label?.source === 'owner' ? 'Your correction of where this role can be done from' : 'Correct where this role can be done from'),
      h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); run(() => api('POST', `/api/admin/postings/${postingId}/label`, { scope: f.scope.value, regions: f.regions.value.split(',').map((x) => x.trim()).filter(Boolean), timezone: f.tz.value, evidence: f.evidence.value, note: f.note.value }), 'Saved. Visitors see your label from now on.'); } },
        h('div', { class: 'two' }, field('l-scope', 'Where', f.scope), field('l-regions', 'Countries or regions', f.regions)),
        h('div', { class: 'two' }, field('l-tz', 'Hours', f.tz), field('l-ev', 'Evidence', f.evidence)),
        field('l-note', 'Note', f.note),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Save label'),
          label?.source === 'owner' ? h('button', { class: 'sg', type: 'button', onclick: () => run(() => api('POST', `/api/admin/postings/${postingId}/label-clear`, {}), 'Your label was removed.') }, 'Remove my label') : null, msg)));
  }

  /** Adds an employer from an application you typed in (#408). → its id */
  async function addCompany(x: { name: string; website?: string; careers?: string }): Promise<string> {
    const { id } = await api<{ id: string }>('POST', '/api/admin/companies', { name: x.name, website: x.website, careers_url: x.careers ?? '' });
    await reloadPulse().catch(() => {}); // it is added all the same
    return id;
  }
  return { dialog, open, companyTools, postingTools, addCompany };
}
