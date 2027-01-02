// Which country or region a location line, a label or a person's own words name (#450, #458). One reader for all of
// them: the remote limit a posting sets (facts.ts), the Where filter, the "open to you" chip and "Help me choose"
// (filters.ts). When they read places apart, one of them kept "Austin, TX" as home and another called it closed.
//
// A name is read as the longest place it is part of, so South Africa is not Africa and New Mexico is not Mexico. What
// is not known here stays unknown: nobody is told yes or no because of it. Word lists only; shared with the scanner.

export const COUNTRIES = {
  'United States': ['united states', 'united states of america', 'usa', 'u\\.s\\.a\\.', 'u\\.s\\.', 'us'],
  Canada: ['canada'],
  'United Kingdom': ['united kingdom', 'uk', 'u\\.k\\.', 'great britain', 'england', 'scotland', 'wales'],
  Ireland: ['ireland'],
  Germany: ['germany', 'deutschland'],
  France: ['france'],
  Spain: ['spain'],
  Portugal: ['portugal'],
  Italy: ['italy'],
  Netherlands: ['netherlands', 'the netherlands', 'holland'],
  Belgium: ['belgium'],
  Switzerland: ['switzerland'],
  Austria: ['austria'],
  Poland: ['poland'],
  Romania: ['romania'],
  Sweden: ['sweden'],
  Norway: ['norway'],
  Denmark: ['denmark'],
  Finland: ['finland'],
  Estonia: ['estonia'],
  Ukraine: ['ukraine'],
  Israel: ['israel'],
  Turkey: ['turkey', 'türkiye'],
  India: ['india'],
  Pakistan: ['pakistan'],
  Bangladesh: ['bangladesh'],
  Philippines: ['philippines'],
  Vietnam: ['vietnam'],
  Indonesia: ['indonesia'],
  Malaysia: ['malaysia'],
  Singapore: ['singapore'],
  Japan: ['japan'],
  'South Korea': ['south korea', 'korea'],
  China: ['china'],
  Taiwan: ['taiwan'],
  'Hong Kong': ['hong kong'],
  Australia: ['australia'],
  'New Zealand': ['new zealand'],
  Mexico: ['mexico'],
  Brazil: ['brazil', 'brasil'],
  Argentina: ['argentina'],
  Colombia: ['colombia'],
  Chile: ['chile'],
  Peru: ['peru'],
  'South Africa': ['south africa'],
  Nigeria: ['nigeria'],
  Kenya: ['kenya'],
  Egypt: ['egypt'],
  'United Arab Emirates': ['united arab emirates', 'uae'],
  'Saudi Arabia': ['saudi arabia'],
  Qatar: ['qatar'],
  Morocco: ['morocco'],
  Tunisia: ['tunisia'],
  Ghana: ['ghana'],
  Greece: ['greece'],
  Czechia: ['czechia', 'czech republic'],
  Slovakia: ['slovakia'],
  Slovenia: ['slovenia'],
  Hungary: ['hungary'],
  Bulgaria: ['bulgaria'],
  Serbia: ['serbia'],
  Croatia: ['croatia'],
  Lithuania: ['lithuania'],
  Latvia: ['latvia'],
  Luxembourg: ['luxembourg'],
  Malta: ['malta'],
  Cyprus: ['cyprus'],
  Iceland: ['iceland'],
  Armenia: ['armenia'],
  Georgia: ['tbilisi', 'batumi', 'kutaisi'], // "Georgia" alone is the US state
  Thailand: ['thailand'],
  'Sri Lanka': ['sri lanka'],
  Nepal: ['nepal'],
  'Costa Rica': ['costa rica'],
  Uruguay: ['uruguay'],
  Paraguay: ['paraguay'],
  Bolivia: ['bolivia'],
  Ecuador: ['ecuador'],
  Guatemala: ['guatemala'],
  Panama: ['panama'],
  'El Salvador': ['el salvador'],
  Honduras: ['honduras'],
  'Dominican Republic': ['dominican republic'],
};
const US_STATES = ['alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'georgia', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming'];
const CA_PROVINCES = ['ontario', 'quebec', 'british columbia', 'alberta', 'manitoba', 'saskatchewan', 'nova scotia'];
// Cities that only ever mean an office in one country.
const CITIES = {
  'United States': ['san francisco', 'new york city', 'nyc', 'seattle', 'austin', 'boston', 'chicago', 'denver', 'los angeles', 'atlanta', 'miami', 'portland'],
  Canada: ['toronto', 'vancouver', 'montreal', 'ottawa', 'calgary'],
  'United Kingdom': ['london', 'manchester', 'edinburgh'],
  Germany: ['berlin', 'munich', 'hamburg'],
  France: ['paris'],
  Spain: ['madrid', 'barcelona'],
  Netherlands: ['amsterdam'],
  Ireland: ['dublin'],
  India: ['bengaluru', 'bangalore', 'hyderabad', 'pune', 'mumbai', 'chennai', 'gurgaon', 'gurugram', 'noida', 'new delhi'],
  Japan: ['tokyo', 'osaka'],
  Australia: ['sydney', 'melbourne', 'brisbane'],
  Singapore: [],
  Brazil: ['são paulo', 'sao paulo'],
  Philippines: ['manila', 'cebu', 'makati', 'taguig'],
  Israel: ['tel aviv'],
  Poland: ['warsaw', 'krakow', 'kraków'],
};
export const REGIONS = {
  EMEA: ['emea'], APAC: ['apac', 'asia[- ]pacific'], LATAM: ['latam', 'latin america', 'south america', 'central america'], Americas: ['the americas', 'americas'],
  'North America': ['north america'], Europe: ['europe', 'european union', 'the eu', 'eu'], 'European time zones': ['cet', 'european time ?zones?'],
};
const EU = 'austria|belgium|bulgaria|croatia|cyprus|czechia|czech republic|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden';
const COUNTRY_REGION_NAMES: [string, string[]][] = [
  [EU, ['europe', 'eu', 'emea']],
  ['united kingdom|uk|great britain|england|scotland|wales|norway|switzerland|iceland|serbia|ukraine|albania|bosnia and herzegovina|north macedonia|montenegro|moldova', ['europe', 'emea']],
  ['philippines|indonesia|vietnam|viet nam|thailand|malaysia|singapore|myanmar|cambodia|laos|brunei', ['apac', 'asia', 'asia pacific', 'southeast asia']],
  ['india|pakistan|bangladesh|sri lanka|nepal', ['apac', 'asia', 'asia pacific', 'south asia']],
  ['japan|south korea|korea|china|taiwan|hong kong|mongolia', ['apac', 'asia', 'asia pacific', 'east asia']],
  ['australia|new zealand', ['apac', 'asia pacific', 'oceania', 'anz']],
  ['united arab emirates|uae|saudi arabia|qatar|bahrain|kuwait|oman|israel|jordan|lebanon|turkey|türkiye', ['emea', 'middle east', 'mena']],
  ['egypt|morocco|tunisia|algeria', ['emea', 'africa', 'mena']],
  ['nigeria|kenya|south africa|ghana|uganda|rwanda|ethiopia|tanzania|senegal|cameroon|zimbabwe|zambia', ['emea', 'africa']],
  ['united states|usa|us|canada', ['north america', 'americas']],
  ['mexico', ['north america', 'americas', 'latam', 'latin america']],
  ['brazil|argentina|chile|colombia|peru|uruguay|paraguay|bolivia|ecuador|venezuela|costa rica|panama|guatemala|el salvador|honduras|nicaragua|dominican republic|puerto rico', ['americas', 'latam', 'latin america', 'south america']],
];
const COUNTRY_REGIONS = COUNTRY_REGION_NAMES.map(([names, regions]): [RegExp, string[]] => [new RegExp(`^(?:${names})$`), regions]);

/** The regions a country is part of, e.g. Germany → Europe and EMEA, the Philippines → APAC. */
export function regionsFor(country: string | null | undefined): string[] {
  const c = (country ?? '').trim().toLowerCase();
  return c ? COUNTRY_REGIONS.find(([re]) => re.test(c))?.[1] ?? [] : [];
}
// Words in a location line that mean every country, and words that only do when no place is named
// beside them: "US (Global team)" and "Anywhere in the US" are limited to the US (#359).
const OPEN_ALWAYS = /\b(?:world ?wide|all countries|any country|any ?where in the world|any ?where(?!\s+(?:in|within)\b))\b/i;
const OPEN_ALONE = /\b(?:any ?where|global(?:ly)?|international)\b/i;
/** Where an exclusion starts in a location line: "Remote, excluding US". */
export const EXCLUDE_SPLIT = /\b(?:except|exclud(?:ing|ed)?|not in|outside(?:\s+of)?)\b/i;

export const NAME_TO: [string, string[]][] = [];
for (const [c, names] of Object.entries(COUNTRIES)) NAME_TO.push([c, names]);
NAME_TO.push(['United States', US_STATES], ['Canada', CA_PROVINCES]);
for (const [c, names] of Object.entries(CITIES)) if (names.length) NAME_TO.push([c, names]);

/** Every place word a description's rules know, as one pattern. Rules.swift has a copy (ios/scripts/gen-parity.ts --ios compares them). */
export const PLACE_WORDS = `\\b(?:${[...new Set([...NAME_TO.flatMap(([, n]) => n), ...Object.values(REGIONS).flat(), 'america'])].sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).join('|')})\\b`;

/** The country (or region) a place name means. */
export function placeOf(word: string): Pick<Place, 'kind' | 'where'> | null {
  const w = word.toLowerCase();
  for (const [c, names] of NAME_TO) if (names.some((n) => new RegExp(`^${n}$`, 'i').test(w))) return { kind: 'country', where: c };
  for (const [r, names] of Object.entries(REGIONS)) if (names.some((n) => new RegExp(`^${n}$`, 'i').test(w))) return { kind: 'region', where: r };
  return null;
}

// ---------- state and province codes ----------
// "Raleigh, NC" says its country with two letters (#450). Many of those letters are also a country's code (", DE" is
// Delaware or Germany) or a state's in another country (", SC" in Brazil), so the city before them decides.
const US_CODES = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' ');
const CA_CODES = 'AB BC MB NB NL NS NT NU ON PE QC SK YT'.split(' ');
/** Read only with a city, a sure code or "US" that settles it: the country these also mean posts jobs this way too. */
const UNSURE_CODES = new Set('AR CA CO DE ID IL IN NL PE SK'.split(' '));
/** The other countries where a code is used after a city, their own code or one of their states'. */
const ALSO: Record<string, string[]> = {
  AL: ['Albania', 'Brazil', 'Italy'], AR: ['Argentina', 'Italy'], AZ: ['Azerbaijan'], BC: ['Mexico'], CA: ['Canada', 'Italy'], CO: ['Colombia', 'Italy'], CT: ['Italy'], DE: ['Germany'], GA: ['India'], ID: ['Indonesia'], IL: ['Israel'], IN: ['India'],
  MA: ['Morocco', 'Brazil'], MD: ['Moldova'], ME: ['Montenegro', 'Italy'], MI: ['Italy'], MN: ['Italy'], MO: ['Italy'], MS: ['Brazil'], MT: ['Malta', 'Brazil'], NE: ['Switzerland'], NL: ['Netherlands', 'Mexico'], NT: ['Australia'],
  PA: ['Panama', 'Brazil', 'Italy'], PE: ['Peru', 'Brazil'], SC: ['Brazil'], SK: ['Slovakia'], TN: ['Tunisia', 'India'], VA: ['Italy'], WA: ['Australia'],
};
// Cities that settle such a code, and nothing else: on their own many of them are in more than one country.
const CODE_CITIES: Record<string, string[]> = {
  'United States': ['san diego', 'san jose', 'palo alto', 'east palo alto', 'mountain view', 'menlo park', 'sunnyvale', 'santa clara', 'redwood city', 'san mateo', 'foster city', 'burlingame', 'south san francisco', 'oakland', 'berkeley', 'emeryville', 'fremont', 'cupertino', 'sacramento', 'irvine', 'santa monica', 'culver city', 'pasadena', 'long beach', 'san bruno', 'pleasanton', 'walnut creek', 'san rafael', 'santa barbara', 'carlsbad', 'el segundo', 'burbank', 'glendale', 'newport beach', 'costa mesa', 'anaheim', 'fresno', 'riverside', 'los gatos', 'campbell', 'milpitas',
    'boulder', 'colorado springs', 'fort collins', 'aurora', 'broomfield', 'golden', 'littleton', 'englewood', 'lakewood', 'louisville', 'greenwood village', 'wilmington', 'newark', 'dover', 'boise', 'meridian', 'springfield', 'evanston', 'naperville', 'schaumburg', 'deerfield', 'oak brook', 'rosemont', 'northbrook', 'champaign', 'peoria', 'indianapolis', 'carmel', 'fishers', 'bloomington', 'fort wayne', 'south bend', 'west lafayette', 'little rock', 'bentonville', 'fayetteville', 'rogers'],
  Canada: ['waterloo', 'kitchener', 'mississauga', 'brampton', 'markham', 'edmonton', 'winnipeg', 'halifax', 'quebec city', 'québec', 'montréal', 'laval', 'burnaby', 'victoria', 'kelowna', 'hamilton', 'guelph', 'saskatoon', 'regina', "st. john's", "st john's", 'charlottetown'],
  Germany: ['cologne', 'köln', 'frankfurt', 'stuttgart', 'düsseldorf', 'dusseldorf', 'leipzig', 'dresden', 'münchen', 'hannover', 'hanover', 'nuremberg', 'nürnberg', 'bonn', 'karlsruhe', 'heidelberg', 'mannheim', 'bremen', 'essen', 'dortmund', 'potsdam', 'darmstadt', 'freiburg', 'münster', 'walldorf'],
  India: ['delhi', 'kolkata', 'ahmedabad', 'jaipur', 'indore', 'kochi', 'coimbatore', 'madurai', 'chandigarh', 'mohali', 'thiruvananthapuram', 'trivandrum', 'nagpur', 'vadodara', 'lucknow', 'bhubaneswar', 'panaji', 'goa', 'secunderabad'],
  Israel: ['tel aviv-yafo', 'jerusalem', 'haifa', 'herzliya', 'ramat gan', 'petah tikva', 'netanya', "ra'anana", 'raanana', 'rehovot', "be'er sheva", 'yokneam', 'hod hasharon'],
  Colombia: ['bogota', 'bogotá', 'medellin', 'medellín', 'cali', 'barranquilla', 'cartagena', 'bucaramanga', 'pereira'], Argentina: ['buenos aires', 'cordoba', 'córdoba', 'rosario', 'mendoza', 'la plata'],
  Indonesia: ['jakarta', 'bandung', 'surabaya', 'bali', 'denpasar', 'yogyakarta', 'medan'], Netherlands: ['rotterdam', 'utrecht', 'eindhoven', 'the hague', 'den haag', 'delft', 'groningen', 'haarlem', 'leiden', 'hilversum'],
  Peru: ['lima', 'arequipa', 'cusco'], Slovakia: ['bratislava', 'košice', 'kosice', 'žilina', 'zilina'], Morocco: ['casablanca', 'rabat', 'tangier', 'marrakech', 'fes', 'agadir'], Malta: ['valletta', 'sliema', "st julian's", "st. julian's", "saint julian's", 'gzira', 'birkirkara', 'msida'],
  Panama: ['panama city'], Tunisia: ['tunis', 'sfax', 'sousse'], Albania: ['tirana'], Azerbaijan: ['baku'], Moldova: ['chisinau', 'chișinău'], Montenegro: ['podgorica'], Switzerland: ['neuchâtel', 'neuchatel'],
  Australia: ['perth', 'fremantle', 'darwin', 'alice springs'], Mexico: ['tijuana', 'mexicali', 'ensenada', 'monterrey'],
  Brazil: ['florianópolis', 'florianopolis', 'joinville', 'blumenau', 'recife', 'belém', 'belem', 'campo grande', 'cuiabá', 'cuiaba', 'maceió', 'maceio', 'são luís', 'sao luis'],
  Italy: ['milan', 'milano', 'palermo', 'modena', 'messina', 'varese', 'catania', 'mantova', 'mantua', 'alessandria', 'cagliari', 'como', 'arezzo'],
};
const cityIn = (country: string, city: string) => !!(CITIES as Record<string, string[]>)[country]?.includes(city) || !!CODE_CITIES[country]?.includes(city);
const COUNTRIES_WITH_CITIES = [...new Set([...Object.keys(CITIES), ...Object.keys(CODE_CITIES)])];

/** The country a code means after this city ('' for none), or null when it could be more than one. */
function codeCountry(code: string, city: string): string | null {
  const home = US_CODES.includes(code) ? 'United States' : 'Canada';
  const other = (ALSO[code] ?? []).find((c) => cityIn(c, city));
  if (other) return other;
  // On its own "ME" is as often the Middle East.
  if (code === 'ME' && !city) return null;
  if (!UNSURE_CODES.has(code) || cityIn(home, city)) return home;
  // "Moscow, ID" and "Warsaw, IN": a city of a third country, so the letters are the state. Not for CA: "London, CA" is often Ontario.
  return code !== 'CA' && COUNTRIES_WITH_CITIES.some((c) => cityIn(c, city)) ? home : null;
}

// ---------- reading a line ----------
/** A place as read: `where` in words; `key` compares it, lower case and more exact ("EU" is not all of Europe). */
export interface Place { kind: 'country' | 'region'; where: string; key: string }
/** What a word stands for. A state or a city says its country; `part` marks it, since leaving one out does not leave out the country. */
interface Spot extends Place { at: number; end: number; part: 'state' | 'city' | null }

// Names that hold a shorter one of another place, and the countries no posting rule names.
const LONGER: [string, string][] = [['new south wales', 'Australia'], ['northern ireland', 'United Kingdom'], ['new england', 'United States'], ['new brunswick', 'Canada'], ['newfoundland', 'Canada'], ['prince edward island', 'Canada'], ['district of columbia', 'United States'], ['washington dc', 'United States'], ['washington d.c.', 'United States'], ['baja california', 'Mexico']];
const MORE_COUNTRIES = ['Papua New Guinea', 'Equatorial Guinea', 'Guinea-Bissau', 'Guinea', 'South Sudan', 'Sudan', 'North Korea', 'Niger', 'Dominica', 'Central African Republic', 'DR Congo', 'Congo', 'Afghanistan', 'Andorra', 'Angola', 'Azerbaijan', 'Bahamas', 'Barbados', 'Belarus', 'Belize', 'Benin', 'Bhutan', 'Botswana', 'Burkina Faso', 'Burundi', 'Cuba', 'Eritrea', 'Eswatini', 'Fiji', 'Gabon', 'Gambia', 'Guyana', 'Haiti', 'Iran', 'Iraq', 'Ivory Coast', 'Jamaica', 'Kazakhstan', 'Kosovo', 'Kyrgyzstan', 'Lesotho', 'Liberia', 'Libya', 'Liechtenstein', 'Macau', 'Madagascar', 'Malawi', 'Maldives', 'Mali', 'Mauritius', 'Monaco', 'Mozambique', 'Namibia', 'Palestine', 'Russia', 'Sierra Leone', 'Somalia', 'Suriname', 'Syria', 'Tajikistan', 'Togo', 'Trinidad and Tobago', 'Turkmenistan', 'Uzbekistan', 'Yemen'];
/** Two names for one region. */
const SAME_REGION: Record<string, string> = { 'european union': 'eu', 'the eu': 'eu', 'the americas': 'americas', apac: 'asia pacific', 'asia-pacific': 'asia pacific', 'latin america': 'latam', 'south east asia': 'southeast asia', 'central america': 'latam', 'european time zones': 'europe', 'european timezones': 'europe', 'european timezone': 'europe', 'european time zone': 'europe', cet: 'europe' };

const title = (s: string) => s.replace(/(^|[\s-])(?!(?:and|the|of)\s)\p{L}/gu, (m) => m.toUpperCase());
const WORDS = new Map<string, Omit<Spot, 'at' | 'end'>>();
/** A name as it stands in the lists above, which are written as patterns. */
const spelled = (n: string) => (n.includes('[- ]') ? [n.replace('[- ]', ' '), n.replace('[- ]', '-')] : n.includes(' ?') ? [n.replace(' ?', ''), n.replace(' ?', ' ')] : [n]).flatMap((x) => (x.endsWith('s?') ? [x.slice(0, -2), `${x.slice(0, -2)}s`] : [x])).map((x) => x.replaceAll('\\', ''));
const learn = (names: string[], where: string, part: Spot['part'] = null) => { for (const n of names.flatMap(spelled)) if (!WORDS.has(n)) WORDS.set(n, { kind: 'country', where, key: where.toLowerCase(), part }); };
for (const [c, names] of Object.entries(COUNTRIES)) learn(names, c);
learn(['america'], 'United States');
learn(US_STATES, 'United States', 'state'); learn(CA_PROVINCES, 'Canada', 'state');
for (const [name, c] of LONGER) learn([name], c, 'state');
for (const [c, names] of Object.entries(CITIES)) learn(names, c, 'city');
for (const c of MORE_COUNTRIES) learn([c.toLowerCase()], c);
for (const [names, regions] of COUNTRY_REGION_NAMES) {
  for (const n of names.split('|')) learn([n], n === 'viet nam' ? 'Vietnam' : title(n));
  for (const r of regions) if (!WORDS.has(r)) WORDS.set(r, { kind: 'region', where: title(r), key: SAME_REGION[r] ?? r, part: null });
}
learn(['panama city'], 'Panama', 'city');
for (const [r, names] of Object.entries(REGIONS)) for (const n of names.flatMap(spelled)) WORDS.set(n, { kind: 'region', where: r, key: SAME_REGION[n] ?? n, part: null });
for (const [n, key] of Object.entries(SAME_REGION)) if (!WORDS.has(n)) WORDS.set(n, { kind: 'region', where: title(key), key, part: null });
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORDS_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...WORDS.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
// Capitals only, standing alone between separators: "US OR Canada" and "come IN" are not Oregon and Indiana.
const CODE_RE = new RegExp(`(^\\s*|[,;|/(]\\s*|\\s[-–—]\\s+)(${[...US_CODES, ...CA_CODES].join('|')})(?=\\s*(?:$|[,;|/()]|[-–—]\\s|\\d{5}\\b))`, 'gu');
const IN_GEORGIA = /\b(tbilisi|batumi|kutaisi)\b/i;

/** Every place word in a text, in order, each read as the longest name it is part of. "us" counts only in capitals. */
function spotsIn(text: string): Spot[] {
  const t = text.replace(/\b(?:fully\s+)?remote\b(?:\s*[-–—:]+)?/gi, (m) => ' '.repeat(m.length)), out: Spot[] = [];
  for (const m of t.matchAll(WORDS_RE)) {
    const w = m[0].toLowerCase();
    if (m[0] === 'us') continue;
    // "Georgia" alone is the US state; beside Tbilisi it is the country.
    const x = WORDS.get(w === 'georgia' && IN_GEORGIA.test(t) ? 'tbilisi' : w);
    if (x) out.push({ ...x, at: m.index, end: m.index + m[0].length });
  }
  const codes = [...t.matchAll(CODE_RE)].map((m) => {
    const [, lead = '', code = ''] = m, at = m.index + lead.length, before = lead.trim() === ',' ? t.slice(0, m.index).split(/[,;|/()]|\s[-–—]\s/).at(-1)?.trim().toLowerCase() ?? '' : '';
    return { at, end: at + 2, code, country: codeCountry(code, before) };
  });
  // "Remote, CA or NY" and "San Ramon, CA, US": what is sure in the line settles the rest.
  const sureUS = codes.some((c) => c.country === 'United States') || out.some((s) => s.key === 'united states' && !s.part);
  for (const c of codes) {
    const country = c.country ?? (sureUS && US_CODES.includes(c.code) ? 'United States' : null);
    // The city belongs to what follows it, also when that cannot be told: "London, CA" is not sure to be in England.
    // So does a town with a country's name: "Lebanon, TN", "Holland, MI".
    const town = (s: Spot) => s.part === 'city' || (!s.part && !!country && s.key !== country.toLowerCase() && s.key !== 'united states' && s.key !== 'canada');
    const city = out.findIndex((s) => town(s) && s.end <= c.at && /^\s*,\s*$/.test(t.slice(s.end, c.at)));
    if (city >= 0) out.splice(city, 1);
    if (country) out.push({ kind: 'country', where: country, key: country.toLowerCase(), part: 'state', at: c.at, end: c.end });
  }
  out.sort((a, b) => a.at - b.at);
  // "Paris, Texas" is not in France: a state or province right after a city says which one it is. New York is left
  // out, since "London, New York" is two places.
  return out.filter((s, i) => { const n = out[i + 1]; return !(s.part === 'city' && n?.part === 'state' && /^[\s,]+$/.test(t.slice(s.end, n.at)) && t.slice(n.at, n.end).toLowerCase() !== 'new york'); });
}

/** The regions of a country, as placesNamed names them. */
export const regionKeys = (country: string): string[] => regionsFor(country).map((r) => SAME_REGION[r] ?? r);

const read = new Map<string, Spot[]>();
/** The places a text names, each once: countries, and the regions none of those countries is in ("Germany, Europe" is Germany). */
export function placesNamed(text: string, { whole = false } = {}): Place[] {
  let spots = read.get(text);
  if (!spots) {
    // The lists ask about the same few thousand lines on every draw.
    if (read.size > 20_000) read.clear();
    read.set(text, spots = spotsIn(text));
  }
  const list = whole ? spots.filter((s) => !s.part) : spots, countries = list.filter((s) => s.kind === 'country'), out = new Map<string, Place>();
  for (const s of list) if (s.kind === 'country' || !countries.some((c) => regionKeys(c.where).includes(s.key))) out.set(s.key, { kind: s.kind, where: s.where, key: s.key });
  return [...out.values()];
}
/** The places one part of a location line limits a role to: regions only as wide as REGIONS has them. */
export const placesIn = (part: string): Place[] => placesNamed(part).filter((p) => p.kind === 'country' || p.where in REGIONS);

/** Whether a text names a country, state, city or region known here. "us" counts only in capitals. */
export const namesPlace = (text: string): boolean => placesIn(text).length > 0;
/** Whether a location line says the role is open in every country. */
export const openLine = (loc: string): boolean => !EXCLUDE_SPLIT.test(loc)
  && (OPEN_ALWAYS.test(loc) || loc.split(/[;|/]|\s+or\s+/i).some((part) => OPEN_ALONE.test(part) && !namesPlace(part)));
