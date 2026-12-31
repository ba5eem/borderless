// Minimal, safe XML parser for OOXML parts.
// - Rejects DOCTYPE / ENTITY declarations (defends against entity expansion and XXE).
// - Decodes only the five predefined entities and numeric character references.
// - Produces a light element tree: { name, attrs, children: (element|string)[] }.
// - Never loads external resources.

/** One element: its name, attributes and children, which are elements or text. */
export interface XmlNode { name: string; attrs: Record<string, string | undefined>; children: (XmlNode | string)[] }

const PREDEF: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) return '�';
      try { return String.fromCodePoint(cp); } catch { return '�'; }
    }
    return Object.prototype.hasOwnProperty.call(PREDEF, e) ? PREDEF[e] : m;
  });
}

export class XmlError extends Error {}

export function parseXml(src: string, { maxNodes = 2_000_000 } = {}) {
  if (/<!DOCTYPE/i.test(src) || /<!ENTITY/i.test(src)) throw new XmlError('XML DOCTYPE/ENTITY declarations are not allowed');
  const root: XmlNode = { name: '#document', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;
  let nodes = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { pushText(src.slice(i)); break; }
    if (lt > i) pushText(src.slice(i, lt));
    if (src.startsWith('<?', lt)) { const e = src.indexOf('?>', lt); if (e < 0) throw new XmlError('Unterminated PI'); i = e + 2; continue; }
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt); if (e < 0) throw new XmlError('Unterminated comment'); i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt); if (e < 0) throw new XmlError('Unterminated CDATA'); top().children.push(src.slice(lt + 9, e)); i = e + 3; continue; }
    const gt = findTagEnd(src, lt);
    if (gt < 0) throw new XmlError('Unterminated tag');
    const raw = src.slice(lt + 1, gt);
    if (raw[0] === '/') {
      const name = raw.slice(1).trim();
      if (stack.length < 2) throw new XmlError('Unbalanced close tag ' + name);
      const cur = stack.pop()!;
      if (cur.name !== name) throw new XmlError(`Mismatched tag ${cur.name} vs ${name}`);
    } else {
      const selfClose = raw.endsWith('/');
      const body = selfClose ? raw.slice(0, -1) : raw;
      const m = /^([^\s/>]+)/.exec(body);
      if (!m) throw new XmlError('Bad tag');
      const el: XmlNode = { name: m[1], attrs: parseAttrs(body.slice(m[1].length)), children: [] };
      if (++nodes > maxNodes) throw new XmlError('XML too large');
      top().children.push(el);
      if (!selfClose) stack.push(el);
    }
    i = gt + 1;
  }
  if (stack.length !== 1) throw new XmlError('Unclosed tags');
  return root;
  function top() { return stack[stack.length - 1]; }
  function pushText(t: string) { if (t) top().children.push(decodeEntities(t)); }
}

function findTagEnd(src: string, from: number) {
  let q: string | null = null;
  for (let j = from + 1; j < src.length; j++) {
    const c = src[j];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') return j;
  }
  return -1;
}

function parseAttrs(s: string) {
  const attrs: XmlNode['attrs'] = {};
  const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) attrs[m[1]] = decodeEntities(m[3] ?? m[4] ?? '');
  return attrs;
}

// Helpers
export function children(el: Pick<XmlNode, 'children'>, name?: string): XmlNode[] { return el.children.filter((c): c is XmlNode => typeof c !== 'string' && (!name || c.name === name)); }
export function child(el: Pick<XmlNode, 'children'>, name: string): XmlNode | null { return el.children.find((c): c is XmlNode => typeof c !== 'string' && c.name === name) || null; }
export function* walk(el: XmlNode): Generator<XmlNode> { yield el; for (const c of el.children) if (typeof c !== 'string') yield* walk(c); }
export function find(el: XmlNode, name: string): XmlNode | null { for (const e of walk(el)) if (e.name === name) return e; return null; }
export function findAll(el: XmlNode, name: string): XmlNode[] { const out: XmlNode[] = []; for (const e of walk(el)) if (e.name === name) out.push(e); return out; }
export function textOf(el: XmlNode): string { let s = ''; for (const c of el.children) s += typeof c === 'string' ? c : textOf(c); return s; }
