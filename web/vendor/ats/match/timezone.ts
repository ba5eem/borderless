// Time-zone overlap, computed from stated offsets only. Abbreviations that change with daylight
// saving (ET, PT, CET…) carry both offsets, so the overlap is given as a range, and a status is
// only decided when every possible offset agrees. Nothing here reads a clock or a time-zone database.
import type { EligibilityAnswers, EligibilityStatus, Interval, JobTimezone } from '../types.ts';

// Standard and daylight offsets, in hours from UTC, for abbreviations commonly used in postings.
export const ZONES: Record<string, number[]> = {
  UTC: [0], GMT: [0], BST: [1], WET: [0, 1], CET: [1, 2], CEST: [2], EET: [2, 3], MSK: [3],
  IST: [5.5], SGT: [8], PHT: [8], HKT: [8], AWST: [8], JST: [9], KST: [9], AEST: [10, 11], AEDT: [11], NZST: [12, 13],
  EST: [-5], EDT: [-4], ET: [-5, -4], CST: [-6], CDT: [-5], CT: [-6, -5], MST: [-7], MDT: [-6], MT: [-7, -6],
  PST: [-8], PDT: [-7], PT: [-8, -7], AKST: [-9], HST: [-10],
};
const NAMES: Record<string, string> = { eastern: 'ET', central: 'CT', mountain: 'MT', pacific: 'PT' };

const num = (sign: string, h: string, m: string | undefined) => (sign === '-' || sign === '−' ? -1 : 1) * (+h + (m ? +m / 60 : 0));

// Offsets named in a piece of text: "UTC+8", "GMT-5 to GMT-3", "EST", "Pacific time".
export function parseOffsets(text: string | null | undefined): { offsets: number[]; text: string } | null {
  if (!text) return null;
  const t = String(text);
  const range = /\b(?:UTC|GMT)\s?([+\-−])\s?(\d{1,2})(?::(\d\d))?\s*(?:to|-|–)\s*(?:UTC|GMT)?\s?([+\-−])\s?(\d{1,2})(?::(\d\d))?/i.exec(t);
  if (range) {
    const a = num(range[1], range[2], range[3]), b = num(range[4], range[5], range[6]);
    const lo = Math.min(a, b), hi = Math.max(a, b), out: number[] = [];
    for (let x = lo; x <= hi; x += 1) out.push(x);
    return { offsets: out, text: range[0] };
  }
  const one = /\b(?:UTC|GMT)\s?([+\-−])\s?(\d{1,2})(?::(\d\d))?/i.exec(t);
  if (one) return { offsets: [num(one[1], one[2], one[3])], text: one[0] };
  const abbr = new RegExp(`\\b(${Object.keys(ZONES).join('|')})\\b`).exec(t);
  if (abbr) return { offsets: ZONES[abbr[1]], text: abbr[0] };
  const name = /\b(eastern|central|mountain|pacific)\s+(?:standard\s+)?time\b/i.exec(t);
  if (name) return { offsets: ZONES[NAMES[name[1].toLowerCase()]], text: name[0] };
  if (/^\s*(?:UTC|GMT)\s*$/i.test(t)) return { offsets: [0], text: t.trim() };
  return null;
}

// "9-17", "09:00–17:30", "9am to 5pm" → [start, end] in hours.
export function parseHours(text: string | null | undefined): Interval | null {
  const m = /(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:to|-|–)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)?/i.exec(text || '');
  if (!m) return null;
  const conv = (h: string, mm: string | undefined, ap: string | undefined) => { let x = +h % (ap ? 12 : 24); if (ap && ap.toLowerCase() === 'pm') x += 12; return x + (mm ? +mm / 60 : 0); };
  const s = conv(m[1], m[2], m[3]), e = conv(m[4], m[5], m[6] || m[3]);
  return e === s ? null : [s, e];
}

// Hours shared by two daily windows given in UTC (each [start, end], end may pass midnight).
function shared(a: Interval, b: Interval) {
  const norm = ([s, e]: Interval): Interval => { const s2 = ((s % 24) + 24) % 24; let e2 = ((e % 24) + 24) % 24; if (e2 <= s2) e2 += 24; return [s2, e2]; };
  const [as, ae] = norm(a), [bs, be] = norm(b);
  let best = 0;
  for (const k of [-24, 0, 24]) best += Math.max(0, Math.min(ae, be + k) - Math.max(as, bs + k));
  return Math.round(best * 100) / 100;
}

export const DEFAULT_JOB_HOURS = [9, 17];

// job: { text, offsets?, overlapHours? }; answers: { timezone: 'UTC+8', availableHours: '9-17' }.
export function timezoneFit(jobTz: JobTimezone, answers: Pick<EligibilityAnswers, 'timezone' | 'availableHours'> = {}): { status: EligibilityStatus; overlap: [number, number] | null; required?: number; reason: string } {
  const jobZone = jobTz?.offsets ? { offsets: jobTz.offsets } : parseOffsets(jobTz?.text);
  const mine = parseOffsets(answers.timezone);
  if (!jobZone || !mine) return { status: 'unknown', overlap: null, reason: !jobZone ? 'The posting names no offset or zone that can be compared.' : 'Give your time zone as an offset (UTC+8) or abbreviation (PST) to compare.' };
  const myHours = parseHours(answers.availableHours) || DEFAULT_JOB_HOURS;
  const required = jobTz.overlapHours ?? null;
  const values: number[] = [];
  for (const jo of jobZone.offsets) for (const mo of mine.offsets) values.push(shared([DEFAULT_JOB_HOURS[0] - jo, DEFAULT_JOB_HOURS[1] - jo], [myHours[0] - mo, myHours[1] - mo]));
  const lo = Math.min(...values), hi = Math.max(...values);
  const overlap = lo === hi ? `${lo} h` : `${lo}–${hi} h`;
  const assumed = `Assumes the employer works ${DEFAULT_JOB_HOURS[0]}:00–${DEFAULT_JOB_HOURS[1]}:00 in its zone${parseHours(answers.availableHours) ? '' : ' and you work the same local hours'}.`;
  if (required == null) return { status: 'unknown', overlap: [lo, hi], reason: `About ${overlap} of shared working time. The posting states no minimum overlap. ${assumed}` };
  const status = lo >= required ? 'met' : hi < required ? 'not_met' : 'unknown';
  return { status, overlap: [lo, hi], required, reason: `About ${overlap} of shared working time against ${required} h required${status === 'unknown' ? ', depending on daylight saving' : ''}. ${assumed}` };
}
