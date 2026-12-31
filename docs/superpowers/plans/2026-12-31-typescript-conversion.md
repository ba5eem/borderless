# TypeScript Conversion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** All first-party JavaScript in the server and the web app becomes strict TypeScript, with no change in what the app does.

**Architecture:** Node 22 runs the server's `.ts` files directly, so the server gets no build. Browsers cannot, so `web/` gets a small build that strips the types file by file into `dist/web/` (no bundling: same modules, same URLs) and the server serves that. Files move in batches, from the modules nothing depends on up to `app.ts`, one pull request per batch, and each batch lands fully strict.

**Tech Stack:** TypeScript 5.9.3 (checker, and `ts.transpileModule` for the web build), Node ≥ 22.18 type stripping, `node:test`, Playwright journeys.

**Spec:** none; this follows the sizing done in the conversation on 2026-12-31. The decisions are under Global Constraints.

## Size

Strict compiler errors in the current code, per batch. Fixing one type often clears many errors and reveals a few new ones, so this ranks the batches and does not count edits.

| Task / PR | What | Files | Lines | Strict errors |
|---|---|---|---|---|
| 1 | Build, type check, Node 22 floor. No file converted | – | – | – |
| 2 | Shared rules, used by server and browser | 7 | 1,119 | 174 |
| 3 | Server base | 13 | 1,452 | 200 |
| 4 | Server scanning | 7 | 1,770 | 278 |
| 5 | Server API and entry points | 8 | 3,422 | 567 |
| 6 | Web base | 37 | 3,742 | 887 |
| 7 | Web AI and research | 20 | 3,090 | 915 |
| 8 | Web features | 25 | 5,047 | 1,425 |
| 9 | Web shell: app, phone, admin, games, maps | 16 | 4,597 | 1,923 |
| 10 | Tests, loops, evals (optional), docs, clean-up | ~65 | ~9,500 | ~2,200 |

Good stopping points: after Task 5 (typed server and shared rules) and after Task 9 (typed app).

## What was tried first

On a scratch copy, with every first-party file in `web/` and `scanner/src/` renamed to `.ts`:

- Node 22.24 imported the server and its `web/*.ts` imports without a flag, and served `/`, `/app.js`, `/facts.js` and `/vendor/ats/analyze.js` from the built folder. `/facts.ts` answered 404.
- `ts.transpileModule` built all 107 web files in 1.1 s; every output passed `node --check`. Compressed size went from 392 kB to 397 kB.
- `moduleGraph` found the same 74 modules in the build as in today's source.

Not tried: a database, the journeys, the Docker build, or strict types.

## Global Constraints

- **No behaviour change.** Types only. A bug that the checker finds is fixed in its own commit with a test, or filed; never folded silently into a conversion.
- Node floor: `>=22.18`. CI matrix: 22 and 24. `mcp/` keeps `>=20`.
- `strict: true`, `erasableSyntaxOnly: true`, `verbatimModuleSyntax: true`: no enums, namespaces or parameter properties.
- Relative imports of converted files end in `.ts`; the web build turns them into `.js`. Strings given to `new URL(…, import.meta.url)` keep `.js`, because they are URLs in the browser.
- No `any` in exported signatures. `as` only at a boundary (JSON, database rows, DOM lookups). `@ts-expect-error` needs a reason on the same line; `@ts-ignore` is not used.
- The server's only runtime dependency stays `pg`. TypeScript is a dev dependency.
- Existing public URLs, the CSP, IndexedDB names and formats, and database migrations do not change.
- **These stay JavaScript, on purpose:**
  - `web/version.js`: read as text by the server's installed `autodeploy.sh`, `version-check.mjs`, `bump-version.mjs` and both loop workflows.
  - `web/theme.js`: a classic script that runs before first paint.
  - `scanner/src/cli.js` and `scanner/src/server.js`: become one-line starters. Cron, systemd, Docker and `autodeploy.sh` (which looks for `src/cli\.js` in the process list to avoid deploying during a scan) all name them.
  - `mcp/index.js`: published to npm, and Node does not strip types inside `node_modules`.
  - `web/vendor/`: copied code; gets `.d.ts` files where we import it.
  - `scripts/*.mjs`, `.github/scripts/*.mjs`, `ios/scripts/*.mjs`, `design/`: small tools outside the app.
- Every PR that changes the app: `node scripts/bump-version.mjs patch`. Merge one PR before starting the next.

## Review Focus

1. **`dist/web` is missing** (someone starts the server without building): the server stops at start with `web/ is not built. Run: npm run build:web`, not a site of 404s. Test in Task 1.
2. **A file was renamed or deleted since the last build:** the old one is not served. Test in Task 1.
3. **Source or type files asked for by URL** (`/app.ts`, `/types.ts`): 404. Test in Task 1.
4. **Workers and other URL strings** (`ats-worker.js`, `semantic/worker.js`, `pdf.worker.js`): the checker cannot see a wrong one, and it fails only when the feature is opened. Test in Task 1.
5. **`/owner/*` without an owner session** still answers as if the file did not exist, from the built folder. Test in Task 1.

---

### Task 1: Build, type check and Node 22

**Files:**
- Create: `tsconfig.base.json`, `tsconfig.server.json`, `tsconfig.web.json`, `scripts/build-web.mjs`, `scripts/ts-rename.mjs`, `scripts/ts-same.mjs`
- Create: `scanner/test/build-web.test.js`
- Create: `web/vendor/anthropic-sdk.d.ts`, `web/vendor/pdfjs/pdf.d.ts`, `web/vendor/ats/analyze.d.ts`, `web/vendor/ats/ingest/index.d.ts`
- Modify: `scanner/src/server.js`, `scanner/package.json` and lock, `.gitignore` (create if missing), `.dockerignore`, `deploy/docker/Dockerfile`, `deploy/update.sh`, `deploy/setup.sh`, `.github/workflows/test.yml`, `scanner/browser/harness.js`, `scanner/test/web-load.test.js`, `scanner/test/api.test.js`
- Modify copy: `README.md`, `scanner/README.md`, `PROJECT.md`, `docs/RELEASE.md`, `web/features.html`, `web/quality.html`, `web/wiring-data.js`

**Interfaces (produces):**
- `buildWeb({ from = 'web', to = 'dist/web' } = {}): Promise<{ files: number }>` from `scripts/build-web.mjs`; also runs as a command, with `--watch`
- `npm run build:web`, `npm run dev:web` (watch), `npm run typecheck` in `scanner/`
- `node scripts/ts-rename.mjs <file.js>...`: `git mv` to `.ts`, and rewrites the relative static and dynamic import paths that point at those files in `web/`, `scanner/`, `ios/scripts/`, `scripts/` and `.github/scripts/`
- `node scripts/ts-same.mjs <base-ref>`: for each converted file, compares the JavaScript of the old `.js` with that of the new `.ts` (both through `transpileModule`, quotes on relative import paths made equal), prints a diff for each one that differs, and exits 1 if any does

- [ ] **Step 1: Write the failing tests** in `scanner/test/build-web.test.js`, building into a temporary folder:

```js
test('types are stripped and local imports end in .js', …)
  // a.ts: import type { T } from './t.ts'; import { b } from './b.ts'; const c = () => import('./c.ts');
  assert.doesNotMatch(out, /\.ts['"]/); assert.doesNotMatch(out, /import type|\bT\b/);
test('vendor files and other assets are copied byte for byte', …)
  assert.deepEqual(fs.readFileSync(`${to}/vendor/v.js`), fs.readFileSync(`${from}/vendor/v.js`));
test('a file removed from the source is gone after the next build', …)
  assert.ok(!fs.existsSync(`${to}/old.js`));
test('no .ts or .d.ts file reaches the build', …)
test('a syntax error fails the build and leaves the last good one in place', …)
test('every new URL("./x", import.meta.url) in the real build names a file that is there', …)
  // skip ./model/ and ./vendor/ats/data/ template strings: assert those two folders exist instead
test('the first download is the same 74 modules', …)
  assert.equal(moduleGraph(dist).length, 74);
test('without a build the server says how to make one', …)
  assert.throws(() => createServer(db, { webDir: '/nonexistent', requireWeb: true }), /npm run build:web/);
test('/app.ts is a 404 and /owner/review.js is hidden without a session', …)
```

- [ ] **Step 2:** `cd scanner && node --test test/build-web.test.js`. Expected: FAIL, `scripts/build-web.mjs` not found.
- [ ] **Step 3: Write `scripts/build-web.mjs`.** `.ts` and `.js` outside `vendor/` go through `ts.transpileModule` with target ES2023, module ESNext, `rewriteRelativeImportExtensions`, `verbatimModuleSyntax` and `reportDiagnostics`; everything else is copied, except `.d.ts`. Build into `<to>.next`, then swap folders. A `.ts` path in a template-string import is an error, since TypeScript does not rewrite those. Resolve `typescript` from `scanner/node_modules` with `createRequire`.
- [ ] **Step 4: Server.** `WEB_DIR` defaults to `../../dist/web`. Add option `requireWeb = false` to `createServer`; the start-up code passes `true`. (Several tests use `webDir: '/nonexistent'` on purpose.)
- [ ] **Step 5: Type-check configs.** Base: `strict`, `noEmit`, `target`/`lib` `esnext`, `module` `nodenext`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowJs: true`, `checkJs: false`, `skipLibCheck`, `typeRoots: ["scanner/node_modules/@types"]`. Server: `types: ["node"]`, includes `scanner/src`. Web: adds `dom`, `dom.iterable`, `types: []`, includes `web`, excludes `web/vendor`, and maps `@anthropic-ai/sdk` to `scanner/node_modules/@anthropic-ai/sdk`. If the root has no `package.json`, set module detection so files count as ES modules. `npm run typecheck` runs both. Each vendor `.d.ts` declares only what we import; the SDK's re-exports the real package's types.
- [ ] **Step 6: Dependencies.** Pin `typescript` 5.9.3, `@types/node` 22.x and `@types/pg` in `devDependencies`; set `engines.node` to `>=22.18`.
- [ ] **Step 7: Deploy.** Dockerfile: a first stage runs `npm ci --ignore-scripts` with dev dependencies and builds; the final stage keeps `--omit=dev` and copies `dist/web`. `update.sh` and `setup.sh`: install with dev dependencies, build, `npm prune --omit=dev`, before the restart, and stop if Node is older than 22.18. Ignore `dist` in git and Docker.
- [ ] **Step 8: CI and tests.** Matrix `[22, 24]`; run `typecheck` and `build:web` before the tests in `scanner` and before the journeys in `browser`. The harness serves `dist/web`; tests of `moduleGraph` read `dist/web`, tests of HTML and CSS keep reading `web/`.
- [ ] **Step 9: Copy.** Replace "no build step" with: "No framework and no bundler. The app is ES modules in TypeScript; one small script strips the types." Change Node 20 to Node 22.18, and add `npm run build:web` to the README's *Run it yourself* and `docs/RELEASE.md` (in place of `node --check`).
- [ ] **Step 10: Verify.** `npm run typecheck`, `npm run build:web`, `npm test` with PostgreSQL, `npm run test:browser`, then `docker compose build` and open `/`, `/features` and `/admin`. Expected: all pass, none skipped; no console or CSP errors.
- [ ] **Step 11: Commit and open the PR.** Its description says that the CI check *Scanner on Node 20* is replaced by *Scanner on Node 24*, so a branch rule that requires the old name must be changed by the owner.

---

### How Tasks 2–9 are done

Each converts the files it lists with these steps. The task itself says only what is particular to it.

- [ ] **A.** `node scripts/ts-rename.mjs <files>`, and update names in `web/wiring-data.js` and `web/backend-data.js` (`wiring.test.js` fails until they are right). Update tests that read one of these files as text.
- [ ] **B.** `npm run typecheck`. Expected: FAIL, only in this batch's files.
- [ ] **C.** Add types until it passes. Export types from the module that owns the data; shared ones go in `web/types.ts`, server ones in `scanner/src/types.ts`.
- [ ] **D.** `node scripts/ts-same.mjs origin/main`. Expected: no differences, or only ones the task or the PR description explains. This is the proof that only types changed.
- [ ] **E.** `npm test` with PostgreSQL, and `npm run test:browser`. Expected: all pass, none skipped.
- [ ] **F.** Bump the patch version, commit, open the PR.

### Task 2: Shared rules

**Files:** `web/{categories,facts,skillwords,seeker,filters,query}.js`, `web/llm/providers.js` → `.ts`. Create `web/types.ts`. Test: existing suites, plus `scanner/test/types.test.js`.

**Produces** in `web/types.ts`:

```ts
export type Workplace = 'remote' | 'hybrid' | 'onsite';
export type Seniority = 'intern' | 'junior' | 'mid' | 'senior' | 'staff' | 'principal' | 'lead' | 'manager' | 'director' | 'vp';
export type Employment = 'full_time' | 'part_time' | 'contract' | 'internship';
export interface Salary { min: number; max: number; cur: string; per: 'hour' | 'month' | 'year' }
export interface JobFacts { v: number; years: number | null; seniority: Seniority | null; salary: Salary | null; type: Employment | null; limit: RemoteLimit | null }
export interface Where { mode: 'worldwide' | 'anywhere'; us: boolean; home: boolean; unstated: boolean }
export type Reach = 'worldwide' | 'unstated' | 'home' | 'us' | 'elsewhere';
export interface Profile { about: string; stack: string[]; categories: string[]; include: string[]; exclude: string[]; citizenship: string; livesIn: string; languages: string[]; level: '' | 'junior' | 'mid' | 'senior' | 'lead'; urgency: '' | 'choosy' | 'open' | 'any'; regions: string[]; where: Where; scoreUnclear: boolean }
```

`RemoteLimit`, `Company` and `Posting` go there too, read off `remoteLimit()` in `facts` and the objects `api.js` returns. If a union above disagrees with a value the code really uses, the code is right.

- [ ] Steps A–F, and:
- [ ] Run `node ios/scripts/gen-parity.mjs` and `gen-categories.mjs`. Expected: `git diff --exit-code ios` is clean, so the iPhone app still agrees.
- [ ] After this merges, check that the live site updated and `/mcp` answers: it is the first time production runs `.ts`.

### Task 3: Server base

**Files:** `scanner/src/{addresses,auth,db,depts,evidence,ownboards,providers,text,compat,http,mcp,pageroles,sync}.js` → `.ts`. Create `scanner/src/types.ts`.

**Produces:**

```ts
export type Queryable = Pick<import('pg').Pool, 'query'>;
export function connect(connectionString?: string): Pool;                                   // db.ts
export function tx<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T>;       // db.ts
export interface FetchOptions { timeoutMs?: number; maxBytes?: number; method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }  // http.ts
```

- [ ] Steps A–F. `http.ts` guards against requests to private addresses: `ts-same` must show no difference at all there.

### Task 4: Server scanning

**Files:** `scanner/src/ats/index.js`, `scanner/src/{catalog,curate,discover,enrich,intel,scan}.js` → `.ts`.

**Produces** in `scanner/src/types.ts`:

```ts
export interface BoardPosting { externalId: string; title: string; url: string; location: string | null; departments: string[]; workplace: Workplace | null; description: string; postedAt: string | null; raw: unknown }
export type BoardJobs = BoardPosting[] & { total?: number; truncated?: boolean };
export interface Platform { patterns: RegExp[]; fetchJobs(token: string): Promise<BoardJobs> }
```

- [ ] Steps A–F. Each platform's JSON is typed only for the fields read, all optional: job boards change without notice.
- [ ] Scan three employers on different platforms against a scratch database, before and after, with `node src/cli.js scan --only <ids>`. Expected: the same posting counts.

### Task 5: Server API and entry points

**Files:** `scanner/src/{api,mcp-server,admin,reports,research,review,server,cli}.js` → `.ts`; create new `scanner/src/server.js` and `scanner/src/cli.js`. Test: `scanner/test/start.test.js`.

**Produces:** `export async function main(): Promise<void>` in `server.ts` (today's start-up code) and `main(argv: string[]): Promise<void>` in `cli.ts`. The starters are `import { main } from './server.ts'; await main();` and `import { main } from './cli.ts'; await main(process.argv.slice(2));`. A plain import would not start the server, because its start-up code runs only when it is the file Node was given.

- [ ] Write `start.test.js` first: `node src/server.js` with a test database answers `/health` and exits 0 on SIGTERM; `node src/cli.js nonsense` exits 1 and prints `Usage: node src/cli.js <`.
- [ ] Steps A–F. `admin`, `reports`, `research`, `review` and `server` import each other: convert them together. API answers get exported types (`PulseResponse`, `CompanyDetail`, `PostingsPage`) that Tasks 6–9 import as types only.
- [ ] Run `.github/scripts/upgrade-check.sh` against the previous commit. Expected: `Upgrade from … is fine`.
- [ ] After the merge, check on the server that the next hourly scan ran, and that `borderless-autodeploy status` waits while a scan is running.

### Task 6: Web base

**Files (`web/`):** dom, store, backup, sources, redact, dedupe, history, listing, links, flags, ondemand, themes, tips, growth, startup, uscitizen, where, vault, motivation, build, nav, picker, helpmode, redraw, capture, skills, resume-file, resume-pdf, pdf-text, ats-worker, tracker, season, issue, globe, data-ui, summary, avoid.

**Produces:**

```ts
type Kid = Node | string | number | false | null | undefined | Kid[];
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...kids: Kid[]): HTMLElementTagNameMap[K];  // dom.ts
export interface KvSchema { profile: Profile; mine: Mine; tracker: TrackerData; /* one entry per key in use */ }                    // store.ts
export function get<K extends keyof KvSchema>(store: 'kv', key: K): Promise<KvSchema[K] | undefined>;                              // store.ts, plus one overload per other store
export interface JobRecord { … }  // tracker.ts, from the comment at the top of the file
```

- [ ] Do `dom` and `store` first: every later file leans on them.
- [ ] Steps A–F. Saved data may be from an older version, so fields added over time are optional in `JobRecord`.
- [ ] Restore a backup exported from the version before this PR. Expected: the preview and the restored data are the same.

### Task 7: Web AI and research

**Files (`web/`):** claude, bullets, copilot, copilot-tools, interview, prepare, customize; `llm/`: openai-compat, settings; `semantic/`: embed, hybrid, closeness, worker; `research/`: compat, evaluate, progress, local, budget, research-panels, research.

- [ ] Steps A–F. Model answers are `unknown` until the existing checks have passed them.
- [ ] `npm run eval -- --check`. Expected: no prompt reported as changed. If the check hashes source text, point it at the built file and say so in the PR; do not pay for a new run.
- [ ] Open *Closest to you first* and *Customize résumé* in the built app: both workers load.

### Task 8: Web features

**Files (`web/`):** jobui, documents, timeline, bullets-ui, workspace, prefs, searches, evidence, explain, report, focus, run, trends, analytics, applications, compare, matches, newjobs, opportunities, setup, views, watchlist, intel, stats, ai-ui.

- [ ] `jobui` first, then steps A–F. If the PR passes about 2,500 changed lines, split it at `analytics`.

### Task 9: Web shell

**Files (`web/`):** app, mobile, admin, layout, tour, arcade, lost, landing, quality, visualize, wiring, wiring-map, wiring-data, backend, backend-data; `owner/review`.

**Produces:** `export interface AppState` in `web/types.ts`: the `S` object in `app.ts`, with the fields it gains later (`newsAll`, `roleLim`, …) declared.

- [ ] Two PRs: `app`, `mobile`, `layout`, `admin`, `owner/review`, `tour`; then the games and the maps.
- [ ] Steps A–F. HTML keeps `src="app.js"`. `scripts/quality.mjs` writes to files in this batch: check its paths.
- [ ] Turn off `allowJs` in the web config, apart from `version.js` (give it a `version.d.ts`).

### Task 10: Tests, loops, clean-up

- [ ] **Optional, own PR:** `scanner/{test,browser,evals,loop,verify}` to `.ts` with `noImplicitAny: false`. The gain is small: tests already fail loudly. Update the globs in `package.json`, `autodeploy.sh`'s `NOT_SHIPPED` needs no change (it matches folders), and check the commands in `loop.yml` and `verify.yml`.
- [ ] Delete `scripts/ts-rename.mjs` and `scripts/ts-same.mjs`.
- [ ] Go through `docs/RELEASE.md`, `PROJECT.md`, the READMEs and comments in `ios/` for `.js` names that are now `.ts`.
- [ ] Full check: type check, build, both test suites, Docker build, and the pages listed in `docs/RELEASE.md` at 390 px and desktop width.

## Going back

Tasks 1–9 change no saved data and no tables, so reverting a PR is enough. `autodeploy.sh` already returns to the previous image by itself if the site does not come up.
