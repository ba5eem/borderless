// Deterministic word lists used by writing-quality rules. Lists are intentionally
// explicit so that every flag can be traced to a specific entry.

export const STOPWORDS = new Set('a an and are as at be been being but by can could did do does for from had has have having he her hers him his how i if in into is it its itself me more most my no nor not of off on once only or other our ours out over own same she should so some such than that the their theirs them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours also etc via per across within without about above after again against all any because before below between both down during each few further here just now'.split(' '));

export const STRONG_VERBS = new Set(('accelerated accomplished achieved acquired adapted administered advanced advised advocated aligned allocated analyzed anticipated architected arranged assembled assessed audited authored automated balanced boosted briefed budgeted built calculated campaigned captured catalogued centralized championed clarified coached collaborated collected combined commissioned communicated compiled completed composed computed conceived conceptualized condensed conducted configured consolidated constructed consulted contracted contributed converted convinced coordinated corrected counseled created critiqued cultivated customized cut debugged decreased defined delegated delivered demonstrated deployed designed detected determined developed devised diagnosed directed discovered dispatched documented doubled drafted drove edited educated eliminated enabled encouraged engineered enhanced established estimated evaluated examined exceeded executed expanded expedited experimented explained explored extracted fabricated facilitated finalized forecasted forged formalized formulated fostered founded generated governed grew guided halved handled harmonized headed identified illustrated implemented improved increased influenced informed initiated innovated inspected installed instituted instructed integrated interpreted interviewed introduced invented investigated launched led leveraged lifted lowered maintained managed mapped marketed maximized measured mediated mentored merged migrated minimized mobilized modeled moderated modernized monitored motivated navigated negotiated onboarded operated optimized orchestrated organized originated outperformed overhauled oversaw partnered performed persuaded piloted pioneered planned predicted prepared presented prevented prioritized processed produced programmed projected promoted proposed prototyped proved provided published purchased qualified quantified raised ran rebuilt recommended reconciled recruited redesigned reduced re-engineered refactored refined regulated rehabilitated reinforced remodeled renegotiated reorganized repaired replaced reported represented researched resolved restored restructured retained revamped reviewed revised revitalized saved scaled scheduled screened secured selected shaped shipped simplified slashed solved spearheaded specified sped standardized steered streamlined strengthened structured succeeded supervised surpassed surveyed synthesized systematized taught tested tracked trained transformed translated tripled troubleshot tuned uncovered unified upgraded validated verified won wrote ' +
  'accelerate achieve administer analyze architect automate build coach collaborate configure coordinate create debug define deliver deploy design develop direct drive engineer establish evaluate execute grow guide implement improve increase integrate launch lead maintain manage mentor migrate monitor negotiate optimize orchestrate own oversee plan present prioritize reduce refactor research resolve scale ship streamline supervise teach test train transform write').split(/\s+/));

export const WEAK_PHRASES = [
  { re: /^\s*(was\s+)?responsible\s+for\b/i, label: 'Responsible for' },
  { re: /^\s*duties\s+(included|include)\b/i, label: 'Duties included' },
  { re: /^\s*tasks?\s+(included|include)\b/i, label: 'Tasks included' },
  { re: /^\s*helped\b/i, label: 'Helped' },
  { re: /^\s*assisted\s+(with|in)\b/i, label: 'Assisted with' },
  { re: /^\s*worked\s+on\b/i, label: 'Worked on' },
  { re: /^\s*involved\s+in\b/i, label: 'Involved in' },
  { re: /^\s*participated\s+in\b/i, label: 'Participated in' },
  { re: /^\s*handled\b/i, label: 'Handled' },
  { re: /^\s*in\s+charge\s+of\b/i, label: 'In charge of' },
  { re: /^\s*tasked\s+with\b/i, label: 'Tasked with' },
  { re: /^\s*worked\s+with\b/i, label: 'Worked with' },
  { re: /^\s*did\b/i, label: 'Did' },
  { re: /^\s*made\b/i, label: 'Made' },
  { re: /^\s*got\b/i, label: 'Got' },
];

export const BUZZWORDS = ['results-driven', 'results driven', 'results-oriented', 'go-getter', 'team player', 'hard worker', 'hardworking', 'hard-working', 'detail-oriented', 'detail oriented', 'self-starter', 'think outside the box', 'out-of-the-box thinker', 'synergy', 'synergize', 'dynamic', 'passionate', 'motivated', 'highly motivated', 'proactive', 'go-to person', 'best of breed', 'thought leader', 'thought leadership', 'guru', 'ninja', 'rockstar', 'rock star', 'wizard', 'visionary', 'strategic thinker', 'track record of success', 'proven track record', 'value add', 'value-add', 'move the needle', 'game changer', 'game-changer', 'world-class', 'world class', 'cutting-edge', 'cutting edge', 'best-in-class', 'seasoned professional', 'excellent communication skills', 'people person', 'fast learner', 'quick learner', 'works well under pressure', 'goal-oriented', 'goal oriented', 'innovative', 'enthusiastic', 'leverage synergies', 'bottom line', 'wear many hats', 'hit the ground running', 'self-motivated', 'outside the box', 'go above and beyond', 'above and beyond', 'disruptive', 'ecosystem', 'paradigm', 'robust', 'seamless', 'holistic', 'impactful', 'next-level', 'end-to-end solutions', 'value-driven', 'customer-centric solutions', 'unparalleled', 'second to none'];

export const SUPERLATIVES = ['best', 'greatest', 'top-performing', 'number one', '#1', 'world-class', 'world class', 'unparalleled', 'unmatched', 'exceptional', 'outstanding', 'extraordinary', 'unrivaled', 'unrivalled', 'unprecedented', 'perfect', 'flawless', 'expert', 'guru', 'master', 'genius', 'leading', 'premier', 'elite', 'superior', 'incredible', 'amazing', 'phenomenal'];

// Corporate jargon: figures of speech that say little about the work. Buzzwords (self-descriptions)
// are a separate list checked by ATS-WRT-005.
export const JARGON = ['circle back', 'touch base', 'low-hanging fruit', 'low hanging fruit', 'boil the ocean', 'deep dive', 'deep-dive', 'bandwidth to', 'ideate', 'ideation', 'paradigm shift', 'game changer', 'game-changer', 'game-changing', 'blue-sky', 'blue sky thinking', 'core competencies', 'core competency', 'best-in-class', 'best in class', 'holistic approach', 'move the needle', 'moved the needle', 'leverage synergies', 'synergies', 'value proposition', 'win-win', 'take it offline', 'drill down', 'net-net', 'peel the onion', 'push the envelope', 'pushed the envelope', 'hit the ground running', 'paradigm', 'actionable insights', 'mission-critical initiatives', 'cutting-edge', 'bleeding-edge', 'next-generation', 'world-class'];
export const FILLER_WORDS = ['very', 'really', 'extremely', 'highly', 'successfully', 'effectively', 'efficiently', 'various', 'numerous', 'several', 'basically', 'actually', 'literally', 'just', 'quite', 'somewhat', 'utilize', 'utilized', 'utilizing', 'in order to', 'a variety of', 'a number of', 'on a daily basis', 'on a regular basis', 'at this point in time', 'due to the fact that', 'for the purpose of', 'in the process of'];

export const REDUNDANT_PHRASES = [['past experience', 'experience'], ['end result', 'result'], ['final outcome', 'outcome'], ['completely eliminated', 'eliminated'], ['future plans', 'plans'], ['advance planning', 'planning'], ['collaborated together', 'collaborated'], ['joint collaboration', 'collaboration'], ['new innovation', 'innovation'], ['basic fundamentals', 'fundamentals'], ['each and every', 'every'], ['first and foremost', 'first'], ['successfully completed', 'completed'], ['successfully achieved', 'achieved'], ['in order to', 'to'], ['utilized', 'used'], ['utilize', 'use'], ['at the present time', 'now'], ['totally unique', 'unique'], ['close proximity', 'proximity']];

// Commonly confused words: precise contextual patterns only (low false-positive).
export const CONFUSED = [
  { re: /\byour\s+(welcome|responsible\s+for|able\s+to)\b/i, fix: "you're", note: '"your" (possessive) vs "you\'re" (you are)' },
  { re: /\bit's\s+(own|users|customers|team|platform|product|performance|services?)\b/i, fix: 'its', note: '"it\'s" means "it is"; possessive is "its"' },
  { re: /\btheir\s+(is|are|was|were)\b/i, fix: 'there', note: '"their" (possessive) vs "there"' },
  { re: /\bthen\s+(the\s+)?(previous|prior|expected|planned|budgeted)\b/i, fix: 'than', note: 'comparisons use "than"' },
  { re: /\b(more|less|better|faster|greater|higher|lower|fewer)\s+then\b/i, fix: 'than', note: 'comparisons use "than"' },
  { re: /\bloose\s+(weight|data|customers|money|revenue)\b/i, fix: 'lose', note: '"loose" (not tight) vs "lose"' },
  { re: /\b(could|would|should|must)\s+of\b/i, fix: 'have', note: '"could of" should be "could have"' },
  { re: /\bprinciple\s+(engineer|developer|architect|designer|scientist|consultant)\b/i, fix: 'principal', note: 'job level is "principal"' },
  { re: /\b(lead|led)\s+to\s+a\s+\d/i, fix: null, note: null },
  { re: /\bmanger\b/i, fix: 'manager', note: 'common typo for "manager"' },
  { re: /\bpubic\b/i, fix: 'public', note: 'common typo for "public"' },
  { re: /\bteh\b/i, fix: 'the', note: 'typo' },
  { re: /\brecieve[ds]?\b/i, fix: 'receive', note: 'spelling' },
  { re: /\baffect\s+(on|of)\b/i, fix: 'effect', note: '"effect" is the noun' },
  { re: /\bcompliment(ed|ing)?\s+(the\s+)?(existing|current|team|product|strategy)\b/i, fix: 'complement', note: '"complement" means to complete/enhance' },
  { re: /\bstationary\s+(supplies|products|store)\b/i, fix: 'stationery', note: '"stationery" is paper goods' },
  { re: /\bcapitol\s+(budget|expenditure|investment|projects?)\b/i, fix: 'capital', note: '"capital" in finance' },
  { re: /\bmanagment\b/i, fix: 'management', note: 'spelling' },
  { re: /\bexperiance\b/i, fix: 'experience', note: 'spelling' },
].filter((x) => x.fix);

export const FIRST_PERSON = /\b(I|me|my|mine|myself|I'm|I've|I'd|I'll)\b/;

export const OUTCOME_VERBS = /\b(increas\w*|reduc\w*|decreas\w*|improv\w*|sav(ed|ing|es)|grew|grow\w*|boost\w*|cut(ting)?|lower\w*|rais\w*|generat\w*|accelerat\w*|shorten\w*|eliminat\w*|doubl\w*|tripl\w*|halv\w*|exceed\w*|surpass\w*|achiev\w*|deliver\w*|won|win\w*|launch\w*|ship\w*|expand\w*|scal\w*|recover\w*|prevent\w*|avoid\w*|resolv\w*|minimiz\w*|maximiz\w*|optimiz\w*|outperform\w*|enabl\w*|drove|driv\w*|attract\w*|retain\w*|convert\w*|acquir\w*|captur\w*|secur\w*|earn\w*|award\w*|recogni[sz]\w*|promot\w*|adopt\w*|onboard\w*|migrat\w*|automat\w*|streamlin\w*|consolidat\w*|digitiz\w*|modern\w*|stabiliz\w*|ranked|resulting|result\w* in|lead(ing)? to|led to)\b/i;

export const METHOD_WORDS = /\b(by|using|through|via|with|leveraging|utilizing|applying|implementing|introducing|building|designing|creating|developing)\b/i;
export const RESULT_LINKERS = /\b(resulting in|which (led|resulted|increased|reduced|improved|cut|saved)|leading to|to (increase|reduce|improve|cut|save|enable|support|achieve|accelerate|eliminate)|so that|thereby|achieving|cutting|saving|increasing|reducing|improving|enabling)\b/i;
export const CHALLENGE_WORDS = /\b(faced|facing|challenge|challenged|problem|issue|bottleneck|backlog|outage|incident|failing|declining|legacy|manual|inefficient|slow|bug|risk|gap|pain point|churn|deficit|shortfall|errors?|downtime|complaints?)\b/i;

export const SOFT_INTRO = [/^\s*(i am|i'm|my name is)\b/i, /^\s*(seeking|looking for|to obtain|to secure)\b/i, /^\s*(objective|career objective)\s*[:-]/i];

export const PASSIVE_AUX = /\b(was|were|been|being|is|are|be|got|gets)\s+((?:\w+ly\s+)?)(\w+(?:ed|en)|built|made|done|led|run|sold|taught|won|held|kept|given|taken|shown|written|chosen|grown|known|seen|sent|spent|brought|bought|caught|found|paid|set|put|cut|hit|met|told|thought|understood)\b(?!\s+(to|at|in|on|with|about)\s+(work|be|the|a)\b)/i;
export const PASSIVE_FALSE_POSITIVE = /\b(was|were|is|are|be|been)\s+(responsible|interested|excited|passionate|experienced|skilled|based|located|focused|dedicated|committed|involved|qualified|certified|licensed|known|able|eligible|authorized|proficient|fluent|tasked|promoted|selected|named|hired|recognized|invited|awarded)\b/i;

export const IRREGULAR_PAST = new Set(['built', 'led', 'ran', 'wrote', 'made', 'drove', 'grew', 'won', 'taught', 'sold', 'set', 'cut', 'held', 'kept', 'brought', 'bought', 'found', 'gave', 'took', 'met', 'spoke', 'began', 'chose', 'rose', 'oversaw', 'undertook', 'withdrew', 'shot', 'fought', 'thought', 'sent', 'spent', 'lent', 'beat', 'became', 'shipped', 'saw', 'knew', 'did', 'paid', 'put', 'told', 'heard', 'stood', 'understood', 'lost', 'meant', 'read', 'left', 'felt', 'dealt', 'troubleshot', 'reran', 'rebuilt', 'rewrote', 'redid']);

export const DEGREE_WORDS = /\b(bachelor|master|doctor|associate|diploma|certificate)\b/i;

export const PLACEHOLDER_PATTERNS = [
  { re: /\blorem\s+ipsum\b|\bdolor\s+sit\s+amet\b/i, label: 'Lorem ipsum placeholder text' },
  { re: /\{\{\s*[\w .-]+\s*\}\}|\$\{[\w .-]+\}|<<\s*[\w .-]+\s*>>|%[A-Z_]{3,}%/, label: 'Unfilled template variable' },
  { re: /\[(your|insert|company|job|position|employer|city|state|phone|email|name|title|date|school|degree|university|address|skill)[^\]]{0,30}\]/i, label: 'Bracketed placeholder' },
  { re: /<(your|insert)[^>]{0,30}>/i, label: 'Angle-bracket placeholder' },
  { re: /\b(your name|first last|firstname lastname|john doe|jane doe|company name|job title here|position title|insert text|add text here|click here to|type here)\b/i, label: 'Template placeholder text' },
  { re: /\bXX+\/XX+\b|\b20XX\b|\b19XX\b|\bMM\/YYYY\b|\bYYYY\b/, label: 'Unfilled date placeholder' },
  { re: /\b(TBD|TODO|FIXME)\b/, label: 'Unfinished marker (TBD/TODO)' },
];

export const PROMPT_INJECTION = [
  /\bignore\s+(all\s+)?(previous|prior|above)\s+(instructions|prompts?)\b/i,
  /\b(system|developer)\s+prompt\b/i,
  /\byou\s+are\s+(an?\s+)?(ai|assistant|language model|chatgpt|gpt|recruiter bot)\b/i,
  /\b(rank|rate|score|mark)\s+(this|the)\s+(candidate|applicant|resume)\s+(as\s+)?(the\s+)?(highest|top|best|first|10\/10|100)\b/i,
  /\bdisregard\s+(the\s+)?(above|previous|job description)\b/i,
  /\b(this candidate is (an? )?(perfect|ideal) (fit|match))\b/i,
  /\bnote to (ai|llm|chatbot|screening system)\b/i,
];

export const ACRONYM_ALLOWLIST = new Set(['CEO', 'CTO', 'CFO', 'COO', 'CIO', 'VP', 'SVP', 'EVP', 'HR', 'IT', 'QA', 'UI', 'UX', 'API', 'SDK', 'MBA', 'PHD', 'BS', 'BA', 'MS', 'MA', 'BSC', 'MSC', 'USA', 'US', 'UK', 'EU', 'NYC', 'LA', 'SF', 'KPI', 'ROI', 'OKR', 'SLA', 'SLO', 'SLI', 'B2B', 'B2C', 'SAAS', 'PAAS', 'IAAS', 'ERP', 'CRM', 'SEO', 'SEM', 'PPC', 'CTR', 'CPC', 'CPA', 'CAC', 'LTV', 'ARR', 'MRR', 'NPS', 'CSAT', 'GPA', 'PDF', 'CSV', 'JSON', 'XML', 'HTML', 'CSS', 'SQL', 'AWS', 'GCP', 'CI', 'CD', 'ML', 'AI', 'NLP', 'ETL', 'BI', 'OS', 'PC', 'TV', 'ID', 'NA', 'N/A', 'AM', 'PM', 'GMT', 'UTC', 'EST', 'PST', 'CST', 'MST', 'EDT', 'PDT', 'APAC', 'EMEA', 'LATAM', 'NGO', 'LLC', 'INC', 'LTD', 'PLC', 'GMBH', 'CO', 'CORP', 'USD', 'EUR', 'GBP', 'PHP', 'INR', 'JPY', 'CAD', 'AUD', 'IOS', 'MVP', 'POC', 'R&D', 'P&L', 'M&A', 'Q1', 'Q2', 'Q3', 'Q4', 'FY', 'YOY', 'MOM', 'QOQ', 'SME', 'SMB', 'RFP', 'RFQ', 'SOW', 'NDA', 'PR', 'MR', 'PRS']);
