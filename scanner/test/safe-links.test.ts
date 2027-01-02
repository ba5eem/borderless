// Every address a link gets goes through safeUrl (#577): job boards, search results and answers of an AI are written by
// others, and `javascript:`, `data:` or the address of another app must not become a link. This reads the code of web/ and
// finds the links whose address is neither written there nor checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { safeUrl } from '../../web/dom.ts';

const WEB = new URL('../../web/', import.meta.url);
const files = fs.readdirSync(WEB, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.startsWith('vendor/')).sort();

/** What gives a link that is safe by itself: each says why. */
const MAKES_SAFE: Record<string, string> = {
  safeUrl: 'it is the check',
  linkOf: 'web/links.ts: safeUrl of what the server sent',
  resolveLink: 'web/links.ts: linkOf, after asking the server',
  issueLink: 'web/report.ts: always begins with https://github.com/',
  'URL.createObjectURL': 'a file made here, to download',
};
/** Links that are fine for a reason this cannot see. */
const KNOWN: Record<string, string> = {
  'paper.ts: l.href': 'linksIn (resume-file.ts) finds only http(s) and e-mail addresses, and writes mailto: itself',
  'apply/ui.ts: href': 'showSteps gets it from its callers below it, which hand over the safeUrl of the role',
};

const FIXED = /^(?:#|\/(?!\/)|https?:\/\/[\w.-]+\/|mailto:)/;
/** The place where a name gets its value, as near as it can be: the last `const` of that name whose block is around the use. */
function valueOf(use: ts.Identifier): ts.Expression | null {
  let best: ts.VariableDeclaration | null = null;
  const look = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === use.text && n.pos < use.pos) {
      let block: ts.Node = n;
      while (!ts.isBlock(block) && !ts.isSourceFile(block)) block = block.parent;
      if (use.pos >= block.pos && use.end <= block.end && (ts.getCombinedNodeFlags(n) & ts.NodeFlags.Const)) best = n;
    }
    ts.forEachChild(n, look);
  };
  look(use.getSourceFile());
  return (best as ts.VariableDeclaration | null)?.initializer ?? null;
}
const text = (e: ts.Expression) => e.getText().replace(/\s+/g, ' ');
const constants = new Map(files.flatMap((f) => [...fs.readFileSync(new URL(f, WEB), 'utf8').matchAll(/^export const (\w+) = '([^']*)';/gm)].map((m) => [m[1], m[2]] as const)));
function safe(e: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isAwaitExpression(e)) return safe(e.expression);
  if (ts.isStringLiteralLike(e)) return FIXED.test(e.text) || FIXED.test(`${e.text}/`);
  if (e.kind === ts.SyntaxKind.NullKeyword) return true;
  if (ts.isTemplateExpression(e)) return FIXED.test(e.head.text);
  if (ts.isConditionalExpression(e)) return (safe(e.whenTrue) || askedBefore(e.whenTrue, e)) && safe(e.whenFalse);
  if (ts.isBinaryExpression(e)) return e.operatorToken.kind === ts.SyntaxKind.PlusToken ? safe(e.left) : e.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? safe(e.right) : safe(e.left) && safe(e.right);
  if (ts.isCallExpression(e)) return text(e.expression) in MAKES_SAFE;
  if (ts.isIdentifier(e)) { const from = valueOf(e), fixed = constants.get(e.text); return from ? safe(from) : fixed !== undefined && FIXED.test(fixed); }
  return false;
}
/** `safeUrl(x) ? … x … : …`: it was checked on the way here. */
function askedBefore(e: ts.Expression, from: ts.Node = e): boolean {
  for (let n: ts.Node = from; n.parent; n = n.parent) {
    const p = n.parent, test = ts.isConditionalExpression(p) && p.whenTrue === n ? p.condition : ts.isBinaryExpression(p) && p.right === n && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ? p.left : null;
    if (test && text(test).startsWith(`safeUrl(${text(e)})`) && !text(test).includes('||')) return true;
  }
  return false;
}
/** The links of one file whose address nothing vouches for, as "file: expression". */
function unchecked(name: string, source: string): string[] {
  const out: string[] = [], file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const take = (e: ts.Expression) => { if (!safe(e) && !askedBefore(e)) out.push(`${name}: ${text(e)}`); };
  const look = (n: ts.Node) => {
    if (ts.isCallExpression(n) && text(n.expression) === 'h' && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0]) && n.arguments[0].text === 'a' && n.arguments[1] && ts.isObjectLiteralExpression(n.arguments[1])) {
      for (const p of n.arguments[1].properties) {
        if (ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === 'href') take(p.initializer);
        else if (ts.isShorthandPropertyAssignment(p) && p.name.text === 'href') take(p.name);
      }
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left) && n.left.name.text === 'href') take(n.right);
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'setAttribute' && n.arguments[0]?.getText().slice(1, -1) === 'href' && n.arguments[1]) take(n.arguments[1]);
    if (ts.isCallExpression(n) && text(n.expression) === 'window.open' && n.arguments[0] && n.arguments[0].getText() !== "'about:blank'") take(n.arguments[0]);
    ts.forEachChild(n, look);
  };
  look(file);
  return out;
}

test('no link of the app gets an address that nothing checked (#577)', () => {
  const found = files.flatMap((f) => unchecked(f, fs.readFileSync(new URL(f, WEB), 'utf8')));
  assert.deepEqual([...new Set(found)].filter((x) => !(x in KNOWN)), [], 'put it through safeUrl() or ext() of web/dom.ts');
  assert.deepEqual(Object.keys(KNOWN).filter((x) => !found.includes(x)), [], 'an exception whose link is gone');
});

test('that test sees what it is for', () => {
  const at = (code: string) => unchecked('x.ts', code);
  for (const bad of ["h('a', { href: job.url }, 'x')", "h('a', { class: 'b', 'href': j.url })", "const u = job.url; h('a', { href: u })", "h('a', { href })", 'a.href = p.termsUrl', "a.setAttribute('href', x.y)", 'window.open(job.url)',
    "safeUrl(a.url) ? h('a', { href: b.url }) : null", "safeUrl(a.url) ? null : h('a', { href: a.url })", "h('a', { href: safeUrl(a.url) ?? a.url })", 'h(\'a\', { href: `${base}/x` })', "h('a', { href: 'javascript:alert(1)' })", "let u = safeUrl(a); u = b; h('a', { href: u })"]) assert.equal(at(bad).length, 1, bad);
  for (const ok of ["h('a', { href: safeUrl(job.url) })", "const u = safeUrl(j.url); u ? h('a', { href: u }) : null", "safeUrl(j.url) ? h('a', { href: j.url }) : j.title", "h('a', { href: '/privacy' })", 'h(\'a\', { href: `/api/postings/${id}` })', "h('link', { rel: 'stylesheet', href })",
    "h('a', { href: on ? '#x' : null })"]) assert.deepEqual(at(ok), [], ok);
});

test('safeUrl lets through web addresses only', () => {
  for (const u of ['javascript:alert(1)', 'data:text/html,x', ' https://x.test', 'vscode://file/x', '//x.test', 'httpsx://x.test', '', null, 5]) assert.equal(safeUrl(u), null, String(u));
  assert.equal(safeUrl('HTTPS://x.test/a'), 'HTTPS://x.test/a');
});
