// The "What works" tab of Applications: the lines of the résumés you sent, with what came back.

import { h } from './dom.ts';
import { trackRecord, verdict, kindLabel, ENOUGH } from './bullets.ts';
import type { Line, LineCounts, Verdict } from './bullets.ts';
import type { Doc, JobRecord } from './types.ts';

/** What the tab remembers between drawings. */
export interface RecordViewState { kind: string | null; more: boolean }

const SAY: Record<Verdict, [mark: string, words: string]> = { better: ['▲', 'Better than your average'], weaker: ['▼', 'Weaker so far'], '': ['', ''] };
const n = (c: number, one: string, many = `${one}s`) => `${c} ${c === 1 ? one : many}`;
/** "sent 9 times · 2 interviews · 4 not a fit · 3 waiting" */
const counts = (s: LineCounts) => [`sent ${n(s.used, 'time')}`, s.interview && n(s.interview, 'interview'), s.rejected && `${s.rejected} not a fit`, s.noReply && `${s.noReply} no reply`, s.waiting && `${s.waiting} waiting`].filter(Boolean).join(' · ');

/** V: { kind, more } kept between drawings. on: { redraw(), openDocs() } */
export function recordView(jobs: Record<string, JobRecord> | null | undefined, docOf: (id: string) => Doc | null | undefined, V: RecordViewState, on: { redraw(): unknown; openDocs(): unknown }) {
  const rec = trackRecord(jobs, docOf), kinds = [...rec.by].sort((a, b) => b[1].used - a[1].used);
  const one = V.kind === null ? undefined : rec.by.get(V.kind);
  if (!one) V.kind = null;
  const kind = V.kind, base = one ?? rec.all, of = (l: Line) => (kind === null ? l.all : l.by.get(kind));
  const rank: Record<Verdict, number> = { better: 0, '': 1, weaker: 2 };
  const rows = rec.lines.flatMap((l) => { const s = of(l); return s ? [{ l, s, v: verdict(rec, l, kind) }] : []; })
    .sort((a, b) => rank[a.v] - rank[b.v] || b.s.interview - a.s.interview || b.s.used - a.s.used);
  const seen = base.interview + base.rejected;
  const missing = [rec.noResume ? `${rec.noResume} ${rec.noResume === 1 ? 'has' : 'have'} no résumé attached` : '', rec.noText ? `${rec.noText} ${rec.noText === 1 ? 'uses' : 'use'} a résumé with no text yet` : '', rec.outside ? `${rec.outside} ${rec.outside === 1 ? 'was' : 'were'} turned down for something a résumé does not change, like your region` : ''].filter(Boolean).join(', ');
  const docsBtn = () => h('button', { class: 'lk', type: 'button', onclick: on.openDocs }, 'Open 📄 Résumés & letters');
  if (!rec.counted) return h('div', { class: 'wk' }, h('p', { class: 'mut' }, rec.applied ? `Nothing to count yet: of your ${n(rec.applied, 'application')}, ${missing}. Pick the résumé you sent on each one in Submitted. ` : 'After you apply, pick the résumé you sent and what came back. This then shows which of its lines were sent before an interview.', rec.applied ? docsBtn() : null));
  const shown = V.more ? rows : rows.slice(0, 20);
  return h('div', { class: 'wk' },
    h('div', { class: 'row' }, kinds.length > 1 ? h('select', { class: 'se sm', 'aria-label': 'Kind of job', onchange: (e: Event & { target: HTMLSelectElement }) => { V.kind = e.target.value === '*' ? null : e.target.value; on.redraw(); } },
      h('option', { value: '*', selected: kind === null }, `All jobs (${rec.counted})`), kinds.map(([k, s]) => h('option', { value: k, selected: k === kind }, `${kindLabel(k)} (${s.used})`))) : null,
    h('strong', null, `${n(base.used, 'application')}: ${n(base.interview, 'interview')}, ${base.rejected} not a fit, ${base.noReply} no reply, ${base.waiting} waiting`)),
    h('p', { class: 'mut hint' }, seen === 0 ? 'No interviews or rejections recorded yet, so no line is better or weaker. ' : base.interview === 0 ? 'No interview recorded yet, so there is nothing to compare lines by. ' : seen < ENOUGH ? `Only ${seen} answered so far: read this as a hint. ` : '',
      `An interview counts for a line at once. Rejections count against it only after ${ENOUGH} answers for the same kind of job, because a no has many causes. No reply counts for nothing. Customize résumé uses this to choose between lines that fit a posting equally well; it does not change the ATS score.`),
    missing ? h('p', { class: 'mut hint' }, `Not counted: ${missing}. `, docsBtn()) : null,
    h('ul', { class: 'wkl' }, shown.map(({ l, s, v }) => h('li', { class: v ? `wk-${v}` : null }, h('p', null, l.text), h('p', { class: 'mut' }, v ? h('b', null, `${SAY[v][0]} ${SAY[v][1]}`) : null, v ? ' · ' : null, counts(s))))),
    rows.length > shown.length ? h('button', { class: 'sg sm', type: 'button', onclick: () => { V.more = true; on.redraw(); } }, `Show all ${rows.length} lines`) : null);
}
