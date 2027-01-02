// The dialog that brings in applications from a CSV file (#416). The file is read here, shown first, and only
// then saved, into the same records as applications typed in by hand. Reading it: apps-csv.ts.

import { CSV_SAMPLE, FIELD_LABEL, decodeCsv, readCsv, sameKey, statusKey } from './apps-csv.ts';
import { h, mountDialog } from './dom.ts';
import { outcomeOptions } from './jobui.ts';
import { OUTCOME_LABEL, eventLabel, localDay } from './tracker.ts';
import type { CsvRead, CsvRow } from './apps-csv.ts';
import type { InsightStore } from './apps-insight-store.ts';
import type { Tracker } from './tracker.ts';
import type { OutcomePick, RejectWhy } from './types.ts';

export interface CsvImportContext {
  tracker: Tracker;
  store: Pick<InsightStore, 'keep'>;
  /** The employer on Borderless with this name, if there is one. */
  companyId?(name: string): string | undefined;
  done(added: number): void;
}
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A row that was read as an application. */
type AppRow = CsvRow & { app: NonNullable<CsvRow['app']> };
/** The rows that would be added: not the ones already here, and each application of the file once. Pure. */
export function newRows(read: CsvRead, have: Iterable<{ companyName?: string | null; title?: string | null; appliedAt?: string }>): { add: AppRow[]; here: number } {
  const seen = new Set<string>(), add: AppRow[] = [];
  for (const r of have) if (r.appliedAt) seen.add(sameKey(r.companyName, r.title, r.appliedAt === 'unknown' ? '' : localDay(r.appliedAt)));
  let here = 0;
  for (const row of read.rows) {
    if (!row.app) continue;
    const k = sameKey(row.app.companyName, row.app.title, row.app.appliedOn ?? '');
    if (seen.has(k)) { here++; continue; }
    seen.add(k); add.push({ ...row, app: row.app });
  }
  return { add, here };
}

export function createCsvImport(ctx: CsvImportContext) {
  const dialog = h('dialog', { class: 'settings csv-imp', 'aria-label': 'Import applications' });
  let text = '', name = '', dayFirst = false, problem = '';
  /** What you said a status means (#464). */
  let said = new Map<string, OutcomePick>();

  async function save(rows: AppRow[]) {
    const keys = ctx.tracker.batch(() => rows.map((row) => ctx.tracker.saveManual({ ...row.app, company: ctx.companyId?.(row.app.companyName) })));
    for (const [i, row] of rows.entries()) { const key = keys[i]; if (key && row.posting) await ctx.store.keep(key, row.posting, 'you').catch(() => {}); }
    await ctx.tracker.flush();
    text = ''; name = '';
    dialog.close();
    ctx.done(rows.length);
  }

  const another = () => h('button', { class: 'lk', type: 'button', onclick: () => { text = ''; name = ''; draw(); } }, 'Choose another file');
  function preview(): HTMLElement[] {
    const read = readCsv(text, { dayFirst, today: localDay(), read: said });
    if (read.error) return [h('p', { class: 'err', role: 'alert' }, read.error), h('div', { class: 'row' }, another())];
    const { add, here } = newRows(read, Object.values(ctx.tracker.data.jobs)), out = read.rows.filter((r) => !r.app), notes = read.rows.filter((r) => r.app && r.notes.length), unknown = read.columns.filter((c) => !c.field && c.heading);
    return [
      h('h3', null, name ? h('span', { 'data-private': '' }, name) : 'Your file'),
      h('p', null, h('strong', null, `${s(add.length, 'application')} to add.`), here ? ` ${here} already here: left as they are.` : '', out.length ? ` ${s(out.length, 'row')} left out.` : ''),
      h('p', { class: 'mut' }, 'Read as: ', read.columns.flatMap((c) => (c.field ? `${c.heading} → ${FIELD_LABEL[c.field]}` : [])).join(', '), '.', unknown.length ? ` Not used: ${unknown.map((c) => c.heading).join(', ')}.` : ''),
      read.twoWays ? h('fieldset', { class: 'csv-days' }, h('legend', null, 'A day like 3/4/2026 is'), ...([[false, 'March 4 (month first)'], [true, '3 April (day first)']] as const).map(([v, t]) => h('label', null, h('input', { type: 'radio', name: 'csv-days', checked: dayFirst === v, onchange: () => { dayFirst = v; draw(); } }), ` ${t}`))) : null,
      read.statuses.length ? h('fieldset', { class: 'csv-status' }, h('legend', null, 'What came back'),
        h('p', { class: 'mut' }, 'How each status in your file is read. Correct what is wrong: it counts for every row with that status.'),
        h('ul', null, read.statuses.map((x, i) => h('li', null,
          h('label', { for: `csv-st-${i}` }, h('span', { 'data-private': '' }, `“${x.text}”`), h('span', { class: 'mut' }, ` ${s(x.rows, 'row')}${x.understood || said.has(statusKey(x.text)) ? '' : ' · not understood'}`)),
          h('select', { class: 'se sm', id: `csv-st-${i}`, onchange: (e: Event & { target: HTMLSelectElement }) => { said.set(statusKey(x.text), e.target.value as OutcomePick); redraw(e.target.id); } }, outcomeOptions(x.pick)))))) : null,
      out.length || notes.length ? h('details', { class: 'csv-notes', open: out.length + notes.length <= 6 || null }, h('summary', null, `${s(out.length + notes.length, 'row')} with something that could not be read`),
        h('p', { class: 'mut' }, 'Nothing is filled in for these: what could not be read is kept as not known. Correct the file and choose it again, or change them later with Edit.'),
        h('ul', null, [...out, ...notes].sort((a, b) => a.line - b.line).slice(0, 60).map((r) => h('li', null, h('strong', null, `Line ${r.line}${r.app ? `, ${r.app.companyName}` : ''}: `), r.notes.join(' '))))) : null,
      add.length ? h('table', { class: 'ins-table' }, h('thead', null, h('tr', null, ...['Company', 'Job title', 'Applied', 'What came back'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, add.slice(0, 8).map((r) => h('tr', null, h('td', null, r.app.companyName), h('td', null, r.app.title), h('td', null, r.app.appliedOn ?? 'Not known'), h('td', null, r.app.stage ? `Interview: ${r.app.stage}` : r.app.outcome ? OUTCOME_LABEL[r.app.outcome] ?? eventLabel({ type: 'rejected', why: r.app.outcome.slice(9) as RejectWhy }) : 'Waiting'))),
          add.length > 8 ? h('tr', null, h('td', { colspan: 4, class: 'mut' }, `and ${add.length - 8} more`)) : null)) : null,
      h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', disabled: !add.length, onclick: () => save(add) }, add.length ? `Add ${s(add.length, 'application')}` : 'Nothing new to add'),
        another()),
    ].filter(Boolean) as HTMLElement[];
  }

  /** Draws again where you are: the list stays scrolled, and the keyboard stays on the same choice. */
  function redraw(id: string) {
    const list = () => dialog.querySelector('.csv-status ul'), at = list()?.scrollTop ?? 0, top = dialog.scrollTop;
    draw();
    const now = list();
    if (now) now.scrollTop = at;
    dialog.scrollTop = top;
    dialog.querySelector<HTMLElement>(`#${id}`)?.focus({ preventScroll: true });
  }
  function draw() {
    const file = h('input', { class: 'inp', id: 'csv-file', type: 'file', accept: '.csv,.tsv,.txt,text/csv,text/plain', onchange: async () => {
      const f = file.files?.[0];
      if (!f) return;
      problem = '';
      said = new Map();
      try { text = decodeCsv(new Uint8Array(await f.arrayBuffer())); name = f.name; } catch { text = ''; problem = 'This file could not be read.'; }
      draw();
    } });
    const sample = h('a', { class: 'lk', href: URL.createObjectURL(new Blob([CSV_SAMPLE], { type: 'text/csv' })), download: 'borderless-applications-sample.csv' }, 'Download a sample file');
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, 'Import applications'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('div', { class: 'sform' }, h('section', null,
        problem ? h('p', { class: 'err', role: 'alert' }, problem) : null,
        ...(text ? preview() : [
          h('p', null, 'Bring in the jobs you applied to before from a spreadsheet saved as CSV. The file is read in this browser and goes nowhere else.'),
          h('p', { class: 'mut hint' }, 'The first line names the columns, in any order. Needed: Company and Job title. Also read: Day applied, Status, Day it came back, Location, Remote, Level, Where you applied, Link, What the employer said, Screening questions, Notes, Job description.'),
          h('label', { class: 'fld', for: 'csv-file' }, h('span', { class: 'lbl' }, 'The CSV file'), file),
          h('p', null, sample),
        ]))));
  }
  function open() {
    draw();
    mountDialog(dialog);
    if (!dialog.open) dialog.showModal();
  }
  return { dialog, open };
}
