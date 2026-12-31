// Career analysis profiles. Profiles adjust which checks apply and their
// thresholds; they never reward one occupation over another.
import type { Job, Profile, Resume } from '../types.ts';

const base = { pages: { min: 1, max: 2 }, expectsMetrics: 'medium', expectsGithub: false, expectsPortfolio: false, summaryRecommended: 'optional', docType: 'resume', educationFirst: false, expectsCredentials: false, notes: [] };
export const CAREER_PROFILES: Record<string, Omit<Profile, 'docTypeLabel'>> = {
  general: { ...base, id: 'general', label: 'General' },
  software: { ...base, id: 'software', label: 'Software engineering', expectsGithub: 'optional', expectsMetrics: 'medium', notes: ['Link to code (GitHub/GitLab) or a portfolio is common but optional.'] },
  data: { ...base, id: 'data', label: 'Data science / analytics', expectsGithub: 'optional', expectsMetrics: 'high' },
  cybersecurity: { ...base, id: 'cybersecurity', label: 'Cybersecurity', expectsCredentials: 'optional', expectsGithub: 'optional', notes: ['Certifications and clearances are often listed; the scanner cannot verify them.', 'A clearance is stated by you and never inferred; the eligibility panel asks about it when the posting requires one.'] },
  healthcare: { ...base, id: 'healthcare', label: 'Healthcare', expectsMetrics: 'low', expectsCredentials: true, notes: ['Licenses and certifications (with numbers/expiry) are typically important; the scanner cannot verify licenses.'] },
  education: { ...base, id: 'education', label: 'Education', expectsMetrics: 'low' },
  academia: { ...base, id: 'academia', label: 'Research & academia (CV)', docType: 'cv', pages: { min: 1, max: null }, expectsMetrics: 'low', educationFirst: true, notes: ['Academic CVs may legitimately run many pages; length checks are informational only.'] },
  government: { ...base, id: 'government', label: 'Government / federal', docType: 'federal', pages: { min: 1, max: null }, notes: ['Government and federal applications can have unique and changing requirements. Verify the official instructions for the specific posting; generic rules may not apply.'] },
  sales_marketing: { ...base, id: 'sales_marketing', label: 'Sales & marketing', expectsMetrics: 'high' },
  finance: { ...base, id: 'finance', label: 'Finance & accounting', expectsMetrics: 'high' },
  operations: { ...base, id: 'operations', label: 'Operations', expectsMetrics: 'high' },
  design: { ...base, id: 'design', label: 'Design', expectsPortfolio: true, notes: ['A portfolio link is commonly expected. Keep an ATS-readable version separate from a visual portfolio PDF.'] },
  construction_manufacturing: { ...base, id: 'construction_manufacturing', label: 'Construction & manufacturing', expectsMetrics: 'medium', expectsCredentials: true, notes: ['Safety training (for example OSHA 10/30), licenses and equipment certifications are commonly listed with dates.', 'Safety records, budgets, schedules and output volumes are the usual measurable results.'] },
  skilled_trades: { ...base, id: 'skilled_trades', label: 'Skilled trades', expectsMetrics: 'low', expectsCredentials: true, pages: { min: 1, max: 2 }, notes: ['Licenses, certifications and safety training often matter more than a summary.'] },
  entry_level: { ...base, id: 'entry_level', label: 'Entry-level', pages: { min: 1, max: 1 }, educationFirst: true, expectsMetrics: 'low', notes: ['Projects, internships, coursework and volunteer work are valid evidence.'] },
  career_changer: { ...base, id: 'career_changer', label: 'Career changer', summaryRecommended: 'recommended', notes: ['A summary connecting transferable experience to the target role is useful. Never relabel historical titles.'] },
  executive: { ...base, id: 'executive', label: 'Executive', pages: { min: 1, max: 3 }, expectsMetrics: 'high', summaryRecommended: 'recommended' },
  freelance: { ...base, id: 'freelance', label: 'Freelance & consulting', expectsPortfolio: 'optional', notes: ['Group concurrent client engagements under one freelance entry to avoid apparent overlaps.'] },
};
export const PROFILE_IDS = Object.keys(CAREER_PROFILES);

// Document types. The profile sets a default; options.docType overrides it. "application" is an
// employer-specific document or form (a supplemental statement, a company template): its length and
// structure are set by the employer, so length is reported but not judged.
export const DOC_TYPES: Record<string, { id: string; label: string; pages?: Profile['pages']; lengthInfoOnly?: boolean }> = {
  resume: { id: 'resume', label: 'Resume' },
  cv: { id: 'cv', label: 'Academic CV', pages: { min: 1, max: null } },
  federal: { id: 'federal', label: 'Federal / government resume', pages: { min: 1, max: null } },
  application: { id: 'application', label: 'Employer-specific application', pages: { min: 1, max: null }, lengthInfoOnly: true },
};
export function withDocType(profile: Omit<Profile, 'docTypeLabel'>, docType?: string): Profile {
  const d = DOC_TYPES[(docType || profile.docType)!] || DOC_TYPES.resume;
  return { ...profile, docType: d.id, docTypeLabel: d.label, pages: d.pages || profile.pages, lengthInfoOnly: !!d.lengthInfoOnly };
}

export function suggestProfile(resume: Resume, job: Job | null) {
  const t = ((job?.title || '') + ' ' + (resume.experience[0]?.title || '') + ' ' + (resume.headline?.text || '')).toLowerCase();
  const rules: [string, RegExp][] = [['software', /\b(software|developer|engineer|devops|sre|frontend|backend|full ?stack|programmer)\b/], ['data', /\b(data|analytics|machine learning|scientist)\b/], ['cybersecurity', /\b(security|cyber|soc|penetration)\b/], ['healthcare', /\b(nurse|clinical|medical|physician|pharmac|therapist|patient)\b/], ['education', /\b(teacher|educator|instructor|tutor)\b/], ['academia', /\b(professor|postdoc|lecturer|research fellow|phd)\b/], ['design', /\b(designer|ux|ui|creative)\b/], ['sales_marketing', /\b(sales|marketing|account executive|growth|seo)\b/], ['finance', /\b(accountant|finance|financial|auditor|controller)\b/], ['operations', /\b(operations|logistics|supply chain)\b/], ['skilled_trades', /\b(electrician|welder|plumber|hvac|mechanic|technician|carpenter)\b/], ['executive', /\b(chief|vp|vice president|director|head of)\b/]];
  for (const [id, re] of rules) if (re.test(t)) return { id, reason: `Title text suggests ${CAREER_PROFILES[id].label}.` };
  const months = resume.totalExperience?.maxMonths ?? null;
  if (months != null && months < 24) return { id: 'entry_level', reason: 'Less than two years of dated experience.' };
  return { id: 'general', reason: 'No specific occupation detected.' };
}
