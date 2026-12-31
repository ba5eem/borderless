import { classifyHeading } from './sections.ts';
import { extractContact, COUNTRIES } from './contact.ts';
import { findDateRanges, findSingleDates, rangeBounds, unionMonths, effectiveMonth } from './dates.ts';
import { TITLE_WORDS, COMPANY_SUFFIX, seniorityOf, MANAGEMENT_RE } from './titles.ts';
import { findConcepts } from '../taxonomy/index.ts';
import { tokenize } from '../nlp/tokenize.ts';
import type { Certification, Contact, DateRange, Doc, Education, Entry, DatedEntry, Heading, Line, Occurrence, Resume, Section, SingleDate, SkillItem, Taxonomy } from '../types.ts';

export const BULLET_RE = /^\s*([•●○◦▪▫■□◆◇►▸‣⁃∙·\-–—*+»>✓✔➢➤→◘⦿⚫]|\d{1,2}[.)]|[a-z][.)])\s*/;
export const MALFORMED_BULLET_RE = /^\s*([-�□]|\?(?=\s)|o(?=\s[A-Z])|§|Ø|ü(?=\s)|v(?=\s[A-Z])|q(?=\s[A-Z]))\s*/;

const EXPERIENCE_TYPES = new Set(['experience', 'internships', 'volunteer', 'military', 'projects', 'research', 'leadership', 'open_source']);
const ROLE_TYPE_RE: [string, RegExp][] = [
  ['internship', /\b(intern|internship|co-?op|praktikum|stage)\b/i],
  ['contract', /\b(contract|contractor|contract-to-hire|c2h|fixed[- ]term)\b/i],
  ['freelance', /\b(freelance|freelancer|independent|self[- ]employed|upwork|fiverr|toptal)\b/i],
  ['consulting', /\b(consultant|consulting|advisory)\b/i],
  ['part_time', /\b(part[- ]time)\b/i],
  ['volunteer', /\b(volunteer|pro bono|unpaid)\b/i],
  ['military', /\b(army|navy|air force|marine corps|marines|coast guard|national guard|military|nato|reserves?)\b/i],
  ['self_employment', /\b(founder|co-founder|owner|self[- ]employed|sole proprietor)\b/i],
];

export function buildResume(doc: Doc, tax: Taxonomy, { effectiveDate }: { effectiveDate: string }): Resume {
  const lines = doc.lines;
  const bodySize = medianFontSize(lines);
  const sections: Section[] = [];
  let cur: Section = { type: 'header', heading: null, headingLineIndex: null, confidence: 1, lines: [], start: 0 };
  const headings: Heading[] = [];
  lines.forEach((ln, i) => {
    let h = ln.region === 'body' || ln.region === 'table' || ln.region === 'textbox' ? classifyHeading(ln.text, { bold: ln.bold, fontSize: ln.fontSize, bodyFontSize: bodySize, styleHeading: ln.styleHeading }) : null;
    // A styled short line that is entirely a known skill/tool name (e.g., "AWS" in a sidebar) is content, not a heading.
    if (h && h.type === 'unknown') { const oc = findConcepts(tax, ln.text.trim()); if (oc.length && oc.reduce((a, o) => a + o.surface.length, 0) >= ln.text.trim().replace(/[\s,|•·]+/g, '').length * 0.8) h = null; }
    if (h) {
      cur.end = i - 1;
      sections.push(cur);
      cur = { type: h.type, heading: ln.text.trim(), headingLineIndex: i, headingLineId: ln.id, confidence: h.confidence, conventional: h.conventional, letterSpaced: h.letterSpaced, lines: [], start: i + 1 };
      headings.push({ ...h, lineIndex: i, text: ln.text.trim() });
    } else cur.lines.push(i);
  });
  cur.end = lines.length - 1;
  sections.push(cur);
  const lineSection: (number | null)[] = new Array<number | null>(lines.length).fill(null);
  sections.forEach((s, si) => { s.index = si; s.lines.forEach((i) => (lineSection[i] = si)); if (s.headingLineIndex != null) lineSection[s.headingLineIndex] = si; });

  const contact = extractContact(lines);
  const effMonth = effectiveMonth(effectiveDate);

  // Concept occurrences per line (skills context in skills sections)
  const occurrences: Occurrence[] = [];
  lines.forEach((ln, i) => {
    const sec = sections[lineSection[i]!];
    const skillsContext = sec && (sec.type === 'skills' || isListLine(ln.text));
    const toks = tokenize(ln.text);
    for (const o of findConcepts(tax, ln.text, { tokens: toks, skillsContext })) {
      occurrences.push({ ...o, lineIndex: i, lineId: ln.id, section: sec?.type || 'unknown', sectionIndex: sec?.index ?? null, hidden: !!ln.hidden, region: ln.region });
    }
  });

  const experience: Entry[] = [];
  const projects: Entry[] = [];
  for (const s of sections) {
    if (!EXPERIENCE_TYPES.has(s.type)) continue;
    const entries = segmentEntries(s, lines, effMonth);
    for (const e of entries) {
      e.section = s.type;
      e.roleTypes = ROLE_TYPE_RE.filter(([, re]) => re.test(e.headerText)).map(([k]) => k);
      if (s.type === 'internships' && !e.roleTypes.includes('internship')) e.roleTypes.push('internship');
      if (s.type === 'volunteer' && !e.roleTypes.includes('volunteer')) e.roleTypes.push('volunteer');
      if (s.type === 'military' && !e.roleTypes.includes('military')) e.roleTypes.push('military');
      e.seniority = e.title ? seniorityOf(e.title) : null;
      e.isManagement = !!(e.title && MANAGEMENT_RE.test(e.title)) || e.bullets.some((b) => /\b(managed|supervised|led)\s+(a\s+)?(team|staff|group|\d+)/i.test(b.text));
      e.signals = entrySignals(e);
      e.concepts = [...new Set(occurrences.filter((o) => o.lineIndex >= e.startLine! && o.lineIndex <= e.endLine!).map((o) => o.id))];
      if (s.type === 'projects' || s.type === 'open_source' || s.type === 'research') projects.push(e); else experience.push(e);
    }
  }

  const education = extractEducation(sections, lines);
  const certifications = extractCertifications(sections, lines, tax, occurrences);
  const skills = extractSkills(sections, lines);
  const summary = extractSummary(sections, lines, contact);
  const headline = extractHeadline(sections, lines, contact);

  // Total experience (interval union), only paid/professional entries in experience-like sections
  const profEntries = experience.filter((e): e is DatedEntry => !!e.dates && !e.roleTypes.includes('volunteer'));
  const shortIv = profEntries.map((e) => e.bounds.short), longIv = profEntries.map((e) => e.bounds.long);
  const totalExperience = profEntries.length ? {
    minMonths: unionMonths(shortIv), maxMonths: unionMonths(longIv),
    approximate: profEntries.some((e) => e.bounds.approx),
    entriesCounted: profEntries.length, entriesWithoutDates: experience.filter((e) => !e.dates).length,
    sumWithoutUnion: profEntries.reduce((a, e) => a + (e.bounds.long[1] - e.bounds.long[0] + 1), 0),
  } : null;

  return { sections, headings, lineSection, contact, occurrences, experience, projects, education, certifications, skills, summary, headline, totalExperience, bodyFontSize: bodySize };
}

function medianFontSize(lines: Line[]) {
  const s = lines.map((l) => l.fontSize).filter((x): x is number => !!x).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
}

export function isListLine(t: string) { return (t.match(/[,|•·;]/g) || []).length >= 3 && t.length < 400; }
export function isBulletLine(ln: Pick<Line, 'text' | 'listMarker'>) { return !!ln.listMarker || BULLET_RE.test(ln.text) || MALFORMED_BULLET_RE.test(ln.text); }
export function stripBullet(t: string) { return t.replace(MALFORMED_BULLET_RE, '').replace(BULLET_RE, '').trim(); }

function segmentEntries(section: Section, lines: Line[], effMonth: number): Entry[] {
  const idx = section.lines;
  const entries: Entry[] = [];
  const anchors: { k: number; li: number; range: DateRange | null; single: SingleDate | null }[] = [];
  idx.forEach((li, k) => {
    const ln = lines[li];
    if (isBulletLine(ln) && ln.text.length > 80) return;
    const r = findDateRanges(ln.text);
    const single = r.length ? null : (!isBulletLine(ln) && ln.text.length < 120 ? findSingleDates(ln.text).filter((d) => d.date.precision !== 'year' || /\b(19|20)\d\d\s*$/.test(ln.text.trim())) : []);
    if (r.length || (single && single.length === 1 && section.type !== 'experience')) anchors.push({ k, li, range: r[0] || null, single: single?.[0] || null });
    // An undated role header between two bullet blocks ("Engineer | Acme LLC" after the previous
    // role's bullets, followed by its own) still starts an entry, so it is not merged upward.
    else if (k > 0 && k + 1 < idx.length && !isBulletLine(ln) && ln.text.length < 100 && !/[.!?]$/.test(ln.text.trim())
      && isBulletLine(lines[idx[k - 1]]) && isBulletLine(lines[idx[k + 1]])
      && splitHeader(ln.text).length >= 2 && (TITLE_WORDS.test(ln.text) || LEGAL_SUFFIX.test(ln.text))) anchors.push({ k, li, range: null, single: null });
  });
  if (!anchors.length) {
    // No dates: treat header-like lines followed by bullets as entries
    let curE = null as Entry | null;
    idx.forEach((li) => {
      const ln = lines[li];
      if (!isBulletLine(ln) && ln.text.length < 100 && !/[.!?]$/.test(ln.text.trim())) {
        curE = newEntry([li], lines, null, effMonth); entries.push(curE);
      } else if (curE) addBody(curE, li, lines); else { curE = newEntry([], lines, null, effMonth); curE.startLine = li; entries.push(curE); addBody(curE, li, lines); }
    });
    return entries.filter((e) => e.headerLines.length || e.bullets.length);
  }
  let used = new Set<number>();
  anchors.forEach((a, ai) => {
    const header = [a.k];
    // Preceding header-ish lines (up to 2), not bullets, not used, after previous anchor
    const prevK = ai > 0 ? anchors[ai - 1].k : -1;
    for (let j = a.k - 1; j > prevK && header.length < 3; j--) {
      const ln = lines[idx[j]];
      if (used.has(j) || isBulletLine(ln) || ln.text.length > 100 || /[.!?]$/.test(ln.text.trim())) break;
      header.unshift(j);
    }
    // Following header-ish lines (up to 2)
    const nextK = ai + 1 < anchors.length ? anchors[ai + 1].k : idx.length;
    for (let j = a.k + 1; j < nextK && header.length < 4; j++) {
      const ln = lines[idx[j]];
      if (isBulletLine(ln) || ln.text.length > 90 || /[.!?]$/.test(ln.text.trim()) || !looksLikeHeaderPart(ln.text)) break;
      // Stop if the line looks like it belongs to the next entry's header
      if (j + 1 < nextK && j + 1 === nextK - 0) break;
      header.push(j);
    }
    header.forEach((j) => used.add(j));
    const e = newEntry(header.map((j) => idx[j]), lines, a.range, effMonth, a.single);
    entries.push(e);
  });
  // Assign body lines
  for (let ei = 0; ei < entries.length; ei++) {
    const e = entries[ei];
    const lastHeaderK = idx.indexOf(e.headerLines[e.headerLines.length - 1]);
    const nextFirst = ei + 1 < entries.length ? idx.indexOf(entries[ei + 1].headerLines[0]) : idx.length;
    for (let k = lastHeaderK + 1; k < nextFirst; k++) addBody(e, idx[k], lines);
    e.endLine = Math.max(e.endLine!, ...e.bullets.map((b) => b.lineIndex), ...e.headerLines);
  }
  // Lines before first entry
  const firstK = idx.indexOf(entries[0].headerLines[0]);
  if (firstK > 0) entries[0].orphanLines = idx.slice(0, firstK);
  return entries;
}

function looksLikeHeaderPart(t: string) {
  return TITLE_WORDS.test(t) || COMPANY_SUFFIX.test(t) || /^[A-Z][\w&.,'’ -]{1,60}$/.test(t.trim()) || /\b(remote|hybrid|on-?site)\b/i.test(t);
}

function newEntry(headerLines: number[], lines: Line[], range: DateRange | null, effMonth: number, single: SingleDate | null = null): Entry {
  const headerText = headerLines.map((i) => lines[i].text).join(' | ');
  const e = { id: null, headerLines, headerText, startLine: headerLines[0] ?? null, endLine: headerLines[headerLines.length - 1] ?? null, bullets: [], title: null, employer: null, location: null, dates: null, bounds: null, single: single ? single.date : null } as unknown as Entry; // section, title and the rest are filled in below and by the caller
  if (range) {
    e.dates = { start: range.start, end: range.end, text: range.text };
    e.bounds = rangeBounds(range, effMonth);
    e.current = !!range.end.present;
  }
  const parts = splitHeader(headerText.replace(range ? range.text : '\u0000', ' ').replace(single ? single.text : '\u0000', ' '));
  const loc = parts.find((p) => /^[A-Z][a-zA-Z .'-]+,\s*[A-Z]{2}$|^(remote|hybrid|on-?site)$/i.test(p) || /,\s*(United States|USA|UK|Canada|Germany|India|Philippines|Australia|Remote)$/i.test(p) || COUNTRIES.includes(p));
  if (loc) e.location = loc;
  const rest = parts.filter((p) => p !== loc && p.length > 1);
  // A part ending in a role word ("Senior Software Engineer") is a title even when it contains a
  // word that also names companies ("Software"); a legal suffix ("Inc.", "LLC") marks an employer.
  const titleScore = (p: string) => (LEGAL_SUFFIX.test(p) ? 0 : TITLE_END.test(p) ? 3 : TITLE_WORDS.test(p) && !COMPANY_SUFFIX.test(p) ? 2 : TITLE_WORDS.test(p) ? 1 : 0);
  let titleIdx = -1;
  rest.forEach((p, i) => { if (titleScore(p) > (titleIdx < 0 ? 0 : titleScore(rest[titleIdx]))) titleIdx = i; });
  if (titleIdx >= 0) e.title = rest[titleIdx];
  const compScore = (p: string) => (LEGAL_SUFFIX.test(p) ? 3 : COMPANY_SUFFIX.test(p) ? 2 : !TITLE_WORDS.test(p) ? 1 : 0);
  let compIdx = -1;
  rest.forEach((p, i) => { if (i !== titleIdx && compScore(p) > (compIdx < 0 ? 0 : compScore(rest[compIdx]))) compIdx = i; });
  if (compIdx >= 0) e.employer = rest[compIdx];
  if (!e.title && rest.length >= 2 && compIdx >= 0) e.title = rest.find((p, i) => i !== compIdx) || null;
  e.id = 'exp-' + (e.startLine ?? 'x');
  return e;
}

const LEGAL_SUFFIX = /\b(inc|incorporated|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|gmbh|plc|pty|pte|s\.a|b\.v|ag)\.?$/i;
const TITLE_END = new RegExp(TITLE_WORDS.source.replace(/\\b$/, '') + '\\.?$', 'i');

function splitHeader(t: string) {
  // "Austin, TX" stays whole: a comma before a two-letter region code does not split.
  return t.split(/\s+\|\s+|\s+[—–]\s+|\s+-\s+|\s*,\s+(?=[A-Z])(?![A-Z]{2}\b)|\s+at\s+|\s+@\s+|\t+|\s{3,}|\s*•\s*|\s*·\s*/)
    .map((s) => s.replace(/[()]/g, '').trim()).filter((s) => s && !/^\|+$/.test(s));
}

function addBody(e: Entry, li: number, lines: Line[]) {
  const ln = lines[li];
  const text = stripBullet(ln.text);
  if (!text) return;
  const bullet = isBulletLine(ln);
  // Continuation lines: wrapped bullet text (starts lowercase, previous bullet did not end with period)
  const prev = e.bullets[e.bullets.length - 1];
  const prevLn = prev ? lines[prev.lineIndex] : null;
  // Geometry: a non-bullet line indented past the bullet marker continues that bullet (PDF wraps).
  const indented = !!(prev?.isBullet && prevLn?.bbox && ln.bbox && prevLn.page === ln.page && ln.bbox[0] > prevLn.bbox[0] + 3 && ln.bbox[1] - prevLn.bbox[3] < (ln.fontSize || 10) * (prev.lineIndexes.length + 1.5));
  if (!bullet && prev && !/[.!?]$/.test(prev.text) && (/^[a-z(]/.test(text) || indented)) { prev.text += ' ' + text; prev.lineIndexes.push(li); e.endLine = li; return; }
  e.bullets.push({ text, raw: ln.text, lineIndex: li, lineIndexes: [li], lineId: ln.id, isBullet: bullet, marker: (ln.text.match(BULLET_RE) || ln.text.match(MALFORMED_BULLET_RE) || [null, null])[1] || ln.listMarker || null });
  e.endLine = li;
}

// ---------- education ----------
const degree = (level: string, rank: number, words: string, abbr?: string) => {
  const w = new RegExp('\\b(' + words + ')\\b', 'i');
  const a = abbr ? new RegExp('(?<![A-Za-z])(' + abbr + ')(?![A-Za-z])') : null;
  return { level, rank, re: { test: (t: string) => w.test(t) || (!!a && a.test(t)) }, match: (t: string): string | null => (w.exec(t) || (a && a.exec(t)) || [null])[0] };
};
// Long forms are case-insensitive; abbreviations are case-sensitive (so "be", "as", "ms" in prose never match).
export const DEGREE_PATTERNS = [
  degree('doctorate', 5, "ph\\.?\\s?d|d\\.phil|doctor of philosophy|doctorate|doctoral degree|doctor of [a-z]+|pharm\\.?d|psy\\.?d", 'Ph\\.?D\\.?|PhD|Ed\\.?D\\.?|D\\.?Sc\\.?|M\\.D\\.|MD|J\\.D\\.|JD|DDS|DMD|DVM|DPhil'),
  degree('master', 4, "master(?:'s|s)?(?: degree| of [a-z]+)?|magister|maestr[ií]a|máster|mestrado|laurea magistrale|diplom-ingenieur|dipl\\.?-ing", 'M\\.?S\\.?c?\\.?|MSc|M\\.S\\.|MS|M\\.A\\.|MA|M\\.?Eng\\.?|MEng|MBA|M\\.B\\.A\\.|M\\.?Ed\\.?|MFA|MPH|MSW|MPA|LL\\.?M|M\\.?Tech|MPhil|MRes|MSN'),
  degree('bachelor', 3, "bachelor(?:'s|s)?(?: degree| of [a-z]+)?|licenciatura|licenciado|grado en|laurea|bacharelado|undergraduate degree|four-year degree|4-year degree", 'B\\.?S\\.?c?\\.?|BSc|B\\.S\\.|BS|B\\.A\\.|BA|B\\.?Eng\\.?|BEng|B\\.?Tech|BTech|B\\.E\\.|BE|BBA|B\\.?Com|BCom|BFA|B\\.?Ed|BSN|AB'),
  degree('associate', 2, "associate(?:'s)? degree|associate of (?:arts|science|applied science)|foundation degree|two-year degree|2-year degree", 'A\\.A\\.S?|AAS|A\\.S\\.|AA|HND'),
  degree('diploma', 1, 'diploma|certificate program|technical certificate|vocational certificate|high school|secondary school|ged|a-levels|baccalaureate|abitur', 'GED'),
];
const INSTITUTION_RE = /\b(university|universit[äéàa]t?|universidad|universidade|università|college|institute|institut|instituto|polytechnic|politecnico|school of|academy|escuela|école|hochschule|fachhochschule|conservatory|seminary|iit|mit|ucla|nyu|usc|cmu)\b/i;
const FIELD_RE = /\b(?:in|of)\s+([A-Z][A-Za-z&,' -]{2,60}?)(?=\s*(?:[,;|(]|–|—|-\s|\d|$|\bwith\b|\bminor\b|\bconcentration\b))/;

export function extractEducation(sections: Section[], lines: Line[]): Education[] {
  const out: Education[] = [];
  for (const s of sections) {
    if (s.type !== 'education') continue;
    let cur: Education | null = null;
    for (const li of s.lines) {
      const t = stripBullet(lines[li].text);
      if (!t) continue;
      const deg = DEGREE_PATTERNS.find((d) => d.re.test(t));
      const inst = INSTITUTION_RE.test(t);
      if (deg && (!cur || cur.degree)) { cur = { degree: null, level: null, rank: null, field: null, institution: null, status: 'unknown', date: null, gpa: null, lines: [], coursework: null }; out.push(cur); }
      if (!cur && inst) { cur = { degree: null, level: null, rank: null, field: null, institution: null, status: 'unknown', date: null, gpa: null, lines: [], coursework: null }; out.push(cur); }
      if (!cur) continue;
      cur.lines.push(li);
      if (deg && !cur.degree) { cur.degree = deg.match(t); cur.level = deg.level; cur.rank = deg.rank; const f = FIELD_RE.exec(t); if (f) cur.field = f[1].trim(); }
      if (inst && !cur.institution) cur.institution = t.split(/\s+[|–—-]\s+|,\s+(?=[A-Z])|\t/).find((p) => INSTITUTION_RE.test(p))?.trim() || t;
      const dr = findDateRanges(t)[0];
      const sd = findSingleDates(t);
      if (dr) cur.date = { start: dr.start, end: dr.end, text: dr.text };
      else if (sd.length) cur.date = { end: sd[sd.length - 1].date, text: sd[sd.length - 1].text };
      if (/\b(expected|anticipated|candidate|in progress|ongoing|pursuing|currently enrolled|present)\b/i.test(t) || (dr && dr.end.present)) cur.status = 'in_progress';
      else if (/\b(incomplete|did not complete|coursework towards|some college|withdrew)\b/i.test(t)) cur.status = 'incomplete';
      else if (cur.date && cur.status === 'unknown') cur.status = 'completed_or_dated';
      const g = /\bGPA[:\s]*([0-4]\.\d{1,2})(?:\s*\/\s*([0-9.]+))?/i.exec(t);
      if (g) cur.gpa = g[1] + (g[2] ? '/' + g[2] : '');
      if (/\b(relevant\s+)?coursework\b/i.test(t)) cur.coursework = t.replace(/.*coursework\s*[:\-–]?\s*/i, '');
    }
  }
  return out;
}

// ---------- certifications ----------
export function extractCertifications(sections: Section[], lines: Line[], tax: Taxonomy, occurrences: Occurrence[]): Certification[] {
  const out: Certification[] = [];
  const certSections = sections.filter((s) => s.type === 'certifications' || s.type === 'licenses' || s.type === 'training');
  const certOcc = occurrences.filter((o) => tax.concepts.get(o.id)?.type === 'cert');
  const handled = new Set<number>();
  for (const s of certSections) {
    for (const li of s.lines) {
      const t = stripBullet(lines[li].text);
      if (!t || t.length < 3) continue;
      const occ = certOcc.filter((o) => o.lineIndex === li);
      out.push(certRecord(t, li, lines[li].id, occ.map((o) => o.id), s.type));
      handled.add(li);
    }
  }
  // Certifications mentioned elsewhere (e.g., "AWS Certified Solutions Architect" in summary)
  for (const o of certOcc) {
    if (handled.has(o.lineIndex)) continue;
    handled.add(o.lineIndex);
    out.push({ ...certRecord(lines[o.lineIndex].text, o.lineIndex, o.lineId, [o.id], o.section), outsideCertSection: true });
  }
  return out;
}

// Leadership signals stated in an entry's bullets: people management, ownership of an outcome or
// system, and work across functions. Each is a phrase match, so it shows what is written, not ability.
const OWNERSHIP_RE = /\b(owned|ownership of|own(?:s|ed)? the|accountable for|end-to-end|single point of contact|sole (?:developer|engineer|owner)|drove|spearheaded|took over|responsible for delivering)\b/i;
const CROSS_FUNCTIONAL_RE = /\b(cross-functional|cross functional|partnered with|collaborated with|worked with|coordinated with|aligned)\b[^.]{0,60}\b(product|design|designers|marketing|sales|finance|legal|operations|support|data|research|engineering|clinical|stakeholders|teams|departments)\b|\b(across|with)\s+\d+\s+(teams|departments|business units)\b/i;
function entrySignals(e: Entry) {
  const at = (re: RegExp) => e.bullets.filter((b) => re.test(b.text)).map((b) => b.lineIndex);
  const out: Entry['signals'] = [];
  if (e.isManagement) out.push({ kind: 'management', lines: at(/\b(managed|supervised|led|mentored|hired|coached)\b/i) });
  const own = at(OWNERSHIP_RE); if (own.length) out.push({ kind: 'ownership', lines: own });
  const cf = at(CROSS_FUNCTIONAL_RE); if (cf.length) out.push({ kind: 'cross_functional', lines: cf });
  return out;
}

// Issuers recognized by name, or from a credential name that only one body awards.
const ISSUERS: [RegExp, string][] = [
  [/\b(AWS|Amazon Web Services)\b/, 'Amazon Web Services'], [/\b(Microsoft|Azure)\b/, 'Microsoft'], [/\bGoogle( Cloud)?\b/, 'Google'],
  [/\b(Cisco|CCNA|CCNP|CCIE)\b/, 'Cisco'], [/\b(CompTIA|A\+|Security\+|Network\+|CySA\+|PenTest\+|CASP\+)(?![\w+])/, 'CompTIA'],
  [/\b(\(ISC\)2|\(ISC\)²|ISC2|CISSP|CCSP|SSCP)\b/, 'ISC2'], [/\b(ISACA|CISA|CISM|CRISC|CGEIT)\b/, 'ISACA'],
  [/\b(PMI|PMP|CAPM|PMI-ACP|PgMP)\b/, 'Project Management Institute'], [/\b(Scrum Alliance|CSM|CSPO)\b/, 'Scrum Alliance'], [/\b(Scrum\.org|PSM|PSPO)\b/, 'Scrum.org'],
  [/\b(CNCF|CKA|CKAD|CKS)\b/, 'Cloud Native Computing Foundation'], [/\bLinux Foundation\b/, 'Linux Foundation'], [/\b(Red Hat|RHCSA|RHCE)\b/, 'Red Hat'],
  [/\bHashiCorp\b/, 'HashiCorp'], [/\bOracle\b/, 'Oracle'], [/\bSalesforce\b/, 'Salesforce'], [/\bDatabricks\b/, 'Databricks'], [/\bSnowflake\b/, 'Snowflake'],
  [/\bTableau\b/, 'Tableau'], [/\bIBM\b/, 'IBM'], [/\bSAP\b/, 'SAP'], [/\bVMware\b/, 'VMware'], [/\b(AXELOS|PeopleCert|ITIL)\b/, 'PeopleCert (ITIL)'],
  [/\b(IIBA|CBAP|CCBA)\b/, 'IIBA'], [/\b(ASQ|CQE|CSSBB|CSSGB)\b/, 'ASQ'], [/\b(SHRM|SHRM-CP|SHRM-SCP)\b/, 'SHRM'], [/\b(HRCI|PHR|SPHR)\b/, 'HRCI'],
  [/\b(AICPA|CPA)\b/, 'AICPA / state board'], [/\b(CFA Institute|CFA)\b/, 'CFA Institute'], [/\b(EC-Council|CEH)\b/, 'EC-Council'], [/\b(OffSec|Offensive Security|OSCP|OSCE)\b/, 'OffSec'],
  [/\b(GIAC|SANS|GSEC|GCIH|GPEN)\b/, 'GIAC'], [/\bNVIDIA\b/, 'NVIDIA'], [/\bHubSpot\b/, 'HubSpot'], [/\bAdobe\b/, 'Adobe'], [/\bAutodesk\b/, 'Autodesk'],
  [/\b(American Red Cross)\b/, 'American Red Cross'], [/\b(American Heart Association|AHA|BLS|ACLS|PALS)\b/, 'American Heart Association'], [/\b(NCLEX)\b/, 'NCSBN'],
  [/\bMeta\b/, 'Meta'], [/\bCoursera\b/, 'Coursera'], [/\bedX\b/, 'edX'], [/\bUdemy\b/, 'Udemy'],
];
export function certIssuer(t: string) {
  const by = /\b(?:issued by|from|by|issuer)\s*:?\s+([A-Z][\w&().'-]*(?:\s+[A-Z][\w&().'-]*){0,5})/.exec(t);
  for (const [re, name] of ISSUERS) if (re.test(t)) return { name, source: 'dictionary' };
  if (by && !/^(19|20)\d\d/.test(by[1])) return { name: by[1].trim(), source: 'stated' };
  return null;
}

function certRecord(t: string, li: number, lineId: string, conceptIds: string[], sectionType: string): Certification {
  let status = 'stated';
  if (/\b(in progress|ongoing|pursuing|studying for|preparing for|currently studying|currently enrolled|candidate|expected|exam scheduled|scheduled)\b/i.test(t)) status = 'in_progress';
  else if (/\b(planned|planning to|plan to|intend to|will take|upcoming|target(?:ing)?)\b/i.test(t)) status = 'planned';
  else if (/\b(expired|lapsed|inactive)\b/i.test(t)) status = 'expired';
  const id = /\b(?:credential|license|licence|cert(?:ificate)?|registration)?\s*(?:id|no\.?|number|#)\s*[:#]?\s*([A-Z0-9-]{4,})/i.exec(t);
  const exp = /\b(?:expires?|expiration|exp\.?|valid (?:until|through))\s*[:\-]?\s*([A-Za-z]{3,9}\.?\s+\d{4}|\d{1,2}\/\d{4}|\d{4})/i.exec(t);
  const dates = findSingleDates(t);
  return { text: t, lineIndex: li, lineId, conceptIds, status, issuer: certIssuer(t)?.name || null, credentialId: id ? id[1] : null, expires: exp ? exp[1] : null, dates: dates.map((d) => d.text), section: sectionType };
}

// ---------- skills ----------
export function extractSkills(sections: Section[], lines: Line[]): SkillItem[] {
  const items: SkillItem[] = [];
  for (const s of sections) {
    if (s.type !== 'skills' && s.type !== 'soft_skills') continue;
    for (const li of s.lines) {
      let t = stripBullet(lines[li].text);
      const label = /^([A-Za-z &/]{2,40}):\s*/.exec(t);
      if (label) t = t.slice(label[0].length);
      for (const part of t.split(/\s*[,;|•·]\s*|\s{2,}|\t/)) {
        const p = part.trim().replace(/\.$/, '');
        if (p && p.length <= 60) items.push({ text: p, lineIndex: li, category: label ? label[1].trim() : null, rating: /\b(\d\/\d|\d{1,3}%|★+|☆+|●+○*|expert|advanced|intermediate|beginner|basic|proficient|fluent|native)\b/i.exec(part)?.[0] || null });
      }
    }
  }
  return items;
}

// ---------- summary & headline ----------
function extractSummary(sections: Section[], lines: Line[], contact: Contact): Resume['summary'] {
  const s = sections.find((x) => x.type === 'summary') || null;
  const obj = sections.find((x) => x.type === 'objective') || null;
  const pick = s || obj;
  if (pick) return { text: pick.lines.map((i) => lines[i].text).join(' ').trim(), lines: pick.lines, kind: s ? 'summary' : 'objective', explicit: true };
  // Unlabelled paragraph in header area
  const header = sections.find((x) => x.type === 'header');
  if (header) {
    const para = header.lines.filter((i) => lines[i].text.split(/\s+/).length >= 15 && !/@/.test(lines[i].text));
    if (para.length) return { text: para.map((i) => lines[i].text).join(' '), lines: para, kind: 'summary', explicit: false };
  }
  return null;
}

function extractHeadline(sections: Section[], lines: Line[], contact: Contact): Resume['headline'] {
  const header = sections.find((x) => x.type === 'header');
  const hs = sections.find((x) => x.type === 'headline');
  if (hs && hs.lines.length) return { text: lines[hs.lines[0]].text.trim(), lineIndex: hs.lines[0] };
  if (!header) return null;
  const nameIdx = contact.name?.lineIndex ?? -1;
  for (const i of header.lines) {
    if (i <= nameIdx) continue;
    const t = lines[i].text.trim();
    if (!t || /@|\d{3}|https?:|www\./.test(t) || t.split(/\s+/).length > 12) continue;
    if (TITLE_WORDS.test(t)) return { text: t.replace(/\s*[|•·]\s*$/, ''), lineIndex: i };
  }
  return null;
}
