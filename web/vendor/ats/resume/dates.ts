// Date and date-range parsing with explicit precision. Nothing is invented:
// year-only dates carry precision 'year' and are expanded into min/max ranges.
import type { Bounds, DateRange, DateValue, Interval, SingleDate } from '../types.ts';

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, ene: 1, enero: 1, janv: 1, janvier: 1, januar: 1, janeiro: 1, gen: 1, gennaio: 1, jän: 1,
  feb: 2, february: 2, febrero: 2, fév: 2, fev: 2, février: 2, fevrier: 2, februar: 2, fevereiro: 2, febbraio: 2,
  mar: 3, march: 3, marzo: 3, mars: 3, märz: 3, marz: 3, março: 3, marco: 3,
  apr: 4, april: 4, abr: 4, abril: 4, avr: 4, avril: 4, aprile: 4,
  may: 5, mayo: 5, mai: 5, maio: 5, maggio: 5,
  jun: 6, june: 6, junio: 6, juin: 6, juni: 6, junho: 6, giu: 6, giugno: 6,
  jul: 7, july: 7, julio: 7, juil: 7, juillet: 7, juli: 7, julho: 7, lug: 7, luglio: 7,
  aug: 8, august: 8, ago: 8, agosto: 8, août: 8, aout: 8,
  sep: 9, sept: 9, september: 9, septiembre: 9, set: 9, septembre: 9, setembro: 9, settembre: 9,
  oct: 10, october: 10, octubre: 10, octobre: 10, okt: 10, oktober: 10, outubro: 10, ott: 10, ottobre: 10,
  nov: 11, november: 11, noviembre: 11, novembre: 11, novembro: 11,
  dec: 12, december: 12, dic: 12, diciembre: 12, déc: 12, décembre: 12, decembre: 12, dez: 12, dezember: 12, dezembro: 12, dicembre: 12,
};
const SEASONS: Record<string, number> = { spring: 4, summer: 7, fall: 10, autumn: 10, winter: 1 };
const PRESENT = /^(present|current|currently|now|today|ongoing|to date|date|actual|actualidad|presente|hoy|heute|aujourd'hui|aujourd’hui|atual|in corso|jetzt|current role)$/i;

const MONTH_ALT = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const SEASON_ALT = Object.keys(SEASONS).join('|');
const YEAR = "(?:19[5-9]\\d|20[0-4]\\d)";
const DATE_SRC =
  `(?:(?:${MONTH_ALT})\\.?,?\\s+(?:'\\d\\d|${YEAR})` + // Jan 2020, Sept. 2019, Jan '20
  `|(?:${SEASON_ALT})\\s+${YEAR}` +
  `|(?:0?[1-9]|1[0-2])\\s?[/.-]\\s?${YEAR}` + // 01/2020, 1-2020, 01.2020
  `|${YEAR}\\s?[/.-]\\s?(?:0[1-9]|1[0-2])(?![0-9])` + // 2020-01, 2020/01
  `|${YEAR})`;
const PRESENT_SRC = "present|current(?:ly)?|now|today|ongoing|to date|actualidad|presente|hoy|heute|aujourd['’]hui|atual|jetzt";
const RANGE_RE = new RegExp(`(?<![\\w/.-])(${DATE_SRC})\\s*(?:-|–|—|−|~|to|until|till|through|thru|a|au|bis|hasta|até)\\s*(${DATE_SRC}|${PRESENT_SRC})(?![\\w/])`, 'gi');
const SINGLE_RE = new RegExp(`(?<![\\w/.-])(${DATE_SRC})(?![\\w/])`, 'gi');

export function parseDate(s: string): DateValue | null {
  const t = s.trim().replace(/\s+/g, ' ');
  if (PRESENT.test(t)) return { present: true, text: s, precision: 'present' };
  let m: RegExpExecArray | null;
  if ((m = new RegExp(`^(${MONTH_ALT})\\.?,?\\s+('\\d\\d|\\d{4})$`, 'i').exec(t))) {
    let y = m[2].startsWith("'") ? 2000 + +m[2].slice(1) : +m[2];
    if (m[2].startsWith("'") && y > 2050) y -= 100;
    return { y, m: MONTHS[m[1].toLowerCase()], precision: 'month', text: s };
  }
  if ((m = new RegExp(`^(${SEASON_ALT})\\s+(\\d{4})$`, 'i').exec(t))) return { y: +m[2], m: SEASONS[m[1].toLowerCase()], precision: 'season', text: s };
  if ((m = /^(\d{1,2})\s?[/.-]\s?(\d{4})$/.exec(t))) return { y: +m[2], m: +m[1], precision: 'month', text: s };
  if ((m = /^(\d{4})\s?[/.-]\s?(\d{2})$/.exec(t))) return { y: +m[1], m: +m[2], precision: 'month', text: s };
  if ((m = /^(\d{4})$/.exec(t))) return { y: +m[1], m: null, precision: 'year', text: s };
  return null;
}

export function findDateRanges(text: string): DateRange[] {
  const out: DateRange[] = [];
  RANGE_RE.lastIndex = 0;
  let m;
  while ((m = RANGE_RE.exec(text))) {
    const start = parseDate(m[1]); const end = parseDate(m[2]);
    if (!start || !end || start.present) continue;
    out.push({ start, end, text: m[0], index: m.index, length: m[0].length });
  }
  return out;
}

export function findSingleDates(text: string): SingleDate[] {
  const out: SingleDate[] = []; SINGLE_RE.lastIndex = 0; let m;
  while ((m = SINGLE_RE.exec(text))) { const d = parseDate(m[1]); if (d) out.push({ date: d, index: m.index, length: m[0].length, text: m[0] }); }
  return out;
}

export const monthIndex = (y: number, m: number) => y * 12 + (m - 1);
export function effectiveMonth(effectiveDate: string) { const d = new Date(effectiveDate + 'T00:00:00Z'); return monthIndex(d.getUTCFullYear(), d.getUTCMonth() + 1); }

// Returns {min:[s,e], max:[s,e], approx:boolean} month-index intervals (inclusive).
export function rangeBounds(range: Pick<DateRange, 'start' | 'end'>, effMonth: number): Bounds {
  const s = range.start, e = range.end;
  const sMin = s.m ? monthIndex(s.y!, s.m) : monthIndex(s.y!, 12); // latest possible start
  const sMax = s.m ? monthIndex(s.y!, s.m) : monthIndex(s.y!, 1); // earliest possible start
  let eMin: number, eMax: number;
  if (e.present) { eMin = eMax = effMonth; }
  else { eMin = e.m ? monthIndex(e.y!, e.m) : monthIndex(e.y!, 1); eMax = e.m ? monthIndex(e.y!, e.m) : monthIndex(e.y!, 12); }
  const approx = s.precision !== 'month' || (!e.present && e.precision !== 'month');
  return { short: [sMin, Math.max(sMin, eMin)], long: [sMax, eMax], approx, reversed: (e.present ? effMonth : eMax) < sMax, future: sMax > effMonth || (!e.present && eMin > effMonth) };
}

// Interval union (months) so concurrent roles are not double counted.
export function unionMonths(intervals: Interval[]) {
  const iv = intervals.filter((x) => x && x[1] >= x[0]).map((x) => [...x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let total = 0; let cur: Interval | null = null;
  for (const [s, e] of iv) {
    if (!cur) { cur = [s, e]; continue; }
    if (s <= cur[1] + 1) cur[1] = Math.max(cur[1], e);
    else { total += cur[1] - cur[0] + 1; cur = [s, e]; }
  }
  if (cur) total += cur[1] - cur[0] + 1;
  return total;
}

export function fmtMonths(n: number | null | undefined) {
  if (n == null) return 'unknown';
  const y = Math.floor(n / 12), m = n % 12;
  return [y ? `${y} yr${y > 1 ? 's' : ''}` : '', m ? `${m} mo` : ''].filter(Boolean).join(' ') || '0 mo';
}
export function dateFormatSignature(d: DateValue | null) {
  if (!d || d.present) return 'present';
  const t = d.text.trim();
  if (/^[A-Za-zÀ-ÿ]+\.?\s/.test(t)) return /^[A-Za-z]{3}\.?\s/.test(t) && t.split(/\s/)[0].replace('.', '').length <= 4 ? 'Mon YYYY' : 'Month YYYY';
  if (/^\d{1,2}\//.test(t)) return 'MM/YYYY';
  if (/^\d{1,2}\./.test(t)) return 'MM.YYYY';
  if (/^\d{1,2}-/.test(t)) return 'MM-YYYY';
  if (/^\d{4}[/.-]\d/.test(t)) return 'YYYY-MM';
  if (/^\d{4}$/.test(t)) return 'YYYY';
  return 'other';
}
