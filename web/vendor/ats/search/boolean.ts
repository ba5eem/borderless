// Recruiter Boolean search parser and evaluator.
// Grammar (precedence NOT > AND > OR; adjacent terms = implicit AND):
//   or    := and ( OR and )*
//   and   := unary ( [AND] unary )*
//   unary := (NOT | '-') unary | primary
//   primary := '(' or ')' | [field ':'] (PHRASE | TERM[*])
// Fields: title, company, skills, experience, education, location, any (default).
import { tokenize } from '../nlp/tokenize.ts';
import { foldQuotes } from '../nlp/normalize.ts';
import type { Doc, Resume, Taxonomy } from '../types.ts';

export class BooleanSyntaxError extends Error { pos: number; constructor(msg: string, pos: number) { super(`${msg} at position ${pos + 1}`); this.pos = pos; } }
const FIELDS = new Set(['title', 'skills', 'experience', 'education', 'any', 'company', 'location']);

interface Lexeme { type: '(' | ')' | 'AND' | 'OR' | 'NOT' | 'phrase' | 'term' | 'field'; value?: string; pos: number }
export interface Notice { code: string; message: string }
type Leaf = { op: 'PHRASE'; value: string; field: Field; wildcard?: undefined } | { op: 'TERM'; value: string; wildcard: boolean; field: Field };
type Query = Leaf | { op: 'AND' | 'OR'; items: Query[] } | { op: 'NOT'; item: Query } | { op: 'FIELD'; field: Field; item: Query };
type Field = 'any' | 'title' | 'company' | 'skills' | 'experience' | 'education' | 'location';
interface FieldIndex { keys: string[]; raw: string[]; spans: [number, number][]; text: string }
type SearchIndex = Record<Field, FieldIndex>;
interface Place { line: string; start: number; end: number }
export interface TermHit { term: string; field: Field; matched: boolean; expanded: boolean; at: Place[]; note?: string; why?: string }
export interface SearchOptions { mode?: 'exact' | 'synonyms'; tax?: Taxonomy | null; wildcards?: boolean }

export function lex(q: string) {
  const out: Lexeme[] = []; let i = 0;
  const warnings: Notice[] = [];
  if (/[“”‘’]/.test(q)) warnings.push({ code: 'smart_quotes', message: 'Smart quotes (“ ”) were converted to straight quotes. Greenhouse documents that smart quotes are not compatible with its Boolean search.' });
  q = foldQuotes(q);
  while (i < q.length) {
    const c = q[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '(' || c === ')') { out.push({ type: c, pos: i }); i++; continue; }
    if (c === '"') { const j = q.indexOf('"', i + 1); if (j < 0) throw new BooleanSyntaxError('Unclosed quote', i); out.push({ type: 'phrase', value: q.slice(i + 1, j), pos: i }); i = j + 1; continue; }
    if (c === '-' && (i === 0 || /[\s(]/.test(q[i - 1])) && q[i + 1] && !/\s/.test(q[i + 1])) { out.push({ type: 'NOT', pos: i }); i++; continue; }
    let j = i; while (j < q.length && !/[\s()"]/.test(q[j])) j++;
    const w = q.slice(i, j);
    if (w === 'AND' || w === 'OR' || w === 'NOT') out.push({ type: w, pos: i });
    else if (/^(and|or|not)$/.test(w)) { warnings.push({ code: 'lowercase_operator', message: `"${w}" is lowercase and treated as a search term; operators must be uppercase.` }); out.push({ type: 'term', value: w, pos: i }); }
    else {
      const f = /^([a-z]+):(.*)$/i.exec(w);
      if (f && FIELDS.has(f[1].toLowerCase())) {
        out.push({ type: 'field', value: f[1].toLowerCase(), pos: i });
        if (f[2]) out.push({ type: 'term', value: f[2], pos: i + f[1].length + 1 });
      } else out.push({ type: 'term', value: w, pos: i });
    }
    i = j;
  }
  return { tokens: out, warnings };
}

export function parseBoolean(q: string) {
  const { tokens, warnings } = lex(q);
  let p = 0;
  const peek = (): Lexeme | undefined => tokens[p];
  const orExpr = (): Query => {
    let left = andExpr();
    while (peek()?.type === 'OR') { const t = tokens[p++]; if (!peek() || peek()!.type === ')' || peek()!.type === 'OR') throw new BooleanSyntaxError('OR needs a term on both sides', t.pos); left = { op: 'OR', items: [...(left.op === 'OR' ? left.items : [left]), andExpr()] }; }
    return left;
  };
  const andExpr = (): Query => {
    let left = unary();
    while (peek() && peek()!.type !== 'OR' && peek()!.type !== ')') {
      if (peek()!.type === 'AND') { const t = tokens[p++]; if (!peek() || peek()!.type === ')' || peek()!.type === 'OR' || peek()!.type === 'AND') throw new BooleanSyntaxError('AND needs a term on both sides', t.pos); }
      left = { op: 'AND', items: [...(left.op === 'AND' ? left.items : [left]), unary()] };
    }
    return left;
  };
  const unary = (): Query => {
    const t = peek();
    if (!t) throw new BooleanSyntaxError('Unexpected end of query', q.length);
    if (t.type === 'NOT') { p++; return { op: 'NOT', item: unary() }; }
    return primary();
  };
  const primary = (field: Field = 'any'): Query => {
    const t = tokens[p++];
    if (!t) throw new BooleanSyntaxError('Unexpected end of query', q.length);
    if (t.type === '(') { const e = orExpr(); if (peek()?.type !== ')') throw new BooleanSyntaxError('Missing closing parenthesis', t.pos); p++; return field !== 'any' ? { op: 'FIELD', field, item: e } : e; }
    if (t.type === 'field') { if (!peek() || !['term', 'phrase', '('].includes(peek()!.type)) throw new BooleanSyntaxError(`Field "${t.value}:" needs a term`, t.pos); return primary(t.value as Field); }
    if (t.type === 'phrase') { if (!t.value!.trim()) throw new BooleanSyntaxError('Empty phrase', t.pos); return { op: 'PHRASE', value: t.value!, field }; }
    if (t.type === 'term') { const wildcard = t.value!.endsWith('*'); const v = t.value!.replace(/\*+$/, ''); if (!v) throw new BooleanSyntaxError('Wildcard needs a prefix', t.pos); return { op: 'TERM', value: v, wildcard, field }; }
    throw new BooleanSyntaxError(`Unexpected "${t.type}"`, t.pos);
  };
  if (!tokens.length) throw new BooleanSyntaxError('Empty query', 0);
  const ast = orExpr();
  if (p < tokens.length) throw new BooleanSyntaxError(tokens[p].type === ')' ? 'Unmatched closing parenthesis' : `Unexpected "${tokens[p].value || tokens[p].type}"`, tokens[p].pos);
  return { ast, warnings };
}

// Build searchable fields from a resume. Each field: { keys: string[] (normalized token keys), raw: lowercased tokens }
export function buildSearchIndex(doc: Doc, resume: Resume): SearchIndex {
  const linesOf = (types: string[]) => resume.sections.filter((s) => types.includes(s.type)).flatMap((s) => s.lines);
  const vis = (idx: number[]) => idx.filter((i) => !doc.lines[i].hidden).map((i) => doc.lines[i].text).join('\n');
  const all = doc.lines.filter((l) => !l.hidden).map((l) => l.text).join('\n');
  const mk = (text: string): FieldIndex => { const toks = tokenize(text); return { keys: toks.map((t) => t.k), raw: toks.map((t) => t.t.toLowerCase()), spans: toks.map((t) => [t.start, t.end]), text }; };
  return {
    any: mk(all),
    title: mk([...resume.experience.map((e) => e.title || ''), resume.headline?.text || ''].join('\n')),
    company: mk(resume.experience.map((e) => e.employer || '').join('\n')),
    skills: mk(vis(linesOf(['skills', 'soft_skills']))),
    experience: mk(vis(linesOf(['experience', 'internships', 'projects', 'volunteer', 'military', 'research']))),
    education: mk(vis(linesOf(['education', 'certifications', 'licenses', 'training']))),
    location: mk([...(resume.contact?.locations || []).map((l) => l.value), ...resume.experience.map((e) => e.location || '')].filter(Boolean).join('\n')),
  };
}

// mode: 'exact' (literal tokens; wildcard = prefix) or 'synonyms' (expand via taxonomy aliases)
// wildcards: false treats a trailing * as part of the term (for a system whose documented syntax has
// no wildcard). Each term reports where it matched: the line and the character span within it.
export function evaluate(ast: Query, index: SearchIndex, { mode = 'exact', tax = null, wildcards = true }: SearchOptions = {}) {
  const hits: TermHit[] = [];
  const seqIn = (f: Field, seq: string[], wildcardLast = false) => {
    const k = index[f].keys;
    const found: Place[] = [];
    outer: for (let i = 0; i + seq.length <= k.length; i++) { for (let j = 0; j < seq.length; j++) { const last = j === seq.length - 1; if (!(wildcardLast && last ? k[i + j].startsWith(seq[j]) : k[i + j] === seq[j])) continue outer; } found.push(where(index[f], i, i + seq.length - 1)); if (found.length >= 3) break; }
    return found;
  };
  const variants = (text: string) => {
    const base = [tokenize(text).map((t) => t.k)];
    if (mode !== 'synonyms' || !tax) return base;
    const toks = tokenize(text); const cands = tax.index.get(toks[0]?.k) || [];
    const keys = toks.map((t) => t.k).join(' ');
    const hit = cands.find((c) => c.keys.join(' ') === keys);
    if (!hit) return base;
    const c = tax.get(hit.id)!; const out = [...base];
    for (const a of [c.label, ...c.aliasTexts]) out.push(tokenize(a).map((t) => t.k));
    return out;
  };
  const ev = (n: Query): boolean => {
    switch (n.op) {
      case 'OR': return n.items.map(ev).some(Boolean);
      case 'AND': return n.items.map(ev).every(Boolean);
      case 'NOT': return !ev(n.item);
      case 'FIELD': return ev(withField(n.item, n.field));
      case 'TERM': case 'PHRASE': {
        const f = n.field || 'any';
        const literalStar = n.op === 'TERM' && n.wildcard && !wildcards;
        const vs = literalStar ? [tokenize(n.value + '*').map((t) => t.k)] : variants(n.value);
        const at: Place[] = [];
        for (const seq of vs) if (seq.length) for (const w of seqIn(f, seq, n.op === 'TERM' && n.wildcard && wildcards)) if (at.length < 3 && !at.some((x) => x.line === w.line && x.start === w.start)) at.push(w);
        const ok = at.length > 0;
        hits.push({ term: n.op === 'PHRASE' ? `"${n.value}"` : n.value + (n.wildcard ? '*' : ''), field: f, matched: ok, expanded: vs.length > 1, at, ...(literalStar ? { note: 'wildcard not supported by this system: * kept as part of the term' } : {}), ...(!ok ? { why: f === 'any' ? 'not in the visible resume text' : `not in the ${f} field` } : {}) });
        return ok;
      }
    }
    return false;
  };
  const result = ev(ast);
  return { match: result, terms: hits };
}
// The line that holds tokens i..j of a field, and their span within that line.
function where(fieldIdx: FieldIndex, i: number, j: number): Place {
  const [s] = fieldIdx.spans[i], [, e] = fieldIdx.spans[j];
  const ls = fieldIdx.text.lastIndexOf('\n', s - 1) + 1; const le = fieldIdx.text.indexOf('\n', e);
  return { line: fieldIdx.text.slice(ls, le < 0 ? undefined : le), start: s - ls, end: e - ls };
}

function withField(n: Query, field: Field): Query {
  if (n.op === 'TERM' || n.op === 'PHRASE') return { ...n, field };
  if (n.op === 'NOT' || n.op === 'FIELD') return { ...n, item: withField(n.item, field) };
  return { ...n, items: n.items.map((x) => withField(x, field)) };
}

export function runQuery(q: string, index: SearchIndex, opts?: Omit<SearchOptions, 'wildcards'> & { operators?: string[] | null }) {
  try {
    const { ast, warnings } = parseBoolean(q);
    const wildcards = !opts?.operators || opts.operators.includes('*');
    if (!wildcards && /\*/.test(q)) warnings.push({ code: 'no_wildcard', message: 'The selected system\'s documented syntax has no * wildcard, so * is treated as part of the term.' });
    return { ok: true, query: q, warnings, ...evaluate(ast, index, { ...opts, wildcards }) };
  }
  catch (e) { if (e instanceof BooleanSyntaxError) return { ok: false, query: q, error: e.message, pos: e.pos }; throw e; }
}
