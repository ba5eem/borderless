// Generated from web/categories.ts by ios/scripts/gen-categories.ts. Do not edit by hand.
import Foundation

struct RoleCategory: Identifiable, Hashable {
    let key: String
    let label: String
    let pattern: String
    var id: String { key }
}

enum Categories {
    static let all: [RoleCategory] = [
    .init(key: "swe", label: "Software Engineering", pattern: #"(?<!\b(sales|solutions?|support|prompt|quality|qa|test|test automation|customer success|customer|field|deployment|deployed|documentation|consulting|cloud support|sales development|business development)\s)\b(engineer|developer|programmer)\b(?!\s(advocate|relations|experience|evangelist|marketing|community|education|educator))|\b(software|engineering) (engineering|architect)\b|\bengineering manager\b|\b(devops|sre)\b"#),
    .init(key: "cs", label: "Customer Service", pattern: #"\bcustomer (service|care|representative|operations)\b|\bcall cent(er|re)\b|\bcontact cent(er|re)\b"#),
    .init(key: "csup", label: "Customer Support", pattern: #"\b(customer|client|user|member|player|merchant|partner) support\b|\bsupport (specialist|agent|representative|associate|hero|advocate|engineer|analyst)\b|\bhappiness\b"#),
    .init(key: "tsup", label: "Technical Support", pattern: #"\btech(nical)? support\b|\bsupport engineer\b|\bapplication support\b|\bproduction support\b"#),
    .init(key: "help", label: "IT Help Desk", pattern: #"\bhelp ?desk\b|\bservice desk\b|\bdesktop support\b|\bit support\b|\bit (specialist|technician|analyst)\b"#),
    .init(key: "csm", label: "Customer Success", pattern: #"\bcustomer success\b|\bclient success\b|\bcsm\b"#),
    .init(key: "tam", label: "Technical Account Management", pattern: #"\btechnical account manag"#),
    .init(key: "am", label: "Account Management", pattern: #"(?<!technical )\baccount manag(er|ement)\b|\bkey account\b|\brelationship manager\b"#),
    .init(key: "sales", label: "Sales", pattern: #"\bsales\b|\baccount executive\b|\b(sdr|bdr|ae)\b|\bsales development\b|\bbusiness development rep"#),
    .init(key: "tsales", label: "Technical Sales", pattern: #"\btechnical sales\b|\bpre-?sales\b|\bsales consultant\b"#),
    .init(key: "se", label: "Sales Engineering", pattern: #"\bsales engineer|\bsolutions? engineer|\bsolution consultant\b"#),
    .init(key: "bd", label: "Business Development", pattern: #"\bbusiness development\b|\bpartnerships?\b|\bpartner manager\b|\balliances?\b|\bchannel (manager|sales)\b"#),
    .init(key: "pm", label: "Product Management", pattern: #"\bproduct (manager|owner|management|lead|director)\b|\b(head|vp|director) of product\b|\bgroup product\b"#),
    .init(key: "proj", label: "Project Management", pattern: #"\bproject (manager|management|lead|coordinator)\b|\bscrum master\b|\bdelivery manager\b"#),
    .init(key: "prog", label: "Program Management", pattern: #"\bprogram(me)? (manager|management|lead|director)\b|\btpm\b"#),
    .init(key: "opsm", label: "Operations Management", pattern: #"\boperations (manager|director|lead|management)\b|\b(head|vp|director) of operations\b|\bcoo\b"#),
    .init(key: "bizops", label: "Business Operations", pattern: #"\bbusiness operations\b|\bbizops\b|\brevenue operations\b|\brevops\b|\bsales operations\b|\bstrategy (and|&) operations\b"#),
    .init(key: "itm", label: "IT Management", pattern: #"\bit (manager|director|lead)\b|\b(head|director|vp) of it\b|\bcio\b|\binformation technology manager\b"#),
    .init(key: "sysadmin", label: "Systems Administration", pattern: #"\bsys(tems?)? ?admin|\bsystem administrator\b|\blinux admin|\bnetwork admin|\bit administrator\b"#),
    .init(key: "cloudadm", label: "Cloud Administration", pattern: #"\bcloud (admin|administrator|operations|engineer|support)\b|\b(aws|azure|gcp) (admin|administrator|engineer)\b"#),
    .init(key: "tcons", label: "Technical Consulting", pattern: #"\btechnical consultant\b|\b(technology|it|technical|implementation|solutions?) consultant\b|\bconsulting engineer\b"#),
    .init(key: "sa", label: "Solutions Architecture", pattern: #"\bsolutions? architect"#),
    .init(key: "impl", label: "Implementation Specialist", pattern: #"\bimplementation\b"#),
    .init(key: "onb", label: "Onboarding Specialist", pattern: #"\bonboarding (specialist|manager|consultant|lead|coordinator)\b"#),
    .init(key: "qa", label: "Quality Assurance (QA)", pattern: #"\bqa\b|\bquality assurance\b|\bquality engineer\b|\bsdet\b"#),
    .init(key: "test", label: "Software Testing", pattern: #"\b(software )?test(er|ing)?\b(?! (pilot|kitchen))|\btest automation\b|\bautomation (qa|test)"#),
    .init(key: "tw", label: "Technical Writing", pattern: #"\btechnical writ(er|ing)\b|\bapi writer\b|\bdocumentation engineer\b"#),
    .init(key: "docs", label: "Documentation Specialist", pattern: #"\bdocumentation\b|\bdocs (writer|engineer|specialist)\b|\bcontent designer\b"#),
    .init(key: "td", label: "Training and Development", pattern: #"\btraining (and|&) development\b|\blearning (and|&) development\b|\bl&d\b|\btraining (manager|specialist|coordinator)\b|\benablement\b"#),
    .init(key: "ctrain", label: "Corporate Training", pattern: #"\b(corporate|sales|customer|product) trainer\b|\btrainer\b|\bfacilitator\b"#),
    .init(key: "id", label: "Instructional Design", pattern: #"\binstructional design|\blearning (experience )?designer\b|\bcurriculum\b|\be-?learning\b"#),
    .init(key: "teach", label: "Online Teaching", pattern: #"\bteacher\b|\btutor\b|\binstructor\b|\beducator\b|\bteaching\b|\besl\b|\blecturer\b"#),
    .init(key: "aitrain", label: "AI Training", pattern: #"\bai (trainer|training|tutor)\b|\btrain(ing)? (ai|llms?|models?)\b|\bai writing\b|\b(rlhf|llm) (trainer|specialist)\b"#),
    .init(key: "aieval", label: "AI Response Evaluation", pattern: #"\b(response|search|ad|ai|model|llm) (evaluator|evaluation|rater|rating)\b|\brater\b|\b(ai|llm) evaluator\b"#),
    .init(key: "aiqa", label: "AI Quality Assurance", pattern: #"\bai (qa|quality)\b|\b(model|llm|ml) quality\b|\bai red team"#),
    .init(key: "annot", label: "AI Data Annotation", pattern: #"\bannotat(or|ion)\b|\bdata label(l)?(er|ing)\b|\blabel(l)?ing specialist\b|\btranscri(ber|ption)\b"#),
    .init(key: "prompt", label: "Prompt Engineering", pattern: #"\bprompt (engineer|designer|writer)\b"#),
    .init(key: "ra", label: "Research Assistant", pattern: #"\bresearch (assistant|associate|coordinator)\b"#),
    .init(key: "da", label: "Data Analysis", pattern: #"\bdata analy(st|sis|tics)\b|\banalytics (manager|engineer|lead)\b|\bbusiness intelligence\b|\bbi (analyst|developer)\b|\breporting analyst\b|\binsights analyst\b"#),
    .init(key: "entry", label: "Data Entry", pattern: #"\bdata entry\b|\bdata (clerk|processor)\b|\btyping\b"#),
    .init(key: "mod", label: "Content Moderation", pattern: #"\bcontent (moderat|review)|\bmoderator\b"#),
    .init(key: "comm", label: "Community Management", pattern: #"\bcommunity (manager|management|lead|specialist|moderator|builder)\b|\bcommunity\b"#),
    .init(key: "dm", label: "Digital Marketing", pattern: #"\bdigital marketing\b|\b(growth|performance|lifecycle|email|content|product|field|social media|paid|demand gen\w*) market(er|ing)\b|\bmarketing (manager|specialist|coordinator|associate|lead)\b|\bpaid (media|social|search)\b|\bppc\b"#),
    .init(key: "seo", label: "SEO Specialist", pattern: #"\bseo\b|\bsearch engine optimi[sz]ation\b"#),
    .init(key: "webadm", label: "Website Administration", pattern: #"\bweb(site)? (admin|administrator|manager|producer|content)\b|\bwebmaster\b|\bwordpress (admin|specialist|manager)\b"#),
    .init(key: "ecom", label: "E-commerce Management", pattern: #"\be-?commerce\b|\bshopify\b|\bmarketplace (manager|specialist)\b|\bamazon (account|marketplace)\b"#),
    .init(key: "va", label: "Virtual Assistant", pattern: #"\bvirtual assistant\b|\bremote assistant\b|\bpersonal assistant\b"#),
    .init(key: "ea", label: "Executive Assistant", pattern: #"\bexecutive assistant\b|\bchief of staff\b|\b(ceo|founder)'?s? assistant\b"#),
    .init(key: "admin", label: "Administrative Support", pattern: #"\badministrative\b|\badmin (assistant|support|coordinator)\b|\boffice (manager|administrator|coordinator)\b|\breceptionist\b|\bclerk\b"#),
    .init(key: "recr", label: "Recruiting", pattern: #"\brecruit(er|ing|ment)\b|\bsourcer\b|\bsourcing\b"#),
    .init(key: "ta", label: "Talent Acquisition", pattern: #"\btalent (acquisition|partner|sourcer)\b|\bhead of talent\b"#),
    .init(key: "rnd", label: "Research and Development", pattern: #"\br ?& ?d\b|\bresearch and development\b|\bresearch (scientist|engineer)\b|\bresearcher\b|\bapplied scientist\b"#),
    .init(key: "psup", label: "Product Support", pattern: #"\bproduct support\b|\bproduct specialist\b|\bproduct expert\b"#),
    .init(key: "uat", label: "User Acceptance Testing", pattern: #"\buser acceptance\b|\buat\b|\bbeta test"#),
    .init(key: "trec", label: "Technical Recruiting", pattern: #"\btechnical recruit|\btech recruit|\bengineering recruit"#),
    .init(key: "devrel", label: "Developer Relations", pattern: #"\bdeveloper relations\b|\bdevrel\b|\bdeveloper (experience|community|marketing|education|educator)\b"#),
    .init(key: "devadv", label: "Developer Advocacy", pattern: #"\b(developer|dev|technical|community) (advocate|evangelist)\b|\bdeveloper advocacy\b"#),
    .init(key: "tns", label: "Trust and Safety", pattern: #"\btrust (and|&) safety\b|\bt&s\b|\bintegrity (analyst|specialist|operations)\b|\bpolicy enforcement\b"#),
    .init(key: "fraud", label: "Fraud Prevention", pattern: #"\bfraud\b|\brisk analyst\b|\banti-?money laundering\b|\baml\b|\bkyc\b|\bpayments risk\b"#),
    .init(key: "ba", label: "Business Analysis", pattern: #"\bbusiness analy(st|sis)\b|\bbusiness systems analyst\b"#),
    .init(key: "opsa", label: "Operations Analyst", pattern: #"\boperations (analyst|associate|specialist|coordinator)\b|\bops analyst\b"#),
    .init(key: "sdm", label: "Service Delivery Management", pattern: #"\bservice delivery\b|\bdelivery manager\b|\bservice manager\b"#),
    .init(key: "tpc", label: "Technical Project Coordination", pattern: #"\btechnical project (coordinator|manager)\b|\bproject coordinator\b"#),
    .init(key: "wfm", label: "Workforce Management", pattern: #"\bworkforce (management|planner|planning|analyst|manager)\b|\bwfm\b|\breal-?time analyst\b|\bscheduling analyst\b"#),
    .init(key: "cxm", label: "Customer Experience Management", pattern: #"\bcustomer experience\b|\bcx (manager|lead|specialist|operations)\b|\bclient experience\b"#),
    ]
    static let label: [String: String] = Dictionary(uniqueKeysWithValues: all.map { ($0.key, $0.label) })
    // Every JS pattern is case-insensitive (/i); NSRegularExpression is ICU, which supports the
    // same bounded lookbehinds. CategoriesTests fails when one does not compile (#367); in the app
    // that category then matches nothing, instead of stopping the app at launch.
    private static let regexes: [NSRegularExpression?] = all.map { try? NSRegularExpression(pattern: $0.pattern, options: [.caseInsensitive]) }
    static var unreadable: [String] { all.indices.filter { regexes[$0] == nil }.map { all[$0].key } }

    /// Indexes into `all` for one posting title; the board's departments only when the title matches nothing.
    static func of(_ title: String, departments: [String] = []) -> [Int] {
        for text in [title, departments.joined(separator: " / ")] where !text.isEmpty {
            let range = NSRange(text.startIndex..., in: text)
            let out = regexes.indices.filter { regexes[$0]?.firstMatch(in: text, options: [], range: range) != nil }
            if !out.isEmpty { return out }
        }
        return []
    }
}
