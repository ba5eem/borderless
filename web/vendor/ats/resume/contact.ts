// Contact extraction and syntax validation. Syntax validity is NOT proof that a
// mailbox, phone line or URL exists; no network calls are made.
import type { Contact, ContactName, Line, PhoneInfo, UrlInfo } from '../types.ts';

export const EMAIL_RE = /(?<![\w.+-])[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}(?![\w-])/g;
const EMAIL_LOOSE = /\b[\w.+-]+\s?(?:@|\(at\)|\[at\])\s?[\w-]+(?:\s?(?:\.|\(dot\)|\[dot\])\s?[\w-]+)+\b/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b(?:linkedin\.com|github\.com|gitlab\.com|behance\.net|dribbble\.com|medium\.com|stackoverflow\.com|kaggle\.com|twitter\.com|x\.com|bitbucket\.org)\/[^\s<>"')\]]+|\b[a-z0-9-]+\.(?:dev|io|me|com|net|org|design|app|tech|site|page|co|xyz|portfolio)\/?[^\s<>"')\],;]*/gi;
const PHONE_RE = /(?<![\w/.-])(?:\+|00)?\(?\d{1,4}\)?(?:[\s.\-–]?\(?\d{1,5}\)?){1,5}(?![\w/-])/g;

const COUNTRY_CODES: Record<string, string> = { 1: 'US/Canada', 7: 'Russia/Kazakhstan', 20: 'Egypt', 27: 'South Africa', 30: 'Greece', 31: 'Netherlands', 32: 'Belgium', 33: 'France', 34: 'Spain', 36: 'Hungary', 39: 'Italy', 40: 'Romania', 41: 'Switzerland', 43: 'Austria', 44: 'United Kingdom', 45: 'Denmark', 46: 'Sweden', 47: 'Norway', 48: 'Poland', 49: 'Germany', 51: 'Peru', 52: 'Mexico', 53: 'Cuba', 54: 'Argentina', 55: 'Brazil', 56: 'Chile', 57: 'Colombia', 58: 'Venezuela', 60: 'Malaysia', 61: 'Australia', 62: 'Indonesia', 63: 'Philippines', 64: 'New Zealand', 65: 'Singapore', 66: 'Thailand', 81: 'Japan', 82: 'South Korea', 84: 'Vietnam', 86: 'China', 90: 'Turkey', 91: 'India', 92: 'Pakistan', 93: 'Afghanistan', 94: 'Sri Lanka', 95: 'Myanmar', 98: 'Iran', 212: 'Morocco', 213: 'Algeria', 216: 'Tunisia', 234: 'Nigeria', 233: 'Ghana', 254: 'Kenya', 255: 'Tanzania', 256: 'Uganda', 251: 'Ethiopia', 351: 'Portugal', 353: 'Ireland', 354: 'Iceland', 358: 'Finland', 359: 'Bulgaria', 370: 'Lithuania', 371: 'Latvia', 372: 'Estonia', 380: 'Ukraine', 381: 'Serbia', 385: 'Croatia', 386: 'Slovenia', 420: 'Czechia', 421: 'Slovakia', 852: 'Hong Kong', 853: 'Macau', 855: 'Cambodia', 880: 'Bangladesh', 886: 'Taiwan', 961: 'Lebanon', 962: 'Jordan', 965: 'Kuwait', 966: 'Saudi Arabia', 971: 'UAE', 972: 'Israel', 974: 'Qatar', 977: 'Nepal' };

export const US_STATES = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC PR'.split(' ');
export const CA_PROVINCES = 'AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' ');
export const COUNTRIES = ['United States', 'USA', 'U.S.', 'United Kingdom', 'UK', 'Canada', 'Australia', 'New Zealand', 'Ireland', 'Germany', 'France', 'Spain', 'Portugal', 'Italy', 'Netherlands', 'Belgium', 'Switzerland', 'Austria', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Poland', 'Czech Republic', 'Czechia', 'Romania', 'Hungary', 'Greece', 'Turkey', 'Israel', 'United Arab Emirates', 'UAE', 'Saudi Arabia', 'Qatar', 'Egypt', 'Morocco', 'Nigeria', 'Kenya', 'Ghana', 'South Africa', 'Ethiopia', 'India', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'China', 'Hong Kong', 'Taiwan', 'Japan', 'South Korea', 'Korea', 'Singapore', 'Malaysia', 'Indonesia', 'Philippines', 'Thailand', 'Vietnam', 'Cambodia', 'Mexico', 'Brazil', 'Argentina', 'Chile', 'Colombia', 'Peru', 'Uruguay', 'Venezuela', 'Costa Rica', 'Ukraine', 'Russia', 'Serbia', 'Croatia', 'Bulgaria', 'Lithuania', 'Latvia', 'Estonia', 'Slovakia', 'Slovenia', 'Iceland', 'Luxembourg', 'Malta', 'Cyprus', 'Jordan', 'Lebanon'];
const COUNTRY_RE = new RegExp(`\\b(${COUNTRIES.map((c) => c.replace(/[.]/g, '\\.')).join('|')})\\b`);
const CITY_STATE_RE = new RegExp(`\\b([A-Z][a-zA-Z.'\\-]+(?:\\s[A-Z][a-zA-Z.'\\-]+){0,3}),\\s*(${US_STATES.concat(CA_PROVINCES).join('|')})(?:\\s+\\d{5}(?:-\\d{4})?)?\\b`);
const CITY_COUNTRY_RE = new RegExp(`\\b([A-Z][a-zA-Z.'\\-]+(?:\\s[A-Z][a-zA-Z.'\\-]+){0,2}),\\s*(${COUNTRIES.map((c) => c.replace(/[.]/g, '\\.')).join('|')})\\b`);
const REMOTE_LOC = /\b(remote|open to relocation|willing to relocate)\b/i;

const PLACEHOLDER_EMAIL = /^(?:(?:john|jane)\.?doe|your\.?name|name|email|example|test|first\.?last|firstname\.?lastname|me|user)@|@(example|test|domain|email|yourdomain|company)\.(com|org|net)$/i;
const PLACEHOLDER_PHONE = /(?:^|\D)(?:555[-.\s]?01\d\d|123[-.\s]?456[-.\s]?7890|000[-.\s]?000[-.\s]?0000|\(?xxx\)?[-.\s]?xxx[-.\s]?xxxx)(?:\D|$)/i;

function digits(s: string) { return s.replace(/\D/g, ''); }

export function validateEmail(e: string): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  const [local, domain] = e.split('@');
  if (!local || !domain) return { valid: false, issues: ['missing @'] };
  if (local.length > 64) issues.push('local part longer than 64 characters');
  if (/^\.|\.$|\.\./.test(local)) issues.push('dots at start/end or doubled in local part');
  if (/\.\./.test(domain) || /^-|-\./.test(domain)) issues.push('malformed domain');
  if (!/\.[A-Za-z]{2,}$/.test(domain)) issues.push('missing top-level domain');
  if (/\.(con|cmo|ocm|comm|gmial|gmai)$/i.test(domain) || /^(gmial|gmal|gamil|gnail|yahooo|hotmial|outlok)\./i.test(domain)) issues.push('possible typo in domain');
  return { valid: issues.length === 0, issues };
}

export function analyzePhone(raw: string): PhoneInfo {
  const d = digits(raw);
  const intl = /^\s*(\+|00)/.test(raw);
  const res: PhoneInfo = { raw: raw.trim(), digits: d, international: intl, countryCode: null, country: null, plausible: false, issues: [] };
  if (intl) {
    const body = raw.trim().startsWith('00') ? d.slice(2) : d;
    for (const len of [3, 2, 1]) { const cc = body.slice(0, len); if (COUNTRY_CODES[cc]) { res.countryCode = '+' + cc; res.country = COUNTRY_CODES[cc]; break; } }
    if (!res.countryCode) res.issues.push('unrecognized country code');
    res.plausible = body.length >= 8 && body.length <= 15;
  } else {
    res.plausible = d.length >= 7 && d.length <= 12;
    if (d.length === 10 || (d.length === 11 && d[0] === '1')) res.country = 'possibly US/Canada (no country code)';
  }
  if (d.length < 7) res.issues.push('too few digits');
  if (d.length > 15) res.issues.push('too many digits (E.164 allows at most 15)');
  // Judged on the digits, so "(000) 000-0000" and "000.000.0000" match like "000-000-0000":
  // one repeated digit, the 1234567890 run, or the 555-01xx range reserved for fiction.
  const local = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  if (PLACEHOLDER_PHONE.test(raw) || /^(\d)\1+$/.test(local) || local === '1234567890' || /^\d{3}55501\d\d$/.test(local)) res.issues.push('placeholder/fictional number pattern');
  return res;
}

export function classifyUrl(u: string): UrlInfo {
  const url = u.replace(/[.,;:]+$/, '');
  const host = url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0].toLowerCase();
  let kind = 'website';
  if (/(^|\.)linkedin\.com$/.test(host)) kind = 'linkedin';
  else if (/(^|\.)github\.com$/.test(host)) kind = 'github';
  else if (/(^|\.)gitlab\.com$/.test(host)) kind = 'gitlab';
  else if (/(behance\.net|dribbble\.com|artstation\.com|carbonmade|cargo\.site|adobe\.com)$/.test(host)) kind = 'portfolio';
  else if (/(stackoverflow\.com|kaggle\.com|medium\.com|dev\.to|substack\.com|orcid\.org|scholar\.google)/.test(host)) kind = 'profile';
  else if (/(twitter\.com|x\.com|instagram\.com|facebook\.com|tiktok\.com)$/.test(host)) kind = 'social';
  const issues: string[] = [];
  if (/\s/.test(url)) issues.push('contains whitespace');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) issues.push('invalid host');
  if (/^javascript:|^data:|^file:/i.test(url)) issues.push('unsafe URL scheme');
  if (kind === 'linkedin' && !/linkedin\.com\/(in|pub|company)\/[^/\s]+/i.test(url)) issues.push('LinkedIn URL is not a profile URL (expected linkedin.com/in/…)');
  if (kind === 'github' && !/github\.com\/[A-Za-z0-9-]+/i.test(url)) issues.push('GitHub URL has no username');
  if (/linkedin\.com\/in\/(your-?name|username|yourprofile)/i.test(url)) issues.push('placeholder LinkedIn URL');
  return { url, host, kind, valid: issues.length === 0, issues };
}

// Extract a contact record. `lines` are document lines with region info.
export function extractContact(lines: Line[], { headerLineCount = 10 } = {}): Contact {
  const rec: Contact = { name: null, emails: [], phones: [], locations: [], urls: [], linkedin: null, github: null, portfolio: null, obfuscatedEmails: [] };
  const seen = new Set<string>();
  // The name is found first so a name that is also a country ("Jordan Lee") is not read as a location.
  const nameFirst = detectName(lines, headerLineCount);
  lines.forEach((ln, idx) => {
    const text = ln.text;
    for (const m of text.matchAll(EMAIL_RE)) {
      const v = validateEmail(m[0]);
      rec.emails.push({ value: m[0], lineId: ln.id, lineIndex: idx, region: ln.region, hidden: !!ln.hidden, ...v, placeholder: PLACEHOLDER_EMAIL.test(m[0]) });
    }
    for (const m of text.matchAll(EMAIL_LOOSE)) if (!/@/.test(m[0]) || /\s@|@\s/.test(m[0])) rec.obfuscatedEmails.push({ value: m[0], lineId: ln.id });
    const textNoEmailUrl = text.replace(EMAIL_RE, ' ').replace(URL_RE, ' ');
    for (const m of text.matchAll(URL_RE)) {
      if (/@/.test(m[0])) continue;
      const c = classifyUrl(m[0]);
      if (/^[a-z0-9-]+\.(com|net|org|io|co)$/i.test(c.url) && !/^(www\.|https?:)/i.test(m[0]) && idx > headerLineCount) continue; // bare domain deep in body = likely employer mention
      const key = c.url.toLowerCase();
      if (seen.has(key)) { rec.urls.push({ ...c, lineId: ln.id, duplicate: true, region: ln.region }); continue; }
      seen.add(key);
      rec.urls.push({ ...c, lineId: ln.id, region: ln.region, duplicate: false });
    }
    if (idx < headerLineCount * 2 || ln.region !== 'body') {
      for (const m of textNoEmailUrl.matchAll(PHONE_RE)) {
        const d = digits(m[0]);
        if (d.length < 7 || d.length > 15) continue;
        if (/^(19|20)\d\d(\D|$)/.test(m[0].trim()) && d.length <= 8) continue; // years/date ranges
        if (/\d{4}\s*[-–]\s*\d{4}/.test(m[0]) && d.length === 8) continue;
        rec.phones.push({ ...analyzePhone(m[0]), lineId: ln.id, lineIndex: idx, region: ln.region, hidden: !!ln.hidden });
      }
      const cs = CITY_STATE_RE.exec(textNoEmailUrl) || CITY_COUNTRY_RE.exec(textNoEmailUrl);
      if (cs && idx < headerLineCount * 2) rec.locations.push({ value: cs[0], lineId: ln.id, region: ln.region, kind: 'city_region' });
      else if (idx < headerLineCount && idx !== nameFirst?.lineIndex && COUNTRY_RE.test(textNoEmailUrl) && textNoEmailUrl.length < 120) rec.locations.push({ value: COUNTRY_RE.exec(textNoEmailUrl)![0], lineId: ln.id, region: ln.region, kind: 'country' });
      else if (idx < headerLineCount && REMOTE_LOC.test(textNoEmailUrl) && textNoEmailUrl.length < 80) rec.locations.push({ value: REMOTE_LOC.exec(textNoEmailUrl)![0], lineId: ln.id, region: ln.region, kind: 'remote' });
    }
  });
  rec.linkedin = rec.urls.find((u) => u.kind === 'linkedin') || null;
  rec.github = rec.urls.find((u) => u.kind === 'github' || u.kind === 'gitlab') || null;
  rec.portfolio = rec.urls.find((u) => u.kind === 'portfolio' || u.kind === 'website') || null;
  rec.name = nameFirst;
  return rec;
}

const NAME_STOP = /\b(resume|résumé|curriculum|vitae|cv|profile|summary|contact|engineer|developer|manager|designer|analyst|experience|education|skills|objective|page|confidential|street|avenue|road|suite|apt)\b/i;
export function detectName(lines: Line[], headerLineCount = 10): ContactName | null {
  for (let i = 0; i < Math.min(lines.length, headerLineCount); i++) {
    const t = lines[i].text.trim().replace(/\s*[|•·,].*$/, '').trim();
    if (!t || t.length > 50) continue;
    if (/[@\d:/]/.test(t) || NAME_STOP.test(t)) continue;
    const despaced = /^([A-Za-zÀ-ÿ]\s){2,}[A-Za-zÀ-ÿ]/.test(t) ? t.replace(/(\S)\s(?=\S(\s|$))/g, '$1').replace(/\s{2,}/g, ' ') : t;
    const parts = despaced.split(/\s+/);
    if (despaced !== t && parts.length === 1 && /^[A-Za-zÀ-ÿ]{4,30}$/.test(despaced) && i < 3) return { value: despaced, lineId: lines[i].id, lineIndex: i, region: lines[i].region, letterSpaced: true, wordBoundariesLost: true, placeholder: false };
    if (parts.length < 2 || parts.length > 5) continue;
    if (!parts.every((p) => /^[A-ZÀ-Þ][a-zà-ÿ'’.-]+$|^[A-ZÀ-Þ][A-ZÀ-Þ'’.-]+$|^[A-Z]\.?$|^(de|da|del|van|von|der|la|le|di|bin|al|dos|das)$/.test(p))) continue;
    return { value: despaced, lineId: lines[i].id, lineIndex: i, region: lines[i].region, letterSpaced: despaced !== t, placeholder: /^(your name|first last|john doe|jane doe|firstname lastname|name surname)$/i.test(despaced) };
  }
  return null;
}
