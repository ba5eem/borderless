# Rules for this repository

For everyone who changes it, people and AI tools alike.

## TypeScript only

Everything here is TypeScript now. **Do not add JavaScript**: no new `.js`, `.mjs`, `.cjs` or `.jsx` file, and no
script written inside an HTML page. Node runs the `.ts` files as they are, and `scripts/build-web.ts` turns `web/` into
what the browser gets (`scripts/build-extension.ts` does the same for the browser extension in `extension/`). Imports name the `.ts` file. Types must really hold: no `@ts-nocheck`, and no `any` to quiet an error.

These files are still JavaScript, each for a reason. `scanner/test/typescript-only.test.ts` fails when the list grows.
Take a file off it when its reason is gone.

| File | Why |
|---|---|
| `web/version.js` | The deploy script installed on servers reads the version out of this file by name |
| `web/theme.js` | A plain script that runs before the page paints, so it cannot be a module |
| `scanner/src/cli.js`, `scanner/src/server.js` | A few lines that start the `.ts` file; cron, systemd, Docker and installed scripts name them |
| `mcp/index.js` | Runs on other people's computers with any Node, without a build |
| `design/` (`mobile.js`, `core.js`, `viz.js`) | The first design drafts, kept as they were; not part of the app |
| `web/vendor/` | Other people's libraries, unchanged |

## Before a pull request

- In `scanner/`: `npm run typecheck`, `npm test` (with `DATABASE_URL` set, so the database tests run), `npm run build:web`
  and `npm run test:browser`.
- One version step with `node scripts/bump-version.ts`, and its entry in `web/changelog-data.ts`.
- What the change touches in [docs/RELEASE.md](docs/RELEASE.md): the documents there must stay true.

## What never changes

- What people enter stays in their browser. Nothing about them goes to the Borderless server.
- A résumé or letter made here says only what the person's own files and answers say, and never what they lack.
- No result is made up: what is not known is shown as not known.
