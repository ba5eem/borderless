import { parseOffsets } from '../match/timezone.ts';
// Job posting extraction: requirements with mandatory/preferred status, OR-groups,
// thresholds, eligibility terms and source spans. Boilerplate (about-us, benefits,
// EEO) is separated so it never becomes keyword requirements.
import { findConcepts, isHardSkill } from '../taxonomy/index.ts';
import { tokenize } from '../nlp/tokenize.ts';
import { STOPWORDS } from '../nlp/lexicon.ts';
import { DEGREE_PATTERNS } from '../resume/structure.ts';
import { seniorityOf, TITLE_WORDS } from '../resume/titles.ts';
import { fnv1a } from '../util/hash.ts';
import type { Importance, Job, Requirement, RequirementKind, Taxonomy } from '../types.ts';

const H = (list: string[]) => new RegExp('^(?:' + list.join('|') + ')\\s*:?$', 'i');
const HEADINGS: [string, RegExp][] = [
  ['mandatory', H(['requirements', 'qualifications', 'minimum qualifications', 'basic qualifications', 'required qualifications', 'required skills', 'required experience', "what you'll need", 'what you will need', 'what you need', 'what you bring', "what you'll bring", 'must[- ]haves?', 'must have skills', 'you have', "you'll have", 'you will have', "what we're looking for", 'what we are looking for', 'who you are', 'about you', 'skills (?:&|and) experience', 'experience (?:&|and) skills', 'key requirements', 'your profile', 'your skills', 'the ideal candidate', 'ideal candidate', 'candidate requirements', 'job requirements', 'skills required', 'essential (?:skills|criteria|requirements)', 'requisitos', 'requisitos mínimos', 'profil recherché', 'anforderungen', 'dein profil', 'ihr profil', 'what you should have', 'requirements and qualifications', 'qualifications (?:&|and) requirements', 'technical requirements', 'experience required', 'skills'])],
  ['preferred', H(['preferred qualifications', 'preferred skills', 'preferred experience', 'nice to haves?', 'nice-to-haves?', 'bonus points?', 'bonus', 'pluses', 'plus', 'desired (?:skills|qualifications)', 'desirable', 'desirable (?:skills|criteria)', "it(?:'s| would be) (?:great|nice) if you", 'extra credit', 'ideally', 'additional qualifications', 'good to have', "it'?s a plus if", 'even better if', 'bonus if you have', 'standout qualifications', 'deseable', 'wünschenswert'])],
  ['responsibilities', H(['responsibilities', 'key responsibilities', 'job responsibilities', "what you'll do", 'what you will do', 'what you will be doing', "what you'll be doing", 'the role', 'your role', 'role overview', 'duties', 'key duties', 'duties and responsibilities', 'day[- ]to[- ]day', 'in this role,? you will', 'your responsibilities', 'your mission', 'the opportunity', 'what the job involves', 'job description', 'about the role', 'position summary', 'role description', 'responsabilidades', 'missions', 'deine aufgaben', 'ihre aufgaben', 'aufgaben'])],
  ['benefits', H(['benefits', 'perks', 'perks (?:&|and) benefits', 'benefits (?:&|and) perks', 'what we offer', 'we offer', 'why join us', 'why work with us', 'why you.?ll love (?:working )?(?:here|with us)', 'compensation (?:&|and) benefits', 'total rewards', 'our benefits', 'what.?s in it for you', 'beneficios', 'avantages', 'wir bieten'])],
  ['about', H(['about us', 'about the company', 'who we are', 'our mission', 'our story', 'our values', 'about the team', 'the team', 'company overview', 'our culture', 'life at .{2,30}', 'about [A-Z][\\w& .-]{1,30}'])],
  ['eeo', H(['equal (?:employment )?opportunity(?: employer)?', 'eeo(?: statement)?', 'diversity(?:,? equity,? (?:&|and) inclusion)?', 'accommodations?', 'reasonable accommodations?', 'privacy(?: notice| policy)?', 'pay transparency', 'e-verify', 'disclaimer', 'legal'])],
  ['instructions', H(['how to apply', 'application process', 'to apply', 'apply', 'next steps', 'interview process', 'our (?:hiring|interview) process', 'application instructions', 'hiring process'])],
];
const EEO_LINE = /\b(equal (employment )?opportunity|without regard to|regardless of (race|age|gender)|race, color, religion|sexual orientation|gender identity|national origin|protected veteran|disability status|affirmative action|reasonable accommodation|e-verify|pay transparency|we celebrate diversity|committed to (building a )?diverse|fair chance|arrest (and|or) conviction|privacy notice|candidate privacy)\b/i;
const BENEFIT_LINE = /\b(401\(?k\)?|health(care)?,? dental|dental,? (and )?vision|paid time off|\bPTO\b|parental leave|stock options|equity package|wellness stipend|home office stipend|learning (and development )?budget|unlimited (vacation|pto)|medical insurance|life insurance|gym membership|free lunch|company retreats?)\b/i;
const PREF_CUE = /\b(preferred|preferable|nice[- ]to[- ]have|(is|are|would be) (a )?(big |huge |strong )?(plus|bonus|advantage)|a plus\b|bonus( points)?|ideally|desirable|desired|advantageous|beneficial|helpful|good to have|familiarity with .{0,40} (is|a) plus|not required|optional)\b/i;
const MAND_CUE = /\b(must|required|requirement|minimum|at least|need(s)? to have|essential|mandatory|you have|you'll have|you will have|proven|demonstrated|strong|solid|deep|expert(ise)?|proficien(t|cy))\b/i;
const REQ_SHAPE = /\b(years?|experience|knowledge|proficien|familiar|understanding|ability|able to|skills?|degree|bachelor|master|certif|license|fluent|expertise|background in|track record|comfortable with|hands-on|working with)\b/i;
const OR_CUES = /\b(such as|e\.g\.|eg\.|e\.g|for example|like|including|one or more of|one of|any of|either|or similar|or equivalent|or comparable|or related|and\/or)\b/i;
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };
const YEARS_RE = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*(\d{1,2})\s*\+?\s*)?(?:\(\s*\d+\s*\)\s*)?(?:years?|yrs?)\b(?:\s*(?:of)?\s*(?:professional|relevant|industry|hands-on|practical|commercial|work|full-time|related)?\s*(?:experience)?)?/gi;
const MIN_YEARS_RE = /\b(?:minimum|at least|min\.?)\s+(?:of\s+)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:years?|yrs?)/i;

interface SourceLine { text: string; start: number }
/** A requirement before it has its number. */
type Draft = Omit<Requirement, 'id'>;

export function parseJob(text: string, tax: Taxonomy): Job {
  const rawLines = text.replace(/\r\n?/g, '\n').split('\n');
  const lines: SourceLine[] = [];
  let offset = 0;
  for (const l of rawLines) { lines.push({ text: l, start: offset }); offset += l.length + 1; }
  const job: Job = { title: null, company: null, department: null, location: null, workMode: null, locationRestrictions: [], employmentType: [], seniority: null, compensation: null, travel: null, timezone: null, relocation: null, clearance: null, workAuthorization: null, languages: [], applicationInstructions: [], fileFormatInstructions: null, sections: [], requirements: [], responsibilities: [], boilerplate: [], warnings: [], noQualifications: false, lines: lines.map((l) => l.text) };

  // Section classification
  let section = 'intro';
  const lineSection: string[] = [];
  lines.forEach((l, i) => {
    const t = l.text.trim().replace(/^[#*•\-\s]+|[*:\s]+$/g, '').trim();
    let hit: string | null = null;
    if (t && t.length <= 70 && !/[.!?]$/.test(t)) for (const [k, re] of HEADINGS) if (re.test(t)) { hit = k; break; }
    if (hit) { section = hit; job.sections.push({ type: hit, heading: t, line: i }); lineSection.push('heading'); return; }
    lineSection.push(section);
  });

  // Title / company / department (header area)
  const firstLines = lines.slice(0, 8).map((l) => l.text.trim()).filter(Boolean);
  const titleLine = lines.find((l) => /^\s*(job title|position|role|title)\s*[:\-]/i.test(l.text));
  if (titleLine) job.title = titleLine.text.replace(/^\s*(job title|position|role|title)\s*[:\-]\s*/i, '').trim();
  else { const cand = firstLines.find((t) => TITLE_WORDS.test(t) && t.split(/\s+/).length <= 10 && !/[.!?]$/.test(t)); if (cand) job.title = cand.replace(/\s*[-–|@].*$/, '').replace(/\s+at\s+.*$/i, '').trim(); }
  const compLine = lines.find((l) => /^\s*(company|organization|employer)\s*[:\-]/i.test(l.text));
  if (compLine) job.company = compLine.text.replace(/^\s*(company|organization|employer)\s*[:\-]\s*/i, '').trim();
  else {
    const m = /\b(?:at|join)\s+([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})(?=[\s,.!]|$)/.exec(firstLines.join(' \n ')) || /^About\s+([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,2})\s*$/m.exec(text) || /\b([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,2})\s+is\s+(?:hiring|looking for|seeking)\b/.exec(text);
    if (m && !/^(The|Our|We|This|You|A|An)$/.test(m[1])) job.company = m[1].trim();
  }
  const deptLine = lines.find((l) => /^\s*(department|team)\s*[:\-]/i.test(l.text));
  if (deptLine) job.department = deptLine.text.replace(/^\s*(department|team)\s*[:\-]\s*/i, '').trim();
  if (job.title) job.seniority = seniorityOf(job.title);

  // Global attribute extraction (whole text, boilerplate included for logistics)
  extractLogistics(text, lines, job);

  // Requirements
  const reqs: Draft[] = [];
  const add = (r: Draft) => reqs.push(r);
  lines.forEach((l, i) => {
    const sec = lineSection[i];
    const t = l.text.trim();
    if (!t || sec === 'heading') return;
    if (sec === 'about' || sec === 'benefits' || sec === 'eeo' || EEO_LINE.test(t) || (BENEFIT_LINE.test(t) && sec !== 'mandatory' && sec !== 'preferred')) { job.boilerplate.push({ line: i, text: t, reason: EEO_LINE.test(t) ? 'equal-opportunity / legal' : sec === 'benefits' || BENEFIT_LINE.test(t) ? 'benefits' : 'company marketing' }); return; }
    if (sec === 'instructions') { job.applicationInstructions.push({ line: i, text: t }); return; }
    const clean = t.replace(/^[•●○◦▪■►\-–—*+>✓✔]\s*|^\d{1,2}[.)]\s*/, '');
    if (sec === 'responsibilities') {
      job.responsibilities.push({ id: 'resp-' + i, line: i, text: clean, start: l.start });
      // Concepts named in responsibilities become inferred (lower-weight) skill requirements
      for (const g of conceptGroups(clean, tax)) add(makeSkillReq(g, clean, i, l.start, 'unknown', 'responsibilities', tax, 0.6));
      return;
    }
    const isReqSection = sec === 'mandatory' || sec === 'preferred';
    const looksReq = REQ_SHAPE.test(clean) || isReqSection;
    if (sec === 'intro' && !looksReq) return;
    if (!isReqSection && !looksReq) return;
    let importance: Importance = sec === 'preferred' ? 'preferred' : sec === 'mandatory' ? 'mandatory' : 'unknown';
    if (PREF_CUE.test(clean)) importance = 'preferred';
    else if (importance === 'unknown' && /\b(must|required|minimum|at least|essential|mandatory)\b/i.test(clean)) importance = 'mandatory';
    const conf = isReqSection ? 0.9 : 0.6;
    // Years of experience
    for (const y of extractYears(clean, tax)) add({ ...y, kind: 'experience_years', importance, text: clean, line: i, start: l.start, confidence: conf, category: 'experience' });
    // Education
    const edu = extractEducationReq(clean);
    if (edu) add({ kind: 'education', importance, text: clean, line: i, start: l.start, confidence: conf, category: importance === 'preferred' ? 'preferred' : 'education_certs', ...edu });
    // Skills & certifications (concept groups)
    const skillsCtx = isReqSection && (clean.split(/\s+/).length <= 6 || (clean.match(/[,;/]/g) || []).length >= 2);
    for (const g of conceptGroups(clean, tax, skillsCtx)) {
      const c = tax.get(g.ids[0])!;
      if (c.type === 'humanlang' || c.id === 'written-english') continue; // language proficiency is handled as eligibility
      const cat = c.type === 'cert' ? (importance === 'preferred' ? 'preferred' : 'education_certs') : c.soft ? 'soft_skills' : importance === 'preferred' ? 'preferred' : 'mandatory_hard_skills';
      add(makeSkillReq(g, clean, i, l.start, importance, cat, tax, conf, c.type === 'cert' ? 'certification' : c.soft ? 'soft_skill' : 'skill'));
    }
    if (!conceptGroups(clean, tax, skillsCtx).length && !edu && !extractYears(clean, tax).length && isReqSection && clean.split(/\s+/).length >= 4 && !ELIGIBILITY_LINE.test(clean)) {
      add({ kind: 'unparsed', importance, text: clean, line: i, start: l.start, confidence: 0.3, category: null, conceptIds: [], note: 'No known skill, degree, or experience threshold recognized; review manually.' });
    }
  });

  // Title requirement
  if (job.title) reqs.unshift({ kind: 'title', importance: 'mandatory', text: job.title, line: lines.findIndex((l) => l.text.includes(job.title!)), confidence: 0.8, category: 'title', conceptIds: [] });

  // Deduplicate: same concept set & kind -> merge; mandatory wins; keep all source spans
  const merged = new Map<string, Draft & { sources: NonNullable<Requirement['sources']>; mentions: number }>();
  for (const r of reqs) {
    const key = r.kind === 'skill' || r.kind === 'certification' || r.kind === 'soft_skill' ? r.kind + ':' + [...r.conceptIds!].sort().join('|') : r.kind + ':' + r.line + ':' + (r.minYears ?? '') + (r.level ?? '');
    const prev = merged.get(key);
    const src = { line: r.line, text: r.text, start: r.start, importance: r.importance, origin: r.category };
    if (!prev) { merged.set(key, { ...r, sources: [src], mentions: 1 }); continue; }
    prev.sources.push(src); prev.mentions++;
    const rank = { mandatory: 3, unknown: 2, preferred: 1 };
    if (rank[r.importance] > rank[prev.importance] || (prev.category === 'responsibilities' && r.category !== 'responsibilities')) { Object.assign(prev, { importance: r.importance, category: r.category, text: r.text, line: r.line, inferred: !!r.inferred && !!prev.inferred, confidence: Math.max(prev.confidence, r.confidence) }); }
  }
  // Skills mentioned in both an explicit OR-group and individually: keep the individual one too (distinct).
  job.requirements = [...merged.values()].map((r, idx) => ({ ...r, id: 'R' + String(idx + 1).padStart(3, '0') + '-' + fnv1a(r.kind + '|' + r.text + '|' + (r.conceptIds || []).join(',')).slice(0, 4) }));
  job.noQualifications = !job.requirements.some((r) => r.kind !== 'title' && r.category !== 'responsibilities');
  if (job.noQualifications) job.warnings.push({ code: 'no_qualifications', message: 'No clearly stated qualifications were found. Matching relies on the title and responsibilities; treat the compatibility estimate as low-confidence.' });
  job.ambiguous = job.requirements.filter((r) => r.importance === 'unknown' && r.category !== 'responsibilities');
  return job;
}

// Lines fully handled by eligibility checks (never scored as skills).
const ELIGIBILITY_LINE = /\b(authori[sz]ed to work|work authori[sz]ation|sponsor(ship)?|visa|citizen(ship)?|security clearance|clearance|willing(ness)? to (travel|relocate)|relocat(e|ion)|background check|drug (test|screen)|driver'?s licen[cs]e|time ?zone|overlap with)\b/i;

interface ConceptGroup { ids: string[]; op: string; surfaces: string[] }
function conceptGroups(text: string, tax: Taxonomy, skillsContext = false): ConceptGroup[] {
  const occ = findConcepts(tax, text, { skillsContext }).filter((o) => tax.get(o.id));
  if (!occ.length) return [];
  // Split into clauses; within a clause, OR cues or "X or Y" make alternatives
  const groups: { members: number[] }[] = [];
  const used = new Set<number>();
  // Explicit "A or B" / "A and/or B" adjacency
  for (let k = 0; k < occ.length - 1; k++) {
    const between = text.slice(occ[k].end, occ[k + 1].start);
    if (/^\s*(\/|or|and\/or|\|)\s*$/i.test(between) || /^\s*,\s*or\s*$/i.test(between)) {
      let g = groups.find((x) => x.members.includes(k));
      if (!g) { g = { members: [k] }; groups.push(g); }
      g.members.push(k + 1);
    }
  }
  // "such as / e.g. / one of / any of" lists: concepts after the cue in the same clause are alternatives
  const cue = OR_CUES.exec(text);
  if (cue && !/^(or related|or equivalent|or similar|or comparable)$/i.test(cue[0])) {
    const after = occ.map((o, k) => [o, k] as const).filter(([o]) => o.start > cue.index && !/[.;]/.test(text.slice(cue.index, o.start)));
    if (after.length >= 2) {
      const ks = after.map(([, k]) => k);
      let g = groups.find((x) => x.members.some((m) => ks.includes(m)));
      if (!g) { g = { members: [] }; groups.push(g); }
      for (const k of ks) if (!g.members.includes(k)) g.members.push(k);
    }
  }
  const out: ConceptGroup[] = [];
  for (const g of groups) { const ids = [...new Set(g.members.map((k) => occ[k].id))]; g.members.forEach((k) => used.add(k)); out.push({ ids, op: ids.length > 1 ? 'OR' : 'SINGLE', surfaces: g.members.map((k) => occ[k].surface) }); }
  occ.forEach((o, k) => { if (!used.has(k)) out.push({ ids: [o.id], op: 'SINGLE', surfaces: [o.surface] }); });
  // de-duplicate identical groups within line
  const seen = new Set<string>();
  return out.filter((g) => { const key = g.ids.slice().sort().join('|'); if (seen.has(key)) return false; seen.add(key); return true; });
}

function makeSkillReq(g: ConceptGroup, text: string, line: number, start: number, importance: Importance, category: string, tax: Taxonomy, confidence: number, kind: RequirementKind = 'skill'): Draft {
  const c = tax.get(g.ids[0])!;
  return { kind: c.type === 'cert' ? 'certification' : c.soft ? 'soft_skill' : kind, importance, text, line, start, confidence, category, conceptIds: g.ids, op: g.op, labels: g.ids.map((id) => tax.get(id)!.label), surfaces: g.surfaces, inferred: category === 'responsibilities', hard: isHardSkill(c) };
}

export function extractYears(text: string, tax: Taxonomy) {
  const out: { minYears: number; maxYears: number | null; matchText: string; topic: string | null; scope: string; conceptIds: string[] }[] = [];
  YEARS_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = YEARS_RE.exec(text))) {
    const n1 = NUMBER_WORDS[m[1].toLowerCase()] ?? +m[1];
    const n2 = m[2] ? +m[2] : null;
    if (!n1 || n1 > 40) continue;
    // Topic: text following the match until clause end
    const tail = text.slice(m.index + m[0].length).split(/[.;]|\bwith\b(?=.*\byears\b)/)[0];
    const head = text.slice(Math.max(0, m.index - 60), m.index);
    // "5 years in Java", or "5 years of Java experience" (the topic sits before the word "experience").
    const topic = (/^\s*(in|of|with|using|working (with|in|on)|building|developing|as an?|managing|leading)\b/i.test(tail) ? tail : '') || (/^\s*(?:of\s+)?[\w.#+/ -]{1,40}?\s+experience\b/i.test(tail) ? tail.replace(/\s+experience\b[\s\S]*$/i, '') : '') || '';
    const topicConcepts = findConcepts(tax, topic, { skillsContext: true }).filter((o) => tax.get(o.id) && !tax.get(o.id)!.soft).map((o) => o.id);
    const management = /\b(manag(ing|ement)|leading|leadership|people manager|supervis)/i.test(topic + ' ' + head) && /\b(team|people|engineers|staff|direct reports|manag)/i.test(topic + ' ' + head);
    out.push({ minYears: n1, maxYears: n2, matchText: m[0], topic: topic.trim().slice(0, 120) || null, scope: management ? 'management' : topicConcepts.length ? 'skill' : topic.trim() ? 'domain' : 'general', conceptIds: topicConcepts });
  }
  if (!out.length) { const mm = MIN_YEARS_RE.exec(text); if (mm) out.push({ minYears: NUMBER_WORDS[mm[1].toLowerCase()] ?? +mm[1], maxYears: null, matchText: mm[0], topic: null, scope: 'general', conceptIds: [] }); }
  return out;
}

const FIELD_HINT = /\b(?:in|of)\s+((?:computer science|software engineering|computer engineering|information (?:technology|systems)|electrical engineering|mathematics|math|statistics|physics|engineering|data science|economics|finance|accounting|business(?: administration)?|marketing|nursing|education|psychology|biology|chemistry|design|graphic design|communications?|journalism|law|public health|mechanical engineering|civil engineering|human resources|[A-Z][a-z]+(?: [A-Z][a-z]+){0,3}))/i;
export function extractEducationReq(text: string) {
  const d = DEGREE_PATTERNS.find((x) => x.re.test(text));
  if (!d && !/\bdegree\b/i.test(text)) return null;
  if (/\b(no degree required|degree not required|without a degree)\b/i.test(text)) return { level: null, rank: null, notRequired: true, field: null, alternatives: [] };
  const level = d ? d.level : 'any_degree';
  const rank = d ? d.rank : 3;
  const f = FIELD_HINT.exec(text);
  const equivalent = /\b(or equivalent|or comparable|equivalent (practical |work |professional )?experience|or related (practical |work )?experience|or relevant experience|in lieu of|or demonstrable experience)\b/i.test(text);
  const related = /\b(or (a )?related (technical )?field|or similar)\b/i.test(text);
  const eqYears = /equivalent.{0,30}?(\d{1,2})\+?\s*years/i.exec(text) || /(\d{1,2})\+?\s*years.{0,40}in lieu of/i.exec(text);
  return { level, rank, field: f ? f[1].trim() : null, relatedFieldOk: related, alternatives: equivalent ? [{ type: 'equivalent_experience', years: eqYears ? +eqYears[1] : null }] : [] };
}

function extractLogistics(text: string, lines: SourceLine[], job: Job) {
  const t = text;
  // Work mode & location
  if (/\b(fully remote|100% remote|remote[- ]first|work from anywhere|remote\b(?![- ]friendly))/i.test(t)) job.workMode = 'remote';
  if (/\bhybrid\b/i.test(t)) job.workMode = job.workMode === 'remote' ? 'remote_or_hybrid' : 'hybrid';
  if (/\b(on[- ]?site|in[- ]office|in the office \d|office-based|must (be able to )?work from our .* office|\d days? (a|per) week in (the )?office)\b/i.test(t)) job.workMode = job.workMode ? job.workMode + '+onsite_component' : 'onsite';
  const locLine = lines.find((l) => /^\s*(location|based in|office)\s*[:\-]/i.test(l.text));
  if (locLine) job.location = locLine.text.replace(/^\s*(location|based in|office)\s*[:\-]\s*/i, '').trim();
  const restr = [
    /\bremote\s*\(([^)]{2,60})\)/gi, /\b(?:must|need to|required to) (?:be )?(?:located|based|reside|living) (?:in|within) ([^.;\n]{2,60})/gi, /\b(?:open to|only (?:hiring|accepting) (?:candidates|applicants)? ?(?:in|from)) ([^.;\n]{2,60})/gi,
    /\b(US|U\.S\.|USA|UK|EU|EMEA|APAC|LATAM|Canada|Europe)[- ](?:only|based)\b/gi, /\bwithin (the )?(United States|US|EU|European Union|UK|Canada|EMEA|North America|Americas)\b/gi,
  ];
  for (const re of restr) { let m: RegExpExecArray | null; while ((m = re.exec(t))) job.locationRestrictions.push({ text: m[0].trim(), value: (m[1] || m[0]).trim() }); }
  if (/\b(anywhere in the world|worldwide|work from anywhere|globally distributed|any country|any time ?zone)\b/i.test(t)) job.locationRestrictions.push({ text: 'Worldwide / anywhere', value: 'worldwide', permissive: true });
  // Employment type
  for (const [k, re] of ([['full_time', /\bfull[- ]time\b/i], ['part_time', /\bpart[- ]time\b/i], ['contract', /\b(contract(or)?|fixed[- ]term|temporary|temp)\b(?! to hire)/i], ['contract_to_hire', /\bcontract[- ]to[- ]hire\b/i], ['internship', /\bintern(ship)?\b/i], ['freelance', /\bfreelance\b/i], ['permanent', /\bpermanent\b/i]] as const)) if (re.test(t)) job.employmentType.push(k);
  // Compensation
  const comp = /((?:USD|EUR|GBP|CAD|AUD|PHP|INR|SGD|[$€£₹₱])\s?\d[\d,.]*\s?[kK]?)\s*(?:-|–|—|to)\s*((?:USD|EUR|GBP|CAD|AUD|PHP|INR|SGD|[$€£₹₱])?\s?\d[\d,.]*\s?[kK]?)(?:\s*(?:USD|EUR|GBP|CAD|AUD))?(?:\s*(?:per|\/|a|an)\s*(year|yr|annum|annually|hour|hr|month|mo|week|day))?/i.exec(t)
    || /((?:USD|EUR|GBP|CAD|AUD|PHP|INR|[$€£₹₱])\s?\d[\d,.]*\s?[kK]?)(?:\s*(?:per|\/|a|an)\s*(year|yr|annum|hour|hr|month))/i.exec(t);
  if (comp) {
    const parseAmt = (s: string | undefined) => { if (!s) return null; const k = /k$/i.test(s.trim()); const n = parseFloat(s.replace(/[^\d.]/g, '')); return Number.isFinite(n) ? (k ? n * 1000 : n) : null; };
    const cur = (comp[1].match(/USD|EUR|GBP|CAD|AUD|PHP|INR|SGD|[$€£₹₱]/i) || [null])[0];
    const curMap: Record<string, string> = { $: 'USD (assumed from $)', '€': 'EUR', '£': 'GBP', '₹': 'INR', '₱': 'PHP' };
    const period = (comp[3] || comp[2] || '').toLowerCase();
    job.compensation = { text: comp[0], min: parseAmt(comp[1]), max: comp[3] !== undefined ? parseAmt(comp[2]) : null, currency: curMap[cur!] || (cur ? cur.toUpperCase() : null), period: /hour|hr/.test(period) ? 'hour' : /month|mo/.test(period) ? 'month' : /week/.test(period) ? 'week' : /day/.test(period) ? 'day' : /year|yr|annum|annual/.test(period) ? 'year' : null };
  }
  // Travel
  const tr = /\btravel(?:ing|ling)?\b[^.\n]{0,40}?(\d{1,3})\s?%/i.exec(t) || /(\d{1,3})\s?%\s+travel/i.exec(t);
  if (tr) job.travel = { percent: +tr[1], text: tr[0] };
  else if (/\b(no travel( required)?|travel not required)\b/i.test(t)) job.travel = { percent: 0, text: 'No travel' };
  else if (/\b(occasional|some|frequent|extensive|international|domestic) travel\b|\btravel (is )?required\b|\bwillingness to travel\b/i.test(t)) job.travel = { percent: null, text: /\b(occasional|some|frequent|extensive|international|domestic) travel\b|\btravel (is )?required\b|\bwillingness to travel\b/i.exec(t)![0] };
  // Time zone
  const tz = /\b(?:UTC|GMT)\s?[+\-−]\s?\d{1,2}(?::\d\d)?(?:\s*(?:to|-|–)\s*(?:UTC|GMT)?\s?[+\-−]\s?\d{1,2})?|\b(?:overlap|work(?:ing)?|available)\b[^.\n]{0,40}\b(?:EST|EDT|ET|CST|CT|MST|PST|PDT|PT|CET|CEST|GMT|BST|IST|SGT|AEST|AEDT|JST)\b|\b(?:EST|ET|PST|PT|CET|IST|AEST)\s+(?:time ?zone|hours|business hours)\b|\b\d+\s*hours? of overlap\b/i.exec(t);
  if (tz) {
    const ov = /\b(\d+)\s*(?:\+\s*)?hours? of (?:daily )?overlap\b|\boverlap (?:of )?(?:at least )?(\d+)\s*hours?\b/i.exec(t);
    const zone = parseOffsets(tz[0]) || parseOffsets(t.slice(Math.max(0, tz.index - 80), tz.index + tz[0].length + 80));
    job.timezone = { text: tz[0], offsets: zone?.offsets || null, overlapHours: ov ? +(ov[1] || ov[2]) : null };
  }
  // Relocation
  if (/\brelocation (assistance|package|support|provided|offered)\b/i.test(t)) job.relocation = { required: false, assistance: true, text: /\brelocation[^.\n]{0,60}/i.exec(t)![0] };
  if (/\b(must|required to|willing(ness)? to) relocate\b/i.test(t)) job.relocation = { ...(job.relocation || {}), required: true, text: /[^.\n]{0,40}\brelocate\b[^.\n]{0,40}/i.exec(t)![0] };
  // Security clearance
  const cl = /\b(active |current )?(top secret|TS\/SCI|secret|public trust|security)\s+clearance\b[^.\n]{0,60}|\b(ability|able|eligible) to obtain (a |an )?(security )?clearance\b[^.\n]{0,40}|\bTS\/SCI\b[^.\n]{0,40}/i.exec(t);
  if (cl) job.clearance = { text: cl[0].trim(), active: /\b(active|current)\b/i.test(cl[0]), obtainable: /\bobtain\b/i.test(cl[0]), level: /top secret|ts\/sci/i.test(cl[0]) ? 'top_secret' : /\bsecret\b/i.test(cl[0]) ? 'secret' : /public trust/i.test(cl[0]) ? 'public_trust' : 'unspecified' };
  // Work authorization & sponsorship
  const wa: NonNullable<Job['workAuthorization']> = {};
  const auth = /\b(?:must be |be )?(?:legally )?(?:authorized|eligible|permitted) to work in ([^.;\n,]{2,40})|\bright to work in ([^.;\n,]{2,40})|\bwork authorization (?:in|for) ([^.;\n,]{2,40})/i.exec(t);
  if (auth) { wa.required = true; wa.country = (auth[1] || auth[2] || auth[3] || '').replace(/\b(without|with|and|for|now|or)\b.*$/i, '').trim() || null; wa.text = auth[0]; }
  if (/\b(not|unable to|cannot|can't|won't|will not|do not|does not|no)\s+(?:currently\s+)?(?:provide|offer|able to (?:provide|offer|sponsor))?\s*(?:visa\s+)?sponsor(?:ship)?\b|\bsponsorship (?:is )?not (?:available|offered|provided)\b|\bwithout (?:the need for )?(?:current or future )?(?:visa )?sponsorship\b/i.test(t)) wa.sponsorship = 'not_available';
  else if (/\b(visa sponsorship (is )?(available|offered|provided)|will sponsor|we sponsor|sponsorship available|able to sponsor)\b/i.test(t)) wa.sponsorship = 'available';
  const cit = /\b(U\.?S\.? citizen(?:ship)?|citizenship (?:is )?required|must be a (?:U\.?S\.? |US )?citizen|citizens? of ([A-Z][a-z]+(?: [A-Z][a-z]+)?) only)\b/i.exec(t);
  if (cit) { wa.citizenshipRequired = true; wa.citizenshipText = cit[0]; }
  if (Object.keys(wa).length) job.workAuthorization = wa;
  // Languages
  const LANGS = /\b(English|Spanish|French|German|Portuguese|Italian|Dutch|Mandarin|Chinese|Cantonese|Japanese|Korean|Arabic|Hindi|Russian|Polish|Turkish|Tagalog|Filipino|Vietnamese|Thai|Indonesian|Swedish|Norwegian|Danish|Finnish|Hebrew|Greek|Czech|Romanian|Ukrainian)\b/g;
  for (const l of lines) {
    const s = l.text;
    if (!/\b(fluen|proficien|native|bilingual|speak|written|verbal|language|level|C1|C2|B2|B1|business[- ]level|working knowledge|conversational)\b/i.test(s)) continue;
    if (EEO_LINE.test(s)) continue;
    let m: RegExpExecArray | null; LANGS.lastIndex = 0;
    while ((m = LANGS.exec(s))) {
      const level = (/\b(native|C2)\b/i.exec(s) || /\b(fluent|fluency|C1|bilingual)\b/i.exec(s) || /\b(business[- ]level|professional|proficient|proficiency|B2)\b/i.exec(s) || /\b(conversational|working knowledge|B1|basic)\b/i.exec(s) || [null])[0];
      if (!job.languages.some((x) => x.language === m![1])) job.languages.push({ language: m[1], level: level ? level.toLowerCase() : null, text: s.trim(), importance: PREF_CUE.test(s) ? 'preferred' : 'mandatory' });
    }
  }
  // File format instructions
  const ff = /\b(?:submit|upload|send|attach)\b[^.\n]{0,60}\b(PDF|Word|\.docx?|DOCX?|plain text)\b[^.\n]{0,40}|\b(PDF|Word|DOCX) (?:format )?only\b|\bin (PDF|Word|DOCX) format\b/i.exec(t);
  if (ff) job.fileFormatInstructions = { text: ff[0], formats: [...new Set((ff[0].match(/PDF|Word|docx?|plain text/gi) || []).map((x) => x.toLowerCase().replace('word', 'docx').replace(/^doc$/, 'docx')))] };
}

export function jobKeywordsForSearch(job: Job) {
  return job.requirements.filter((r) => (r.kind === 'skill' || r.kind === 'certification') && r.importance === 'mandatory');
}

// Content words in a responsibility line (for overlap scoring)
export function keyTerms(text: string) {
  return [...new Set(tokenize(text).map((t) => t.k).filter((k) => k.length >= 4 && !STOPWORDS.has(k) && !/^\d+$/.test(k) && !GENERIC_TERMS.has(k)))];
}
const GENERIC_TERMS = new Set(['work', 'working', 'team', 'teams', 'role', 'help', 'ensure', 'across', 'various', 'within', 'including', 'new', 'make', 'using', 'well', 'able', 'will', 'such', 'other', 'like', 'strong', 'great', 'good', 'excellent', 'ability', 'experience', 'skill', 'company', 'business', 'support', 'responsible', 'closely', 'part', 'take', 'drive', 'build', 'lead', 'partner', 'own', 'help', 'deliver', 'day', 'high', 'quality', 'best', 'practice', 'customer', 'product', 'products', 'opportunity', 'impact', 'world', 'every', 'what', 'that', 'this', 'with', 'your', 'their', 'from', 'they', 'them', 'have', 'into', 'more', 'most', 'also', 'year']);
