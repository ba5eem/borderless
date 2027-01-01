// What is publicly known about whether hiring vendors pass candidate data between employers (#330).
// Read on 2027-01-01 from the vendors' own notices, court records and one study. Each line says
// only what its source says. Where nothing was checked it says so: silence is not a finding.
// Check the sources again before changing a line, and change `checked` with it.

export interface Source { label: string; url: string; checked: string }
/**
 * own: each employer controls its own applicants' data. reuse: the vendor itself can use your result
 * again, or show it to other employers. claim: a court case about it, not decided. not-checked: no source read.
 */
export type Finding = 'own' | 'reuse' | 'claim' | 'not-checked';
/** ats: where you apply. screening: a separate test, interview or scoring product an employer adds to it. */
export interface Vendor { key: string; name: string; type: 'ats' | 'screening'; finding: Finding; says: string; sources: Source[] }

const on = (label: string, url: string): Source => ({ label, url, checked: '2027-01-01' });

export const FINDING: Record<Finding, string> = { own: 'Kept per employer, it says', reuse: 'Can be used again', claim: 'Claimed in court', 'not-checked': 'Not checked' };

export const VENDORS: Vendor[] = [
  { key: 'greenhouse', name: 'Greenhouse', type: 'ats', finding: 'own', says: 'Says it handles applicants’ data for each employer, as that employer’s processor, and does not sell or share personal data of job candidates. A MyGreenhouse account is different: you make it yourself, and its notice says it may be shown to potential employers.', sources: [on('Greenhouse privacy policy', 'https://www.greenhouse.com/privacy-policy')] },
  { key: 'workday', name: 'Workday', type: 'ats', finding: 'claim', says: 'Says each customer controls the data put into its service, and that Workday does not make recruiting decisions for them. A US court case claims that its AI recommendations screen people out in a way that discriminates. The case is not decided, and it is about one tool used by many employers, not about employers sharing rejections.', sources: [on('Workday recruiting privacy statement', 'https://www.workday.com/en-us/privacy/recruiting-privacy-statement.html'), on('Mobley v. Workday, case record', 'https://clearinghouse.net/case/44074/')] },
  { key: 'ashby', name: 'Ashby', type: 'ats', finding: 'own', says: 'Says it processes applicants’ data only on behalf of each employer and on its instructions. It also offers employers a check for fake applicants that looks at device, IP address, email and phone. Its notice does not say whether that check looks across employers.', sources: [on('Ashby privacy policy', 'https://www.ashbyhq.com/privacy'), on('Ashby on its fraud check', 'https://www.ashbyhq.com/product-updates/introducing-fraudulent-candidate-detection-and-management-to-help-you-focus-on-legitimate-candidates')] },
  { key: 'smartrecruiters', name: 'SmartRecruiters', type: 'ats', finding: 'own', says: 'Names the employer you applied to as the owner and controller of your data, and lets you withdraw your profile at each one separately.', sources: [on('SmartRecruiters candidate privacy policy', 'https://www.smartrecruiters.com/legal/candidate-privacy-policy/')] },
  { key: 'workable', name: 'Workable', type: 'ats', finding: 'own', says: 'Says it processes candidate data on each customer’s behalf, and that the customer decides how long it is kept and when it is deleted.', sources: [on('Workable privacy policy', 'https://www.workable.com/privacy')] },
  ...([['lever', 'Lever'], ['recruitee', 'Recruitee'], ['teamtailor', 'Teamtailor'], ['icims', 'iCIMS'], ['bamboohr', 'BambooHR'], ['rippling', 'Rippling'], ['personio', 'Personio'], ['breezy', 'Breezy'], ['pinpoint', 'Pinpoint'], ['gem', 'Gem'], ['homerun', 'Homerun'], ['jobvite', 'Jobvite'], ['jazzhr', 'JazzHR']] as const).map(([key, name]): Vendor => ({ key, name, type: 'ats', finding: 'not-checked', says: 'Its terms for applicants have not been read for this page yet, so nothing is said about it either way.', sources: [] })),

  { key: 'pymetrics', name: 'pymetrics (Harver)', type: 'screening', finding: 'reuse', says: 'The clearest case found. Your game results are kept and used again if you apply to another employer that uses pymetrics within 330 days. A study of its data also found 42 of its scoring models in use at more than one employer, where a “no” from one means the same “no” from the other. Harver says the hiring company is the one responsible for the data.', sources: [on('Algorithmic Monocultures in Hiring (2026)', 'https://arxiv.org/html/2605.27371v1'), on('pymetrics privacy policy, on the 330 days', 'https://www.pymetrics.com/privacy-policy/'), on('Harver privacy notice', 'https://harver.com/privacy-policy/')] },
  { key: 'testgorilla', name: 'TestGorilla', type: 'screening', finding: 'reuse', says: 'If you have an account, your profile is in its talent pool unless you opt out. Employers who search the pool can see your test results. You can set your profile to private in its settings.', sources: [on('TestGorilla privacy policy, 2.2', 'https://www.testgorilla.com/terms/privacy-policy/')] },
  { key: 'hackerrank', name: 'HackerRank', type: 'screening', finding: 'reuse', says: 'Says employers may use it to search for possible candidates, based on data it has collected or received about you. It does not say that a rejection is part of that.', sources: [on('HackerRank privacy policy', 'https://www.hackerrank.com/privacy')] },
  { key: 'karat', name: 'Karat', type: 'screening', finding: 'reuse', says: 'Its terms cover sharing your interview results with employers you have agreed to share them with.', sources: [on('Karat candidate terms', 'https://karat.com/candidate-termsofuse/')] },
  { key: 'hirevue', name: 'HireVue', type: 'screening', finding: 'own', says: 'Says data of people who apply through it is governed by its contract with each employer, and sends questions about it to the employer you applied to.', sources: [on('HireVue privacy notice', 'https://www.hirevue.com/privacy')] },
  { key: 'eightfold', name: 'Eightfold', type: 'screening', finding: 'claim', says: 'A US lawsuit from January 2026 claims that it makes reports and scores about applicants which they never see and cannot correct. Nothing is decided.', sources: [on('Fisher Phillips on the case', 'https://www.fisherphillips.com/en/insights/insights/job-applicants-sue-ai-screening-company-for-fcra-violations')] },
];

/** The answers to the question behind the page. */
export const RESEARCH: { title: string; text: string; sources: Source[] }[] = [
  { title: 'Do employers on one system see each other’s rejections?', text: 'No source read for this page shows that they do. The systems whose notices were read say that each employer controls its own applicants’ data.', sources: [on('Greenhouse', 'https://www.greenhouse.com/privacy-policy'), on('Ashby', 'https://www.ashbyhq.com/privacy'), on('Workable', 'https://www.workable.com/privacy')] },
  { title: 'Can one vendor still lead to the same answer twice?', text: 'Yes, without anyone sharing a rejection. If two employers score people with the same model and the same test results, the answer can be the same. A study of 4 million applications screened by one assessment vendor found that 4% of people who applied to 10 positions were not recommended for any of them, more than chance would give. It is one vendor of tests, not an applicant tracking system.', sources: [on('Algorithmic Monocultures in Hiring, FAccT 2026', 'https://arxiv.org/abs/2605.27371')] },
  { title: 'What can you do about it?', text: 'Apply as you would. If an invitation names a separate test or interview company, read its notice: some keep a result for months, and some let you hide it or ask for it to be deleted. In many places you can ask an employer what data about you it used.', sources: [] },
];
