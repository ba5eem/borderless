import { tokenKey, foldQuotes } from './normalize.ts';
import type { Token } from '../types.ts';

// Technical-aware tokenizer. Keeps C++, C#, F#, .NET, Node.js, CI/CD, TCP/IP, R&D,
// AT&T as single tokens, but splits ordinary slash/ampersand compounds
// (React/Redux -> React, Redux) so that "Java" never matches inside "JavaScript".
const TOKEN_RE = /\.?[A-Za-z0-9À-ɏͰ-ϿЀ-ӿ](?:[A-Za-z0-9À-ɏͰ-ϿЀ-ӿ+#]|['’.\-/&](?=[A-Za-z0-9À-ɏͰ-ϿЀ-ӿ]))*[+#]*/g;

export const KEEP_COMPOUNDS = new Set([
  'ci/cd', 'tcp/ip', 'pl/sql', 'a/b', 'i/o', 'b2b/b2c', 'r&d', 'p&l', 'm&a', 'at&t', 'q&a', 'b&w', 's&p', 'ui/ux', 'ux/ui', 'h&s', 'o&m', 'ehs/h&s', 'c/c++', 'pl/pgsql', 'ci/ct', 'cd/ci', 'tb/day', 'p/e', 'ar/ap', 'a/r', 'a/p', 'm/s', 'w/o', 'n/a', 'b&o', 'l&d', 't&e', 'e&o', 'hr/payroll', 'os/2', 'ms/ds', 'oop/ood', 'ec/ec', 'pc/sc', 'gov/mil', 'aa/eeo', '24/7', 'tb/s',
]);

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(text))) {
    let t = m[0];
    let start = m.index;
    // Leading '.' only meaningful for .NET-style tokens
    if (t[0] === '.' && !/^\.(net|js|ts|py|io|ai)\b/i.test(t)) { t = t.slice(1); start += 1; }
    pushSplit(out, t, start);
  }
  for (let i = 0; i < out.length; i++) out[i].i = i;
  return out;
}

function pushSplit(out: Token[], t: string, start: number) {
  const low = foldQuotes(t).toLowerCase();
  if ((t.includes('/') || t.includes('&')) && !KEEP_COMPOUNDS.has(low)) {
    const re = /[^/&]+/g; let m;
    while ((m = re.exec(t))) pushSplit(out, m[0], start + m.index);
    return;
  }
  // "word." inside token like "Python.Experienced" is left as-is (rare); trailing dots are excluded by regex.
  out.push({ t, k: tokenKey(t), start, end: start + t.length });
}

// Split text into sentences/clauses while being careful with abbreviations and versions.
export function splitSentences(text: string) {
  const out: { text: string; start: number }[] = [];
  const re = /[^.!?;\n]+(?:[.!?](?=\s|$)|;|\n|$)/g;
  let m;
  const ABBR = /\b(?:e\.g|i\.e|etc|vs|Inc|Ltd|Co|Corp|Jr|Sr|Dr|Mr|Ms|Mrs|St|No|approx|U\.S|U\.K|Ph\.D|B\.S|M\.S|B\.A|M\.A)\.$/i;
  let buf = ''; let bufStart = 0;
  while ((m = re.exec(text))) {
    if (!m[0]) { re.lastIndex++; continue; }
    if (!buf) bufStart = m.index;
    buf += m[0];
    if (ABBR.test(buf.trimEnd()) && m[0].endsWith('.')) continue;
    if (buf.trim()) out.push({ text: buf.trim(), start: bufStart + (buf.length - buf.trimStart().length) });
    buf = '';
  }
  if (buf.trim()) out.push({ text: buf.trim(), start: bufStart });
  return out;
}

export function words(text: string): string[] { return (text.match(/[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ'’-]*/g) || []); }
