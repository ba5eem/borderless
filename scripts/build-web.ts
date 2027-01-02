#!/usr/bin/env node
// Builds the web app: web/ -> dist/web/, which is what the server serves. Browsers do not run
// TypeScript, so each .ts file becomes the .js file of the same name with its types taken out,
// and './x.ts' in an import becomes './x.js', at the address it has in web/. The app's own modules
// are then also joined into a few files in js/ (bundleApp), which is what index.html loads; the plain pages,
// the workers and the tests use the single modules. Everything else is copied as it is. Types are not
// checked here (npm run typecheck does that), so it takes a few seconds.
//
//   node scripts/build-web.ts           one build
//   node scripts/build-web.ts --watch   builds again whenever a file in web/ changes

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import type { CompilerOptions } from 'typescript';
import type { Metafile, Plugin } from 'esbuild';

const root = path.join(import.meta.dirname, '..');
const need = createRequire(path.join(root, 'scanner', 'package.json'));
const ts = need('typescript') as typeof import('typescript');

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

/** Files that run before the page paints, as classic scripts: the compiler would end them with an `export {}` that stops them. */
const CLASSIC = new Set(['theme.js']);

/** Whether this JavaScript imports a TypeScript file, going by its imports and not by what its comments and texts say (#367). */
export function importsTs(src: string) {
  return ts.preProcessFile(src, true, true).importedFiles.some((f) => /^\.{1,2}\/.*\.ts$/.test(f.fileName));
}

/** Whether a source leaves nothing behind for a browser to load: only types, and nothing that runs. */
function onlyTypes(src: string, file: string) {
  return ts.createSourceFile(file, src, ts.ScriptTarget.ES2023).statements.every((s) => ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s)
    || (ts.isImportDeclaration(s) && !!s.importClause?.isTypeOnly) || (ts.isExportDeclaration(s) && (s.isTypeOnly || (!s.moduleSpecifier && !!s.exportClause && ts.isNamedExports(s.exportClause) && !s.exportClause.elements.length))));
}

const APP_TAG = '<script type="module" src="boot.js"></script>';
/** boot.ts loads one of these; index.html names both, each for its own screens, so that one comes with the page. */
const LAYOUTS = ['desktop.js', 'mobile.js'];
/** The layouts as the page asks for them before they are joined. */
const LAYOUT_TAG = /<link rel="modulepreload" href="(\w+\.js)"( media="[^"]*")?>/g;
/** The modules the first visit loads, with the desktop layout and with the phone's. */
interface First { first: string[]; phone: string[] }

/** For the bundler: other people's libraries and the files a module names keep their addresses. `also`: what a module brings along (together). */
function addresses(dir: string, also?: { along(module: string): string[]; set(name: string): string[] }): Plugin {
  const at = (file: string) => `/${path.relative(dir, file).split(path.sep).join('/')}`;
  return {
    name: 'addresses',
    setup(b) {
      // Other people's libraries stay whole, at the address they have.
      b.onResolve({ filter: /\/vendor\// }, (a) => {
        const file = at(path.resolve(a.resolveDir, a.path));
        return /^\/vendor\/ats\//.test(file) ? null : { path: file, external: true };
      });
      b.onResolve({ filter: /^together:/ }, (a) => ({ path: a.path, namespace: 'together' }));
      b.onLoad({ filter: /./, namespace: 'together' }, (a) => ({ loader: 'js', resolveDir: dir, contents: (also?.set(a.path) ?? []).map((m) => `import ${JSON.stringify(`./${m}`)};\n`).join('') }));
      // A module that names a file beside it (a worker, a font) means beside the module, not beside js/.
      b.onLoad({ filter: /\.js$/ }, (a) => ({ loader: 'js', contents: fs.readFileSync(a.path, 'utf8').replaceAll('import.meta.url', `new URL(${JSON.stringify(at(a.path))}, import.meta.url).href`)
        + (also?.along(at(a.path).slice(1)) ?? []).map((x) => `\nimport ${JSON.stringify(x)};`).join('') }));
    },
  };
}

/** The free scanners: each page's script, and the scanner's worker, which keeps its address. */
const SOLO = ['ats-page.js', 'disc-page.js'], WORKER = 'ats-worker.js';
/**
 * Joins the script of each free scanner into a few files of its own, apart from the app's, so that a page somebody
 * opens from a link asks for a handful of files and none of the app. Its worker becomes one file where it was: it is
 * some sixty modules, which would be asked for one after the other.
 */
async function bundleSolo(dir: string) {
  const { build } = need('esbuild') as typeof import('esbuild');
  const there = (f: string) => fs.existsSync(path.join(dir, f)), entries = SOLO.filter(there);
  const options = { absWorkingDir: dir, bundle: true, format: 'esm', target: 'es2023', minifyWhitespace: true, minifySyntax: true, metafile: true, logLevel: 'silent' } as const;
  if (there(WORKER)) await build({ ...options, entryPoints: [WORKER], outfile: path.join(dir, WORKER), allowOverwrite: true, external: ['./vendor/pdfjs/*'] });
  if (!entries.length) return;
  const { metafile } = await build({ ...options, entryPoints: entries, outdir: path.join(dir, 'js', 'scan'), entryNames: '[name]-[hash]', chunkNames: '[name]-[hash]', splitting: true, plugins: [addresses(dir)] });
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.html'))) {
    const page = path.join(dir, f), html = fs.readFileSync(page, 'utf8'), entry = entries.find((e) => html.includes(`<script type="module" src="${e}"></script>`)), main = entry && fileOf(metafile, entry);
    if (main) fs.writeFileSync(page, html.replace(`<script type="module" src="${entry}"></script>`, [...loads(metafile, main).map((x) => `<link rel="modulepreload" href="${x}">`), `<script type="module" src="${main}"></script>`].join('\n')));
  }
}

/**
 * Joins the app's modules into a few files in js/ (#346, #530), so that a first visit asks for a handful
 * of files and not for every module. Each name holds a hash of what is in the file, so a browser may keep it
 * for good. What is loaded on demand (import()) stays in files of its own, and what only the owner may see in js/owner/.
 * The names of functions are kept, so an error still says where it was. index.html then names these files.
 */
async function bundleApp(dir: string): Promise<First> {
  const page = path.join(dir, 'index.html');
  const html = fs.existsSync(page) && fs.existsSync(path.join(dir, 'boot.js')) ? fs.readFileSync(page, 'utf8') : '';
  if (!html.includes(APP_TAG)) return { first: [], phone: [] };
  const { build } = need('esbuild') as typeof import('esbuild');
  /** What a module has to bring along beside its own imports, and the modules of each such set. */
  let along = new Map<string, string[]>(), sets = new Map<string, string[]>();
  const fix = addresses(dir, { along: (m) => along.get(m) ?? [], set: (name) => sets.get(name) ?? [] });
  const owner = fs.existsSync(path.join(dir, 'owner')) ? fs.readdirSync(path.join(dir, 'owner')).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, 'owner', f)) : [];
  const bundle = (write: boolean) => build({
    absWorkingDir: dir, entryPoints: [path.join(dir, 'boot.js'), ...owner], outbase: dir, outdir: path.join(dir, 'js'),
    entryNames: '[dir]/[name]-[hash]', chunkNames: '[name]-[hash]', bundle: true, splitting: true, format: 'esm', target: 'es2023',
    minifyWhitespace: true, minifySyntax: true, metafile: true, logLevel: 'silent', plugins: [fix], write,
  });
  // The bundler makes one file for each different set of pages and popups that need a module: with dozens of popups, dozens of
  // files that the first visit all needs (#530). So whoever needs one module of the first visit asks for all of them, which
  // are there already, and they become one file.
  ({ along, sets } = together((await bundle(false)).metafile));
  const { metafile } = await bundle(true);
  const out = metafile.outputs;
  for (const [file, o] of Object.entries(out)) {
    const leak = Object.entries(o.inputs).find(([i, x]) => i.startsWith('owner/') && x.bytesInOutput > 0);
    if (leak && !file.startsWith('js/owner/')) throw new Error(`${leak[0]}: the owner's code would be in ${file}, which everyone may read`);
  }
  const app = fileOf(metafile, 'boot.js');
  if (!app) throw new Error('The build has no boot.js');
  const first = [app, ...loads(metafile, app)];
  const more = (layout: string) => { const f = fileOf(metafile, layout); return f ? [f, ...loads(metafile, f)].filter((x) => !first.includes(x)) : []; };
  const link = (f: string, media = '') => `<link rel="modulepreload" href="${f}"${media}>`;
  fs.writeFileSync(page, html
    .replace(LAYOUT_TAG, (_, layout: string, media = '') => more(layout).map((f) => link(f, media)).join('\n'))
    .replace(APP_TAG, [...first.slice(1).map((f) => link(f)), `<script type="module" src="${app}"></script>`].join('\n')));
  const modules = (layout: string) => [...first, ...more(layout)].flatMap((f) => Object.keys(outputOf(metafile, f).inputs)).filter((m) => !m.startsWith('together:')).sort();
  return { first: modules('desktop.js'), phone: modules('mobile.js') };
}
/**
 * Which modules are to end in one file: those that every first visit loads, and those one layout loads and some popup needs
 * too. Each page or popup that needs one of a set then asks for the whole set.
 */
function together(m: Metafile) {
  const reach = (from: string): Set<string> => {
    const seen = new Set([from]);
    for (const f of seen) for (const i of m.inputs[f]?.imports ?? []) if (i.kind === 'import-statement' && !i.external) seen.add(i.path);
    return seen;
  };
  const starts = new Set(Object.values(m.outputs).flatMap((o) => o.entryPoint ?? []));
  const needs = new Map([...starts].map((e) => [e, reach(e)]));
  const of = (start: string) => needs.get(start) ?? new Set<string>(), boot = of('boot.js'), wide = of('desktop.js'), narrow = of('mobile.js');
  const core = new Set([...boot, ...[...wide].filter((x) => narrow.has(x))]);
  const others = [...needs].filter(([e]) => !LAYOUTS.includes(e)).map(([, r]) => r);
  const shared = (r: Set<string>) => [...r].filter((x) => !core.has(x) && !starts.has(x) && others.some((o) => o.has(x)));
  const along = new Map<string, string[]>(), sets = new Map<string, string[]>();
  for (const [name, list] of [['together:core', [...core]], ['together:desktop', shared(wide)], ['together:phone', shared(narrow)]] as [string, string[]][]) {
    if (list.length < 2) continue;
    sets.set(name, list);
    for (const [e, r] of needs) if (list.some((x) => r.has(x))) along.set(e, [...(along.get(e) ?? []), name]);
  }
  return { along, sets };
}
const fileOf = (m: Metafile, entry: string) => Object.entries(m.outputs).find(([, o]) => o.entryPoint === entry)?.[0];
function outputOf(m: Metafile, file: string) { const o = m.outputs[file]; if (!o) throw new Error(`The build has no ${file}`); return o; }
/** The files in js/ that one of them needs before it runs. */
function loads(m: Metafile, file: string): string[] {
  const seen = new Set([file]);
  for (const f of seen) for (const i of outputOf(m, f).imports) if (i.kind === 'import-statement' && !i.external) seen.add(i.path);
  return [...seen].slice(1);
}

const AI_DIR = 'ai-infrastructure';
/**
 * /ai-infrastructure is joined from a file for each section (#593), so that work on one part never touches another's text.
 * sections.json has their order; each one's address is its anchor, which is the file's name.
 */
function joinSections(from: string, to: string) {
  const dir = path.join(from, AI_DIR), page = path.join(to, `${AI_DIR}.html`);
  if (!fs.existsSync(dir)) return;
  const list = JSON.parse(fs.readFileSync(path.join(dir, 'sections.json'), 'utf8')) as { anchor: string; name: string }[];
  const jump = `<nav class="jump" aria-label="On this page">\n${list.map((s) => `    <a href="#${s.anchor}">${s.name}</a>`).join('\n')}\n  </nav>`;
  const mark = '<!-- sections -->', html = fs.readFileSync(page, 'utf8');
  if (!html.includes(mark)) throw new Error(`${AI_DIR}.html has no ${mark}`);
  fs.writeFileSync(page, html.replace(mark, () => [jump, ...list.map((s) => fs.readFileSync(path.join(dir, `${s.anchor}.html`), 'utf8').trimEnd())].join('\n\n')));
}

/** Puts the new build in the place of the last one. A running server finds the old files or the new ones: the place is empty only between two renames (#364). */
function swap(next: string, to: string) {
  const last = `${to}.last`;
  fs.rmSync(last, { recursive: true, force: true });
  let had = true;
  try { fs.renameSync(to, last); } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err; had = false; }
  try { fs.renameSync(next, to); } catch (err) { if (had) fs.renameSync(last, to); throw err; }
  fs.rmSync(last, { recursive: true, force: true });
}

/** Builds `from` into `to`. The last good build stays in place until the new one is complete. `first` and `phone`: the modules the first visit loads on a desktop and on a phone. */
export async function buildWeb({ from = path.join(root, 'web'), to = path.join(root, 'dist', 'web') } = {}) {
  const next = `${to}.next`;
  fs.rmSync(next, { recursive: true, force: true });
  let files = 0, first: First;
  try {
    for (const e of fs.readdirSync(from, { withFileTypes: true, recursive: true })) {
      if (!e.isFile() || e.name.endsWith('.d.ts')) continue;
      const full = path.join(e.parentPath, e.name), rel = path.relative(from, full);
      if (rel.startsWith(AI_DIR + path.sep)) continue; // joined into one page below
      const isTs = rel.endsWith('.ts');
      // JavaScript that imports no TypeScript, the classic scripts and all JavaScript in vendor/ go out as written.
      const code = isTs || (rel.endsWith('.js') && !CLASSIC.has(rel) && !rel.startsWith(`vendor${path.sep}`)) ? fs.readFileSync(full, 'utf8') : null;
      if (code !== null && isTs && e.name === 'types.ts') {
        // The server answers 404 for it, so nothing that runs may be in it (#367).
        if (!onlyTypes(code, rel)) throw new Error(`${rel}: a types.ts holds types only, because browsers never get it; put what runs in another file`);
        continue;
      }
      const out = path.join(next, rel);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      if (code !== null && (isTs || importsTs(code))) fs.writeFileSync(out.replace(/\.ts$/, '.js'), strip(code, rel));
      else fs.copyFileSync(full, out);
      files++;
    }
    joinSections(from, next);
    first = await bundleApp(next);
    await bundleSolo(next);
  } catch (err) { fs.rmSync(next, { recursive: true, force: true }); throw err; }
  swap(next, to);
  return { files, ...first };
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
