# Release checklist

Before merging a release to the default branch or running `deploy/update.sh` on the droplet. The
point is to keep what the documents promise true: the scan schedule, the company counts, the tour,
what is stored where, what leaves the browser, and where reports and research data go.

Install: [README.md, Run it yourself](../README.md#run-it-yourself) (local or Docker Compose) and
[deploy/README.md](../deploy/README.md) (one server with systemd and Caddy). Recovery:
[deploy/README.md, Backups and the restore drill](../deploy/README.md#backups-and-the-restore-drill).

## 1. Tests and pages

- [ ] `cd scanner && DATABASE_URL=postgres://… npm test` passes, with a Postgres so the database tests run too.
- [ ] `npm run typecheck`, `npm run lint` and `npm run build:web` pass in `scanner/`.
- [ ] With a local server on a scanned database, `/`, `/ats-scanner`, `/disc`, `/features`, `/ai-infrastructure`, `/wiring`, `/backend`, `/loops`, `/quality`, `/visualize`, `/typescript`, `/changelog`, `/about`, `/security`, `/privacy` and `/terms` load with no console
      errors or Content-Security-Policy violations, at desktop width and at phone width (390 px). An address that
      does not exist shows the 404 page (`web/404.html`, `web/lost.ts`), and its globe finds the island.

- [ ] **Version.** Every pull request that changes the app (`web/`, `scanner/src/`, `scanner/db/`, `data/`) bumps
      `VERSION` one step with `node scripts/bump-version.ts` (a new version of a development tool in `scanner/package.json` does not count):
      - `patch` (1.7.1 → 1.7.2) for everything small: fixes, wording, design tweaks, and pages about the project such as
        `/backend`, `/quality` and `/security`. When in doubt, it is a patch.
      - `minor` (1.7.2 → 1.8.0) only for something new that a job seeker would notice and use, such as interview prep.
      - `major` (1.8.0 → 2.0.0) only for a change that breaks saved data or links.

      Numbers do not stop at 9: 1.7.10 follows 1.7.9. No letters. Small fixes that come in together share one pull
      request and one version. The script also sets `RELEASED` to today. CI's *Version bumped* check fails a pull request
      that forgets, or skips a step. The version shows in the app's bottom bar, the phone footer and the plain pages' footers.
- [ ] **Changelog.** Every version step adds its entry to `web/changelog-data.ts`, in the words of someone who uses the app.
      `changelog.test.ts` fails without it. The version number in the app opens `/changelog`.
- [ ] **TypeScript only.** No new JavaScript file ([CLAUDE.md](../CLAUDE.md)); `typescript-only.test.ts` holds the few that are left.
- [ ] **Migrations.** During a deploy the old and the new version run side by side for about a minute, so a change to the database
      must leave the old code working ([deploy/docker/AUTODEPLOY.md](../deploy/docker/AUTODEPLOY.md)). A failed deploy goes back to the old
      code and keeps the new tables, so this is what makes going back safe. `deploy.test.ts` checks it in new migrations.
- [ ] **Hiring systems.** Read the sources in `web/platforms-data.ts` and of the tips in `web/ats-tips.ts` again now and then, and update `checked`.
      A tip says only what its source says. Lever and SmartRecruiters have none of their own yet: their help pages could not be read.
- [ ] **The map.** A new part of the code is on `/wiring` too (`web/wiring-data.ts`), and a new route, table or outside service on `/backend` (`web/backend-data.ts`).
- [ ] **TypeScript page.** `/typescript` tells what happened on 2026-12-31. It is dated, so it is not updated with later counts.
- [ ] **Quality page.** `node scripts/quality.ts` counts the GitHub issues again and rewrites the numbers on `/quality` and `/security`; the test counts on it, `/features` and `/about` are typed by hand.
- [ ] **Security page.** `/security` (`web/security.html`) is true: what protects what, and above all what is not covered. A new limit goes there.
- [ ] **Evals.** `npm run eval -- --check` in `scanner/`: a prompt that changed has been run again ([EVALS.md](EVALS.md)).
- [ ] **AI Infrastructure page.** `/ai-infrastructure` (`web/ai-infrastructure.html`) says what the AI parts do now. Numbers with `data-n` are checked by `search-page.test.ts`; the others
      (the count of postings that speak to an AI, the experiments) are dated or told as history. A change to the search or to `web/untrusted.ts` is described there too ([AI-SEARCH.md](AI-SEARCH.md)).
- [ ] **Features page.** `web/features.html` lists what this release adds, and its dated numbers (companies, role types,
      themes, games) match README.md.

## 2. Claims to check against the code

Each line names where the claim is made and where the truth is. Fix the document, not the code,
unless the code is wrong.

- [ ] **Scan schedule.** `deploy/docker/crontab` and `deploy/systemd/borderless-*.timer` (today: scan every hour
      at :05, weekly re-check Sundays 01:15 Manila time, backup 04:00 Manila time) match README.md,
      deploy/README.md, scanner/README.md, PROJECT.md §15–16, `web/about.html`, the tour (`web/tour.ts`),
      Help (`web/setup.ts`) and the "every hour" tooltips in `web/*.ts`. `scanner/test/schedule-words.test.ts` fails when one of them calls
      anything but the backup nightly.
- [ ] **Late threshold.** `HEALTH_STALE_HOURS` default in `scanner/src/server.ts` (today 3), and those of the backup (26 hours) and the weekly re-check (8 days), match
      deploy/README.md, scanner/README.md and README.md.
- [ ] **Is it worth applying?** The estimates (`web/effort.ts`) are called estimates by fixed rules, never chances, in the app, README.md,
      `web/features.html` and the changelog. New rules in `web/asks.ts` or `web/facts.ts` raise `FACTS_VERSION`.
- [ ] **What is deleted.** The defaults in `scanner/src/retention.ts` (today 30 and 180 days) match scanner/README.md,
      `deploy/docker/.env.example` and `web/backend-data.ts`.
- [ ] **US-citizen research.** When a newer research file arrives, replace `data/us_citizen_research.csv`, run
      `python3 -I scripts/import_research.py data/us_citizen_research.csv` from the repository root (it undoes the previous
      import first, so it can run again; every row needs its own *Checked on*, and a row without one stops it), then run
      `import_startups.py` as below, then `cd scanner && node src/cli.js discover --only <the new ids it prints on stderr>`.
      To only add new employers, append their rows to the file instead: the listed ones then stay exactly as they are.
- [ ] **Startups.** When a newer list arrives, replace `data/startups.csv`, run `python3 -I scripts/import_startups.py data/startups.csv`
      from the repository root, then `discover --only` and `enrich --only` with the new ids it prints. Also run it after
      `import_research.py`, every time: that one takes the startups off the list first. Both write the counts in `meta`. `scanner/test/startups.test.ts` holds the counts.
- [ ] **Company counts.** Recompute the snapshot from the repository data and update README.md (How many
      companies), `web/about.html` (How it works, 1) and PROJECT.md §15.2, with the date of
      `data/job_boards.json` (`generated_on`):

      ```bash
      cd scanner && node --input-type=module -e "
      import { currentCatalog } from './src/catalog.ts';
      import { isHomepage } from './src/pageroles.ts';
      const { companies, jobBoards, excluded } = currentCatalog(); // what a sync loads, without the owner's edits
      const kept = companies.filter((c) => !Object.hasOwn(excluded, c.id)), e = (c) => (Object.hasOwn(jobBoards, c.id) ? jobBoards[c.id] : {});
      const page = (p) => !!p && !isHomepage(p.final_url || p.url);
      const board = kept.filter((c) => e(c).boards?.length).length, pages = kept.filter((c) => !e(c).boards?.length && page(e(c).careers_page)).length;
      console.log({ seed: companies.length, listed: kept.length, board, pages, none: kept.length - board - pages });"
      ```

      This leaves out companies the owner added in the admin; production's live count is in the app header
      and `/health`. Never present a static number as current production coverage: date it, and point to the live one.
- [ ] **Tour.** The number of steps in `buildSteps` (`web/tour.ts`; today 15) matches README.md (The tour). Where the tour
      starts from (Help, `/?tour`) and that phones get Help without the tour match README.md and `web/setup.ts`.
- [ ] **First visit.** The setup steps in `web/setup.ts` (today 4, all optional) match README.md and `web/about.html`.
      No sample employer is saved for a new visitor.
- [ ] **Applications.** Open posting only opens it; Mark applied (or Yes after coming back, or I sent it in ⚡ Quick apply)
      is what marks a role applied (`web/jobui.ts`, `web/applications.ts`, `web/apply/ui.ts`). README.md, `web/about.html` and `web/privacy.html` say so.
- [ ] **Chat.** Keep, Pass and "Yes, sent" write the same records as Advanced (`web/chat/ui.ts`, `web/tracker.ts`), no typed question reaches the Borderless
      server, and nothing goes to an AI before you agree (docs/CHAT.md, `web/privacy.html`; the journeys named #418 in `scanner/browser/journeys/chat.ts`).
- [ ] **Baby mode.** Nothing said is saved or sent, and the browser listens only on the device (`processLocally` in `web/handsfree.ts`);
      [BABY-MODE.md](BABY-MODE.md), README.md and `web/privacy.html` say so.
- [ ] **Quick apply.** Borderless sends no application, and no detail of a person to its server
      (`web/apply/`; the server only reads public forms, `scanner/src/ats/forms.ts`). The extension (`extension/`) puts
      an approved application into the employer's form in the person's own browser, at their click: it never presses
      the form's button, fills only what was approved, lets go of it once the form is filled (`KEEP_MS` and `AGAIN_MS` in `web/apply/packet.ts`) and makes no request. A file it attaches is
      uploaded by the form at once; the button, [QUICK-APPLY.md](QUICK-APPLY.md) and `web/privacy.html` say so. Try it on
      one real Greenhouse form and one real Lever form, without sending, when either system changes its page. What each hiring system allows is in
      `web/apply/systems.ts` with its sources: read them again now and then, update `checked`, and keep
      [QUICK-APPLY.md](QUICK-APPLY.md), README.md and `web/privacy.html` in step.
- [ ] **Browser storage.** Every IndexedDB key, localStorage and sessionStorage key and cache the app writes (`grep -rn "store.put('kv'\|localStorage\|sessionStorage\|tab.set\|device.set\|keepSecret\|caches\." web/`)
      is in the table on `web/privacy.html`, and Erase everything and the export (`web/data-ui.ts`, `web/backup-io.ts`) still
      cover what the page says.
- [ ] **What leaves the browser.** The Content-Security-Policy in `scanner/src/server.ts` still allows only this
      server and the addresses in `CONNECT` (`web/llm/providers.ts`): four AI services and Ollama on the visitor's own computer. Any new request that carries something personal is on `web/privacy.html`.
- [ ] **Reports.** Who the server files for (`/api/reports` in `scanner/src/server.ts`: the signed-in owner only),
      where drafts go (`GITHUB_REPO`, read from `/health` by `web/report.ts`) and the labels match deploy/README.md,
      scanner/README.md, README.md and `web/privacy.html`.
- [ ] **Research.** Public with a visitor's own key (`web/research/`, `/api/research/public`), and which providers visitors get; owner-only
      routes and files (the rest of `/api/research/*`, `web/owner/`), tokens kept in the owner's browser,
      what the server stores per run, and that research finds wait in the private review queue until approved
      (`scanner/src/review.ts`) match README.md, `web/about.html`, `web/privacy.html` and `web/terms.html`.
- [ ] **Loops.** `web/loops.html` says which loop is built and which is planned, and its dated numbers match the
      summary on the `loop-log` branch and [BOARD-LOOP.md](BOARD-LOOP.md).
- [ ] **Dates.** "Last updated" on `web/privacy.html` and `web/terms.html` changes whenever their content does,
      and PROJECT.md's status line is current.

## 3. Deploy

- [ ] New migrations in `scanner/db/migrations` are re-runnable (the test suite applies them twice) and the release
      notes say what they change.
- [ ] Before a release with migrations, run the restore drill on the droplet, so a known-good backup exists and the
      steps still work.
- [ ] When `deploy/docker/autodeploy.sh` changed, copy it to the server again ([AUTODEPLOY.md, Install](../deploy/docker/AUTODEPLOY.md#install)).
- [ ] The first `deploy/update.sh` from a version before 1.7.3 goes as in deploy/README.md (Day to day): Node 22.18 first, then the new script.
- [ ] After `deploy/update.sh`: `systemctl list-timers 'borderless-*'` shows the three timers, and `/health` says `ok`
      after the next scan.
