// Skills, tools and certifications named in job postings (issue #161), read with fixed word
// lists, no AI. Shared by the server (which reads descriptions) and the browser (which counts
// them across watched employers). Technical and nontechnical roles alike: a support or finance
// posting names Zendesk, Excel or a CPA as often as an engineering one names Python.
//
// Each entry: [key, label, kind, pattern]. kind is 'tool', 'skill', 'language' or 'cert'.
// Patterns match whole words; a word that is also everyday English ("Go", "Excel", "Rust",
// "Swift") needs the context in its pattern.

export type SkillKind = 'tool' | 'skill' | 'language' | 'cert';

const W = (s: string) => new RegExp(`(?:^|[^a-z0-9+#.])(?:${s})(?![a-z0-9+#])`, 'i');

export const SKILLS: [key: string, label: string, kind: SkillKind, re: RegExp][] = [
  // Programming and data
  ['python', 'Python', 'tool', W('python')],
  ['javascript', 'JavaScript', 'tool', W('javascript|ecmascript')],
  ['typescript', 'TypeScript', 'tool', W('typescript')],
  // "Go" only as a language: capitalised, beside another language, or with golang/Go-specific words.
  ['go', 'Go', 'tool', /\bgolang\b|\bin Go\b|\bGo (?:developer|engineer|services|code|programming|microservices|backend)|(?:Python|Java|Rust|Ruby|TypeScript|Node\.js|Scala|C\+\+|Kotlin|PHP|Elixir)\s*(?:,|\/|and|or)\s*Go\b|\bGo\s*(?:,|\/|and|or)\s*(?:Python|Java|Rust|Ruby|TypeScript|Node\.js|Scala|C\+\+|Kotlin|PostgreSQL|Kubernetes|Elixir)|, Go\b(?! to\b)/],
  ['java', 'Java', 'tool', W('java(?!script)')],
  ['kotlin', 'Kotlin', 'tool', W('kotlin')],
  ['swift', 'Swift', 'tool', /\b(?:swift(?:ui)?\b(?=[^.]{0,40}\b(?:ios|apple|xcode|objective-c|mobile))|swiftui|ios\b[^.]{0,40}\bswift)/i],
  ['ruby', 'Ruby', 'tool', W('ruby(?: on rails)?|rails')],
  ['php', 'PHP', 'tool', W('php|laravel')],
  ['rust', 'Rust', 'tool', /\b(?:rust(?:lang)?\b(?=[^.]{0,40}\b(?:programming|language|systems|code|tokio|async|cargo|wasm))|in rust\b|rust,|, rust\b|rust and )/i],
  ['csharp', 'C#', 'tool', /(?:^|[^a-z])c#(?![a-z])|\.net\b/i],
  ['cpp', 'C++', 'tool', /(?:^|[^a-z])c\+\+/i],
  ['sql', 'SQL', 'tool', W('sql')],
  ['postgres', 'PostgreSQL', 'tool', W('postgres(?:ql)?')],
  ['mysql', 'MySQL', 'tool', W('mysql')],
  ['mongodb', 'MongoDB', 'tool', W('mongo(?:db)?')],
  ['redis', 'Redis', 'tool', W('redis')],
  ['kafka', 'Kafka', 'tool', W('kafka')],
  ['react', 'React', 'tool', W('react(?:\\.js|js)?(?! native)')],
  ['react-native', 'React Native', 'tool', W('react native')],
  ['vue', 'Vue', 'tool', W('vue(?:\\.js|js)?')],
  ['angular', 'Angular', 'tool', W('angular(?:js)?')],
  ['node', 'Node.js', 'tool', W('node(?:\\.js|js)')],
  ['django', 'Django', 'tool', W('django')],
  ['graphql', 'GraphQL', 'tool', W('graphql')],
  ['aws', 'AWS', 'tool', W('aws|amazon web services')],
  ['gcp', 'Google Cloud', 'tool', W('gcp|google cloud')],
  ['azure', 'Azure', 'tool', W('azure')],
  ['kubernetes', 'Kubernetes', 'tool', W('kubernetes|k8s')],
  ['docker', 'Docker', 'tool', W('docker')],
  ['terraform', 'Terraform', 'tool', W('terraform')],
  ['linux', 'Linux', 'tool', W('linux')],
  ['spark', 'Spark', 'tool', W('apache spark|pyspark|spark')],
  ['airflow', 'Airflow', 'tool', W('airflow')],
  ['dbt', 'dbt', 'tool', W('dbt')],
  ['snowflake', 'Snowflake', 'tool', W('snowflake')],
  ['ml', 'Machine learning', 'skill', W('machine learning|ml engineering|deep learning')],
  ['llm', 'LLMs', 'skill', W('llms?|large language models?|generative ai|genai')],
  // Analysis and business tools
  ['excel', 'Excel', 'tool', /\b(?:microsoft excel|ms excel|excel\b(?=[^.]{0,30}\b(?:skills?|spreadsheets?|formulas?|models?|pivot|proficien|advanced))|(?:advanced|proficient in|proficiency (?:in|with)|strong) excel\b|google sheets and excel|excel and google sheets|excel,)/i],
  ['tableau', 'Tableau', 'tool', W('tableau')],
  ['looker', 'Looker', 'tool', W('looker')],
  ['powerbi', 'Power BI', 'tool', W('power ?bi')],
  ['figma', 'Figma', 'tool', W('figma')],
  ['salesforce', 'Salesforce', 'tool', W('salesforce|sfdc')],
  ['hubspot', 'HubSpot', 'tool', W('hubspot')],
  ['zendesk', 'Zendesk', 'tool', W('zendesk')],
  ['intercom', 'Intercom', 'tool', W('intercom')],
  ['jira', 'Jira', 'tool', W('jira')],
  ['netsuite', 'NetSuite', 'tool', W('netsuite')],
  ['quickbooks', 'QuickBooks', 'tool', W('quickbooks')],
  ['google-ads', 'Google Ads', 'tool', W('google ads|adwords')],
  // Practices
  ['agile', 'Agile or Scrum', 'skill', W('agile|scrum|kanban')],
  ['project-management', 'Project management', 'skill', W('project management|program management')],
  ['stakeholder', 'Stakeholder management', 'skill', W('stakeholder management|managing stakeholders|cross-functional stakeholders')],
  ['customer-support', 'Customer support', 'skill', W('customer support|customer service|technical support|support tickets')],
  ['account-management', 'Account management', 'skill', W('account management|customer success|renewals')],
  ['b2b-sales', 'B2B or SaaS sales', 'skill', W('b2b sales|saas sales|enterprise sales|quota|pipeline generation')],
  ['seo', 'SEO', 'skill', W('seo|search engine optimi[sz]ation')],
  ['content', 'Content writing', 'skill', W('content writing|copywriting|content marketing|technical writing')],
  ['ux-research', 'User research', 'skill', W('user research|usability testing|ux research')],
  ['accounting', 'Accounting', 'skill', W('accounting|bookkeeping|accounts payable|accounts receivable|reconciliation')],
  ['gaap', 'GAAP or IFRS', 'skill', W('gaap|ifrs')],
  ['recruiting', 'Recruiting', 'skill', W('recruiting|talent acquisition|sourcing candidates|full-cycle recruit')],
  ['payroll', 'Payroll', 'skill', W('payroll')],
  ['security', 'Security', 'skill', W('information security|application security|appsec|soc 2|iso 27001')],
  // Languages people speak
  ['lang-spanish', 'Spanish', 'language', W('spanish')],
  ['lang-portuguese', 'Portuguese', 'language', W('portuguese')],
  ['lang-german', 'German', 'language', W('german(?! shepherd)')],
  ['lang-french', 'French', 'language', W('french')],
  ['lang-japanese', 'Japanese', 'language', W('japanese')],
  ['lang-mandarin', 'Mandarin', 'language', W('mandarin|chinese')],
  // Certifications
  ['cpa', 'CPA', 'cert', /\bCPA\b|certified public accountant/],
  ['acca', 'ACCA', 'cert', /\bACCA\b/],
  ['cfa', 'CFA', 'cert', /\bCFA\b/],
  ['pmp', 'PMP', 'cert', /\bPMP\b|project management professional/],
  ['cissp', 'CISSP', 'cert', /\bCISSP\b/],
  ['aws-cert', 'AWS certification', 'cert', /\bAWS Certified\b|AWS certification/i],
  ['csm', 'Scrum Master certification', 'cert', /certified scrum master|\bPSM I{1,3}\b|\bCSM certification/i],
  ['shrm', 'SHRM or CIPD', 'cert', /\bSHRM-(?:CP|SCP)\b|\bSHRM\b|\bCIPD\b/],
  ['cipp', 'CIPP', 'cert', /\bCIPP(?:\/[A-Z]+)?\b/],
];
export const SKILL_BY_KEY = new Map(SKILLS.map(([k, label, kind]): [string, { key: string; label: string; kind: SkillKind }] => [k, { key: k, label, kind }]));
const NAMED = new Map(SKILLS.flatMap(([k, label]): [string, string][] => [[k, k], [label.toLowerCase(), k]]));
/** The skill somebody means by a word of their own ("Postgres", "node", "Go"), or null. */
export function skillKeyOf(word: string): string | null {
  const w = word.trim().toLowerCase();
  return !w ? null : NAMED.get(w) ?? SKILLS.find(([, , , re]) => re.exec(w)?.[0].trim().length === w.length)?.[0] ?? null;
}
export const KIND_LABEL: Record<SkillKind, string> = { tool: 'Tools', skill: 'Skills', language: 'Languages', cert: 'Certifications' };

/** Goes up when the sentence kept with a skill is cut another way; the server then reads its stored ones again (the words themselves need no step). */
export const QUOTE_VERSION = 1;
function around(text: string, i: number, len: number) {
  const start = Math.max(text.lastIndexOf('.', i) + 1, text.lastIndexOf('\n', i) + 1, i - 90);
  let end = text.slice(i + len).search(/[.\n]/);
  end = end < 0 ? Math.min(text.length, i + len + 90) : Math.min(i + len + end + 1, i + len + 110);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

/**
 * The skills a posting names, each once with the sentence it came from: [[key, quote]].
 * The title counts too ("Salesforce Administrator").
 */
export function skillsIn(title: string | null = '', text: string | null = ''): [key: string, quote: string][] {
  const t = `${title}\n${String(text || '')}`;
  const out: [string, string][] = [];
  for (const [key, , , re] of SKILLS) {
    const m = re.exec(t);
    if (m) out.push([key, around(t, m.index, m[0].length).slice(0, 220)]);
  }
  return out;
}

/** A title without seniority words and punctuation, so "Sr. Support Engineer (EMEA)" and "Senior support engineer" group together. */
export function titleKey(title: string | null = ''): string {
  return String(title).toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(senior|sr|junior|jr|staff|principal|lead|mid[- ]level|intermediate|associate|i{1,3}|iv|[1-4])\b\.?/g, ' ')
    .replace(/\s+[-–—|]\s.*$/, '')
    .replace(/[^a-z0-9+#]+/g, ' ').trim();
}

// In a résumé a bare name in a list is the skill; a posting needs the context (SKILLS).
const LOOSE: [key: string, re: RegExp][] = [['node', /\bnode\b/i], ['go', /(?:^|[,;|•-]\s*)Go(?=\s*(?:[,;|•]|$))/m], ['excel', /\bExcel\b/], ['rust', /\bRust\b/], ['swift', /\bSwift\b/]];

/** The skills a résumé names, by key. */
export function namedIn(resume: string): Set<string> {
  const have = new Set(skillsIn('', resume).map(([k]) => k));
  for (const [k, re] of LOOSE) if (re.test(resume)) have.add(k);
  return have;
}

/** The posting's skills, each with the sentence that names it and whether your text names it too. */
export function matchSkills({ title = '', posting = '', resume = '' }: { title?: string; posting?: string; resume?: string }) {
  const have = namedIn(resume);
  const rows = skillsIn(title, posting).map(([k, quote]) => ({ key: k, label: SKILL_BY_KEY.get(k)?.label ?? k, quote, have: have.has(k) }));
  return { rows, have: rows.filter((r) => r.have).length, total: rows.length };
}
