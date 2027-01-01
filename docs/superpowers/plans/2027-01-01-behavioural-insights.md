# Suggestions and "How you work" Implementation Plan

**Goal:** Build #414 as in the spec. **Spec:** `docs/superpowers/specs/2027-01-01-behavioural-insights-design.md`.
**Architecture:** pure rules (`web/insights.ts`), what is kept (`web/insights-store.ts`), the message in the Focus bar
(`web/nudge.ts`), the chooser (`web/choose.ts` rules, `web/choose-ui.ts` popup), the Career part (`web/insights-ui.ts`).

## Global Constraints
TypeScript only, no `any`; nothing leaves the browser; unknown is shown as unknown; works at 390 px and in every theme.

## Review Focus
- Damaged or older saved data: cleaned, never a crash. (1)
- Two tabs: one suggestion is not counted twice, a "Not now" holds in both. (1)
- Roles that closed, or came from elsewhere, without an open listing. (3)
- No résumé, no applications, no country set. (2, 3)
- A suggestion being read while the Focus clock redraws the bar: focus and the open "Why" stay. (4)

## Tasks
- [x] 1. `signals`, `decide`, `cleanInsights`, `createInsights` (`note`, `shown`, `end`, `set`, `forget`); backup. Test: `scanner/test/insights.test.ts`
- [x] 2. `workStyle`: rhythm, path, time to apply, finish rate, where it stops. Same test file
- [x] 3. `rankOptions`, `reasonsFor`, `stepsFor`. Test: `scanner/test/choose.test.ts`
- [x] 4. The message, popup and Career part, wired on desktop and phone. Test: browser journeys
- [x] 5. Documents, changelog, 1.11.0, checks, pull request
