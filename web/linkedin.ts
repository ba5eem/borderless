// Your LinkedIn profile as plain text under headings (#398), from what you give Borderless yourself: the
// data export LinkedIn sends you (the .zip, or a file out of it), the PDF its “Save to PDF” makes, or
// text you paste. Nothing is fetched from LinkedIn. Out of an export only the files below are opened:
// not messages, contacts, or anything else in it. Names, addresses and birth dates are left out, and so
// are the names of people who recommended or endorsed you.

import { tidy, unzipOne } from './documents.ts';

/** A CSV as records by column name, in lower case. Quotes, commas and line breaks inside fields hold. Pure. */
export function csv(text: string): Record<string, string>[] {
  let row: string[] = [];
  const rows = [row];
  let cell = '', quoted = false;
  const end = () => { row.push(cell.trim()); cell = ''; };
  const t = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') end();
    else if (c === '\n') { end(); rows.push(row = []); }
    else cell += c;
  }
  end();
  const [head, ...body] = rows.filter((r) => r.some(Boolean)), names = (head ?? []).map((x) => x.toLowerCase());
  return body.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i] ?? ''])));
}

type Rows = Record<string, string>[];
const dates = (r: Record<string, string>, from = 'started on', to = 'finished on') => (r[from] || r[to] ? ` (${[r[from], r[to] || 'Present'].filter(Boolean).join(' - ')})` : '');
/** Several sentences or lines, one bullet each. */
const bullets = (s: string) => s.split(/\n+/).map((x) => x.replace(/^\s*[-–—*•▪●◦‣·]\s*/, '').trim()).filter(Boolean).map((x) => `- ${x}`);
const one = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The files that are read, by their name in the export, and what each becomes. */
const PARTS: [file: RegExp, needs: string, heading: string, make: (rows: Rows) => string[]][] = [
  [/^profile\.csv$/i, 'headline', 'Headline', (r) => r.map((x) => one(x.headline ?? ''))],
  [/^profile\.csv$/i, 'summary', 'About', (r) => r.map((x) => x.summary ?? '')],
  [/^positions\.csv$/i, 'company name', 'Experience', (r) => r.flatMap((x) => ['', `${one(x.title ?? '')} at ${one(x['company name'] ?? '')}${dates(x)}`, ...bullets(x.description ?? '')])],
  [/^projects\.csv$/i, 'title', 'Projects', (r) => r.flatMap((x) => [one(x.title ?? ''), ...bullets(x.description ?? '')])],
  [/^honors\.csv$/i, 'title', 'Honors', (r) => r.flatMap((x) => bullets([one(x.title ?? ''), one(x.description ?? '')].filter(Boolean).join(': ')))],
  [/^skills\.csv$/i, 'name', 'Skills', (r) => [r.map((x) => one(x.name ?? '')).filter(Boolean).join(', ')]],
  [/^endorsement_received_info\.csv$/i, 'skill name', 'Skills', (r) => {
    const n = new Map<string, number>();
    for (const x of r) if (x['skill name'] && !/reject|pending/i.test(x['endorsement status'] ?? '')) n.set(x['skill name'], (n.get(x['skill name']) ?? 0) + 1);
    return n.size ? [`Endorsed by others: ${[...n].sort((a, b) => b[1] - a[1]).map(([s, c]) => `${s} (${c})`).join(', ')}`] : [];
  }],
  [/^education\.csv$/i, 'school name', 'Education', (r) => r.flatMap((x) => [[x['degree name'], x['school name']].map((s) => one(s ?? '')).filter(Boolean).join(', ') + dates(x, 'start date', 'end date'), ...bullets([x.notes, x.activities].filter(Boolean).join('\n'))])],
  [/^certifications\.csv$/i, 'authority', 'Certifications', (r) => r.map((x) => [x.name, x.authority].map((s) => one(s ?? '')).filter(Boolean).join(', '))],
  [/^recommendations_received\.csv$/i, 'text', 'Recommendations', (r) => r.filter((x) => !x.status || /^visible$/i.test(x.status)).map((x) => `- ${one(x.text ?? '')}`).filter((x) => x.length > 4)],
];
/** The export's files, by name, as one text. Pure. */
export function exportText(files: { name: string; text: string }[]): string {
  const under = new Map<string, string[]>();
  for (const [re, needs, heading, make] of PARTS) for (const f of files) {
    if (!re.test(f.name)) continue;
    const rows = csv(f.text), [first] = rows, lines = first && needs in first ? make(rows) : [];
    if (lines.some((l) => l.trim())) under.set(heading, [...(under.get(heading) ?? []), ...lines]);
  }
  return tidy([...under].map(([head, lines]) => `${head}\n${lines.join('\n').trim()}`).join('\n\n'));
}

const base = (name: string) => name.split('/').at(-1) ?? name;
/** A file you picked, as text. Throws with the reason when there is nothing of a profile in it. */
export async function readLinkedIn(file: { name: string; arrayBuffer(): Promise<ArrayBuffer>; size: number }): Promise<string> {
  const kind = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (file.size > 200 * 1024 * 1024) throw new Error('This file is too large. Ask LinkedIn for the smaller export, with only your profile.');
  const buf = await file.arrayBuffer();
  let text = '';
  if (kind === 'zip') {
    const files: { name: string; text: string }[] = [];
    for (const [re] of new Map(PARTS.map((p) => [String(p[0]), p])).values()) {
      const bytes = await unzipOne(buf, (n) => re.test(base(n)));
      // The pattern's own words are the file's name.
      if (bytes) files.push({ name: re.source.replace(/\^|\$|\\/g, ''), text: new TextDecoder().decode(bytes) });
    }
    text = exportText(files);
    if (!text) throw new Error('No profile was found in this .zip. It should be the data export LinkedIn sent you.');
  } else if (kind === 'csv') {
    text = exportText([{ name: base(file.name), text: new TextDecoder().decode(buf) }]);
    if (!text) throw new Error(`${file.name} is not one of the profile files of a LinkedIn export, such as Profile.csv or Positions.csv.`);
  } else if (kind === 'pdf') {
    const r = await (await import('./pdf-text.ts')).pdfText(file.name, buf);
    text = tidy(r.text);
    if (!text) throw new Error(r.why ?? 'No words could be read from this PDF. Paste the text instead.');
  } else if (kind === 'txt' || kind === 'md') text = tidy(new TextDecoder().decode(buf));
  else throw new Error('Pick the .zip LinkedIn sent you, a .csv out of it, or the PDF of your profile.');
  return text;
}
