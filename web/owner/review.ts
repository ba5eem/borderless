// The owner's review queue in Admin (issues #144, #162). Served only to the signed-in owner.
// Employers research found wait here, private, until approved or rejected; the rest is what
// needs a look on the public list: weak or conflicting worldwide evidence, boards and careers
// pages that keep failing, culture links that no longer open, listing reports, and research
// imports from before the queue. Each can be inspected, corrected, deferred or checked again.

import { h, fmtDay, num, ext } from '../dom.ts';
import { promptInput } from '../ask.ts';
import type { Attrs, Kid } from '../dom.ts';
import type { Day, IsoTime } from '../types.ts';

export type ReviewKind = 'employer' | 'import' | 'evidence' | 'board' | 'page' | 'culture' | 'report';
interface CompanyRef { id?: string; name: string; website?: string | null }
/** One problem in the queue (/api/admin/review). */
export interface ReviewItem {
  key: string;
  kind: ReviewKind;
  companyId: string | null;
  candidateId?: string;
  cause: string;
  title: string;
  company: CompanyRef | null;
  companies?: CompanyRef[];
  detail: string;
  warning?: string;
  sources?: { label: string; url?: string | null }[];
  issue?: { number: number; url: string } | null;
  canApprove?: boolean;
  current?: { status?: string | null; confidence?: string | null; culture?: string | null };
  openedAt: Day;
  note: string | null;
}
export interface ReviewGroup { kind: ReviewKind; cause: string; items: ReviewItem[] }
/** What a record said before a correction. */
type Previous = { culture: string | null } | { status?: string | null; confidence?: string | null; source_last_updated?: string | null };
interface CultureJob { startedAt: IsoTime; done: number; total: number; broken: number; error?: string }
export interface ReviewQueue {
  groups: ReviewGroup[];
  deferred: (ReviewItem & { deferUntil: Day })[];
  rejected: { id: string; name: string; website: string; reason: string | null; decided_at: Day | null }[];
  recent: { key: string; kind: ReviewKind; resolution: string | null; note: string | null; resolved_at: Day | null; previous: Previous | null }[];
  culture?: { job: CultureJob | null; last: (CultureJob & { finishedAt: IsoTime }) | null };
  measures: {
    active: number; dated: number; undated: number; open: number; deferred: number;
    oldest: { key: string; title: string; openedAt: Day } | null;
    opened90: number; resolved90: number; recovered90: number;
  };
}
interface ActOptions { reload?: boolean }
/** What the section needs of the admin dialog (admin.ts). */
export interface ReviewContext {
  api: (method: string, path: string, body?: unknown) => Promise<unknown>;
  act: (fn: () => Promise<unknown>, done?: string, opts?: ActOptions) => Promise<unknown>;
  selectCompany: (id: string) => void;
  close: () => void;
  field: (id: string, label: string, input: HTMLElement, hint?: string) => HTMLElement;
  rerender: () => void;
  STATUS_TEXT: Record<string, string>;
  CONF_TEXT: Record<string, string>;
}

const KIND: Record<ReviewKind, string> = {
  employer: 'Research finds',
  import: 'Research imports to review',
  evidence: 'Worldwide evidence',
  board: 'Job boards',
  page: 'Careers pages',
  culture: 'Culture links',
  report: 'Listing reports',
};
const RESOLUTION: Record<string, string> = { corrected: 'corrected', verified: 'verified', rechecked: 'checked again', wont_fix: 'left as is', recovered: 'recovered by itself', decided: 'decided', gone: 'gone' };
const PAGE = 25;
const shown = new Set<string>(); // groups showing every item
const opened = new Set<string>(['employer']); // groups left open

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const day = (d: string | null | undefined) => (d ? fmtDay(String(d)) : 'never');

/**
 * The Review section of the admin dialog.
 * ctx: { api, act, companyName, selectCompany, close, field, STATUS_TEXT, CONF_TEXT }
 */
export function reviewSection(R: ReviewQueue, ctx: ReviewContext) {
  const { api, act, selectCompany, close, field } = ctx;
  const post = (path: string, body: object = {}, done?: string, opts?: ActOptions) => act(() => api('POST', path, body), done, opts);
  const item = (key: string, action: string, body: object, done: string, opts: ActOptions = { reload: false }) => post(`/api/admin/review/${action}`, { key, ...body }, done, opts);
  const btn = (label: string, onclick: () => unknown, attrs: Attrs = {}) => h('button', { class: 'jb', type: 'button', onclick, ...attrs }, label);
  const deferBtn = (i: ReviewItem) => btn('Defer', async () => {
    const d = await promptInput(`Put “${i.title}” off for how many days?`, { value: '14', type: 'number', required: true, yes: 'Defer' });
    if (d === null) return;
    item(i.key, 'defer', { days: Number(d) }, `Deferred for ${d} days.`);
  });
  const resolveBtn = (i: ReviewItem, label = 'Mark verified', resolution = 'verified') => btn(label, async () => {
    const note = await promptInput(`${label}: ${i.title}`, { label: 'A note for the record (optional)', yes: label });
    if (note === null) return;
    item(i.key, 'resolve', { resolution, note }, `Recorded: ${RESOLUTION[resolution]}.`);
  });
  const recheckBtn = (i: ReviewItem, label = 'Check again') => btn(label, () => item(i.key, 'recheck', {}, `Checking ${i.title} again…`));
  const co = (c: CompanyRef | null) => { const id = c?.id; return id ? h('button', { class: 'co', type: 'button', onclick: () => { close(); selectCompany(id); } }, c?.name ?? id) : h('strong', null, c?.name ?? ''); };

  function evidenceForm(i: ReviewItem) {
    const id = i.key.replace(/[^a-z0-9]/gi, '-');
    const f = {
      status: h('select', { class: 'se', id: `${id}-s` }, Object.entries(ctx.STATUS_TEXT).map(([v, t]) => h('option', { value: v, selected: v === i.current?.status }, t))),
      conf: h('select', { class: 'se', id: `${id}-c` }, Object.entries(ctx.CONF_TEXT).map(([v, t]) => h('option', { value: v, selected: v === (i.current?.confidence ?? 'low') }, t))),
      ev: h('input', { class: 'inp', id: `${id}-e`, type: 'url', placeholder: 'Careers page or job post that says so' }),
      quote: h('input', { class: 'inp', id: `${id}-q`, placeholder: 'The words that decide it' }),
      note: h('input', { class: 'inp', id: `${id}-n` }),
    };
    return h('details', { class: 'otools' }, h('summary', null, 'Correct'),
      h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); item(i.key, 'correct', { status: f.status.value, confidence: f.conf.value, evidence_url: f.ev.value, quote: f.quote.value, note: f.note.value }, `Corrected ${i.title}. The old evidence is kept with the record.`, { reload: true }); } },
        h('div', { class: 'two' }, field(`${id}-s`, 'Status', f.status), field(`${id}-c`, 'Confidence', f.conf)),
        field(`${id}-e`, 'Evidence URL', f.ev), field(`${id}-q`, 'Quote', f.quote), field(`${id}-n`, 'Note', f.note),
        h('button', { class: 'sg on', type: 'submit' }, 'Save correction')));
  }

  function cultureForm(i: ReviewItem) {
    const id = i.key.replace(/[^a-z0-9]/gi, '-');
    const input = h('input', { class: 'inp', id: `${id}-u`, type: 'url', placeholder: 'https:// (empty removes the link)' });
    return h('details', { class: 'otools' }, h('summary', null, 'Correct'),
      h('form', { onsubmit: (e: SubmitEvent) => { e.preventDefault(); item(i.key, 'correct', { culture: input.value.trim() }, input.value.trim() ? 'Culture link replaced.' : 'Culture link removed.', { reload: true }); } },
        field(`${id}-u`, 'Culture page', input), h('button', { class: 'sg on', type: 'submit' }, 'Save link')));
  }

  function actions(i: ReviewItem): Kid[] {
    const id = encodeURIComponent(i.candidateId ?? i.companyId ?? '');
    switch (i.kind) {
      case 'employer': return [
        // Only an employer confirmed on its own site can be approved.
        i.canApprove ? btn('Approve', () => post(`/api/admin/candidates/${id}/approve`, {}, `Approved ${i.title}. It is on the list now and its board is being read.`), { title: 'Put it on the public list' }) : null,
        btn('Reject', async () => { const why = await promptInput(`Reject ${i.title}?`, { detail: 'It stays private and is not queued again.', label: 'Reason', required: true, yes: 'Reject' }); if (!why) return; post(`/api/admin/candidates/${id}/reject`, { reason: why }, `Rejected ${i.title}.`, { reload: false }); }),
        recheckBtn(i)];
      case 'import': return [
        btn('Keep', () => post(`/api/admin/companies/${id}/confirm-import`, {}, `${i.title} reviewed. From now on it is left out while it has no job board or careers page, like any company.`)),
        btn('Remove', async () => { const why = await promptInput(`Remove ${i.title}?`, { detail: 'Its history is kept and you can restore it.', label: 'Reason (optional)', yes: 'Remove' }); if (why === null) return; post(`/api/admin/companies/${id}/remove`, { reason: why }, `Removed ${i.title}.`); })];
      case 'evidence': return [evidenceForm(i), resolveBtn(i), deferBtn(i)];
      case 'board': case 'page': return [recheckBtn(i, 'Re-check board'), resolveBtn(i, 'Leave as is', 'wont_fix'), deferBtn(i)];
      case 'culture': return [cultureForm(i), recheckBtn(i), deferBtn(i)];
      case 'report': return [resolveBtn(i, 'Verified against the fix'), deferBtn(i)];
      default: return [];
    }
  }

  function row(i: ReviewItem) {
    const also = (i.companies ?? []).slice(1);
    return h('div', { class: 'arow rv' },
      i.company?.id ? co(i.company) : h('strong', null, i.title),
      i.company?.id && i.title !== i.company.name ? h('span', null, i.title) : null,
      also.length ? h('span', { class: 'mut' }, `also ${also.map((c) => c.name).join(', ')}`) : null,
      h('span', { class: 'mut' }, i.detail),
      i.warning ? h('span', { class: 'rv-warn' }, i.warning) : null,
      ...(i.sources ?? []).map((s) => ext(s.url, s.label)),
      i.issue ? ext(i.issue.url, `Issue #${i.issue.number}`) : null,
      h('span', { class: 'm' }, `in queue since ${day(i.openedAt)}${i.note ? ` · ${i.note}` : ''}`),
      h('span', { class: 'acts' }, actions(i)));
  }

  function group(g: ReviewGroup) {
    const id = `${g.kind}:${g.cause}`;
    const all = shown.has(id);
    const d = h('details', { open: opened.has(id) || opened.has(g.kind) }, h('summary', null, `${KIND[g.kind] ?? g.kind} · ${g.cause} · ${num(g.items.length)}`),
      h('div', { class: 'alist' }, (all ? g.items : g.items.slice(0, PAGE)).map(row)),
      g.items.length > PAGE && !all ? btn(`Show all ${num(g.items.length)}`, () => { shown.add(id); opened.add(id); ctx.rerender(); }) : null);
    d.addEventListener('toggle', () => { if (d.open) opened.add(id); else { opened.delete(id); opened.delete(g.kind); } });
    return d;
  }

  const m = R.measures;
  const cj = R.culture?.job, cl = R.culture?.last;
  const kinds = [...new Set(R.groups.map((g) => g.kind))];
  return h('section', null,
    h('h3', { class: 'h' }, `Review · ${num(m.open)}`),
    h('p', { class: 'mut hint' }, 'Research finds wait here, private, until you approve them: only one confirmed on its own site (a job board or careers page, even with no openings) can be approved. Below them: evidence to re-check, sources that keep failing, broken culture links and listing reports, most-read employers first. Nothing here is shown to visitors; reports are never closed on GitHub from here.'),
    h('p', { class: 'rv-meas' },
      `Dated worldwide evidence (less than two years old, or checked by you): ${num(m.dated)} of ${num(m.active)} employers (${pct(m.dated, m.active)}%), ${num(m.undated)} undated · `,
      `${num(m.open)} open, ${num(m.deferred)} deferred`,
      m.oldest ? ` · oldest open since ${day(m.oldest.openedAt)} (${m.oldest.title})` : '',
      ` · last 90 days: ${num(m.resolved90)} of ${num(m.opened90)} resolved (${pct(m.resolved90, m.opened90)}%), ${num(m.recovered90)} recovered by themselves`),
    h('div', { class: 'row' },
      btn(cj ? `Checking culture links… ${cj.done}/${cj.total}` : 'Check culture links', () => post('/api/admin/review/culture-check', {}, 'Checking every culture link…', { reload: false }), { disabled: !!cj }),
      cl ? h('span', { class: 'mut hint' }, `Last check: ${cl.broken} of ${cl.total} failed${cl.error ? ` (${cl.error})` : ''}.`) : null),
    R.groups.length ? kinds.map((k) => R.groups.filter((g) => g.kind === k).map(group)) : h('p', { class: 'mut' }, 'Nothing waiting.'),
    R.deferred.length ? h('details', null, h('summary', null, `Deferred · ${R.deferred.length}`),
      h('div', { class: 'alist' }, R.deferred.map((i) => h('div', { class: 'arow' }, i.company?.id ? co(i.company) : h('strong', null, i.title),
        h('span', { class: 'mut' }, `${KIND[i.kind]}: ${i.cause}`), h('span', { class: 'm' }, `until ${day(i.deferUntil)}${i.note ? ` · ${i.note}` : ''}`),
        h('span', { class: 'acts' }, btn('Bring back', () => item(i.key, 'reopen', {}, 'Back in the queue.'))))))) : null,
    R.rejected.length ? h('details', null, h('summary', null, `Rejected research finds · ${R.rejected.length}`),
      h('div', { class: 'alist' }, R.rejected.map((c) => h('div', { class: 'arow' }, h('strong', null, c.name), ext(c.website, c.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')),
        h('span', { class: 'mut' }, c.reason), h('span', { class: 'm' }, day(c.decided_at)),
        h('span', { class: 'acts' }, btn('Reopen', () => post(`/api/admin/candidates/${encodeURIComponent(c.id)}/reopen`, {}, `${c.name} is back in the queue and being checked.`, { reload: false }))))))) : null,
    R.recent.length ? h('details', null, h('summary', null, 'Recently resolved'),
      h('div', { class: 'alist' }, R.recent.map((r) => h('div', { class: 'arow' }, h('span', null, r.key.replace(/^[a-z]+:/, '')), h('span', { class: 'mut' }, `${KIND[r.kind] ?? r.kind}: ${RESOLUTION[r.resolution ?? ''] ?? r.resolution ?? ''}`),
        r.note ? h('span', { class: 'mut' }, r.note) : null,
        r.previous ? h('span', { class: 'm' }, `before: ${previousText(r.previous)}`) : null,
        h('span', { class: 'm' }, day(r.resolved_at)))))) : null);
}

function previousText(p: Previous) {
  if ('culture' in p) return p.culture ?? 'no link';
  return [p.status, p.confidence, p.source_last_updated ? `dated ${p.source_last_updated}` : 'undated'].filter(Boolean).join(', ');
}
