// Quantified-achievement detection (deterministic). Distinguishes business/impact
// metrics from numbers that are not achievements (dates, years, version numbers,
// phone numbers, postal codes, IDs, ordinals in names, tech names like S3/EC2/Web3).
const UNIT = '(?:k|m|mm|b|bn|million|billion|thousand|hundred)';
export const METRIC_PATTERNS: [string, RegExp][] = [
  // A change stated as two numbers: "from 900 ms to 220 ms", "from $1.2M to $3M", "from weekly to 15 times per day".
  ['before_after', new RegExp(String.raw`\bfrom\s+(?:[$€£¥₹₱]?\d[\d,.]*\s?(?:%|${UNIT}\b)?\s?(?:[a-z]+\s)?|(?:daily|weekly|monthly|quarterly|yearly|annually|hourly)\s)(?:down\s|up\s)?to\s+[$€£¥₹₱]?(?:\d[\d,.]*\s?(?:%|${UNIT}\b)?(?:\s?[a-z]+)?(?:\s(?:per|a)\s(?:day|week|month|year|hour))?|under\s\d[\d,.]*\s?[a-z]*)`, 'i')],
  // Complexity: how many teams, systems or jurisdictions the work spanned.
  ['complexity', /\b\d+\+?\s+(?:cross-functional\s+)?(?:teams|departments|business units|time zones|regions|data cent(?:er|re)s|stakeholders|integrations|dependencies|systems|platforms|codebases|jurisdictions|currencies|subsidiaries|offices|facilities|plants|warehouses|disciplines|workstreams|steps|stages|layers)\b/i],
  ['percentage', new RegExp(String.raw`(?<![\w.])[-+]?\d+(?:\.\d+)?\s?(?:%|percent\b|pct\b|percentage points?|pp\b|bps\b|basis points)`, 'i')],
  ['currency', new RegExp(String.raw`(?:[$€£¥₹₱]|\b(?:USD|EUR|GBP|CAD|AUD|INR|PHP|JPY)\s?)\d[\d,.]*\s?${UNIT}?\b|\b\d[\d,.]*\s?${UNIT}?\s?(?:USD|EUR|GBP|dollars|euros|pounds)\b`, 'i')],
  ['multiplier', /(?<![\w.])\d+(?:\.\d+)?\s?x\b(?!\d)|\b(?:doubled|tripled|quadrupled|halved|tenfold|two-fold|threefold|\d+-fold)\b/i],
  ['time_saved', /\b\d+(?:\.\d+)?\+?\s?(?:ms|milliseconds?|seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\b(?!\s+(?:ago|old))/i],
  ['scale', new RegExp(String.raw`\b\d[\d,.]*\+?\s?${UNIT}?\+?\s?(?:(?:daily|monthly|weekly|active|annual|concurrent|new|unique|paying|enterprise|internal|external|global|total|production|backend|frontend)\s)?(?:users|customers|clients|patients|students|members|subscribers|visitors|requests|transactions|orders|records|rows|events|messages|devices|servers|nodes|endpoints|applications|apps|services|microservices|repositories|tickets|calls|leads|accounts|employees|people|engineers|developers|reports|stores|locations|sites|countries|markets|languages|projects|products|features|downloads|installs|pages|units|deals|SKUs|vendors|partners|hires|candidates|beds|classes|courses|participants|attendees|volunteers|cases|claims|invoices|shipments|vehicles|tons|tonnes|sq ?ft|square feet|miles|km)\b`, 'i')],
  ['team_size', /\b(?:team|staff|group|crew|department|squad)\s+of\s+\d+|\b\d+[- ](?:person|member|people)\s+(?:team|staff|group|crew)|\b(?:managed|led|supervised|mentored|coached|hired|trained|directed|oversaw)\s+(?:a\s+team\s+of\s+)?\d+\b/i],
  ['rank', /(?:\btop|\branked|#)\s?#?\d+(?:\s?%)?\b|\b\d+(?:st|nd|rd|th)\s+(?:place|out of|of \d+)\b|\b\d+\s+out\s+of\s+\d+\b/i],
  ['frequency', /\b\d+(?:\.\d+)?\+?\s?(?:per|\/|a|each)\s?(?:day|week|month|quarter|year|hour|sprint|shift|second|minute)\b|\b(?:daily|weekly|monthly|quarterly)\s+\d+/i],
  ['count', /\b(?:\d{1,3}(?:,\d{3})+|\d+)\+?\s+(?=[a-z])(?!(?:years?|yrs?|months?|year-old|am|pm)\b)[a-z]+/i],
];
const NON_METRIC = [
  /\b(?:19|20)\d{2}\b/g, // years
  /\b\d{1,2}\/\d{4}\b|\b\d{4}-\d{2}(?:-\d{2})?\b/g, // dates
  /\b[vV]?\d+\.\d+(?:\.\d+)+\b/g, // versions 1.2.3
  /\b(?:python|java|node|php|ruby|angular|vue|react|ios|android|windows|ubuntu|rhel|centos|debian|macos|net|c#|es|ecmascript|html|css|http|tls|ssl|ipv|oauth|web|gpt|s|ec|l|p|k|sql server|office|excel)\s?\d+(?:\.\d+)?\b/gi, // tech names with numbers
  /\+?\d[\d\s().-]{8,}\d/g, // phone-like
  /\b\d{5}(?:-\d{4})?\b(?=\s*$)/g, // postal codes at line end
  /\b(?:id|no\.?|number|#)\s*[:#]?\s*[A-Z0-9-]{4,}/gi, // identifiers
  /\b\d+\s?(?:years?|yrs?)(?:\s+of)?\s+(?:experience|exp)\b/gi, // tenure claims are not achievement metrics
  /\bGPA\s*[:\-]?\s*\d\.\d+/gi,
];

export function findMetrics(text: string) {
  let t = ' ' + text + ' ';
  for (const re of NON_METRIC) t = t.replace(re, (m) => ' '.repeat(m.length));
  const found: { kind: string; text: string; start: number; end: number }[] = [];
  // Before/after first (it spans two numbers), then rank, then the rest in order.
  const order = ['before_after', 'rank']; const pats = [...order.map((k) => METRIC_PATTERNS.find(([n]) => n === k)!), ...METRIC_PATTERNS.filter(([n]) => !order.includes(n))];
  for (const [kind, re] of pats) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m;
    while ((m = g.exec(t))) { const s0 = m.index - 1, e0 = s0 + m[0].length; if (!found.some((f) => s0 < f.end && e0 > f.start)) found.push({ kind, text: m[0].trim(), start: m.index - 1, end: m.index - 1 + m[0].length }); }
  }
  // Word-number counts ("two products") are counted only with outcome context elsewhere; numeric only here.
  return found.sort((a, b) => a.start - b.start);
}
