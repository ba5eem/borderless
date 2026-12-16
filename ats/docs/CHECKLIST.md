# Specification compliance checklist

Audit of the scanner in this repository against `ATS_SCANNER_SPECIFICATION.md` (§2 A–Z, §3, §4.3, §7, §8 mandatory regression examples). Audit date 2026-12-15, updated 2026-12-16 (scanner 1.1.0, report schema 1.1.0, ruleset 2026.12.2), 105 rules, `npm test` = 187/187 passing (106 of them in `test/rules.test.mjs`, one per rule plus a completeness check; the browser test is skipped where Playwright is not installed).

Owner decisions applied: the app is 100% AI-free (no LLMs, embeddings, ML or OCR), it makes no network calls (a posting URL is only used to identify the ATS vendor), only Greenhouse and Workable facts were verified (`src/providers/profiles.js`), and the datasets are O\*NET 31.1 and GitHub Linguist (ESCO is not used).

**Status legend**

| Status | Meaning |
|---|---|
| Complete | Implemented, and an automated test covers it |
| Implemented | Code is present, but no dedicated automated test covers it |
| Partial | Some of it is implemented; the gap is stated |
| Excluded | Deliberately not built because of the AI-free or no-network decision; the reason is stated |
| Deferred | Not implemented yet; what is missing is stated |

Paths are relative to `ats/`. Test files are in `test/`. Rule IDs are defined in `src/rules/*-rules.js` (PARSE: `parse-rules.js`, FMT: `format-rules.js`, SEC/CON: `section-rules.js`, WRT/SUM: `writing-rules.js`, GRM: `grammar-rules.js`, CRED/SKL: `credibility-rules.js`).

## A. File ingestion and document validation

| Item | Status | Where | Test |
|---|---|---|---|
| PDF support | Complete | src/ingest/pdf.js (PDF.js) | ingest.test.mjs |
| DOCX support | Complete | src/ingest/docx.js, src/util/zip.js, src/util/xml.js | ingest.test.mjs |
| TXT support | Complete | src/ingest/text.js | ingest.test.mjs |
| RTF support | Complete | src/ingest/rtf.js | ingest.test.mjs |
| Pasted resume text | Complete | src/ingest/index.js (`pasted`), app/app.js | ingest.test.mjs, regression.test.mjs |
| Drag-and-drop uploads | Implemented | app/app.js (`renderScan` drop handlers) | — |
| Detect real file type, not extension | Complete | src/ingest/detect.js; ATS-PARSE-002 | ingest.test.mjs |
| Detect corrupt documents | Complete | src/ingest/index.js, detect.js | ingest.test.mjs |
| Detect password-protected documents | Complete | detect.js (OLE EncryptedPackage), pdf.js (PasswordException) | ingest.test.mjs |
| Detect empty documents | Complete | src/ingest/index.js (`empty_file`, `no_text`) | ingest.test.mjs |
| Detect oversized files | Complete | detect.js `DEFAULT_LIMITS`, index.js (`oversized`) | ingest.test.mjs |
| Detect image-only or scanned PDFs | Complete | pdf.js `imageOnlyPages`; index.js (`image_only`); ATS-PARSE-003 | ingest.test.mjs, regression.test.mjs |
| Detect PDFs without a usable text layer | Complete | pdf.js `emptyPages`/`imageOnlyPages`; ATS-PARSE-001/003 | regression.test.mjs |
| Detect partially readable documents | Implemented | index.js `finish()` sets `status: 'partial'` | — |
| Optional on-device OCR | Excluded (AI-free) | OCR is ML (Tesseract). Image-only files are blocked with an explanation (index.js) | regression.test.mjs (blocked path) |
| Page, word, character counts | Complete | common.js `finalizeDocument`; pdf.js page count | ingest.test.mjs |
| Document language detection | Complete | src/nlp/language.js; ATS-PARSE-022 | rules.test.mjs |
| Broken character encoding detection | Complete | detect.js `decodeText`, `MOJIBAKE_RE`; ATS-PARSE-004 | ingest.test.mjs |
| Embedded fonts with wrong character maps | Implemented | common.js (PUA, `(cid:N)`, garbled ratio); ATS-PARSE-005 | — (no broken-glyph fixture) |
| Batch scanning of multiple resumes | Implemented | scripts/cli.mjs `--batch` (CLI only; the UI has no batch mode) | — |
| Compare PDF and DOCX versions | Complete | src/compare.js `compareReports` | workflow.test.mjs |
| File type and size limits set per provider | Partial: only Greenhouse's 2.5 MB parse limit is encoded (ATS-PARSE-020). Accepted formats are free text only. | src/providers/profiles.js; ATS-PARSE-020 | — |

## B. ATS parsing and extraction

| Item | Status | Where | Test |
|---|---|---|---|
| Extract all readable text | Complete | src/ingest/* | ingest.test.mjs |
| Reconstruct reading order | Complete | pdf.js `detectColumns`/`buildLines` | ingest.test.mjs |
| Detect incorrectly ordered text | Complete | pdf.js stream-order inversions; ATS-PARSE-006 | regression.test.mjs |
| Detect missing or dropped text using independent evidence | Partial: covers image-only pages, link-only email (ATS-PARSE-015), off-page text (ATS-PARSE-009) and stream-vs-geometry order. No general cross-check of extracted text | pdf.js, parse-rules.js | — |
| Detect fragmented words and merged paragraphs | Partial: word splits and merges are detected (ATS-PARSE-007, needs the dictionary). Paragraph merging is detected only as a column-merge count | src/nlp/spell.js `fragmentAndMerge`; ATS-PARSE-006/007 | — |
| Detect overlapping text and duplicate text layers | Complete | pdf.js `duplicateRuns`, `overlappingRuns`; ATS-PARSE-008 | rules.test.mjs (rule_overlap.pdf), ingest.test.mjs |
| Detect malformed bullet characters | Complete | resume/structure.js `MALFORMED_BULLET_RE`; ATS-PARSE-010 | rules.test.mjs |
| Detect unusual Unicode and broken ligatures | Complete | nlp/normalize.js (ligature expansion), common.js; ATS-PARSE-011 | rules.test.mjs |
| Extract hyperlinks and display text | Complete | pdf.js (annotations), docx.js (rels), rtf.js (HYPERLINK); ATS-PARSE-019 | rules.test.mjs |
| Extract text from tables, text boxes, headers and footers | Complete | docx.js regions, rtf.js, pdf.js (repeated header/footer lines) | ingest.test.mjs |
| Identify content simpler parsers may miss | Implemented | ATS-PARSE-012, -013, -019; ATS-FMT-001, -002 | — |
| Document-level extraction confidence | Complete | src/analyze.js `computeExtractionConfidence`; ATS-PARSE-023 | rules.test.mjs |
| Section-level extraction confidence | Implemented | analyze.js (`extractionConfidence.sections`) | — |
| Show the original document beside extracted text | Deferred: only the extracted lines are shown ("What a parser reads" tab); no rendering of the original | app/app.js `pText` | — |
| Highlight unreadable or misordered content in the original | Deferred: no original-document view | — | — |
| Manual correction of extracted fields | Deferred: no field editor. Only job-requirement overrides exist | — | — |
| Keep raw extraction separate from manual corrections | Complete | Corrected text is scanned as a new input; `report.input.correctedFrom` names the original file and hash, the original report is untouched (analyze.js, app.js `scanCorrected`) | infra.test.mjs |
| Export parsed content as TXT | Complete | src/export.js `toParsedText` (pages, sections, hidden lines labelled); app.js Export "Parsed resume text" | infra.test.mjs |
| Export structured parsed content as JSON | Complete | full report JSON (`document.lines`, `resume.*`); app/app.js `pExport`; cli `--format json` | workflow.test.mjs |
| Keep page, span and bounding-box provenance | Complete | Report lines keep `bbox`; evidence keeps line index and span (analyze.js `summarizeDoc`, job-match.js `span()`) | infra.test.mjs |
| Separate observed extraction errors from speculative provider risks | Complete | `evidenceClass` on every rule (src/rules/engine.js) | regression.test.mjs, scoring-rules.test.mjs |

## C. Resume formatting checks

| Item | Status | Where | Test |
|---|---|---|---|
| Multiple columns | Complete | pdf.js; docx.js/rtf.js (`w:cols`, `\cols`); ATS-PARSE-006 | ingest.test.mjs, regression.test.mjs |
| Layout tables and nested tables | Complete | docx.js; ATS-FMT-001 | ingest.test.mjs |
| Text boxes and floating elements | Complete | docx.js (`txbxContent`, `wp:anchor`); ATS-FMT-002 | ingest.test.mjs |
| Images containing important information | Partial: images are detected and flagged. Their content cannot be read (no OCR) | ATS-FMT-003 | ingest.test.mjs (detection) |
| Profile photographs | Implemented (heuristic) | ATS-FMT-004 | — |
| Decorative graphics, charts, infographics | Complete | docx.js (chart, SmartArt, shapes), pdf.js (rects); ATS-FMT-003 | rules.test.mjs |
| Skill bars and star ratings | Complete | ATS-FMT-005 | rules.test.mjs |
| Icons replacing essential text | Complete | ATS-PARSE-011 (emoji/symbol glyphs and icon fonts: Font Awesome, Material Icons, Wingdings, Dingbats…), ATS-PARSE-015 (link-only email). Icon images are reported by ATS-FMT-003 as images | rules.test.mjs (rule_icon_font.pdf/.docx) |
| Contact info in headers or footers | Complete | ATS-PARSE-012 (Greenhouse-sourced) | rules.test.mjs, regression.test.mjs (skipped on paste only) |
| Excessive letter spacing | Complete | ATS-FMT-006, ATS-PARSE-014 | ingest.test.mjs |
| Unreadably small fonts | Complete | ATS-FMT-007 | rules.test.mjs, regression.test.mjs (unavailable on paste) |
| Excessive font variations | Complete | ATS-FMT-008 | rules.test.mjs |
| Inconsistent font and heading sizes | Complete | ATS-FMT-009: heading sizes and body-size outliers (`bodySizeOutliers`) | rules.test.mjs (rule_body_size.docx) |
| Inconsistent bold and italic | Complete | ATS-FMT-010 | rules.test.mjs |
| Inconsistent paragraph and line spacing | Implemented (DOCX only) | ATS-FMT-011 | — |
| Inconsistent indentation and bullet styles | Complete | ATS-FMT-012: bullet markers and DOCX left indents per list level (docx.js `listLevel`, `indentLeft`) | rules.test.mjs (rule_indent_mixed.docx) |
| Excessively narrow margins | Complete | ATS-FMT-013 | rules.test.mjs, regression.test.mjs (unavailable on paste) |
| Text outside page boundaries | Complete | pdf.js `outsidePage`; ATS-PARSE-009 | rules.test.mjs |
| Excess white space and blank pages | Complete | ATS-FMT-017, ATS-PARSE-003 (`emptyPages`) | rules.test.mjs |
| Poorly placed page breaks | Implemented (PDF) | ATS-FMT-020 | — |
| Sections split awkwardly across pages | Complete | ATS-FMT-020: a role header separated from its bullets, and a section heading left as the last line of a page | rules.test.mjs (rule_page_break.pdf, clean.pdf) |
| Low text-to-background contrast | Complete: light fill colours are detected in both DOCX runs and PDF text operators (contrast below about 1.6:1 against white). Light text on a dark shape in a PDF may be a false positive | docx.js; pdf.js; ATS-FMT-014 | ingest.test.mjs |
| Hidden, transparent or white-on-white text | Complete | docx.js, pdf.js, rtf.js; ATS-CRED-009 | ingest.test.mjs, regression.test.mjs |
| Nonstandard or inconsistent date formats | Complete | ATS-FMT-015 | rules.test.mjs |
| Length wrong for role or document type | Complete | ATS-FMT-016 (profile page limits) | rules.test.mjs |
| File format conflicts with employer instructions | Complete | job/parse.js `fileFormatInstructions`; ATS-FMT-018 | rules.test.mjs |
| Generic or placeholder filename | Complete | ATS-FMT-019 | rules.test.mjs |
| Pasted text: layout checks unavailable, not failed | Complete | engine.js capability skip (`CAP_EXPLAIN`) | regression.test.mjs, ingest.test.mjs |

## D. Resume section identification

| Item | Status | Where | Test |
|---|---|---|---|
| Contact information | Complete | src/resume/contact.js | workflow.test.mjs (export redaction) |
| Professional headline | Implemented | resume/structure.js `extractHeadline` | — |
| Professional summary | Implemented | structure.js `extractSummary` | — |
| Career objective | Complete | sections.js `objective`; ATS-SEC-006 | rules.test.mjs |
| Work experience | Complete | structure.js | regression.test.mjs |
| Technical skills | Complete | structure.js `extractSkills` | regression.test.mjs |
| Professional and interpersonal skills | Implemented | sections.js `soft_skills` | — |
| Education | Complete | structure.js `extractEducation` | regression.test.mjs |
| Certifications | Implemented | structure.js `extractCertifications` | — |
| Professional licenses | Implemented | sections.js `licenses` | — |
| Projects | Implemented | sections.js | — |
| Publications | Implemented | sections.js | — |
| Research experience | Implemented | sections.js | — |
| Patents | Implemented | sections.js | — |
| Awards | Implemented | sections.js | — |
| Languages | Implemented | sections.js | — |
| Volunteer experience | Implemented | sections.js; structure.js role types | — |
| Professional affiliations | Implemented | sections.js | — |
| Portfolio | Implemented | sections.js | — |
| Open-source contributions | Implemented | sections.js | — |
| Military experience | Implemented | sections.js; structure.js role types | — |
| Internships | Implemented | sections.js; structure.js role types | — |
| Training and professional development | Implemented | sections.js `training` | — |
| Missing, duplicate and empty sections | Complete | ATS-SEC-001..004 | rules.test.mjs |
| Alternative and localized headings | Implemented | sections.js (EN/ES/FR/DE/PT/IT) | — |
| Warn about unconventional headings | Complete | ATS-PARSE-016 | rules.test.mjs |
| Content in the wrong section | Implemented (heuristic) | ATS-SEC-009 | — |
| Section order by career level and role | Complete | ATS-SEC-005 | rules.test.mjs |

## E. Contact information validation

| Item | Status | Where | Test |
|---|---|---|---|
| Full name detection | Complete | contact.js `detectName`; ATS-PARSE-014 | workflow.test.mjs |
| Email detection and syntax check | Complete | contact.js `validateEmail`; ATS-PARSE-015, ATS-CON-001 | workflow.test.mjs |
| Phone, international numbers, country codes | Complete | contact.js `analyzePhone`; ATS-CON-003 | rules.test.mjs |
| Location detection | Complete | contact.js; ATS-CON-004 | rules.test.mjs |
| LinkedIn URL detection | Complete | contact.js `classifyUrl`; ATS-CON-005 | rules.test.mjs |
| GitHub URL detection | Complete | contact.js; ATS-CON-006 | rules.test.mjs |
| Portfolio or personal website | Complete | contact.js; ATS-CON-006 | rules.test.mjs |
| Malformed URL detection | Complete | ATS-CON-007 (including unsafe schemes) | rules.test.mjs |
| Duplicate contact information | Complete | ATS-CON-007 (URLs), ATS-CON-001 (emails) | rules.test.mjs |
| Contact info a parser cannot reach | Complete | ATS-PARSE-012, -013, -015 | rules.test.mjs |
| Placeholder contact details | Complete | contact.js; ATS-CON-001/003, ATS-CRED-001 | rules.test.mjs |
| Missing preferred contact method | Complete | ATS-CON-008 | rules.test.mjs |
| Show the extracted contact record | Complete | app.js `pOverview` ("Contact details as parsed") | browser.test.mjs |

## F. Job description ingestion and analysis

| Item | Status | Where | Test |
|---|---|---|---|
| Pasted job descriptions | Complete | src/job/parse.js; app/app.js | regression.test.mjs |
| Job posting documents | Implemented | app.js "Load posting from a file" → worker `ingest-text` (PDF, DOCX, RTF, TXT through the same ingest pipeline); CLI `--job` | — (checked by hand in a browser) |
| Import from public URLs | Excluded (no-network): the URL is used only to identify the vendor and is labelled "never opened"; paste is the only input | app/app.js, providers/profiles.js | — |
| Company, job title, department | Implemented | job/parse.js `parseJob` | — |
| Employment type and seniority | Implemented | job/parse.js `extractLogistics`, `seniorityOf` | — |
| Location and remote/hybrid/onsite | Implemented | `extractLogistics` | — |
| Geographic restrictions for remote work | Implemented | `extractLogistics` (`locationRestrictions`) | — |
| Compensation and currency | Implemented | `extractLogistics` | — |
| Required years of experience | Complete | job/parse.js `extractYears` | regression.test.mjs |
| Education level and degree subject | Complete | `extractEducationReq` | regression.test.mjs |
| Certifications and licenses | Complete | taxonomy certs (incl. RN, PE, CPA, CDL) | regression.test.mjs |
| Language requirements | Implemented | `extractLogistics` (languages) | — |
| Technical and interpersonal requirements | Complete | `conceptGroups`, soft-skill category | regression.test.mjs |
| Job responsibilities | Implemented | job/parse.js; match/job-match.js coverage | — |
| Travel requirements | Implemented | `extractLogistics` | — |
| Security clearance | Implemented | `extractLogistics` | — |
| Work authorization and sponsorship | Complete | `extractLogistics` | regression.test.mjs (citizenship) |
| Application instructions | Implemented | job/parse.js (`instructions` section) | — |
| Mandatory vs preferred | Implemented | `PREF_CUE`/`MAND_CUE`, section headings | — |
| Alternatives (AND/OR, equivalent experience) | Complete | `conceptGroups` OR-groups, education alternatives | regression.test.mjs |
| Ambiguous requirements and confidence | Implemented | `job.ambiguous`, per-requirement `confidence`, `unparsed` kind | — |
| Remove marketing, benefits and EEO text from scoring | Complete | `EEO_LINE`, `BENEFIT_LINE`, `job.boilerplate` | regression.test.mjs |
| Detect and deduplicate repeated requirements | Implemented | job/parse.js merge (`mentions`, `sources`) | — |
| Keep source text for every requirement | Implemented | `sources[]` (line, text, offset) | — |
| Manual review and correction of requirements | Complete | app.js `editReq`; analyze.js `applyRequirementEdits` re-parses the edited text, keeps importance and the original wording | match.test.mjs, browser.test.mjs |
| Postings with no clear qualifications | Complete | `job.noQualifications` | regression.test.mjs |
| Keep employer instructions apart from writing advice | Implemented | `applicationInstructions`, ATS-FMT-018 | — |

## G. Keyword extraction and matching

| Item | Status | Where | Test |
|---|---|---|---|
| Hard and soft skills | Implemented | src/taxonomy/curated.js, taxonomy/index.js | — |
| Technical and industry keywords | Implemented | O*NET technology skills + curated (src/data/onet.json) | — |
| Languages, frameworks, software, platforms, tools | Complete | Linguist + curated taxonomy | regression.test.mjs |
| Methods, certifications, compliance terms, domain vocabulary | Implemented | curated.js (Agile, GDPR, HIPAA, SOX, certs) | — |
| Multiword phrases | Complete | taxonomy/index.js `findConcepts` | regression.test.mjs |
| Exact keyword matching | Complete | `findConcepts`, search/boolean.js | regression.test.mjs, search.test.mjs |
| Case-insensitive matching where appropriate | Complete | case-sensitive aliases (`cs`) | regression.test.mjs |
| Singular/plural | Complete | nlp/normalize.js `singular`, `tokenKey` | regression.test.mjs (REST APIs) |
| Context-aware stemming and lemmatization | Partial: conservative singularization only; no lemmatizer | nlp/normalize.js | — |
| Hyphenation and punctuation normalization | Implemented | `foldQuotes`, `tokenKey`, tokenizer | — |
| Abbreviations and acronym expansion | Complete | taxonomy aliases (K8s, CI/CD, AWS) | regression.test.mjs |
| Synonyms and alternate spellings | Complete | taxonomy aliases | regression.test.mjs |
| British/American spelling | Implemented | normalize.js `BRITISH_AMERICAN` | — |
| Related technology without assuming equivalence | Complete | taxonomy `relate` (`rel:`, `ctx:`) | regression.test.mjs |
| Keyword frequency and importance weighting | Complete | scoring.js `requirementWeight`, `mentions` | scoring-rules.test.mjs |
| Keyword locations in resume and posting | Implemented | evidence spans (lineId, section); requirement `sources` | — |
| Required and preferred coverage separately | Implemented | `compatibility.keywordCoverage` by importance | — |
| Missing and partly matched keywords | Implemented | statuses `not_found`, `listed`, `related`, `contextual` | — |
| Related but non-equivalent skills | Complete | job-match.js (`related`) | regression.test.mjs |
| Irrelevant keywords | Deferred: no check flags resume keywords that do not fit the target job | — | — |
| Keyword stuffing and repetition | Implemented | ATS-CRED-010; repetition cap | — |
| Hidden keywords | Complete | ATS-CRED-009; `hidden_only` status | regression.test.mjs |
| Manual keyword exclusion | Implemented | requirement `excluded` override | — |
| Manual keyword importance | Implemented | requirement `importance` override | — |
| Live recalculation after edits | Complete | Overrides and requirement edits rescan; resume text can be corrected in the parsed-text tab and rescanned (app.js `openEditor`, `scanCorrected`) | browser.test.mjs (requirement edit) |

## H. Keyword matching rules

| Item | Status | Where | Test |
|---|---|---|---|
| Correct word boundaries (C++, C#, .NET, Node.js, CI/CD) | Complete | nlp/tokenize.js `KEEP_COMPOUNDS` | regression.test.mjs, search.test.mjs |
| Keep meaningful punctuation and case | Complete | tokenizer; `cs` aliases | regression.test.mjs |
| Detect negated statements | Complete | match/evidence.js `NEGATION` | regression.test.mjs |
| Learning/interest vs professional use | Complete | evidence.js `LEARNING` | regression.test.mjs |
| Planned vs earned certifications | Complete | evidence.js `PLANNED`; structure.js `certRecord`; ATS-CRED-008 | rules.test.mjs |
| Equivalents vs related skills | Complete | taxonomy `relate` | regression.test.mjs |
| Ambiguous terms resolved by context (Go, R, Spring, Excel) | Complete | taxonomy `ambiguousOk` | regression.test.mjs |
| Confidence and manual review for uncertain matches | Complete | job-match.js `matchConfidence` (fixed table by match type and evidence); shown per requirement | match.test.mjs |
| Deduplicate synonymous requirements | Implemented | job/parse.js merge by concept IDs | — |
| No unlimited credit for repeats | Complete | config `repetitionBonusCap` | scoring-rules.test.mjs |
| Explicit requirements over repeat frequency | Complete | scoring.js (inferred halved, capped bonus) | scoring-rules.test.mjs |
| No indiscriminate fuzzy matching | Complete | no fuzzy matching anywhere; explicit relations only | regression.test.mjs |
| Exact search kept apart from synonym matching | Complete | search/boolean.js modes | search.test.mjs |
| Classification table (Java/JavaScript … Azure/AWS) | Complete | taxonomy/curated.js | regression.test.mjs |

## I. Skill evidence analysis

| Item | Status | Where | Test |
|---|---|---|---|
| Skill in skills section | Complete | evidence.js `evidenceStrength` (listed) | regression.test.mjs |
| Skill in summary | Implemented | evidence.js (listed, "mentioned in summary") | — |
| Skill shown in work history | Complete | evidence.js (demonstrated/applied) | regression.test.mjs |
| Skill shown in personal projects | Implemented | evidence.js `EXP_SECTIONS` | — |
| Skill shown in open-source work | Implemented | evidence.js `EXP_SECTIONS` | — |
| Skill shown in coursework | Implemented | evidence.js (education/training) | — |
| Skill backed by a certification | Implemented | evidence.js (certifications section) | — |
| Skill backed by accomplishments | Implemented | evidence.js (outcome → demonstrated) | — |
| Skill tied to dated work or projects | Implemented | evidence `entryEnd`, `recency` | — |
| Recent vs historical evidence | Implemented | job-match.js `recency` (reported, not weighted) | — |
| Skill listed without supporting detail | Complete | ATS-SKL-001; `listed` status | regression.test.mjs |
| Skill claimed only as an interest | Complete | `learning` status | regression.test.mjs |
| Skill currently being learned | Complete | `learning` status | regression.test.mjs |
| Not enough information to judge proficiency | Complete | job-match.js `proficiencyOf`: demonstrated, applied, or insufficient (listed only) | match.test.mjs |
| Strongest supporting passage per requirement | Implemented | job-match.js `strongest`, evidence list | — |
| Presence kept separate from evidence strength | Complete | `presence` vs `credit`; keyword coverage | regression.test.mjs |

## J. Job title and seniority matching

| Item | Status | Where | Test |
|---|---|---|---|
| Exact job title match | Implemented | job-match.js `matchTitle` | — |
| Equivalent and related titles | Implemented | resume/titles.js `TITLE_FAMILIES`, O*NET related | — |
| Occupational category and function | Implemented | titles.js `onetCodes`; responsibility coverage | — |
| Seniority levels (junior … executive) | Implemented | titles.js `SENIORITY`, `seniorityOf` | — |
| Individual contributor vs management | Complete | job-match.js `managementFit` compares the posting (MANAGES_PEOPLE) with management roles on the resume | match.test.mjs |
| Career progression analysis | Deferred: not implemented | — | — |
| Transferable experience | Partial: related O*NET occupations and 2+ shared job skills only | job-match.js | — |
| Headline alignment | Complete | `matchTitle` (headline candidate); ATS-SUM-005 | rules.test.mjs |
| Most recent relevant title | Implemented | `matchTitle` recency weighting | — |
| Expand title abbreviations | Implemented | titles.js `TITLE_ABBREV` | — |
| Flag seniority mismatch with uncertainty | Implemented | `matchTitle` seniority note | — |
| Relevant experience despite unusual titles | Implemented | `matchYears` relevant roles (2+ job concepts) | — |

## K. Work experience and employment history

| Item | Status | Where | Test |
|---|---|---|---|
| Employers, titles, locations, dates | Complete | resume/structure.js | workflow.test.mjs, regression.test.mjs |
| Current employment status | Implemented | structure.js (`current`) | — |
| Total professional experience | Complete | structure.js `totalExperience` | regression.test.mjs |
| Relevant professional experience | Implemented | job-match.js `matchYears` (domain scope) | — |
| Occupation or skill-specific experience only when supported | Complete | `matchYears` (explicit statement only) | regression.test.mjs |
| Management and industry-specific experience | Partial: management scope only; no industry-specific calculation | `matchYears` | — |
| Compare experience with job requirements | Complete | `matchYears` | regression.test.mjs |
| Overlapping dates without double counting | Complete | resume/dates.js `unionMonths`; ATS-CRED-005 | regression.test.mjs, scoring-rules.test.mjs |
| Missing, future, reversed and out-of-order dates | Complete | dates.js `rangeBounds`; ATS-CRED-002/003/004 | scoring-rules.test.mjs |
| Consulting, freelance, contract, part-time, self-employment, internship | Implemented | structure.js `ROLE_TYPE_RE` | — |
| Leadership, team management, ownership, cross-functional work | Complete | structure.js `entrySignals` (ownership, cross-functional) and `isManagement`; report `experience[].signals`, `management` | match.test.mjs |
| Gaps are informational, never penalized | Implemented | ATS-CRED-006 (severity info, unscored) | — |
| Precise calculations vs estimates | Implemented | `approximate`, min/max months | — |
| Present, month-only, year-only and localized dates | Complete | dates.js (EN/ES/FR/DE month names) | scoring-rules.test.mjs |
| Uncertain dates shown as ranges | Complete | `minMonths`/`maxMonths`; requirement `range` | regression.test.mjs |

## L. Education and certification matching

| Item | Status | Where | Test |
|---|---|---|---|
| Education section detection | Complete | sections.js; structure.js | regression.test.mjs |
| Institution, degree type, subject, completion status | Complete | structure.js `extractEducation` | regression.test.mjs |
| International degree abbreviations | Implemented | structure.js `DEGREE_PATTERNS` | — |
| Compare required degree and field | Complete | job-match.js `matchEducation` | regression.test.mjs |
| Relevant coursework and academic projects | Implemented | `coursework` field; projects section | — |
| Certification name, issuer, ID, dates, expiry | Complete | structure.js `certRecord`, `certIssuer` (issuer dictionary or "issued by X") | match.test.mjs |
| Completed, ongoing and planned certifications | Complete | `certRecord` status; ATS-CRED-008 | rules.test.mjs |
| Professional license matching | Implemented | taxonomy cert/license concepts | — |
| Alternative education and equivalent experience | Complete | `matchEducation` branches | regression.test.mjs |
| Continuing education | Implemented | sections.js `training` | — |

## M. Eligibility and knockout checks

| Item | Status | Where | Test |
|---|---|---|---|
| Work authorization | Implemented | src/match/eligibility.js | — |
| Geographic eligibility and remote restrictions | Implemented | eligibility.js `location` | — |
| Sponsorship | Implemented | eligibility.js `sponsorship` | — |
| Security clearance | Implemented | eligibility.js `clearance` | — |
| Required licenses and certifications | Complete | eligibility.js `credential:` | regression.test.mjs |
| Minimum relevant experience | Complete | evaluated as an `experience_years` requirement (scored in compatibility, not in the eligibility list) | regression.test.mjs |
| Mandatory language proficiency | Implemented | eligibility.js `language:` | — |
| Working hours and time zone | Complete | src/match/timezone.js (offsets and abbreviations, a range when daylight saving is unknown; assumes 9:00–17:00 employer hours, stated in the result); parse.js `job.timezone.offsets/overlapHours`; app asks for time zone and hours | match.test.mjs, browser.test.mjs |
| Travel and relocation | Implemented | eligibility.js | — |
| Onsite attendance | Implemented | eligibility.js `onsite` | — |
| Employment type | Implemented | eligibility.js `employment_type` | — |
| Salary, only when both sides are comparable | Implemented | eligibility.js `salary` (no currency conversion) | — |
| User-defined application questions | Implemented | eligibility.js `customQuestions`; app.js eligibility form (question | required | answer) | — (engine path has no dedicated test; checked by hand in a browser) |
| Requirements needing candidate confirmation | Complete | `needsConfirmation` | regression.test.mjs |
| Eligibility kept out of numeric scores | Complete | analyze.js | regression.test.mjs |

## N. Professional summary analysis

| Item | Status | Where | Test |
|---|---|---|---|
| Summary presence and length | Complete | ATS-SUM-001 | rules.test.mjs |
| Target job relevance | Complete | ATS-SUM-003 | rules.test.mjs |
| Headline consistency | Complete | ATS-SUM-005 | rules.test.mjs |
| Relevant experience, industry and technical skills | Partial: concept presence only (ATS-SUM-002); no industry check | writing-rules.js | — |
| Specialization and value proposition | Partial: only the generic/self-intro detection in ATS-SUM-002 | writing-rules.js | — |
| Demonstrated accomplishments | Partial: metric presence feeds ATS-SUM-002 only | writing-rules.js | — |
| Generic language, buzzwords, unsupported claims | Complete | ATS-SUM-002, ATS-WRT-005, ATS-CRED-013 | rules.test.mjs |
| Redundant information | Deferred: not implemented | — | — |
| First-person pronouns as style advice | Complete | ATS-WRT-012 covers bullets and the summary | rules.test.mjs |
| Unnecessary career objectives | Complete | ATS-SEC-006 | rules.test.mjs |
| Contradictions with employment history | Complete | ATS-SUM-004 | rules.test.mjs |
| Seniority consistency | Complete | ATS-SUM-005 | rules.test.mjs |
| Summary readability | Complete | ATS-GRM-008 (includes summary) | rules.test.mjs |

## O. Bullet-point quality analysis

| Item | Status | Where | Test |
|---|---|---|---|
| Strong and weak action verbs | Complete | analysis/bullets.js; ATS-WRT-001/002 | scoring-rules.test.mjs |
| Repeated action verbs | Complete | ATS-WRT-003 | rules.test.mjs |
| Passive voice | Complete | bullets.js; ATS-WRT-004 | scoring-rules.test.mjs |
| Filler, adjectives and jargon | Complete | ATS-WRT-006 (filler, redundancy and a jargon list, lexicon.js `JARGON`) | rules.test.mjs |
| Generic responsibility statements | Complete | ATS-WRT-001 | rules.test.mjs |
| Achievement-oriented statements | Complete | ATS-WRT-007, ATS-WRT-015 | rules.test.mjs |
| Quantified accomplishments | Complete | analysis/metrics.js; ATS-WRT-007 | scoring-rules.test.mjs |
| Clear business and technical outcomes | Complete | ATS-WRT-015 (result detection) | rules.test.mjs |
| Clear individual contribution | Complete | ATS-WRT-014 | rules.test.mjs |
| Ownership, accountability, scope | Partial: ownership and cross-functional signals are detected per role (`entrySignals`) and reported, and ATS-WRT-014 covers scope; no writing rule asks for ownership wording | structure.js, writing-rules.js | match.test.mjs |
| Relevance to the target role | Complete | ATS-WRT-017 | rules.test.mjs |
| Bullet length (too short or long) | Complete | ATS-WRT-008 | rules.test.mjs |
| Dense paragraph-style bullets | Complete | ATS-WRT-009 | rules.test.mjs |
| Inconsistent punctuation and verb tense | Complete | ATS-WRT-016, ATS-WRT-010 | rules.test.mjs |
| Repeated or redundant bullets | Complete | ATS-WRT-011 | rules.test.mjs |
| Missing context | Partial: short and unfinished bullets (ATS-WRT-008) and missing method, result or challenge (ATS-WRT-015). Whether a reader lacks context is a judgment no rule can make | writing-rules.js | rules.test.mjs |
| Unclear technical abbreviations | Deferred: not implemented (acronyms are only exempted from spelling) | — | — |
| Unsubstantiated superlatives | Complete | ATS-WRT-013 | rules.test.mjs |
| First-person and weak openers | Complete | ATS-WRT-012, ATS-WRT-001 | rules.test.mjs |
| Action–method–result structure | Complete | bullets.js `structure`; ATS-WRT-015 | scoring-rules.test.mjs |
| Challenge–action–result structure | Complete | ATS-WRT-015 reports bullets that name the challenge, action and result | rules.test.mjs |
| Suggest improvements to individual bullets | Complete | bullets.js `rewriteTemplate` | scoring-rules.test.mjs |
| Point to the exact problem text | Implemented | rule `items` (line ID + note) | — |
| Fact-preserving rewrites; never invent metrics | Complete | `rewriteTemplate` (bracketed placeholders) | scoring-rules.test.mjs |

## P. Quantifiable achievement detection

| Item | Status | Where | Test |
|---|---|---|---|
| Revenue and cost | Complete | metrics.js `currency` | scoring-rules.test.mjs |
| Time saved, performance, productivity, efficiency | Implemented | metrics.js `time_saved`, `percentage`, `multiplier` | — |
| Latency and availability | Complete | metrics.js | scoring-rules.test.mjs |
| Customer satisfaction, users, customers | Complete | metrics.js `scale` | scoring-rules.test.mjs |
| Projects, team members, systems | Complete | metrics.js `team_size`, `count` | scoring-rules.test.mjs |
| Devices, applications, transactions | Implemented | metrics.js `scale`/`count` | — |
| Data volume, errors, defects, adoption | Implemented | metrics.js | — |
| Percentage, money, time, scale, complexity | Complete | metrics.js (complexity: "6 teams", "3 time zones") | scoring-rules.test.mjs |
| Before-and-after comparisons | Complete | metrics.js `before_after` ("from X to Y") | scoring-rules.test.mjs |
| Units, ranges and approximate values | Implemented | metrics.js (`UNIT`, `+`, decimals) | — |
| Exclude dates, versions, addresses, phones | Complete | metrics.js `NON_METRIC` | scoring-rules.test.mjs |
| Numeric claims vs real outcomes | Complete | `NON_METRIC` (tenure), `OUTCOME_VERBS` | scoring-rules.test.mjs |
| Qualitative accomplishments without numbers | Implemented | `OUTCOME_VERBS` in ATS-WRT-015 and evidence strength | — |

## Q. Grammar, spelling and readability

| Item | Status | Where | Test |
|---|---|---|---|
| Spelling, grammar, typos | Partial: Hunspell-dictionary spelling (ATS-GRM-001); no general grammar engine | src/nlp/spell.js | — |
| Duplicate words | Complete | ATS-GRM-002 | rules.test.mjs |
| Wrong, missing or excess punctuation | Complete | ATS-GRM-006 | rules.test.mjs |
| Capitalization inconsistencies | Complete | ATS-GRM-004: technical-term casing, and heading/job-title case styles that mix | rules.test.mjs |
| Unclear fragments and run-ons | Complete | ATS-GRM-005 (fragments deliberately not flagged) | rules.test.mjs |
| Verb tense and subject-verb agreement | Partial: tense (ATS-WRT-010) only; no subject-verb agreement | writing-rules.js | — |
| Commonly confused words | Complete | ATS-GRM-003 | rules.test.mjs |
| Unnecessary adverbs and adjectives | Complete | ATS-WRT-006 | rules.test.mjs |
| Clichés, buzzwords, vague and redundant phrases | Complete | ATS-WRT-005/006 | rules.test.mjs |
| Overly complex sentences | Complete | ATS-GRM-005 | rules.test.mjs |
| Average sentence and bullet length | Complete | ATS-GRM-008, ATS-WRT-008 | rules.test.mjs |
| Paragraph density and readability | Complete | ATS-GRM-008, ATS-WRT-009 | rules.test.mjs |
| Technical-term exemptions | Implemented | analyze.js `exemptWords`; spell.js | — |
| Custom user dictionary | Implemented | `userDictionary` (Settings) | — |
| Regional spelling preference | Complete | `spellingRegion`; ATS-GRM-007 | rules.test.mjs |
| Language-specific grammar rules | Partial: English only; other languages are marked unavailable | engine.js `english` capability | — |
| Don't treat normal resume fragments as errors | Complete | ATS-GRM-008 (informational) | rules.test.mjs |
| Mark unsupported language checks unavailable | Implemented | engine.js `CAP_EXPLAIN.english` | — |

## R. Resume credibility and consistency

| Item | Status | Where | Test |
|---|---|---|---|
| Contradictory claims, dates, titles, education | Complete | ATS-SUM-004 (years and degree claims vs history), ATS-CRED-002 (dates), ATS-CRED-008 (certifications); job-match.js marks requirements `contradicted` by the resume's own statements | rules.test.mjs, match.test.mjs |
| Duplicate jobs and certifications | Complete | ATS-CRED-007 | rules.test.mjs |
| Inconsistent employer naming | Deferred: only exact duplicates are found | — | — |
| Lorem Ipsum and placeholders | Complete | ATS-CRED-001 | rules.test.mjs |
| Unfilled template variables | Complete | ATS-CRED-001 | rules.test.mjs |
| Incomplete sentences | Complete | ATS-WRT-008: bullets that end mid-sentence (dangling conjunction, article or punctuation) | rules.test.mjs, scoring-rules.test.mjs |
| Unsupported expertise or leadership claims | Complete | ATS-CRED-013 | rules.test.mjs |
| Certifications shown as completed when not | Complete | ATS-CRED-008 | rules.test.mjs |
| Unclear credit for team results | Complete | ATS-WRT-014 | rules.test.mjs |
| Keyword manipulation and invisible text | Complete | ATS-CRED-009, ATS-CRED-010 | regression.test.mjs |
| Job-posting text copied into the resume | Complete | ATS-CRED-011 | rules.test.mjs |
| Prompt-injection text (diagnostic only) | Complete | ATS-CRED-012 | scoring-rules.test.mjs |
| Claims needing candidate clarification | Implemented | ATS-SUM-004, ATS-CRED-008, eligibility `needsConfirmation` | — |

## S. Recruiter search simulator

| Item | Status | Where | Test |
|---|---|---|---|
| Exact keyword and phrase searches | Complete | src/search/boolean.js | search.test.mjs |
| Boolean AND, OR, NOT | Complete | boolean.js | search.test.mjs |
| Parenthesized expressions | Complete | boolean.js | search.test.mjs |
| Wildcards where the selected profile supports them | Complete | boolean.js `wildcards` option from the provider's documented operators; `no_wildcard` warning | search.test.mjs |
| Title, employer, education, skills, location searches | Complete | boolean.js `location` field (contact and role locations) | search.test.mjs |
| Section-specific searches | Complete | field prefixes | search.test.mjs |
| Generate representative recruiter queries | Implemented | search/simulate.js `generateSearches` | — |
| Show whether the resume satisfies each query | Implemented | simulate.js; app/app.js `pSearch` | — |
| Highlight matched text and explain non-matches | Complete | boolean.js term `at` spans and `why`; app.js `hitLine` marks the span with `<mark>` (text nodes only) | search.test.mjs |
| User-written queries | Complete | app.js `pSearch` → worker `search` | search.test.mjs |
| Compare searchability before and after changes | Deferred: compare.js does not diff search results | — | — |
| Exact vs synonym-aware behavior | Complete | `mode: exact/synonyms` | search.test.mjs |
| Validate syntax; show errors, precedence and operators | Complete | `BooleanSyntaxError` with position; UI hint | search.test.mjs |

## T. ATS provider compatibility

| Item | Status | Where | Test |
|---|---|---|---|
| Detect provider from the application URL, with confidence and unknown fallback | Complete: the report records the detection's confidence and evidence; an explicit choice wins | src/providers/profiles.js; src/analyze.js | scoring-rules.test.mjs |
| Versioned provider profiles | Implemented | `PROVIDER_PROFILES_VERSION` | — |
| Accepted file formats | Partial: free-text note for Greenhouse only; no structured list | profiles.js | — |
| Documented upload and parsing limits | Implemented (Greenhouse 2.5 MB parse limit only; others unverified) | profiles.js; ATS-PARSE-020 | — |
| Documented parsing limits and search behavior | Implemented (Greenhouse, Workable) | profiles.js facts; simulate.js `providerSyntax` | — |
| Provider advice grounded in public evidence | Implemented | ATS-PARSE-006/012/013/014/017/018/020, ATS-FMT-001/002/003/006, ATS-CRED-001 cite Greenhouse | scoring-rules.test.mjs (catalog) |
| Link findings to official documentation | Complete | rule `source` | scoring-rules.test.mjs |
| Record verification date and source version | Complete | `sourceVerifiedAt`, fact `verifiedAt` | scoring-rules.test.mjs |
| Generic fallback for unknown providers | Complete: with no provider chosen or detected, `PROVIDERS.generic` is used, and ATS-PARSE-020 shows Greenhouse's limit as a labelled reference point | profiles.js, analyze.js | rules.test.mjs (ATS-PARSE-020), scoring-rules.test.mjs |
| Label unverified or unsupported behavior | Implemented | `verified: false`, UI "(unverified)", Lever `notes` | — |

## U. Interactive requirements matrix

| Item | Status | Where | Test |
|---|---|---|---|
| Every requirement next to its resume evidence | Implemented | app/app.js `pRequirements` | — |
| Original and normalized requirement, importance, match type, confidence, evidence strength | Complete | Report requirements carry `original`, `matchConfidence`, `strength`, `proficiency`; app.js `pRequirements` shows them | match.test.mjs |
| Highlight supporting text and jump to its location | Implemented | Evidence and finding line links jump to the line in the parsed-text tab (app.js `jumpToLine`) | — (checked by hand in a browser) |
| Distinguish exact … contradicted matches | Complete | job-match.js assigns `contradicted` when the resume's own years statement is below the requirement | match.test.mjs, regression.test.mjs |
| Alternative groups and which branch satisfied them | Complete | job-match.js (`altNote`, education `branches`) | regression.test.mjs |
| Corrections, overrides, exclusions without changing documents | Implemented | `overrides.requirements` (importance/status/excluded) | — |
| Filter by missing, mandatory, preferred, uncertain, matched | Deferred: the requirements tab has no filters | — | — |
| Recalculate immediately after corrections | Implemented | app.js `rescan` | — |

## V. Resume comparison

| Item | Status | Where | Test |
|---|---|---|---|
| Original vs optimized resume | Complete | src/compare.js; History → compare | workflow.test.mjs |
| Two resume versions | Complete | `compareReports` | workflow.test.mjs |
| One resume against multiple jobs | Implemented | app.js history "One resume, several jobs" (grouped by resume hash, ordered by compatibility); compare.js `strongestForJob` | — (UI grouping checked by hand) |
| Multiple resumes against one job | Complete | `strongestForJob`; cli `--batch` | workflow.test.mjs |
| Improvements and regressions | Implemented | `improved`/`regressed` | — |
| Added and removed keywords | Complete | `keywordsAdded`/`keywordsRemoved` | workflow.test.mjs |
| Changed accomplishments and formatting | Implemented | compare.js `linesAdded`/`linesRemoved`, shown in the history comparison | — (UI checked by hand) |
| Score changes by category | Implemented | `scores` deltas | — |
| Strongest resume for a job, with disclosed method | Complete | `strongestForJob.method` | workflow.test.mjs |
| Track improvements over time | Implemented | app.js `timeline`: compatibility and readiness per posting, oldest first, with change per scan | — (UI checked by hand) |
| Compare only compatible versions; offer rescan | Complete | `compatibleVersions`, `note` | workflow.test.mjs |

## W. Personal content library integration

| Item | Status | Where | Test |
|---|---|---|---|
| Search imported resumes for missing skills | Complete | src/library.js `searchLibrary` | workflow.test.mjs |
| Search stored employment descriptions | Complete | `libraryEntriesFromDoc` (experience bullets) | workflow.test.mjs |
| Search stored accomplishments and projects | Implemented | library.js (projects) | — |
| Search stored education and certifications | Complete | library.js stores `degree {level, rank, field}`; `searchLibrary` suggests stored degrees for degree requirements | workflow.test.mjs |
| Find relevant experience missing from the resume | Complete | `searchLibrary` | workflow.test.mjs |
| Suggest verified existing content | Complete | suggestions are verbatim lines | workflow.test.mjs |
| Rank stored accomplishments by relevance | Implemented | hit `score` sort | — |
| Content gap vs possible real skill gap | Complete | `content_gap` / `possible_skill_gap` | workflow.test.mjs |
| Source and provenance of every suggestion | Complete | `provenance` | workflow.test.mjs |
| One-click add of verified content, after review | Implemented | Library preview can be copied or scanned as corrected text ("Scan this preview"); the original file is never modified | — (checked by hand) |
| Recalculate scores after additions | Complete | src/whatif.js `simulateAdditions` | workflow.test.mjs |
| Never fabricate to raise scores | Complete | verbatim lines only | workflow.test.mjs |
| Deduplicate; no achievement under several roles | Implemented | library.js `dedupe`; `insertIntoText` places a line under its own employer | workflow.test.mjs (placement) |
| Keep original employer, project, dates, attribution | Complete | `insertIntoText` | workflow.test.mjs |

## X. What-if score simulation

| Item | Status | Where | Test |
|---|---|---|---|
| Score after fixing formatting | Complete | whatif.js `ruleFixImpacts` | workflow.test.mjs |
| Score after adding verified experience | Complete | `simulateAdditions` | workflow.test.mjs |
| Score after adding supporting evidence | Complete | whatif.js `requirementImpacts` (listed → demonstrated, missing → demonstrated) | workflow.test.mjs |
| Impact of each recommendation | Complete | whatif.js `ruleFixImpacts` and `requirementImpacts` (compatibility and readiness deltas) | workflow.test.mjs |
| Highest-impact changes first | Complete | `each` sorted by delta | workflow.test.mjs |
| Requirements that editing cannot fix | Complete | `unresolvable` | workflow.test.mjs |
| Best score attainable with verified experience | Complete | whatif.js `bestAttainable` (all findings fixed + requirements the library evidences) | workflow.test.mjs |
| No double counting of interacting fixes | Complete | full recomputation | workflow.test.mjs |
| Previews without overwriting the resume | Complete | `previewText` | workflow.test.mjs |

## Y. Career-specific analysis profiles

Profiles change page limits, metric expectations, code/portfolio link expectations, summary advice and education-first ordering (`src/profiles/career.js`). None has a dedicated test.

| Item | Status | Where | Test |
|---|---|---|---|
| Software engineering | Implemented | `software` | — |
| Data science | Implemented | `data` | — |
| Cybersecurity | Partial: profile notes, and certifications are marked optional so no credential note is raised; no check is specific to security roles | `cybersecurity` | — |
| Healthcare | Implemented | `healthcare` | — |
| Education | Implemented | `education` | — |
| Research and academia | Implemented | `academia` (CV, unlimited pages) | — |
| Government and federal | Implemented | `government` | — |
| Sales and marketing | Implemented | `sales_marketing` | — |
| Finance | Implemented | `finance` | — |
| Operations | Implemented | `operations` | — |
| Design | Implemented | `design` (portfolio) | — |
| Construction and manufacturing | Complete | Credentials expected (SEC-002 credential note), own notes | rules.test.mjs |
| Skilled trades | Implemented | `skilled_trades` | — |
| Entry-level | Implemented | `entry_level`; ATS-SEC-001 | — |
| Career changers | Implemented | `career_changer` | — |
| Executive | Implemented | `executive` | — |
| Freelance and consulting | Implemented | `freelance` | — |
| Academic CV vs resume vs employer-specific application | Complete | career.js `DOC_TYPES` (resume, cv, federal, application), `withDocType`; FMT-016 length is informational for applications; app document-type select | rules.test.mjs |

## Z. Reporting, accessibility and UX

| Item | Status | Where | Test |
|---|---|---|---|
| Fast scan with progress and cancel | Implemented | app/worker.js (AbortController), app.js progress bar | — |
| Debounced real-time rescan while editing | Deferred: no in-app resume editing; rescans only on overrides | — | — |
| Short executive summary | Implemented | app.js `pOverview` ("Fix these first") | — |
| Separate score categories | Complete | scoring.js, analyze.js | regression.test.mjs, scoring-rules.test.mjs |
| Pass, fail, warning, info, skipped, uncertain | Complete | engine.js `STATUSES` | regression.test.mjs, scoring-rules.test.mjs |
| Filter by severity, section, category | Implemented | app.js `pChecks`: category, status, evidence class, severity and resume section | — (checked by hand) |
| Sort recommendations by impact | Implemented | analyze.js `prioritize` | — |
| Expandable explanations, sources, evidence | Implemented | app.js `finding` (`<details>`) | — |
| Highlight issues directly on the resume | Implemented | app.js `pText`: lines with findings are marked and list their findings | — (checked by hand) |
| Highlight matching job requirements | Deferred: the posting text is not shown with highlights | — | — |
| One-click jump to problem text | Deferred | — | — |
| One-click keyword copy and verified-content insert | Implemented | Export "Copy missing keywords"; library preview copy and "Scan this preview". Nothing is written into the user's file | — (checked by hand) |
| Ignore a recommendation, with visible status | Complete | `ignoredRules` override | scoring-rules.test.mjs |
| Undo and redo | Deferred (only toggling ignore/override back) | — | — |
| Download a PDF report | Complete | src/pdf-report.js (Helvetica, WinAnsi, deterministic bytes, no scripts) | pdf-report.test.mjs, browser.test.mjs |
| Export full JSON report | Complete | app.js `pExport`; cli | workflow.test.mjs |
| Export Markdown and copy the improvement checklist | Implemented | export.js `toMarkdown`; app.js "Copy fix checklist" | workflow.test.mjs (Markdown); copy checked by hand |
| Print-friendly report | Implemented | app.css `@media print` | — |
| Local scan and version history | Implemented | app/store.js (IndexedDB `scans`) | — |
| Before-and-after score comparison | Implemented | History compare; What-if tab | — |
| No account required | Implemented | — | — |
| Unlimited scans | Implemented | — | — |
| No ads, subscriptions, tracking or paid APIs | Implemented | app/index.html CSP `connect-src 'self'` | — |
| Local processing and offline scanning | Implemented | worker.js (same-origin assets only) | — |
| Delete individual scans and all data | Implemented | app.js History "Delete"; Settings "Delete all data" (`wipeAll`) | — |
| Responsive desktop and mobile layout | Implemented | app.css `@media (max-width: 60rem)` | — |
| Full keyboard navigation and screen-reader support | Implemented (not audited): skip link, ARIA tabs with arrow keys, labels, live regions | app/index.html, app.js | — |
| Don't rely on color alone | Implemented | text status labels on every tag | — |
| Explain unavailable, unsupported or not-applicable checks | Complete | engine.js `CAP_EXPLAIN`; UI "Unavailable" | regression.test.mjs |
| Default exports avoid personal data; user chooses | Complete | Redaction checkbox is on by default (app.js `pExport`), export.js `redact` | workflow.test.mjs, browser.test.mjs, pdf-report.test.mjs |
| Optional AI rewriting or semantic matching | Excluded (AI-free): rewrite templates are deterministic | analysis/bullets.js | — |

## §3. Scoring engine

| Item | Status | Where | Test |
|---|---|---|---|
| Readiness weights 20/50/15/10/5, renormalized | Complete | src/score/config.js, scoring.js `readinessScore` | scoring-rules.test.mjs |
| Compatibility weights 35/20/10/10/10/10/5 | Complete | config.js `compatibilityWeights` | scoring-rules.test.mjs |
| Two-dimensional match (relationship × evidence strength) | Complete | evidence.js `bestEvidenceFor` | regression.test.mjs |
| Score range over unknowns; low coverage marked provisional | Complete | scoring.js (`range`, `provisional`) | scoring-rules.test.mjs |
| Alternatives evaluated once (strongest branch) | Complete | job-match.js | regression.test.mjs |
| Mandatory weighted above preferred | Complete | `importanceWeight` | scoring-rules.test.mjs |
| Explicit requirements outweigh inferred keywords | Complete | `inferredRequirementWeight` | scoring-rules.test.mjs |
| Soft skills don't outweigh hard skills | Implemented | `soft_skills` weight 5 | — |
| Equivalent terms get full relationship credit | Complete | `relationshipCredit.equivalent = 1` | regression.test.mjs |
| Related terms get partial credit at most | Implemented | `relationshipCredit.related = 0.25` | — |
| Repetition gives diminishing returns | Complete | repetition cap | scoring-rules.test.mjs |
| Excluded/non-applicable removed from denominator; exclusions shown | Implemented | `applicable: false`; UI "excluded" rows | — |
| Remaining category weights normalized | Complete | scoring.js | scoring-rules.test.mjs |
| No job description, no compatibility score | Complete | analyze.js | regression.test.mjs |
| Unreadable resume, incomplete scan | Complete | `status: 'blocked'` | regression.test.mjs |
| Eligibility kept apart from scores | Complete | analyze.js | regression.test.mjs |
| Unknowns kept apart, with coverage and confidence | Complete | scoring.js `coverage` | scoring-rules.test.mjs |
| Visible calculation and rule version for every score | Implemented | `formula` strings; `versions` block | — |
| Identical inputs give identical scores | Complete | analyze.js (effectiveDate, no clock) | regression.test.mjs |
| Scores are not interview probabilities | Implemented | `scores.notes`, method page | — |
| No universal pass mark or 80% cutoff | Implemented | no cutoff in code | — |
| Parsing issues kept apart from cosmetic advice | Implemented | category buckets, evidence classes | — |
| No double penalty for one root cause | Complete | engine.js root-cause grouping | scoring-rules.test.mjs |
| Bounded 0–100, explicit rounding, stable ties | Complete | scoring.js | scoring-rules.test.mjs |
| Explain changes from overrides and rule updates | Complete | compare.js `ruleChanges` (added, removed, version changed) and notes on affected findings; shown in history comparison | infra.test.mjs |
| Defaults calibrated on representative fixtures | Partial: configurable (`mergeConfig`), but no calibration was done | config.js | scoring-rules.test.mjs (configurable) |
| Severity, status and evidence-class vocabularies (§3.5) | Complete | engine.js `STATUSES`, `EVIDENCE_CLASSES` | scoring-rules.test.mjs |

## §4. Rule engine architecture (§4.3)

| Item | Status | Where | Test |
|---|---|---|---|
| Central rule registry | Complete | src/rules/index.js `ALL_RULES`, engine.js `ruleCatalog` | scoring-rules.test.mjs |
| Versioned rules, scoring config, taxonomy snapshots | Implemented | src/version.js; per-rule `version`; data `meta` | — |
| Configurable weights, severity, thresholds | Complete | config.js | scoring-rules.test.mjs |
| Applicability by provider, occupation, industry, country, career level, language | Partial: provider (facts), occupation and career level (profiles) and language (`english` capability) are covered; industry and country are not | engine.js, profiles | — |
| Explicit rule dependencies and required capabilities | Complete | engine.js `dependsOn` with topological order and cycle detection (ATS-GRM-007 depends on ATS-GRM-001) | infra.test.mjs |
| Duplicate suppression and root-cause grouping | Complete | engine.js `rootCause` | scoring-rules.test.mjs |
| Rule exemptions and user overrides | Complete | `disabledRules`, `ignoredRules` | scoring-rules.test.mjs |
| Deterministic, explainable findings | Complete | engine.js | regression.test.mjs |
| Source and verification date per rule | Complete | rule `source`/`sourceVerifiedAt` | scoring-rules.test.mjs |
| Unit tests per rule; regression tests for parsing | Complete | One case per rule that triggers it and one that clears it, plus fixture regressions | rules.test.mjs, regression.test.mjs |
| Local performance timing without telemetry | Implemented | `timings.ms` | — |
| Cancelable runs; recovery from a failing rule | Complete | engine.js (signal; `status: 'error'`) | scoring-rules.test.mjs |
| Cache results by input hash and rule version | Complete | analyze.js LRU cache keyed by SHA-256 of content, options and versions | infra.test.mjs |
| Stable report schema and migration plan | Complete | src/migrate.js `migrateReport` (step-wise; refuses unknown versions); history migrates on read | infra.test.mjs |
| Rules return structured diagnostics, no hidden mutation | Implemented | engine.js (only shared scratch `ctx._spell`) | — |

## §7. Security, privacy and reliability

| Item | Status | Where | Test |
|---|---|---|---|
| Never send resume data to third parties | Implemented | CSP `connect-src 'self'`; worker fetches same-origin only | — |
| No analytics, ads, remote spell-check or telemetry | Implemented | app/index.html; local nspell | — |
| Model and dictionary assets bundled locally | Implemented | app/vendor/ (en.dic, nspell, pdf.js), src/data/ | — |
| Distinguish online URL import from offline scanning | Excluded (no-network): there is no online import; the URL field says "never opened" | app.js | — |
| Workers for expensive parsing | Implemented | app/worker.js; PDF.js worker | — |
| Limits on size, pages, decompression, time, memory | Partial: size, pages, characters, lines, ZIP limits and a processing-time limit (`DEFAULT_TIME_LIMIT_MS`, TimeoutError). Memory is bounded only indirectly by those limits; browsers give no reliable heap measure | detect.js, util/zip.js, analyze.js | ingest.test.mjs, infra.test.mjs |
| Defend against ZIP bombs, malformed PDFs, malicious XML | Complete | zip.js, xml.js (DOCTYPE/ENTITY rejected), pdf.js | ingest.test.mjs |
| Never run PDF scripts, macros or embedded executables | Implemented | pdf.js (`isEvalSupported: false`, `enableXfa: false`); docx.js; ATS-PARSE-021 | — |
| Sanitize rendered HTML; block XSS and unsafe URL schemes | Implemented | app.js `h()` uses textContent only; text.js `htmlToText`; ATS-CON-007 | — |
| No automatic loading of external document resources | Implemented | docx.js (external rels not loaded); pdf.js `disableFontFace`; CSP | — |
| Treat documents and postings as data | Complete | ATS-CRED-012 | scoring-rules.test.mjs |
| Graceful cancellation, cleanup, recoverable errors | Implemented | worker.js abort; engine error isolation; `page.cleanup()` | scoring-rules.test.mjs (error isolation) |
| Explain local storage; allow full deletion | Implemented | Settings view; store.js `wipeAll` | — |
| Don't log resume text, contact details or credentials | Implemented | no logging in src/ or app/ (CLI prints only the report you asked for) | — |
| Verify offline operation with the network disabled | Complete | Browser test aborts every request outside the local server and runs a PDF scan end to end (skipped when Playwright is not installed) | browser.test.mjs |
| No inference of protected characteristics | Implemented | ATS-SEC-008 flags stated data only; eligibility never inferred | — |
| Personal characteristics never used in scoring | Complete | analyze.js | scoring-rules.test.mjs |

## §8. Mandatory regression examples

All rows are tested in `test/regression.test.mjs` and pass.

| Item | Status | Where | Test |
|---|---|---|---|
| Java required, JavaScript-only resume: no match | Complete | tokenizer + taxonomy | regression.test.mjs |
| AWS required, "Amazon Web Services": equivalent | Complete | taxonomy aliases | regression.test.mjs |
| "No experience with Python": negated | Complete | evidence.js `NEGATION` | regression.test.mjs |
| K8s in skills: equivalent presence, listed strength | Complete | evidence.js | regression.test.mjs |
| Degree OR equivalent experience: one group | Complete | job/parse.js, `matchEducation` | regression.test.mjs |
| Two concurrent jobs in one year: one year | Complete | dates.js `unionMonths` | regression.test.mjs |
| Technology under a five-year job: no five years inferred | Complete | `matchYears` | regression.test.mjs |
| No job description: no match score | Complete | analyze.js | regression.test.mjs |
| Pasted text: layout checks unavailable | Complete | engine.js capabilities | regression.test.mjs |
| Image-only PDF (no OCR): blocked | Complete | ingest/index.js | regression.test.mjs |
| Correctly extracted two-column PDF: risk, not failure | Complete | ATS-PARSE-006 | regression.test.mjs |
| Hidden keyword stuffing: flagged, no credit | Complete | ATS-CRED-009, `hidden_only` | regression.test.mjs |
| Citizenship required, resume silent: unknown, confirm | Complete | eligibility.js | regression.test.mjs |
| Certification the user lacks: not met, eligibility only | Complete | eligibility.js | regression.test.mjs |
| No scored requirements: null, not 0 or 100 | Complete | scoring.js | regression.test.mjs, scoring-rules.test.mjs |
| Same inputs, versions and date: identical results | Complete | analyze.js | regression.test.mjs |

## Defects found during the audit

1. **Provider auto-detection.** `src/analyze.js` treated the `{provider, confidence, evidence}` value returned by `detectProvider()` as the provider itself, so an auto-detected report had no provider id or name. **Fixed:** the report now carries the detected provider plus its detection evidence. A test covers the Greenhouse URL, unknown-host, no-URL and explicit-choice cases.
2. **ATS-FMT-014 never failed a PDF.** The PDF reader did not compute `lowContrast`. **Fixed:** light fill colours are now read from PDF text operators. Covered by a new `low_contrast.pdf` fixture and test.
3. **The `contradicted` match status was never produced.** It was labelled in the UI, but no code path assigned it. **Fixed:** a resume's own statement below the requirement ("3 years of React" against 5+, or a summary claim below a years requirement that dated roles do not meet) now gives `contradicted`. Covered in `match.test.mjs`.
4. **The fixtures script pointed at a missing file.** **Fixed:** `npm run fixtures` now runs `python3 test/fixtures/generate.py` and `generate_rules.py`.

Found while writing one test per rule (`test/rules.test.mjs`), all fixed:

5. **Title and employer swapped.** A title containing a word that also names companies ("Senior *Software* Engineer") was read as the employer, and "Austin, TX" was split into two parts so no location was found. Both affected the clean fixture. A part ending in a role word is now the title, a legal suffix ("Inc.", "LLC") marks the employer, and a comma before a two-letter region code no longer splits.
6. **Undated roles merged into the role above.** A header with no dates ("Software Engineer | Bluefin Systems LLC") between two bullet blocks was read as a bullet of the previous role, so ATS-PARSE-017 and ATS-CRED-003 could not see it.
7. **The name read as a location.** "Jordan Lee" gave "Location: Jordan" (a country). The name line is no longer searched for a country.
8. **Placeholder phones missed.** "(000) 000-0000" passed ATS-CON-003; placeholder detection now works on the digits, not the punctuation.
9. **Draft file names missed.** "resume_final_v3" passed ATS-FMT-019 because `\b` does not split on underscores.
10. **Expertise claims attached to the wrong skill.** "Docker, expert in Rust" flagged Docker as well as Rust in ATS-CRED-013.
11. **Common engineering words flagged as misspellings** ("uptime", "backend", "failover" and others missing from the en-US dictionary). A short, literal work-vocabulary list is now exempt.
12. **Split words with two long halves missed** ("Optim ized") by ATS-PARSE-007.
13. **DOCX and PDF extraction gaps** surfaced by the new fixtures: bullets from Word's "List Bullet" style were not recognized, theme fonts were counted as a font family called "minorHAnsi", wrapped PDF bullets were split into separate bullets, a URL wrapped across lines produced a spelling error, and text placed entirely off the page was invisible to ATS-PARSE-009 because PDF.js drops it.

Found while closing the Partial items, all fixed:

14. **The time-zone check could never pass or fail.** It always returned "unknown". Overlap is now computed from stated offsets (`src/match/timezone.js`).
15. **"N years of X experience" was not read as a skill requirement**, so the years threshold for that skill was lost.
16. **A dependency between two rules was implicit.** ATS-GRM-007 read ATS-GRM-001's spelling results without declaring it; it now declares `dependsOn` and is skipped with a reason if ATS-GRM-001 did not run.
17. **CERTIFICATIONS was the last line of page 1 in `clean.pdf`.** ATS-FMT-020 now reports it (a true positive in the fixture), so the clear case for that rule uses another fixture.

## Not covered in this checklist

§5 dataset items, §6 libraries, and the §8 fixture-corpus and accuracy/performance items are outside the scope of this audit. Measuring precision and recall, performance, and browser/device compatibility has not been done.

## Summary

Counts from the tables above:

| Status | Count |
|---|---:|
| Complete | 300 |
| Implemented | 178 |
| Partial | 20 |
| Excluded | 4 |
| Deferred | 14 |
| **Total** | **516** |

"Implemented" items work in code but have no dedicated test. Every one of the 105 rules now has its own test that triggers it and clears it; the items still marked Implemented are UI behaviour, pipeline internals, or checks whose rule test does not cover every path the item names.

The 20 items still Partial each name their gap in the table. They fall into four groups: vendor facts that could not be verified from public documentation (file limits and accepted formats per system), judgments a deterministic rule cannot make honestly (whether a summary states a value proposition, whether a reader lacks context, transferable or industry-specific experience), tools that would need a full grammar engine or lemmatizer (subject-verb agreement, grammar beyond spelling, languages other than English), and items that need data this project does not have (calibration against real outcomes, industry and country applicability, a reliable memory limit in the browser). OCR stays excluded under the AI-free decision.
