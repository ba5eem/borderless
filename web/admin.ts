// The owner's sign-in and admin (milestone 6). Visitors never need it: everything public works
// without signing in. The owner signs in with a code emailed to the address in the server's
// config; the session lives in an HttpOnly cookie this page cannot read.
//
// Signed in, the owner can rescan, add and remove companies, re-check a company's job board,
// correct worldwide labels, and save this browser's Claude worldwide checks to the server so
// no visitor pays for them again.

import { h, fmtDay, num, safeUrl } from './dom.ts';
import { confirmAction, promptInput } from './ask.ts';
import type { Kid } from './dom.ts';
import type { ReviewContext, ReviewQueue } from './owner/review.ts';
import type { AiLabel, CompanyFacts, Day, IsoTime, StatusError } from './types.ts';

/** One of the owner's sign-ins. */
export interface OwnerSession { id: string; created_at: IsoTime; last_seen_at: IsoTime; expires_at: IsoTime; agent: string | null }
/** /api/auth/me: signed out, only `available` comes with it. */
export interface Me { signedIn: boolean; available?: boolean; session?: { id: string }; sessions?: OwnerSession[] }
export interface ScanJob { kind: string; company: string | null; startedAt: IsoTime }
/** A company's job board being looked for, or how that went. */
export interface BoardCheck { state: string; error?: string; warning?: string; at: IsoTime }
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
  lastJob: (ScanJob & { finishedAt: IsoTime; error?: string }) | null;
  checks: Record<string, BoardCheck>;
  runs: ScanRunRow[];
  attention: BoardProblem[];
  edits: CompanyChange[];
  labels: Record<string, { labels: number; postings: number }>;
  log: { at: IsoTime; action: string; target: string | null }[];
  excluded: { id: string; name: string; website: string | null; excluded: string }[];
}
export interface OwnerContext {
  companyName: (id: string) => string;
  selectCompany: (id: string) => void;
  reloadPulse: () => Promise<unknown>;
  uploadLabels: () => Promise<{ received: number; saved: number }>;
  onChange: () => void;
  openResearch?: (() => void) | null;
}
export type Owner = ReturnType<typeof createOwner>;
type ReviewModule = typeof import('./owner/review.ts');
interface CompanyDraft { name: string; website: string; careers: string; jobs: string; status: string; evidence: string; note: string }
interface OwnerState {
  signedIn: boolean;
  available: boolean;
  me: Me | null;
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

async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) {
    const err = new Error(data?.error ?? `HTTP ${r.status}`);
    (err as StatusError).status = r.status;
    throw err;
  }
  return data;
}

export function createOwner({ companyName, selectCompany, reloadPulse, uploadLabels, onChange, openResearch = null }: OwnerContext) {
  const O: OwnerState = { signedIn: false, available: false, me: null, step: 'email', email: '', note: '', overview: null, poll: null };
  const button = h('button', { class: 'sg sm owner-btn', title: 'Owner sign-in' });
  const dialog = h('dialog', { class: 'settings', 'aria-label': 'Owner' });

  function renderButton() {
    button.textContent = O.signedIn ? 'Admin' : 'Sign in';
    button.title = O.signedIn ? 'Owner admin' : 'Owner sign-in (only the owner has an account)';
    button.classList.toggle('on', O.signedIn);
    // Visitors have no accounts, so a server without owner sign-in shows no button at all.
    button.hidden = !O.signedIn && O.me != null && !O.available && location.hash !== '#owner';
  }
  button.addEventListener('click', () => open());

  async function init() {
    try {
      O.me = await api<Me>('GET', '/api/auth/me');
      O.signedIn = !!O.me.signedIn;
      O.available = O.me.available !== false;
    } catch { O.signedIn = false; }
    renderButton();
    if (location.hash === '#owner') open();
    return O.signedIn;
  }

  function open() {
    render();
    if (!dialog.open) dialog.showModal();
    if (O.signedIn) loadOverview();
  }
  dialog.addEventListener('close', () => { clearTimeout(O.poll!); O.poll = null; });

  const field = (id: string, label: string, input: Kid, hint?: string) => h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), input, hint ? h('span', { class: 'mut hint' }, hint) : null);
  const head = (title: string) => h('div', { class: 'shead' }, h('h2', { class: 'h' }, title), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close'));
  const say = (text: string) => { O.note = text; render(); };
  /** Runs an admin call, showing what happened, and reloads what it changed. */
  const act = async <T>(fn: () => Promise<T>, done?: string | ((r: T) => string), { reload = true } = {}) => {
    let failed = false;
    try {
      const r = await fn();
      O.note = typeof done === 'function' ? done(r) : done!;
      if (reload) await reloadPulse();
    } catch (err) {
      if ((err as StatusError).status === 401) { O.signedIn = false; renderButton(); }
      O.note = (err as Error).message;
      failed = true; // what was typed stays, to be put right
    }
    if (dialog.open) { if (failed) refresh(); else render(); if (O.signedIn) loadOverview(); }
    onChange();
  };

  // ---------- sign-in ----------
  function signInForm() {
    const noAccounts = h('p', { class: 'mut hint' }, 'Visitors don’t need an account: your watchlist, applications, stats and Claude key stay in this browser. To move them to another browser, use ⇅ Your data: Export everything here, then Import there.');
    if (O.me && !O.available) return [h('section', null,
      h('p', null, 'Owner sign-in is off on this server. It is only for whoever runs the server, to rescan and edit companies; it turns on when ADMIN_EMAIL is set in the server config (see deploy/README.md). Signed in, the owner also gets owner-only tools such as HiringCafe search.'),
      noAccounts)];
    const email = h('input', { id: 'o-email', class: 'inp', type: 'email', autocomplete: 'email', value: O.email, required: true });
    const code = h('input', { id: 'o-code', class: 'inp', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9](?:[\\s\\-]*[0-9]){11}', maxlength: '20', placeholder: '1234 5678 9012', title: '12 digits. Spaces and hyphens are fine.' });
    const ask = async (e: SubmitEvent) => {
      e.preventDefault();
      O.email = email.value.trim();
      try {
        const r = await api<{ message: string }>('POST', '/api/auth/request', { email: O.email });
        O.step = 'code'; say(r.message);
        dialog.querySelector<HTMLInputElement>('#o-code')?.focus();
      } catch (err) { say((err as Error).message); }
    };
    const verify = async (e: SubmitEvent) => {
      e.preventDefault();
      try {
        await api('POST', '/api/auth/verify', { email: O.email, code: code.value.trim() });
        O.signedIn = true; O.step = 'email'; O.note = 'Signed in.';
        renderButton(); await init(); render(); loadOverview(); onChange();
      } catch (err) { say((err as Error).message); }
    };
    return [h('section', null,
      h('p', { class: 'mut hint' }, 'Only the owner of this server has an account, to rescan and edit companies.'),
      noAccounts,
      O.step === 'email'
        ? h('form', { onsubmit: ask }, field('o-email', 'Email', email), h('button', { class: 'sg on', type: 'submit' }, 'Email me a code'))
        : h('form', { onsubmit: verify }, h('p', null, 'Code sent to ', h('strong', null, O.email), ' if it may sign in.'), field('o-code', 'Code', code, '12 digits, from the newest email. It works once, for as long as the email says.'),
          h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Sign in'), h('button', { class: 'sg', type: 'button', onclick: () => { O.step = 'email'; say(''); } }, 'Use another address'))))];
  }

  // ---------- admin ----------
  async function loadOverview() {
    clearTimeout(O.poll!);
    try {
      // The review queue (#144, #162) is an owner-only module, loaded once signed in.
      [O.overview, O.review] = await Promise.all([api<Overview>('GET', '/api/admin/overview'), api<ReviewQueue>('GET', '/api/admin/review').catch(() => null)]);
      O.reviewUi ??= await import('./owner/review.ts').catch(() => null);
    } catch (err) {
      if ((err as StatusError).status === 401) { O.signedIn = false; renderButton(); }
      O.note = (err as Error).message;
    }
    if (dialog.open) refresh();
    // Follow background work until it ends, then reload Pulse once.
    const busy = O.overview && (O.overview.job || Object.values(O.overview.checks).some((c) => c.state === 'checking' || c.state === 'scanning')
      || O.review?.culture?.job || O.review?.groups.some((g) => g.kind === 'employer' && g.cause === 'Being checked'));
    if (busy && dialog.open) { O.wasBusy = true; O.poll = setTimeout(loadOverview, 2500); } else if (O.wasBusy) { O.wasBusy = false; reloadPulse().then(onChange); }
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
      h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', disabled: !!job, onclick: () => act(() => api('POST', '/api/admin/rescan', {}), 'Full scan started. It takes about 3 minutes.', { reload: false }) }, 'Rescan everything'),
        h('span', { class: 'mut hint' }, 'The hourly scan runs anyway; this is for checking a fix now.')),
      h('div', { class: 'alist' }, o.runs.slice(0, 8).map(runText)));
  }

  function attentionSection(o: Overview) {
    if (!o.attention.length) return h('section', null, h('h3', { class: 'h' }, 'Boards needing attention'), h('p', { class: 'mut' }, 'None. Every board read cleanly last time.'));
    return h('section', null,
      h('h3', { class: 'h' }, `Boards needing attention · ${o.attention.length}`),
      h('p', { class: 'mut hint' }, 'Errors, suspiciously empty boards and lists that were cut short. Re-checking finds the company’s board again from its careers page.'),
      h('div', { class: 'alist' }, o.attention.map((b) => h('div', { class: 'arow' },
        h('span', null, (b.companies ?? []).map((id) => h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(id); } }, companyName(id)))),
        h('span', { class: 'm', title: b.error ?? '' }, `${b.platform}/${b.token} · ${b.last_status}${b.consecutive_errors ? ` ×${b.consecutive_errors}` : ''}`),
        (b.companies ?? []).slice(0, 1).map((id) => h('button', { class: 'jb', type: 'button', onclick: () => act(() => api('POST', `/api/admin/companies/${encodeURIComponent(id)}/recheck`, {}), `Re-checking ${companyName(id)}…`, { reload: false }) }, 'Re-check board'))))));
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
      act(() => api<{ id: string }>('POST', '/api/admin/companies', { name, website: f.website.value, careers_url: f.careers.value, jobs_url: f.jobs.value, status: f.status.value, evidence_url: f.evidence.value, note: f.note.value }),
        (r) => { O.addDraft = null; return `Added ${name} (${r.id}). Looking for its job board…`; });
    };
    return h('section', null,
      h('h3', { class: 'h' }, 'Add a company'),
      h('form', { onsubmit: submit },
        h('div', { class: 'two' }, field('a-name', 'Name', f.name), field('a-site', 'Website', f.website)),
        h('div', { class: 'two' }, field('a-careers', 'Careers page', f.careers), field('a-jobs', 'Job board URL', f.jobs, 'Optional; found from the careers page otherwise.')),
        h('div', { class: 'two' }, field('a-status', 'Worldwide status', f.status), field('a-ev', 'Evidence URL', f.evidence)),
        field('a-note', 'Note', f.note),
        h('button', { class: 'sg on', type: 'submit' }, 'Add and find its job board')));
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
        return h('div', { class: 'arow' },
          e.removed_at ? h('span', null, e.name ?? e.id) : h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(e.id); } }, e.name ?? e.id),
          h('span', { class: 'mut' }, bits),
          h('span', { class: 'acts' },
            e.removed_at ? h('button', { class: 'jb', type: 'button', onclick: () => act(() => api('POST', `/api/admin/companies/${id}/restore`, {}), `Restored ${e.name ?? e.id}.`) }, 'Restore') : null,
            e.worldwide ? h('button', { class: 'jb', type: 'button', onclick: () => act(() => api('POST', `/api/admin/companies/${id}/worldwide-clear`, {}), 'Your check was undone; the original evidence shows again.') }, 'Undo check') : null));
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

  const reviewSection = () => (O.review && O.reviewUi ? O.reviewUi.reviewSection(O.review, {
    api, act, companyName, selectCompany, field, STATUS_TEXT, CONF_TEXT, close: () => dialog.close(), rerender: render,
  } as ReviewContext) : null);

  function labelsSection(o: Overview) {
    const L = o.labels;
    const save = async () => {
      say('Saving this browser’s worldwide checks…');
      try {
        const r = await uploadLabels();
        say(r.received ? `Sent ${num(r.received)} checks; ${num(r.saved)} were new to the server.` : 'Nothing to send: the server already has every check made in this browser.');
      } catch (err) { say((err as Error).message); }
      loadOverview();
    };
    return h('section', null,
      h('h3', { class: 'h' }, 'Worldwide labels on the server'),
      h('p', { class: 'mut hint' }, 'Checks your browser makes with Claude are saved here while you are signed in, so visitors get them free. Your own corrections win over Claude’s.'),
      h('p', null, `${num(L.claude?.postings ?? 0)} roles checked by Claude · ${num(L.owner?.postings ?? 0)} corrected by you`),
      h('button', { class: 'sg', type: 'button', onclick: save }, 'Send every check in this browser'));
  }

  function accountSection() {
    const s = O.me?.sessions ?? [];
    const finishSignOut = (msg: string) => {
      clearTimeout(O.poll!); O.poll = null; O.wasBusy = false;
      O.signedIn = false; O.overview = null; renderButton(); say(msg); onChange();
    };
    return h('section', null,
      h('h3', { class: 'h' }, 'Sessions'),
      h('div', { class: 'alist' }, s.map((x) => h('div', { class: 'arow' }, h('span', null, x.agent || 'Browser', x.id === O.me!.session?.id ? h('span', { class: 'mut' }, ' (this one)') : null),
        h('span', { class: 'mut' }, `signed in ${fmtDay(String(x.created_at))}, last seen ${fmtDay(String(x.last_seen_at))}`)))),
      h('div', { class: 'row' },
        h('button', { class: 'sg', type: 'button', onclick: async () => { await api('POST', '/api/auth/signout', {}).catch(() => {}); finishSignOut('Signed out.'); } }, 'Sign out'),
        h('button', { class: 'sg', type: 'button', onclick: async () => { if (!await confirmAction('Sign out on every device?', { yes: 'Sign out everywhere' })) return; await api('POST', '/api/auth/signout-everywhere', {}).catch(() => {}); finishSignOut('Signed out everywhere.'); } }, 'Sign out everywhere')));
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
      ...(!O.signedIn ? { signIn: signInForm()[0] }
        : !o ? { loading: h('section', null, h('p', { class: 'mut' }, 'Loading…')) }
          : { tools: toolsSection(), scans: scanSection(o), review: reviewSection(), attention: attentionSection(o), add: addSection(), edits: editsSection(o), excluded: excludedSection(o), labels: labelsSection(o), log: logSection(o), account: accountSection() }),
    };
  }
  /** What is on show: each part, and how it looked when it was made. */
  let shown: Record<string, { el: HTMLElement; html: string } | null> = {};
  function render() {
    shown = Object.fromEntries(Object.entries(parts()).map(([k, el]) => [k, el && { el, html: el.outerHTML }]));
    dialog.replaceChildren(h('div', { class: 'sform' }, Object.values(shown).map((x) => x?.el)));
  }
  const changed = (x: Element) => (x instanceof HTMLSelectElement ? [...x.options].some((y) => y.selected !== y.defaultSelected) : (x as HTMLInputElement | HTMLTextAreaElement).value !== (x as HTMLInputElement | HTMLTextAreaElement).defaultValue);
  /** A form in it is open, has the focus or holds something typed. */
  const inUse = (el: HTMLElement) => !!el.querySelector('details.otools[open], input:focus, select:focus, textarea:focus') || [...el.querySelectorAll('input, select, textarea')].some(changed);
  /**
   * Shows what is new without touching the rest (#493): while a scan runs this comes every 2.5 seconds, and a
   * form must not close or lose its text. A part that is in use waits until it is not.
   */
  function refresh() {
    const next = parts();
    if (Object.keys(next).join() !== Object.keys(shown).join()) return render(); // signed in or out, or loaded just now
    let before: HTMLElement | null = null;
    for (const [k, el] of Object.entries(next)) {
      const was = shown[k], html = el?.outerHTML;
      if (was?.html !== html && was?.el.outerHTML !== html && !(was && inUse(was.el))) {
        if (el && was) was.el.replaceWith(el);
        else if (el) before!.after(el); // the head is always there
        else was?.el.remove();
        shown[k] = el && { el, html: html! };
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
      h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); act(() => api('POST', `/api/admin/companies/${id}/worldwide`, { status: f.status.value, confidence: f.conf.value, evidence_url: f.ev.value, quote: f.quote.value, note: f.note.value }), `Saved your check of ${c.name}.`); } },
        h('div', { class: 'two' }, field('w-status', 'Status', f.status), field('w-conf', 'Confidence', f.conf)),
        field('w-ev', 'Evidence URL', f.ev), field('w-quote', 'Quote', f.quote), field('w-note', 'Note', f.note),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Save check'),
          c.ownerCheck ? h('button', { class: 'sg', type: 'button', onclick: () => act(() => api('POST', `/api/admin/companies/${id}/worldwide-clear`, {}), 'Your check was undone.') }, 'Undo my check') : null)));
    const showDialog = () => { render(); if (!dialog.open) dialog.showModal(); };
    return h('section', { class: 'owner' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Owner'), c.ownerCheck ? h('span', { class: 'tag real' }, `Checked ${fmtDay(c.ownerCheck.on)}`) : null),
      h('div', { class: 'row' },
        h('button', { class: 'jb', type: 'button', onclick: () => { showDialog(); act(() => api('POST', '/api/admin/rescan', { company: c.id }), `Rescanning ${c.name}…`, { reload: false }); } }, 'Rescan'),
        h('button', { class: 'jb', type: 'button', onclick: () => { showDialog(); act(() => api('POST', `/api/admin/companies/${id}/recheck`, {}), `Looking for ${c.name}’s job board again…`, { reload: false }); } }, 'Re-check job board'),
        h('button', { class: 'jb', type: 'button', onclick: async () => { const why = await promptInput(`Remove ${c.name} from Borderless?`, { detail: 'Its history is kept and you can restore it from Admin.', label: 'Reason (optional)', yes: 'Remove' }); if (why === null) return; act(() => api('POST', `/api/admin/companies/${id}/remove`, { reason: why }), `Removed ${c.name}. Restore it below under “Your changes”.`).then(open); } }, 'Remove')),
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
    const run = async (fn: () => Promise<unknown>, text: string) => {
      try { await fn(); msg.textContent = text; await onSaved?.(); } catch (err) { msg.textContent = (err as Error).message; }
    };
    return h('details', { class: 'otools' }, h('summary', null, label?.source === 'owner' ? 'Your correction of where this role can be done from' : 'Correct where this role can be done from'),
      h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); run(() => api('POST', `/api/admin/postings/${postingId}/label`, { scope: f.scope.value, regions: f.regions.value.split(',').map((x) => x.trim()).filter(Boolean), timezone: f.tz.value, evidence: f.evidence.value, note: f.note.value }), 'Saved. Visitors see your label from now on.'); } },
        h('div', { class: 'two' }, field('l-scope', 'Where', f.scope), field('l-regions', 'Countries or regions', f.regions)),
        h('div', { class: 'two' }, field('l-tz', 'Hours', f.tz), field('l-ev', 'Evidence', f.evidence)),
        field('l-note', 'Note', f.note),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Save label'),
          label?.source === 'owner' ? h('button', { class: 'sg', type: 'button', onclick: () => run(() => api('POST', `/api/admin/postings/${postingId}/label-clear`, {}), 'Your label was removed.') }, 'Remove my label') : null, msg)));
  }

  renderButton();
  /** Adds an employer from an application you typed in (#408). → its id */
  async function addCompany(x: { name: string; website?: string; careers?: string }): Promise<string> {
    const { id } = await api<{ id: string }>('POST', '/api/admin/companies', { name: x.name, website: x.website, careers_url: x.careers ?? '' });
    await reloadPulse().catch(() => {}); // it is added all the same
    return id;
  }
  return { button, dialog, init, open, companyTools, postingTools, addCompany, get signedIn() { return O.signedIn; } };
}
