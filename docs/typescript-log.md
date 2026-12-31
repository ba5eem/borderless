# JavaScript to TypeScript: the log

Kept while the work was done (plan: [superpowers/plans/2026-12-31-typescript-conversion.md](superpowers/plans/2026-12-31-typescript-conversion.md)).
The page `/typescript` is written from this file.

Before (commit `cd9543f`, 2026-12-31): 468 server tests and 53 browser journeys, all passing.

## 1. Build, type check, Node 22.18 (2026-12-31)

- `scripts/build-web.mjs` takes the types out file by file. No bundler, same addresses.
- Found by the journeys, not by the 4 new build tests: 51 of 53 failed with `Unexpected token 'export'`. The compiler
  ended `theme.js`, a classic script that sets the theme before the first paint, with an `export {}`. JavaScript that imports
  no TypeScript is now copied as written, and a test holds it.
