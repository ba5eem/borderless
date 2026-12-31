// Sorts a posting into one of six broad departments for the Pulse charts.
// The title decides first; the board's own department names are the fallback.
// Rough by design: it only colours bars, nothing is filtered out by it.

export type DeptKey = 'eng' | 'pd' | 'dat' | 'sup' | 'gtm' | 'oth';
export const DEPTS: [key: DeptKey, label: string][] = [
  ['eng', 'Engineering'],
  ['pd', 'Product & design'],
  ['dat', 'Data'],
  ['sup', 'Support'],
  ['gtm', 'Sales & marketing'],
  ['oth', 'Other'],
];

const RULES: [DeptKey, RegExp][] = [
  // Order matters: "Support Engineer" is support, "Sales Engineer" is sales, "Data Engineer" is data.
  ['sup', /\b(support|customer success|customer experience|customer care|customer service|customer representative|client (support|services)|help ?desk|service desk|technical account manager|onboarding specialist|implementation)\b/i],
  ['gtm', /\b(sales|account executive|account manager|business development|sdr|bdr|marketing|marketer|growth|partnerships?|partner manager|solutions? (engineer|consultant|architect)|pre-?sales|revenue|demand gen|content|brand|communications|seo|social media|public relations|go-to-market|gtm|evangelist|developer advocate|devrel)\b/i],
  ['dat', /\b(data|analytics|machine learning|ml|scientist|statistic\w*|business intelligence|bi)\b/i],
  ['pd', /\b(product (manager|owner|lead|director|management|operations|marketing manager)|head of product|vp,? product|designer|design|ux|ui\/ux|user research|ux research)\b/i],
  ['eng', /\b(engineer|engineering|developer|devops|sre|site reliability|infrastructure|platform|security|architect|qa|quality assurance|test automation|programmer|software|frontend|front-end|backend|back-end|full[- ]?stack|mobile|ios|android|firmware|cto|technical lead|tech lead)\b/i],
];

export function deptOf(title: string | null = '', departments: string[] | null = []): DeptKey {
  for (const text of [title, (departments ?? []).join(' / ')]) {
    if (!text) continue;
    for (const [key, re] of RULES) if (re.test(text)) return key;
  }
  return 'oth';
}
