// Eligibility / knockout checks. Only requirements disclosed in the posting or
// questions supplied by the user are evaluated. Status uses ONLY explicit
// candidate-provided answers (never inferred from the resume for sensitive items).
// Results are kept OUT of every numeric score.

import { timezoneFit } from './timezone.js';

export const ELIGIBILITY_STATUS = { met: 'Met', not_met: 'Not met', unknown: 'Unknown', not_applicable: 'Not applicable' };

// answers: { workCountries: ['US', 'PH'], needsSponsorship: true|false|null, citizenships: [...] (only if user chose to provide),
//   clearance: 'none'|'public_trust'|'secret'|'top_secret'|null, canObtainClearance: bool|null, languages: {English:'native'},
//   willingToRelocate, travelPercentMax, timezone: 'UTC+8', availableHours: '9-17', acceptsEmploymentTypes: [...], salaryMin, salaryCurrency, salaryPeriod,
//   heldCredentials: [conceptId], lackingCredentials: [conceptId], customAnswers: {questionId: 'yes'|'no'} }
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const countryMatches = (target, code, extraRe) => {
  if (!code) return false;
  if (new RegExp(`\\b${escRe(code)}\\b`, 'i').test(target)) return true;
  if (code === 'us' && /\b(?:united states|u\.s\.a?\.?|usa)\b/i.test(target)) return true;
  if (code === 'uk' && /\b(?:united kingdom|u\.k\.?|britain|great britain)\b/i.test(target)) return true;
  return extraRe ? extraRe(code, target) : false;
};

export function evaluateEligibility(job, answers = {}, { resume, tax, matchResults } = {}) {
  const out = [];
  const push = (key, label, requirement, status, explanation, source) => out.push({ key, label, requirement, status, statusLabel: ELIGIBILITY_STATUS[status], explanation, source: source || null, needsConfirmation: status === 'unknown' });
  if (!job) return out;
  const wa = job.workAuthorization;
  if (wa?.required) {
    const country = wa.country || 'the stated country';
    const has = (answers.workCountries || []).map((c) => c.trim().toLowerCase()).filter(Boolean);
    const cl = country.toLowerCase().replace(/^the /, '');
    const aliasOk = (c) => countryMatches(cl, c);
    if (answers.workCountries == null) push('work_authorization', 'Work authorization', wa.text, 'unknown', `The posting requires authorization to work in ${country}. Confirm in your profile; this is never inferred from the resume.`, wa.text);
    else push('work_authorization', 'Work authorization', wa.text, has.some(aliasOk) ? 'met' : 'not_met', has.some(aliasOk) ? `You indicated authorization for ${country}.` : `You did not list ${country} among the countries where you are authorized to work.`, wa.text);
  }
  if (wa?.sponsorship === 'not_available') {
    if (answers.needsSponsorship == null) push('sponsorship', 'Visa sponsorship', 'Sponsorship not available', 'unknown', 'The posting says it does not sponsor visas. Indicate whether you would need sponsorship.', null);
    else push('sponsorship', 'Visa sponsorship', 'Sponsorship not available', answers.needsSponsorship ? 'not_met' : 'met', answers.needsSponsorship ? 'You indicated you need sponsorship; the posting says none is available.' : 'You indicated you do not need sponsorship.', null);
  } else if (wa?.sponsorship === 'available') push('sponsorship', 'Visa sponsorship', 'Sponsorship available', 'not_applicable', 'The posting states sponsorship is available.', null);
  if (wa?.citizenshipRequired) {
    if (!answers.citizenships) push('citizenship', 'Citizenship requirement', wa.citizenshipText, 'unknown', 'The posting states a citizenship requirement. Citizenship is never inferred; confirm explicitly if you choose.', wa.citizenshipText);
    else { const ok = answers.citizenships.some((c) => /^(us|usa|united states)$/i.test(c) && /u\.?s/i.test(wa.citizenshipText)); push('citizenship', 'Citizenship requirement', wa.citizenshipText, ok ? 'met' : 'unknown', ok ? 'You confirmed the stated citizenship.' : 'Could not confirm the stated citizenship from your answers.', wa.citizenshipText); }
  }
  if (job.clearance) {
    const need = job.clearance;
    const rank = { none: 0, public_trust: 1, secret: 2, top_secret: 3 };
    if (answers.clearance == null) push('clearance', 'Security clearance', need.text, 'unknown', 'Clearance status is not inferred from the resume. Confirm your current clearance level.', need.text);
    else if (need.obtainable && !need.active) push('clearance', 'Security clearance', need.text, answers.canObtainClearance === false ? 'not_met' : answers.canObtainClearance ? 'met' : 'unknown', 'The posting asks for the ability to obtain a clearance.', need.text);
    else push('clearance', 'Security clearance', need.text, (rank[answers.clearance] ?? 0) >= (rank[need.level] ?? 1) ? 'met' : 'not_met', `Your stated clearance: ${answers.clearance.replace('_', ' ')}.`, need.text);
  }
  const ansLangs = Object.fromEntries(Object.entries(answers.languages || {}).map(([k, v]) => [k.trim().toLowerCase(), typeof v === 'string' ? v.trim().toLowerCase() : v]));
  for (const l of job.languages || []) {
    const ans = ansLangs[l.language.toLowerCase()];
    if (ans == null) push('language:' + l.language, `${l.language} proficiency`, l.text, 'unknown', `The posting mentions ${l.language}${l.level ? ' (' + l.level + ')' : ''}. Confirm your proficiency.`, l.text);
    else { const order = ['none', 'basic', 'conversational', 'professional', 'fluent', 'native']; const lvl = (l.level || '').toLowerCase(); const want = /native|c2/.test(lvl) ? 5 : /fluent|c1|bilingual/.test(lvl) ? 4 : /business|professional|proficien|b2/.test(lvl) ? 3 : 2; push('language:' + l.language, `${l.language} proficiency`, l.text, order.indexOf(ans) >= want ? 'met' : 'not_met', `You indicated ${ans}.`, l.text); }
  }
  if (job.locationRestrictions?.length) {
    const restr = job.locationRestrictions.filter((x) => !x.permissive);
    if (restr.length) {
      const where = restr.map((x) => x.value).join('; ');
      const loc = (answers.residenceCountry || '').trim().toLowerCase();
      if (!loc) push('location', 'Geographic eligibility', where, 'unknown', `The posting restricts location (${where}). Add your country of residence to evaluate.`, restr[0].text);
      else {
        const regionExtra = (c, v) => (c === 'us' && /\b(?:north america|americas)\b/i.test(v)) || (c === 'uk' && /\b(?:emea|europe)\b/i.test(v));
        const ok = restr.some((x) => countryMatches(x.value.toLowerCase(), loc, regionExtra));
        push('location', 'Geographic eligibility', where, ok ? 'met' : 'not_met', ok ? `Your residence (${answers.residenceCountry}) appears within ${where}.` : `Your residence (${answers.residenceCountry}) does not appear within ${where}. Check the posting for exceptions (e.g., contractor or EOR hiring).`, restr[0].text);
      }
    }
  }
  if (job.workMode && /onsite/.test(job.workMode)) push('onsite', 'On-site attendance', job.workMode.replace(/_/g, ' '), answers.acceptsOnsite == null ? 'unknown' : answers.acceptsOnsite ? 'met' : 'not_met', 'The posting includes on-site or in-office attendance.', null);
  if (job.travel && job.travel.percent !== 0) push('travel', 'Travel', job.travel.text, answers.travelPercentMax == null ? 'unknown' : job.travel.percent == null ? 'unknown' : answers.travelPercentMax >= job.travel.percent ? 'met' : 'not_met', job.travel.percent != null ? `Travel up to ${job.travel.percent}%.` : 'Travel is mentioned without a percentage.', job.travel.text);
  if (job.relocation?.required) push('relocation', 'Relocation', job.relocation.text, answers.willingToRelocate == null ? 'unknown' : answers.willingToRelocate ? 'met' : 'not_met', 'The posting requires relocation.', job.relocation.text);
  if (job.timezone) {
    const fit = answers.timezone ? timezoneFit(job.timezone, answers) : null;
    push('timezone', 'Working hours / time zone', job.timezone.text, fit ? fit.status : 'unknown', fit ? `Your time zone is ${answers.timezone}. ${fit.reason}` : 'Give your time zone to compare it with the stated hours.', job.timezone.text);
  }
  if (job.employmentType?.length && answers.acceptsEmploymentTypes?.length) { const ok = job.employmentType.some((t) => answers.acceptsEmploymentTypes.includes(t)); push('employment_type', 'Employment type', job.employmentType.join(', '), ok ? 'met' : 'not_met', ok ? 'Matches the employment types you accept.' : 'Does not match the employment types you accept.', null); }
  else if (job.employmentType?.length) push('employment_type', 'Employment type', job.employmentType.join(', ').replace(/_/g, ' '), 'unknown', 'Add accepted employment types to evaluate.', null);
  if (job.compensation && answers.salaryMin != null && answers.salaryCurrency && answers.salaryPeriod) {
    const jc = (job.compensation.currency || '').slice(0, 3);
    if (jc && jc === answers.salaryCurrency && job.compensation.period === answers.salaryPeriod && job.compensation.max != null) push('salary', 'Salary expectations', job.compensation.text, job.compensation.max >= answers.salaryMin ? 'met' : 'not_met', `Posting range ${job.compensation.text}; your minimum ${answers.salaryCurrency} ${answers.salaryMin}/${answers.salaryPeriod}.`, job.compensation.text);
    else push('salary', 'Salary expectations', job.compensation.text, 'unknown', 'Currencies or pay periods differ; no conversion is attempted.', job.compensation.text);
  }
  // Mandatory credentials the user explicitly says they lack
  for (const r of job.requirements.filter((x) => x.kind === 'certification' && x.importance === 'mandatory')) {
    const lacks = r.conceptIds.every((id) => (answers.lackingCredentials || []).includes(id));
    const holds = r.conceptIds.some((id) => (answers.heldCredentials || []).includes(id));
    const m = matchResults?.find((x) => x.req.id === r.id);
    const visibleMatch = m && !['not_found', 'learning', 'negated', 'hidden_only'].includes(m.status);
    push('credential:' + r.id, `Required credential: ${r.labels.join(' or ')}`, r.text, lacks ? 'not_met' : holds || visibleMatch ? 'met' : 'unknown', lacks ? 'You indicated you do not hold this credential.' : holds ? 'You confirmed you hold this credential.' : visibleMatch ? 'The resume lists this credential (the scanner cannot verify credentials).' : 'Not found in the resume; confirm whether you hold it.', r.text);
  }
  for (const q of answers.customQuestions || []) push('custom:' + q.id, q.question, q.question, q.answer == null ? 'unknown' : q.answer === q.required ? 'met' : 'not_met', q.answer == null ? 'Unanswered.' : `Answered "${q.answer}"; required "${q.required}".`, 'user-provided');
  return out;
}
