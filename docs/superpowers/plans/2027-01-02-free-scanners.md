# Free scanners: implementation plan

**Spec:** [2027-01-02-free-scanners-design.md](../specs/2027-01-02-free-scanners-design.md). Built inline in one session.

**Constraints:** TypeScript only; no new dependency; nothing personal to the server; no result made up; one minor version step.

**Review focus:** a scanned or locked file; a file the engine cannot open; a very short text; a posting without a title; job demand not reachable; a wrong key.

- [x] 1. `web/file-text.ts`: the file readers out of `documents.ts`, so a page can read a file without the app's store.
- [x] 2. `web/ats-report.ts` `viewOf(report): AtsView`; `ats-worker.ts` answers it when asked (`full`) and reads PDF, Word and RTF files itself; `web/ats-scan.ts` `scanner()` out of `customize.ts`. Test: `scanner/test/free-tools.test.ts`.
- [x] 3. `web/demand.ts` `demandOf(list, day)`, `demandFor(demand, kind, text)`; `GET /api/demand`, built once per scan. Tests: counts, unread roles left out, under 30 roles, the route.
- [x] 4. `web/ats-view.ts` and `web/disc-view.ts`: what both the app and the pages draw; `web/readings.css` for both.
- [x] 5. `web/claude.ts` `adviseResume()`, `web/advice.ts` `honest()` and `withoutContact()`, `web/scan-ai.ts`. Tests: made-up numbers and skills are dropped; contact details do not leave.
- [x] 6. The pages: `ats-scanner.html`, `disc.html`, `ats-page.ts`, `disc-page.ts`, `scan-form.ts`, `scan.css`, previews, sitemap; each in one script (`build-web.ts`).
- [x] 7. The app: Résumés & letters, workspace, Customize résumé, Quick apply.
- [x] 8. Browser journeys, documents, version, changelog.
