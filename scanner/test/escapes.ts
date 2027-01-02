// Counts where the code tells the type checker to trust it: `x!` and `as unknown as` (#546). typescript-only.test.ts keeps
// the numbers from growing. `node test/escapes.ts` in scanner/ prints them, and `node test/escapes.ts list` where each one is.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const ROOT = new URL('../../', import.meta.url);
/** The code that is counted, by the start of its path. Not the tests, not other people's code, not iOS (on pause). */
export const PRODUCT = { web: /^web\/(?!vendor\/)/, server: /^scanner\/src\//, extension: /^extension\//, tools: /^(?:scripts|mcp|\.github\/scripts|scanner\/(?:loop|evals|verify|vendor-[^/]+$))/ };
export type Part = keyof typeof PRODUCT;
export interface Escape { kind: 'bang' | 'double'; file: string; line: number; text: string }

/** Every `x!` and `x as unknown as Y` in a source text, found by the parser: a "!" in a text or a comment does not count. */
export function escapesIn(file: string, source: string): Escape[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true), out: Escape[] = [];
  const see = (n: ts.Node) => {
    const double = ts.isAsExpression(n) && n.type.kind !== ts.SyntaxKind.UnknownKeyword && ts.isAsExpression(n.expression) && n.expression.type.kind === ts.SyntaxKind.UnknownKeyword;
    if (double || ts.isNonNullExpression(n)) out.push({ kind: double ? 'double' : 'bang', file, line: tree.getLineAndCharacterOfPosition(n.end).line + 1, text: n.getText().replace(/\s+/g, ' ').slice(-80) });
    ts.forEachChild(n, see);
  };
  see(tree);
  return out;
}
export function escapes(files: string[]): Record<Part, Escape[]> {
  const of = (p: Part) => files.filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && PRODUCT[p].test(f)).flatMap((f) => escapesIn(f, fs.readFileSync(new URL(f, ROOT), 'utf8')));
  return { web: of('web'), server: of('server'), extension: of('extension'), tools: of('tools') };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  const all = escapes([...new Set(files)].filter((f) => fs.existsSync(new URL(f, ROOT))));
  for (const [part, list] of Object.entries(all)) {
    console.log(`${part}: { bang: ${list.filter((e) => e.kind === 'bang').length}, double: ${list.filter((e) => e.kind === 'double').length} },`);
    if (process.argv[2] === 'list') for (const e of list) console.log(`  ${e.file}:${e.line}  ${e.text}`);
  }
}
