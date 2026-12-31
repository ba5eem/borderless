#!/usr/bin/env node
// Builds the web app: web/ -> dist/web/, which is what the server serves. Browsers do not run
// TypeScript, so each .ts file becomes the .js file of the same name with its types taken out,
// and './x.ts' in an import becomes './x.js'. Nothing is bundled or minified: the modules and
// their addresses are the ones in web/. Everything else is copied as it is. Types are not checked
// here (npm run typecheck does that), so it takes about a second.
//
//   node scripts/build-web.ts           one build
//   node scripts/build-web.ts --watch   builds again whenever a file in web/ changes

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { CompilerOptions } from 'typescript';

const root = path.join(import.meta.dirname, '..');
const ts = createRequire(path.join(root, 'scanner', 'package.json'))('typescript') as typeof import('typescript');

const OPTIONS: CompilerOptions = {
  target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, moduleDetection: ts.ModuleDetectionKind.Force,
  verbatimModuleSyntax: true, erasableSyntaxOnly: true, rewriteRelativeImportExtensions: true, allowJs: true,
};

/** One source file's JavaScript. Throws on a syntax error, and on an import TypeScript cannot rewrite. */
export function strip(src: string, file: string, options = OPTIONS) {
  const { outputText, diagnostics } = ts.transpileModule(src, { fileName: file, compilerOptions: options, reportDiagnostics: true });
  const bad = diagnostics?.find((d) => d.category === ts.DiagnosticCategory.Error);
  if (bad) {
    const at = bad.file && bad.start !== undefined ? `:${bad.file.getLineAndCharacterOfPosition(bad.start).line + 1}` : '';
    throw new Error(`${file}${at}: ${ts.flattenDiagnosticMessageText(bad.messageText, ' ')}`);
  }
  const left = /(?:from|import)\s*\(?\s*(['"`])(\.[^'"`\n]*\.ts)\1/.exec(outputText);
  if (left) throw new Error(`${file}: the import of ${left[2]} was not turned into .js; write it as a plain string`);
  return outputText;
}

/** Builds `from` into `to`. The last good build stays in place until the new one is complete. */
export async function buildWeb({ from = path.join(root, 'web'), to = path.join(root, 'dist', 'web') } = {}) {
  const next = `${to}.next`;
  fs.rmSync(next, { recursive: true, force: true });
  let files = 0;
  try {
    for (const e of fs.readdirSync(from, { withFileTypes: true, recursive: true })) {
      if (!e.isFile() || e.name.endsWith('.d.ts')) continue;
      const full = path.join(e.parentPath, e.name), rel = path.relative(from, full);
      // Types only: they leave nothing behind for a browser to load.
      if (e.name === 'types.ts') continue;
      const out = path.join(next, rel);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      // JavaScript that imports no TypeScript, and all of it in vendor/, goes out as written. theme.js must: it is a classic
      // script, and the compiler would end it with an `export {}` that stops it.
      const code = rel.endsWith('.ts') || (rel.endsWith('.js') && !rel.startsWith(`vendor${path.sep}`)) ? fs.readFileSync(full, 'utf8') : null;
      if (code !== null && (rel.endsWith('.ts') || /\.ts['"`]/.test(code))) fs.writeFileSync(out.replace(/\.ts$/, '.js'), strip(code, rel));
      else fs.copyFileSync(full, out);
      files++;
    }
  } catch (err) { fs.rmSync(next, { recursive: true, force: true }); throw err; }
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(next, to);
  return { files };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = async () => {
    const t = Date.now();
    const { files } = await buildWeb();
    console.log(`dist/web: ${files} files in ${Date.now() - t} ms`);
  };
  await run();
  if (process.argv.includes('--watch')) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    fs.watch(path.join(root, 'web'), { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => run().catch((err) => console.error(err.message)), 100);
    });
    console.log('Watching web/');
  }
}
