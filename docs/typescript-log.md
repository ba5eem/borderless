# JavaScript to TypeScript: the log

Kept while the work was done (plan: [superpowers/plans/2026-12-31-typescript-conversion.md](superpowers/plans/2026-12-31-typescript-conversion.md)).
The page `/typescript` is written from this file.

Before (commit `cd9543f`, 2026-12-31): 468 server tests and 53 browser journeys, all passing.

## 1. Build, type check, Node 22.18 (2026-12-31)

- `scripts/build-web.ts` (`.mjs` at first) takes the types out file by file. No bundler, same addresses.
- Found by the journeys, not by the 4 new build tests: 51 of 53 failed with `Unexpected token 'export'`. The compiler
  ended `theme.js`, a classic script that sets the theme before the first paint, with an `export {}`. JavaScript that imports
  no TypeScript is now copied as written, and a test holds it.

How the figures were counted: files and lines are the JavaScript at `cd9543f` that became TypeScript. “Errors” is what the
strict check said once those files were only renamed, before any type was written.

| Batch | Files | Lines | Strict errors before | After |
|---|--:|--:|--:|--:|
| Rules the server and the browser share | 7 | 1,119 | 174 | 0 |
| Server and scanner | 28 | 6,644 | 1,216 | 0 |
| Web app | 98 | 16,476 | 5,646 | 0 |
| Tests, browser journeys, loops, evals | 72 | 10,621 | 2,475 | 0 |
| **All** | **205** | **34,860** | **9,511** | **0** |

## 2. The shared rules (2026-12-31)

Filters, facts, skills, categories, seeker, search, AI providers. First, because everything else imports them. `web/types.ts` holds what
the API sends; the server is checked against it too. The iPhone app's generated files came out unchanged.

## 3. Server and scanner

Node 22.18 runs the `.ts` files directly. `src/server.js` and `src/cli.js` stay as two-line starters, because cron, systemd, Docker
and the deploy script name them. `start.test.ts` starts both the way those do.

## 4. Web app

98 files, typed by several agents at once under one set of written rules. The saved data has one schema now (`KvSchema` in `web/store.ts`),
so a key read under the wrong shape is a type error. Two agents, working at the same time in the same folder, wrote the same type; one noticed
and took its copy out.

## 5. Tests, journeys, loops, evals

Strict too. `any` is allowed there for JSON answers and for fixtures that are wrong on purpose.

- The two loops hash the source of the files that hold their prompts. Types change that hash, so evals passed earlier no longer
  count, and the job board loop opens no drafts until its evals have been run again. That is the safeguard working.
- One API test began to fail under load: it built the web app in the middle of the test, which blocks the process for seconds,
  and an idle connection died meanwhile. The build moved to the start.

## 6. The proof

`scripts/ts-same.mjs` (in the history, removed once used) took the types and comments out of both versions of each file and compared
the JavaScript. Of 205 files, 186 are the same. The other 19, each read:

- 10 name a file in a text, and the name now ends in `.ts`
- 2 are the server and the command line, whose start moved into a `main()` the starters call
- 3 are tests and the journey harness, which now build the web app first
- 4 are two of the faults below (`scan.ts`, `research.ts`), with their tests

## 7. Faults found

The checker pointed at four. The other six were seen while writing the types, which means reading every line. All are fixed, in
separate commits from the types; eight have a test.

| Where | What was wrong | Found by |
|---|---|---|
| `web/run.ts` | The end of every AI run waited for `spendChain`, a name defined nowhere. It threw, so the bar stayed at “running” until a reload and the last run was never saved. Live since `73f29de`, the same day | Checker |
| `web/app.ts` | A window that got narrow while the data was loading stayed on the loading screen | Checker |
| `web/ai-ui.ts` | The owner's “save the labels” said there was nothing to send when the roles had not loaded. No test | Checker |
| `scanner/src/research.ts` | Changing a provider that another tab had just removed gave a server error, not “no such provider” | Checker |
| `web/run.ts` | Batches that overlap overwrote each other's count of skipped roles | Reading |
| `web/arcade.ts` | Dragging did not steer three of the games | Reading |
| `web/trends.ts` | Opening the same month at another company took two clicks | Reading |
| `web/trends.ts`, `web/intel.ts` | Months older than half a year could count roles that the list below left out. No test | Reading |
| `scanner/src/scan.ts` | A posting with the six characters `\u0000` in its raw data made its whole board fail | Reading |
| `scanner/evals/run.ts` | The spending cap could not hold for a Claude model with no known price | Reading |

After: 477 server tests and 55 browser journeys, all passing.

## 8. Review

Three fresh reviewers read the whole branch, and three more tried to refute what they found. The one that mattered: a server set up with
`deploy/setup.sh` would have gone down on its first update, because bash goes on with the old update script, which builds nothing.
deploy/README.md says how to do that update, and the script now checks Node first, restarts itself when it has changed, and goes back
to the old version if the new one does not build. CI found one more: a test that only passed where the web app had been built before.

## 9. Helper scripts and the résumé scanner

Asked for once the rest was done. These rows come on top of the table in 1; the page adds them up.

| Batch | Files | Lines | Strict errors before | After |
|---|--:|--:|--:|--:|
| Résumé scanner, `web/vendor/ats` | 46 | 5,122 | 1,634 | 0 |
| Helper scripts, `*.mjs` before | 11 | 725 | 137 | 0 |
| **With the 205 above** | **262** | **40,707** | **11,282** | **0** |

- The scanner came from Éleve, the developer's own retired project. It was converted here only; the copy in Éleve stays as it is.
  Its shared types are in `web/vendor/ats/types.ts`.
- The build now takes the types out of `web/vendor` too. JavaScript there is still copied as written.
- The comparison of section 6: 31 of the 46 and 3 of the 11 are the same. The other 23, each read: file names in texts, unused
  arguments left out, a value checked in words the checker accepts (`filter((x) => !!x)` for `filter(Boolean)`), the build's
  rule above, and the fault below.
- The scanner's own tests, which are in the Éleve repository, pass on the built files: 187 of 187. The old and the new scanner
  also gave the same report 105 times out of 105 (34 test files and a pasted résumé; no posting and two postings).
- The fault, found by the checker: `ios/scripts/gen-demo-data` read its data from `BASE`, a name defined nowhere, so it could only
  rename the files it already had. It has its address again. No test.

## What stays JavaScript

`web/theme.js` (runs before the first paint) and `web/version.js`, the two starters, `mcp/index.js`, the design mockups,
and the two libraries in `web/vendor/` (Anthropic's SDK and Mozilla's pdf.js), which have type descriptions.
