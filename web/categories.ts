// Shared by the browser and the server (scanner/src/api.js imports it from here).
// Sorts a posting into role categories (issue #62), so people looking for support, sales,
// operations, teaching, AI training and other non-engineering work can filter for it.
// The title decides first; the board's department names are only used when the title
// matches nothing. One role can be in several categories ("Technical Support Engineer" is
// Technical Support and Customer Support). No AI: plain word rules, like depts.js.

export interface Category { key: string; label: string; re: RegExp }
const C = (key: string, label: string, re: RegExp): Category => ({ key, label, re });

export const CATEGORIES = [
  C('swe', 'Software Engineering', /(?<!\b(sales|solutions?|support|prompt|quality|qa|test|test automation|customer success|customer|field|deployment|deployed|documentation|consulting|cloud support|sales development|business development)\s)\b(engineer|developer|programmer)\b(?!\s(advocate|relations|experience|evangelist|marketing|community|education|educator))|\b(software|engineering) (engineering|architect)\b|\bengineering manager\b|\b(devops|sre)\b/i),
  C('cs', 'Customer Service', /\bcustomer (service|care|representative|operations)\b|\bcall cent(er|re)\b|\bcontact cent(er|re)\b/i),
  C('csup', 'Customer Support', /\b(customer|client|user|member|player|merchant|partner) support\b|\bsupport (specialist|agent|representative|associate|hero|advocate|engineer|analyst)\b|\bhappiness\b/i),
  C('tsup', 'Technical Support', /\btech(nical)? support\b|\bsupport engineer\b|\bapplication support\b|\bproduction support\b/i),
  C('help', 'IT Help Desk', /\bhelp ?desk\b|\bservice desk\b|\bdesktop support\b|\bit support\b|\bit (specialist|technician|analyst)\b/i),
  C('csm', 'Customer Success', /\bcustomer success\b|\bclient success\b|\bcsm\b/i),
  C('tam', 'Technical Account Management', /\btechnical account manag/i),
  C('am', 'Account Management', /(?<!technical )\baccount manag(er|ement)\b|\bkey account\b|\brelationship manager\b/i),
  C('sales', 'Sales', /\bsales\b|\baccount executive\b|\b(sdr|bdr|ae)\b|\bsales development\b|\bbusiness development rep/i),
  C('tsales', 'Technical Sales', /\btechnical sales\b|\bpre-?sales\b|\bsales consultant\b/i),
  C('se', 'Sales Engineering', /\bsales engineer|\bsolutions? engineer|\bsolution consultant\b/i),
  C('bd', 'Business Development', /\bbusiness development\b|\bpartnerships?\b|\bpartner manager\b|\balliances?\b|\bchannel (manager|sales)\b/i),
  C('pm', 'Product Management', /\bproduct (manager|owner|management|lead|director)\b|\b(head|vp|director) of product\b|\bgroup product\b/i),
  C('proj', 'Project Management', /\bproject (manager|management|lead|coordinator)\b|\bscrum master\b|\bdelivery manager\b/i),
  C('prog', 'Program Management', /\bprogram(me)? (manager|management|lead|director)\b|\btpm\b/i),
  C('opsm', 'Operations Management', /\boperations (manager|director|lead|management)\b|\b(head|vp|director) of operations\b|\bcoo\b/i),
  C('bizops', 'Business Operations', /\bbusiness operations\b|\bbizops\b|\brevenue operations\b|\brevops\b|\bsales operations\b|\bstrategy (and|&) operations\b/i),
  C('itm', 'IT Management', /\bit (manager|director|lead)\b|\b(head|director|vp) of it\b|\bcio\b|\binformation technology manager\b/i),
  C('sysadmin', 'Systems Administration', /\bsys(tems?)? ?admin|\bsystem administrator\b|\blinux admin|\bnetwork admin|\bit administrator\b/i),
  C('cloudadm', 'Cloud Administration', /\bcloud (admin|administrator|operations|engineer|support)\b|\b(aws|azure|gcp) (admin|administrator|engineer)\b/i),
  C('tcons', 'Technical Consulting', /\btechnical consultant\b|\b(technology|it|technical|implementation|solutions?) consultant\b|\bconsulting engineer\b/i),
  C('sa', 'Solutions Architecture', /\bsolutions? architect/i),
  C('impl', 'Implementation Specialist', /\bimplementation\b/i),
  C('onb', 'Onboarding Specialist', /\bonboarding (specialist|manager|consultant|lead|coordinator)\b/i),
  C('qa', 'Quality Assurance (QA)', /\bqa\b|\bquality assurance\b|\bquality engineer\b|\bsdet\b/i),
  C('test', 'Software Testing', /\b(software )?test(er|ing)?\b(?! (pilot|kitchen))|\btest automation\b|\bautomation (qa|test)/i),
  C('tw', 'Technical Writing', /\btechnical writ(er|ing)\b|\bapi writer\b|\bdocumentation engineer\b/i),
  C('docs', 'Documentation Specialist', /\bdocumentation\b|\bdocs (writer|engineer|specialist)\b|\bcontent designer\b/i),
  C('td', 'Training and Development', /\btraining (and|&) development\b|\blearning (and|&) development\b|\bl&d\b|\btraining (manager|specialist|coordinator)\b|\benablement\b/i),
  C('ctrain', 'Corporate Training', /\b(corporate|sales|customer|product) trainer\b|\btrainer\b|\bfacilitator\b/i),
  C('id', 'Instructional Design', /\binstructional design|\blearning (experience )?designer\b|\bcurriculum\b|\be-?learning\b/i),
  C('teach', 'Online Teaching', /\bteacher\b|\btutor\b|\binstructor\b|\beducator\b|\bteaching\b|\besl\b|\blecturer\b/i),
  C('aitrain', 'AI Training', /\bai (trainer|training|tutor)\b|\btrain(ing)? (ai|llms?|models?)\b|\bai writing\b|\b(rlhf|llm) (trainer|specialist)\b/i),
  C('aieval', 'AI Response Evaluation', /\b(response|search|ad|ai|model|llm) (evaluator|evaluation|rater|rating)\b|\brater\b|\b(ai|llm) evaluator\b/i),
  C('aiqa', 'AI Quality Assurance', /\bai (qa|quality)\b|\b(model|llm|ml) quality\b|\bai red team/i),
  C('annot', 'AI Data Annotation', /\bannotat(or|ion)\b|\bdata label(l)?(er|ing)\b|\blabel(l)?ing specialist\b|\btranscri(ber|ption)\b/i),
  C('prompt', 'Prompt Engineering', /\bprompt (engineer|designer|writer)\b/i),
  C('ra', 'Research Assistant', /\bresearch (assistant|associate|coordinator)\b/i),
  C('da', 'Data Analysis', /\bdata analy(st|sis|tics)\b|\banalytics (manager|engineer|lead)\b|\bbusiness intelligence\b|\bbi (analyst|developer)\b|\breporting analyst\b|\binsights analyst\b/i),
  C('entry', 'Data Entry', /\bdata entry\b|\bdata (clerk|processor)\b|\btyping\b/i),
  C('mod', 'Content Moderation', /\bcontent (moderat|review)|\bmoderator\b/i),
  C('comm', 'Community Management', /\bcommunity (manager|management|lead|specialist|moderator|builder)\b|\bcommunity\b/i),
  C('dm', 'Digital Marketing', /\bdigital marketing\b|\b(growth|performance|lifecycle|email|content|product|field|social media|paid|demand gen\w*) market(er|ing)\b|\bmarketing (manager|specialist|coordinator|associate|lead)\b|\bpaid (media|social|search)\b|\bppc\b/i),
  C('seo', 'SEO Specialist', /\bseo\b|\bsearch engine optimi[sz]ation\b/i),
  C('webadm', 'Website Administration', /\bweb(site)? (admin|administrator|manager|producer|content)\b|\bwebmaster\b|\bwordpress (admin|specialist|manager)\b/i),
  C('ecom', 'E-commerce Management', /\be-?commerce\b|\bshopify\b|\bmarketplace (manager|specialist)\b|\bamazon (account|marketplace)\b/i),
  C('va', 'Virtual Assistant', /\bvirtual assistant\b|\bremote assistant\b|\bpersonal assistant\b/i),
  C('ea', 'Executive Assistant', /\bexecutive assistant\b|\bchief of staff\b|\b(ceo|founder)'?s? assistant\b/i),
  C('admin', 'Administrative Support', /\badministrative\b|\badmin (assistant|support|coordinator)\b|\boffice (manager|administrator|coordinator)\b|\breceptionist\b|\bclerk\b/i),
  C('recr', 'Recruiting', /\brecruit(er|ing|ment)\b|\bsourcer\b|\bsourcing\b/i),
  C('ta', 'Talent Acquisition', /\btalent (acquisition|partner|sourcer)\b|\bhead of talent\b/i),
  C('rnd', 'Research and Development', /\br ?& ?d\b|\bresearch and development\b|\bresearch (scientist|engineer)\b|\bresearcher\b|\bapplied scientist\b/i),
  C('psup', 'Product Support', /\bproduct support\b|\bproduct specialist\b|\bproduct expert\b/i),
  C('uat', 'User Acceptance Testing', /\buser acceptance\b|\buat\b|\bbeta test/i),
  C('trec', 'Technical Recruiting', /\btechnical recruit|\btech recruit|\bengineering recruit/i),
  C('devrel', 'Developer Relations', /\bdeveloper relations\b|\bdevrel\b|\bdeveloper (experience|community|marketing|education|educator)\b/i),
  C('devadv', 'Developer Advocacy', /\b(developer|dev|technical|community) (advocate|evangelist)\b|\bdeveloper advocacy\b/i),
  C('tns', 'Trust and Safety', /\btrust (and|&) safety\b|\bt&s\b|\bintegrity (analyst|specialist|operations)\b|\bpolicy enforcement\b/i),
  C('fraud', 'Fraud Prevention', /\bfraud\b|\brisk analyst\b|\banti-?money laundering\b|\baml\b|\bkyc\b|\bpayments risk\b/i),
  C('ba', 'Business Analysis', /\bbusiness analy(st|sis)\b|\bbusiness systems analyst\b/i),
  C('opsa', 'Operations Analyst', /\boperations (analyst|associate|specialist|coordinator)\b|\bops analyst\b/i),
  C('sdm', 'Service Delivery Management', /\bservice delivery\b|\bdelivery manager\b|\bservice manager\b/i),
  C('tpc', 'Technical Project Coordination', /\btechnical project (coordinator|manager)\b|\bproject coordinator\b/i),
  C('wfm', 'Workforce Management', /\bworkforce (management|planner|planning|analyst|manager)\b|\bwfm\b|\breal-?time analyst\b|\bscheduling analyst\b/i),
  C('cxm', 'Customer Experience Management', /\bcustomer experience\b|\bcx (manager|lead|specialist|operations)\b|\bclient experience\b/i),
];

const BY_KEY = new Map(CATEGORIES.map((c, i) => [c.key, i]));
export const categoryIndex = (key: string): number | undefined => BY_KEY.get(key);

/** Indexes into CATEGORIES for one posting; empty when nothing matches. */
export function categoriesOf(title: string | null = '', departments: string[] | null = []): number[] {
  for (const text of [title, (departments ?? []).join(' / ')]) {
    if (!text) continue;
    const out: number[] = [];
    CATEGORIES.forEach((c, i) => { if (c.re.test(text)) out.push(i); });
    if (out.length) return out;
  }
  return [];
}
