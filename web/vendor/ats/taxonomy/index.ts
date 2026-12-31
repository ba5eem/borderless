import { CURATED, CERTS, HUMAN_LANGUAGES } from './curated.ts';
import { tokenize } from '../nlp/tokenize.ts';
import { TAXONOMY_VERSION } from '../version.ts';
import type { AliasEntry, AliasKind, Concept, ConceptHit, LinguistData, OnetData, Relation, Taxonomy, Token } from '../types.ts';

const TECH_TYPES = new Set(['lang', 'fw', 'db', 'cloud', 'tool', 'platform', 'data', 'os', 'method', 'security', 'design']);

// Words that, near an ambiguous term, indicate a technical meaning.
const TECH_CONTEXT = new Set(['programming', 'language', 'languages', 'developer', 'developers', 'development', 'engineer', 'engineering', 'software', 'code', 'coding', 'backend', 'back-end', 'frontend', 'front-end', 'stack', 'framework', 'frameworks', 'library', 'libraries', 'scripting', 'script', 'scripts', 'api', 'apis', 'microservice', 'microservices', 'service', 'services', 'application', 'applications', 'app', 'apps', 'web', 'server', 'cli', 'sdk', 'compiler', 'statistical', 'statistics', 'rstudio', 'ggplot2', 'tidyverse', 'cran', 'boot', 'mvc', 'xcode', 'cocoa', 'gem', 'gems', 'cargo', 'goroutines', 'module', 'modules', 'package', 'packages', 'technologies', 'technology', 'tools', 'skills', 'proficient', 'experience', 'built', 'wrote', 'written', 'implemented', 'migrated', 'refactored', 'deployed', 'pipeline', 'pipelines', 'database', 'cloud', 'devops', 'infrastructure', 'automation', 'playbooks', 'cookbooks', 'manifests', 'charts', 'cluster', 'clusters', 'spreadsheet', 'spreadsheets', 'formulas', 'macros', 'pivot', 'warehouse', 'sql', 'etl', 'models', 'dbt', 'node', 'transpile', 'plugins', 'ui', 'components', 'css', 'responsive', 'project', 'methodology', 'sprints', 'principles', 'manufacturing', 'process', 'wireframes', 'prototype', 'prototypes', 'design', 'vector', 'artwork', 'email', 'calendar', 'messaging', 'channels', 'integrations', 'bot', 'webhooks', 'salesforce', 'soql', 'triggers', 'lightning', 'oop', 'pointers', 'embedded', 'firmware', 'kernel', 'systems', 'low-level', 'memory', 'concurrency', 'goroutine', 'channels', 'flutter', 'ios', 'android']);

const NEGATIVE_FOLLOW: Record<string, string[]> = {
  go: ['to', 'through', 'over', 'beyond', 'live', 'above', 'into', 'out', 'back', 'ahead', 'off', 'up', 'down', 'the', 'a', 'get', 'far', 'forward', 'deeper', 'further', 'wrong', 'unnoticed', 'together'],
  spring: ['semester', 'term', 'quarter', 'break', 'season', 'internship'],
  excel: ['at', 'in', 'under', 'as'],
  react: ['to', 'quickly', 'promptly', 'calmly'],
  swift: ['response', 'action', 'resolution', 'turnaround', 'delivery'],
  lean: ['on', 'into', 'toward', 'towards'],
  rust: ['removal', 'prevention'],
  sketch: ['out', 'ideas', 'artist'],
  helm: ['of'],
  chef: ['de', 'cook', 'kitchen'],
  waterfall: ['hike'],
  slack: ['time', 'off'],
};
const NEGATIVE_PRECEDE: Record<string, string[]> = {
  spring: ['in', 'this', 'last', 'next', 'early', 'late', 'during', 'the'],
  c: ['grade', 'vitamin', 'class', 'series', 'level', 'type', 'section', 'appendix', 'part', 'plan', 'tier', 'suite', 'hepatitis', 'pre', 'grades', 'average'],
  r: ['dr', 'mr', 'ms', 'grade', 'the'],
  go: ['to', 'will', 'can', 'and', 'let', "let's", 'must', 'would', 'could', 'should', 'often', 'always', 'never', 'i', 'we', 'they', 'you', 'not', "don't"],
  ruby: ['ms', 'mrs', 'miss', 'mr'],
  julia: ['ms', 'mrs', 'miss', 'mr', 'dr'],
  lean: ['a', 'very', 'stay', 'staying', 'running', 'run'],
  excel: ['to', 'will', 'can', 'strive', 'i', 'we', 'continue', 'helped', 'help'],
  react: ['to', 'quickly', 'i', 'we', 'how'],
};

const PERSONAL_NAMES = new Set(['julia', 'ruby', 'ada', 'pascal', 'jade', 'crystal', 'elixir', 'dart', 'swift', 'chef', 'rust', 'spring', 'apex', 'mocha', 'r', 'c', 'go', 'sketch', 'babel', 'helm', 'lean', 'groovy', 'bootstrap']);

// ---------- parsing curated DSL ----------
function parseDsl(src: string): Concept[] {
  const out: Concept[] = [];
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [id, label, type, aliases = '', flags = ''] = line.split('|').map((s) => s.trim());
    const c: Concept = { id, label, type, aliasTexts: aliases ? aliases.split(';').map((s) => s.trim()).filter(Boolean) : [], cs: false, amb: false, ctx: [], rel: [], broader: [], soft: false, contextual: [], source: 'curated' };
    for (const f of flags.match(/contextual:[^|]*$|\S+/g) || []) {
      if (f === 'cs') c.cs = true;
      else if (f === 'amb') c.amb = true;
      else if (f === 'soft') c.soft = true;
      else if (f.startsWith('ctx:')) c.ctx.push(...f.slice(4).split(','));
      else if (f.startsWith('rel:')) c.rel.push(...f.slice(4).split(','));
      else if (f.startsWith('broader:')) c.broader.push(...f.slice(8).split(','));
      else if (f.startsWith('contextual:')) c.contextual.push(...f.slice(11).split(';').map((s) => s.trim()).filter(Boolean));
    }
    if (type === 'soft') c.soft = true;
    out.push(c);
  }
  return out;
}

function parseCerts(src: string): Concept[] {
  const out: Concept[] = [];
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [id, label, issuer, aliases = '', broader = ''] = line.split('|').map((s) => s.trim());
    out.push({ id, label, type: 'cert', issuer, aliasTexts: aliases.split(';').map((s) => s.trim()).filter(Boolean), cs: false, amb: false, ctx: [], rel: [], broader: broader ? [broader] : [], soft: false, contextual: [], source: 'curated' });
  }
  return out;
}

// Short all-caps aliases (e.g. "CSM", "IR", "AP") are matched case-sensitively automatically.
function aliasIsCaseSensitive(text: string, concept: Concept) {
  if (concept.cs || concept._csAliases?.has(text)) return true;
  return /^[A-Z0-9+#&/.-]{1,4}$/.test(text) && /[A-Z]/.test(text);
}

export function buildTaxonomy({ onet = null, linguist = null, custom = [] }: { onet?: OnetData | null; linguist?: LinguistData | null; custom?: string[] } = {}): Taxonomy {
  const concepts = new Map<string, Concept>();
  const add = (c: Concept) => { if (!concepts.has(c.id)) concepts.set(c.id, c); };
  for (const c of parseDsl(CURATED)) add(c);
  for (const c of parseCerts(CERTS)) add(c);
  for (const name of HUMAN_LANGUAGES) add({ id: 'lang-' + name.toLowerCase().replace(/\s+/g, '-'), label: name, type: 'humanlang', aliasTexts: [], cs: true, amb: false, ctx: [], rel: [], broader: [], soft: false, contextual: [], source: 'curated' });

  const index = new Map<string, AliasEntry[]>(); // firstKey -> entries
  const keyOwner = new Map<string, string>(); // joined key -> concept id (first wins => curated priority)
  const addAlias = (c: Concept, text: string, kind: AliasKind) => {
    const toks = tokenize(text);
    if (!toks.length) return;
    const keys = toks.map((t) => t.k);
    const variants = [keys];
    if (keys.length === 2 && !/[^a-z]/.test(keys.join(''))) variants.push([keys.join('')]);
    const cs = aliasIsCaseSensitive(text, c) || (c.cs && toks.length === 1);
    for (const v of variants) {
      const jk = v.join(' ');
      const owner = keyOwner.get(jk + (cs ? '|' + text : ''));
      if (owner && owner !== c.id) continue;
      keyOwner.set(jk + (cs ? '|' + text : ''), c.id);
      const entry: AliasEntry = { id: c.id, keys: v, surface: v === keys ? toks.map((t) => t.t) : [toks.map((t) => t.t).join('')], cs, kind, text };
      const arr = index.get(v[0]) || [];
      arr.push(entry);
      index.set(v[0], arr);
    }
  };
  const ownedKeys = () => new Set([...keyOwner.keys()].map((k) => k.split('|')[0]));

  for (const c of concepts.values()) {
    c._csAliases = new Set(c.aliasTexts.filter((a) => a.startsWith('=')).map((a) => a.slice(1)));
    c.aliasTexts = c.aliasTexts.map((a) => a.replace(/^=/, ''));
    addAlias(c, c.label, 'exact');
    for (const a of c.aliasTexts) addAlias(c, a, 'equivalent');
    for (const a of c.contextual) addAlias(c, a, 'contextual');
  }

  if (linguist) {
    const owned = ownedKeys();
    for (const l of linguist.languages) {
      const keys = tokenize(l.name).map((t) => t.k).join(' ');
      if (!keys || owned.has(keys)) continue;
      const single = tokenize(l.name).length === 1;
      const c: Concept = { id: 'gl-' + keys.replace(/[^a-z0-9+#]+/g, '-'), label: l.name, type: 'lang', aliasTexts: l.aliases.filter((a) => !owned.has(tokenize(a).map((t) => t.k).join(' '))), cs: single, amb: single, ctx: [], rel: [], broader: [], soft: false, contextual: [], source: 'linguist' };
      if (concepts.has(c.id)) continue;
      concepts.set(c.id, c);
      addAlias(c, c.label, 'exact');
      for (const a of c.aliasTexts) if (a.length > 2) addAlias(c, a, 'equivalent');
    }
  }
  if (onet) {
    const owned = ownedKeys();
    for (const [name, s] of Object.entries(onet.software)) {
      const keys = tokenize(name).map((t) => t.k).join(' ');
      if (!keys || owned.has(keys)) continue;
      const single = tokenize(name).length === 1;
      const c: Concept = { id: 'onet-' + keys.replace(/[^a-z0-9+#]+/g, '-'), label: name, type: 'tool', aliasTexts: s.a.filter((a) => !owned.has(tokenize(a).map((t) => t.k).join(' ')) && a.length > 2), cs: single, amb: false, ctx: [], rel: [], broader: [], soft: false, contextual: [], source: 'onet', hot: s.hot, occupations: s.c };
      if (concepts.has(c.id)) continue;
      concepts.set(c.id, c);
      addAlias(c, name, 'exact');
      for (const a of c.aliasTexts) addAlias(c, a, 'equivalent');
    }
  }
  for (const t of custom) {
    const id = 'custom-' + t.toLowerCase().replace(/[^a-z0-9+#]+/g, '-');
    const c: Concept = { id, label: t, type: 'custom', aliasTexts: [], cs: false, amb: false, ctx: [], rel: [], broader: [], soft: false, contextual: [], source: 'user' };
    concepts.set(id, c);
    addAlias(c, t, 'exact');
  }
  for (const arr of index.values()) arr.sort((a, b) => b.keys.length - a.keys.length || (a.kind === 'exact' ? -1 : 1));

  const tax: Taxonomy = {
    version: TAXONOMY_VERSION,
    sources: { curated: true, onet: onet?.meta || null, linguist: linguist?.meta || null },
    concepts, index,
    get: (id) => concepts.get(id),
  };
  return tax;
}

// ---------- matching ----------
// Returns occurrences [{id, kind:'exact'|'equivalent'|'contextual', start, end (char), tokStart, tokEnd, surface}]
export function findConcepts(tax: Taxonomy, text: string, { tokens = tokenize(text), skillsContext = false }: { tokens?: Token[]; skillsContext?: boolean } = {}): ConceptHit[] {
  const out: ConceptHit[] = [];
  let i = 0;
  while (i < tokens.length) {
    const cands = tax.index.get(tokens[i].k);
    let hit: AliasEntry | null = null;
    if (cands) {
      for (const e of cands) {
        if (i + e.keys.length > tokens.length) continue;
        let ok = true;
        for (let j = 0; j < e.keys.length; j++) {
          if (tokens[i + j].k !== e.keys[j]) { ok = false; break; }
          if (e.cs && tokens[i + j].t !== e.surface[j] && !(e.keys.length === 1 && e.surface.length === 1 && tokens[i].t === e.surface[0])) { ok = false; break; }
        }
        if (!ok) continue;
        // Contiguity: tokens must not be separated by sentence punctuation (avoid "React. Native")
        if (e.keys.length > 1) {
          const gap = text.slice(tokens[i].end, tokens[i + e.keys.length - 1].start);
          if (/[.;:,()|\n]/.test(gap)) continue;
        }
        const c = tax.concepts.get(e.id)!;
        if (c.amb && e.keys.length === 1 && /^[A-Za-z]+$/.test(tokens[i].t) && !/^(golang|rustlang|reactjs|nodejs)$/i.test(tokens[i].t) && !ambiguousOk(tax, c, tokens, i, i + e.keys.length, text, skillsContext)) continue;
        hit = e; break;
      }
    }
    if (hit) {
      const s = tokens[i], en = tokens[i + hit.keys.length - 1];
      out.push({ id: hit.id, kind: hit.kind, start: s.start, end: en.end, tokStart: i, tokEnd: i + hit.keys.length, surface: text.slice(s.start, en.end) });
      i += hit.keys.length;
    } else i++;
  }
  return out;
}

function ambiguousOk(tax: Taxonomy, c: Concept, tokens: Token[], s: number, e: number, text: string, skillsContext: boolean) {
  const k = tokens[s].k;
  const next = tokens[e]?.k, prev = tokens[s - 1]?.k;
  const negF = NEGATIVE_FOLLOW[k] || NEGATIVE_FOLLOW[c.id];
  const negP = NEGATIVE_PRECEDE[k] || NEGATIVE_PRECEDE[c.id];
  // Do not look across line breaks for prev/next
  const sameLine = (a: Token, b: Token) => !/\n/.test(text.slice(Math.min(a.end, b.end), Math.max(a.start, b.start)));
  if (next && negF && negF.includes(next) && sameLine(tokens[e - 1], tokens[e])) return false;
  if (prev && negP && negP.includes(prev) && sameLine(tokens[s - 1], tokens[s])) return false;
  if (c.id === 'spring' && tokens[e] && /^(19|20)\d\d$/.test(tokens[e].t)) return false;
  if (c.id === 'c' && /^[-–]/.test(text.slice(tokens[s].end, tokens[s].end + 1))) return false;
  // Person names: "Julia Roberts", "Ruby Smith"
  if (PERSONAL_NAMES.has(k) && tokens[e] && /^[A-Z][a-z]+$/.test(tokens[e].t) && sameLine(tokens[e - 1], tokens[e]) && !tax.index.get(tokens[e].k)) return false;
  if (skillsContext) return true;
  // Context window within the same clause: technical words or other technical concepts
  const clauseStart = Math.max(...['\n', ';', '. ', '! ', '? '].map((d) => { const x = text.lastIndexOf(d, tokens[s].start); return x < 0 ? 0 : x + d.length; }));
  const ends = ['\n', ';', '. ', '! ', '? '].map((d) => text.indexOf(d, tokens[e - 1].end)).filter((x) => x >= 0);
  const lineStart = clauseStart;
  const lineEnd = ends.length ? Math.min(...ends) : text.length;
  for (let j = Math.max(0, s - 10); j < Math.min(tokens.length, e + 10); j++) {
    if (j >= s && j < e) continue;
    const t = tokens[j];
    if (t.start < lineStart || t.end > lineEnd) continue;
    if (TECH_CONTEXT.has(t.k)) return true;
    const cands = tax.index.get(t.k);
    if (cands && cands.some((x) => x.keys.length === 1 && !tax.concepts.get(x.id)!.amb && TECH_TYPES.has(tax.concepts.get(x.id)!.type) && (!x.cs || t.t === x.surface[0]))) return true;
  }
  return false;
}

// Directional relationship between a REQUIRED concept and a FOUND concept.
export function relate(tax: Taxonomy, requiredId: string, foundId: string): Exclude<Relation, 'exact'> | null {
  if (requiredId === foundId) return 'equivalent';
  const f = tax.concepts.get(foundId), r = tax.concepts.get(requiredId);
  if (!f || !r) return null;
  if (f.ctx.includes(requiredId)) return 'contextual';
  if (ancestors(tax, foundId).has(requiredId)) return 'contextual';
  if (f.rel.includes(requiredId) || r.rel.includes(foundId)) return 'related';
  return null;
}

export function ancestors(tax: Taxonomy, id: string, seen = new Set<string>()): Set<string> {
  const c = tax.concepts.get(id);
  if (!c) return seen;
  for (const b of c.broader) if (!seen.has(b)) { seen.add(b); ancestors(tax, b, seen); }
  return seen;
}

export function isHardSkill(c: Concept | undefined) { return !!c && !c.soft && c.type !== 'humanlang'; }
