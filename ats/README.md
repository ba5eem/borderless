# Éleve ATS scanner

A free, private, rule-based resume scanner. It reads a resume the way an applicant tracking system's parser would, checks it against a job posting, and explains every result. Everything runs locally, in the browser or in Node. There are no accounts and no network calls.

**No AI.** The scanner uses no LLMs, embeddings, machine-learned models or AI APIs. It relies only on:

- regular expressions;
- dictionaries;
- the O*NET occupational database;
- synonym tables;
- a Hunspell spelling dictionary;
- arithmetic.

Identical inputs always produce an identical report. Every report records SHA-256 hashes of its inputs.

## What is here

| Path | What it is |
| --- | --- |
| `src/` | The engine. Plain ES modules that run in both Node 22 and the browser. |
| `src/ingest/` | File-type sniffing and limits; PDF (pdf.js), DOCX (own ZIP and XML reader), RTF and text |
| `src/resume/`, `src/job/` | Resume structure, contact details, dates and titles; job-posting requirement parsing |
| `src/match/`, `src/taxonomy/` | Taxonomy matching (O*NET 31.1, GitHub Linguist, curated aliases), evidence grading, eligibility |
| `src/rules/` | 105 versioned rules with severities, evidence classes and root causes |
| `src/score/` | Scoring formulas and the default, adjustable weights |
| `src/search/`, `src/library.js`, `src/whatif.js`, `src/compare.js`, `src/export.js`, `src/pdf-report.js`, `src/migrate.js` | Recruiter Boolean search, content library, what-if, comparison, export/redaction, the PDF report writer and stored-report migration |
| `app/` | The scanner UI: a static web app. Analysis runs in a module worker, and history lives in IndexedDB. |
| `site/` | The explainer site. `checks.html` and `method.html` are generated from the engine's definitions. |
| `scripts/` | `cli.mjs`, `serve.mjs`, `build-data.mjs` (datasets), `vendor.mjs` (copies pdf.js and the dictionary into `app/vendor`), `build-site.mjs` |
| `test/` | `node:test` suites, including `rules.test.mjs` (one test per rule) and `browser.test.mjs` (an offline end-to-end run, skipped when Playwright is not installed), plus fixture generators for PDFs and DOCX files (`test/fixtures/generate.py`, `generate_rules.py`) |
| `docs/CHECKLIST.md` | Every specification requirement, with its status |

## Use it

```bash
npm install
```

```bash
npm run serve
```

Then open http://127.0.0.1:8787/site/ for the explainer, or http://127.0.0.1:8787/app/ for the scanner. The server binds to 127.0.0.1 only and sends a self-only Content-Security-Policy.

`app/vendor` is committed, so `app/` and `site/` also work from any static host without `npm install`.

### Command line

```bash
node scripts/cli.mjs resume.pdf --job posting.txt --format md
```

Options:

| Option | Effect |
| --- | --- |
| `--job-url <url>` | Used only to recognise the ATS vendor. The URL is never fetched. |
| `--date YYYY-MM-DD` | Effective date, so that "Present" and years of experience are reproducible |
| `--format json\|md\|txt` | Report format |
| `--profile <id>` | Career profile |
| `--provider <id>` | ATS vendor profile |
| `--redact` | Remove contact details and quoted lines from the report |
| `--no-spell` | Skip the spelling checks |
| `--out <file>` | Write the report to a file |
| `--batch <dir>` | Scan every resume in a folder |

### Rebuild

```bash
npm test
```

```bash
npm run build:vendor
```

```bash
npm run build:site
```

```bash
node scripts/build-data.mjs <onet_text_dir> <languages.yml>
```

That last command regenerates `src/data/*.json` from the O*NET 31.1 text download and Linguist's `languages.yml`. The script header gives both URLs. Fixtures are regenerated with `npm run fixtures` (needs Python, reportlab, python-docx and LibreOffice).

## Principles

- Scores are this product's own estimates with adjustable weights. They are not hiring predictions or any employer's ranking.
- Eligibility (work authorisation, clearance and similar) is reported separately. It comes only from your own answers and is never inferred from the resume.
- Protected characteristics are never read for scoring.
- ATS vendor behaviour is used only where the vendor documents it publicly. Each fact records its source and the date it was checked. Today that covers Greenhouse and Workable, checked 2026-12-15. Other vendors get no vendor-specific rules.
- Documents and postings are untrusted input:
  - PDF scripts never run, and macros are ignored;
  - XML entity expansion is refused;
  - ZIP archives are size-limited;
  - the UI renders text nodes only;
  - text that tries to instruct a tool is flagged.
- Scanned or image-only PDFs are refused with an explanation. OCR would mean a trained model.

## Licences

The code is MIT. Data and dependencies keep their own licences:

| Component | Licence |
| --- | --- |
| O*NET 31.1 | CC BY 4.0 (attribution below) |
| GitHub Linguist `languages.yml` | MIT |
| pdf.js | Apache-2.0 |
| nspell | MIT |
| dictionary-en | MIT and BSD |
| Chakra Petch and IBM Plex fonts | SIL OFL 1.1 |

Licence texts are in `app/vendor/` and `assets/fonts/`.

This product includes information from the O*NET 31.1 Database by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA), used under the CC BY 4.0 licence. O*NET® is a trademark of USDOL/ETA. Éleve has modified some or all of this information. USDOL/ETA has not approved, endorsed or tested these modifications.
