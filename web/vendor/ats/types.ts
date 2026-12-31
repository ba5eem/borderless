// The scanner's shared types: the document it reads, the résumé and posting it finds in it, the
// rules it runs and what a match says. Types only: nothing here is built or served.
import type { analyzeBullet, collectBullets, rewriteTemplate } from './analysis/bullets.ts';
import type { detectLanguage } from './nlp/language.ts';
import type { spellCheckLines } from './nlp/spell.ts';
import type { ZipEntry } from './util/zip.ts';
import type { DEFAULT_CONFIG } from './score/config.ts';
import type { seniorityOf } from './resume/titles.ts';

// ---------- the document ----------
export type Capability = 'layout' | 'pageGeometry' | 'fonts' | 'headersFooters' | 'tables' | 'textboxes' | 'images' | 'hyperlinks' | 'hiddenText' | 'colors' | 'readingOrder' | 'styles';
export type Region = 'body' | 'table' | 'textbox' | 'header' | 'footer' | 'footnote';
/** x0, top, x1, bottom in points, from the page's top left. */
export type Box = [number, number, number, number];
export interface HiddenFragment { text: string; reason: string | null }
export interface CellRef { id: number; row: number; col: number; nested: boolean }
export interface Line {
  id: string; text: string; page: number | null; bbox: Box | null; fontSize: number | null; fonts: string[]; bold: boolean; italic: boolean;
  region: Region; table: CellRef | null; hidden: boolean; hiddenReason: string | null; color: string | null; letterSpacing: number | null; listMarker: string | null; styleHeading: boolean;
  rawText?: string; maxFontSize?: number | null; minFontSize?: number | null; boldShare?: number; italicShare?: number; hiddenFragments?: HiddenFragment[];
  listLevel?: number | null; styleName?: string | null; spacing?: { before: number; after: number; line: number | null } | null;
  indent?: { left: number; hanging: number; firstLine: number; fromList?: boolean } | null;
  pageBreakBefore?: boolean; paragraph?: number; colors?: string[]; lowContrast?: boolean; symbols?: number;
  column?: number; minStream?: number; letterGaps?: number[];
}
export interface Detected { type: string; ext?: string | null; evidence: string; extensionMismatch?: boolean; pdfVersion?: string; macroEnabled?: boolean; imageType?: string }
export interface Extraction {
  method: string | null; encoding?: string; charCount?: number; letterCount?: number; wordCount?: number; lineCount?: number; replacementChars?: number; privateUseChars?: number;
  mojibakeSequences?: number; cidGlyphs?: number; ligaturesExpanded?: number; controlChars?: number; garbledRatio?: number; textLayerPages?: number; imageOnlyPages?: number[]; emptyPages?: number[];
}
export interface ImageInfo {
  kind: string; region?: string; widthPt?: number | null; heightPt?: number | null; floating?: boolean; alt?: string | null; name?: string | null; paragraph?: number; inTable?: boolean; seq?: number; vml?: boolean;
  page?: number; bbox?: Box; areaRatio?: number;
}
export interface TableInfo { id: number; rows: number; cols: number; nested: boolean; region: Region; parent?: number | null; lineStart?: number; lineEnd?: number; textChars?: number; headingsInside?: number; bordered?: boolean }
export interface ColumnInfo { count: number; source: string; page?: number; section?: number; gutter?: [number, number] | null; confidence?: number; mergedLinesIfIgnored?: number }
export interface Margins { left: number | null; right: number | null; top: number | null; bottom: number | null; header?: number | null; footer?: number | null; unit: string; source?: string }
export interface PageStat { page: number; items: number; chars: number; images: number; imageArea: number; inversions: number; lines: number }
export interface Rect { x: number; y: number; w: number; h: number; fill: number[]; page?: number }
export interface Layout {
  columns: ColumnInfo[]; images: ImageInfo[]; tables: TableInfo[]; textboxes: number; floating: number; shapes: number; charts: number; smartArt: number;
  fontsUsed: Record<string, number>; fontSizes: Record<string, number>; margins: Margins | null; pageCount: number | null; pageCountSource: string | null;
  outsidePage: { page: number; text: string; where: string; note?: string }[]; duplicateRuns: { page: number; text: string; x: number; y: number }[]; overlappingRuns: { page: number; text: string; other: string }[];
  readingOrder: { inversions: number; pagesWithInversions: number[] } | null; symbolGlyphs: { font: string; char: string; line: number }[]; externalResources: { type: string | undefined; target: string }[]; spacing: null;
  embeddedObjects?: number; mediaFiles?: number; explicitPageBreaks?: number; headerLineCount?: number; footerLineCount?: number; pageStats?: PageStat[]; rects?: Rect[];
}
export interface Doc {
  format: string; fileName: string | null; byteLength: number | null; hash: string | null; detected: Detected | null; capabilities: Record<Capability, boolean>;
  pages: { n: number; width: number; height: number; unit: string }[]; lines: Line[]; text: string; links: { url: string; text: string | null; page?: number; lineRef?: number }[]; layout: Layout; extraction: Extraction;
  warnings: { code: string; message: string }[]; status: 'ok' | 'partial' | 'blocked'; blockedReason: { code: string; message: string } | null;
  meta?: { producer?: string | null; creator?: string | null; title?: string | null; encrypted?: boolean | null; pdfVersion?: string | null }; raw?: { streamOrderText: string };
}
export interface DocMeta { fileName?: string | null; byteLength?: number | null; hash?: string | null; detected?: Detected | null }
export interface Limits { maxBytes: number; maxPages: number; maxChars: number; maxLines: number; timeMs?: number }
export type ZipDirectory = Map<string, ZipEntry>;

// ---------- the parts of pdf.js the reader uses ----------
export interface PdfTextItem { str?: string; hasEOL?: boolean; fontName?: string; transform: number[]; width?: number }
export interface PdfOps { fnArray: number[]; argsArray: any[] } // what each operator takes differs by operator and pdf.js version
export interface PdfPage {
  getViewport(o: { scale: number }): { width: number; height: number };
  getTextContent(o: { includeMarkedContent: boolean }): Promise<{ items: PdfTextItem[]; styles?: Record<string, { fontFamily?: string }> }>;
  getOperatorList(): Promise<PdfOps>;
  commonObjs: { has(k: string): boolean; get(k: string): { name?: string } | null };
  getAnnotations(): Promise<{ subtype: string; url?: string; rect: Box }[]>;
  cleanup(): void;
}
export interface PdfFile { numPages: number; getMetadata(): Promise<{ info?: Record<string, any> } | null>; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> }
export interface PdfJs { getDocument(o: object): { promise: Promise<PdfFile> }; OPS: Record<string, number> }

// ---------- the taxonomy ----------
export type AliasKind = 'exact' | 'equivalent' | 'contextual';
export type Relation = AliasKind | 'related';
export interface Token { t: string; k: string; start: number; end: number; i?: number }
export interface Concept {
  id: string; label: string; type: string; aliasTexts: string[]; cs: boolean; amb: boolean; ctx: string[]; rel: string[]; broader: string[]; soft: boolean; contextual: string[]; source: string;
  issuer?: string; hot?: unknown; occupations?: unknown; _csAliases?: Set<string>;
}
export interface AliasEntry { id: string; keys: string[]; surface: string[]; cs: boolean; kind: AliasKind; text: string }
export interface OnetData { meta: { version?: string }; software: Record<string, { a: string[]; hot?: unknown; c?: unknown }>; related: Record<string, string[]>; titles: Record<string, string[]> }
export interface LinguistData { meta: { commit?: string }; languages: { name: string; aliases: string[] }[] }
export interface ScannerData { onet: OnetData; linguist: LinguistData }
export interface Taxonomy {
  version: string; sources: { curated: boolean; onet: OnetData['meta'] | null; linguist: LinguistData['meta'] | null };
  concepts: Map<string, Concept>; index: Map<string, AliasEntry[]>; get(id: string): Concept | undefined;
}
export interface ConceptHit { id: string; kind: AliasKind; start: number; end: number; tokStart: number; tokEnd: number; surface: string }

// ---------- the résumé ----------
export interface DateValue { present?: boolean; text: string; precision: string; y?: number; m?: number | null }
export interface DateRange { start: DateValue; end: DateValue; text: string; index: number; length: number }
export interface SingleDate { date: DateValue; index: number; length: number; text: string }
/** First and last month, counted from year 0. */
export type Interval = [number, number];
export interface Bounds { short: Interval; long: Interval; approx: boolean; reversed: boolean; future: boolean }
export type Seniority = NonNullable<ReturnType<typeof seniorityOf>>;
export interface Section {
  type: string; heading: string | null; headingLineIndex: number | null; headingLineId?: string; confidence: number; conventional?: boolean; letterSpaced?: boolean;
  lines: number[]; start: number; end?: number; index?: number;
}
export interface HeadingHit { type: string; confidence: number; conventional: boolean; letterSpaced: boolean }
export interface Heading extends HeadingHit { lineIndex: number; text: string }
export interface Bullet { text: string; raw: string; lineIndex: number; lineIndexes: number[]; lineId: string; isBullet: boolean; marker: string | null }
export interface Entry {
  id: string | null; headerLines: number[]; headerText: string; startLine: number | null; endLine: number | null; bullets: Bullet[]; title: string | null; employer: string | null; location: string | null;
  dates: { start: DateValue; end: DateValue; text: string } | null; bounds: Bounds | null; single: DateValue | null; current?: boolean; orphanLines?: number[];
  section: string; roleTypes: string[]; seniority: Seniority | null; isManagement: boolean; signals: { kind: string; lines: number[] }[]; concepts: string[];
}
/** An entry whose dates were read. */
export type DatedEntry = Entry & { dates: NonNullable<Entry['dates']>; bounds: Bounds };
export interface Education {
  degree: string | null; level: string | null; rank: number | null; field: string | null; institution: string | null; status: string;
  date: { start?: DateValue; end: DateValue; text: string } | null; gpa: string | null; lines: number[]; coursework: string | null;
}
export interface Certification {
  text: string; lineIndex: number; lineId: string; conceptIds: string[]; status: string; issuer: string | null; credentialId: string | null; expires: string | null; dates: string[]; section: string; outsideCertSection?: boolean;
}
export interface SkillItem { text: string; lineIndex: number; category: string | null; rating: string | null }
export interface Occurrence extends ConceptHit { lineIndex: number; lineId: string; section: string; sectionIndex: number | null; hidden: boolean; region: Region }
export interface UrlInfo { url: string; host: string; kind: string; valid: boolean; issues: string[] }
export interface ContactUrl extends UrlInfo { lineId: string; duplicate: boolean; region: Region }
export interface ContactName { value: string; lineId: string; lineIndex: number; region: Region; letterSpaced: boolean; wordBoundariesLost?: boolean; placeholder: boolean }
export interface PhoneInfo { raw: string; digits: string; international: boolean; countryCode: string | null; country: string | null; plausible: boolean; issues: string[] }
export interface Contact {
  name: ContactName | null;
  emails: { value: string; lineId: string; lineIndex: number; region: Region; hidden: boolean; valid: boolean; issues: string[]; placeholder: boolean }[];
  phones: (PhoneInfo & { lineId: string; lineIndex: number; region: Region; hidden: boolean })[];
  locations: { value: string; lineId: string; region: Region; kind: string }[]; urls: ContactUrl[]; linkedin: ContactUrl | null; github: ContactUrl | null; portfolio: ContactUrl | null;
  obfuscatedEmails: { value: string; lineId: string }[];
}
export interface TotalExperience { minMonths: number; maxMonths: number; approximate: boolean; entriesCounted: number; entriesWithoutDates: number; sumWithoutUnion: number }
export interface Resume {
  sections: Section[]; headings: Heading[]; lineSection: (number | null)[]; contact: Contact; occurrences: Occurrence[]; experience: Entry[]; projects: Entry[]; education: Education[]; certifications: Certification[]; skills: SkillItem[];
  summary: { text: string; lines: number[]; kind: string; explicit: boolean } | null; headline: { text: string; lineIndex: number } | null; totalExperience: TotalExperience | null; bodyFontSize: number | null;
}

// ---------- the posting ----------
export type Importance = 'mandatory' | 'preferred' | 'unknown';
export type RequirementKind = 'skill' | 'soft_skill' | 'certification' | 'experience_years' | 'education' | 'title' | 'unparsed';
/** One thing the posting asks for. Which of the optional fields are there depends on `kind`. */
export interface Requirement {
  id: string; kind: RequirementKind; importance: Importance; text: string; line: number; start?: number; confidence: number; category: string | null; conceptIds?: string[]; op?: string; labels?: string[]; surfaces?: string[];
  inferred?: boolean; hard?: boolean; note?: string; mentions?: number; sources?: { line: number; text: string; start?: number; importance: Importance; origin: string | null }[]; original?: string; edited?: boolean;
  minYears?: number; maxYears?: number | null; matchText?: string; topic?: string | null; scope?: string;
  level?: string | null; rank?: number | null; field?: string | null; notRequired?: boolean; relatedFieldOk?: boolean; alternatives?: { type: string; years: number | null }[];
}
export interface Responsibility { id: string; line: number; text: string; start: number }
export interface JobTimezone { text: string; offsets: number[] | null; overlapHours: number | null }
export interface WorkAuthorization { required?: boolean; country?: string | null; text?: string; sponsorship?: 'not_available' | 'available'; citizenshipRequired?: boolean; citizenshipText?: string }
export interface Job {
  title: string | null; company: string | null; department: string | null; location: string | null; workMode: string | null; locationRestrictions: { text: string; value: string; permissive?: boolean }[]; employmentType: string[];
  seniority: Seniority | null; compensation: { text: string; min: number | null; max: number | null; currency: string | null; period: string | null } | null; travel: { percent: number | null; text: string } | null;
  timezone: JobTimezone | null; relocation: { required?: boolean; assistance?: boolean; text: string } | null; clearance: { text: string; active: boolean; obtainable: boolean; level: string } | null; workAuthorization: WorkAuthorization | null;
  languages: { language: string; level: string | null; text: string; importance: Importance }[]; applicationInstructions: { line: number; text: string }[]; fileFormatInstructions: { text: string; formats: string[] } | null;
  sections: { type: string; heading: string; line: number }[]; requirements: Requirement[]; responsibilities: Responsibility[]; boilerplate: { line: number; text: string; reason: string }[];
  warnings: { code: string; message: string }[]; noQualifications: boolean; ambiguous?: Requirement[]; lines: string[];
}

// ---------- the match ----------
export type Strength = 'demonstrated' | 'applied' | 'listed' | 'learning' | 'unsupported';
export interface EvidenceItem extends Occurrence { state: 'stated' | 'negated' | 'learning' | 'planned'; strength: Strength; reason: string | null; entryId: string | null; entryEnd: DateValue | null; entryTitle: string | null }
export interface EvidenceRecord { id: string; occurrences: EvidenceItem[]; sections: Set<string> | string[]; best: EvidenceItem | null; negatedOnly?: boolean; learningOnly?: boolean; hiddenOnly?: boolean; count?: number }
export type EvidenceMap = Map<string, EvidenceRecord>;
export interface EvidenceSpan { lineIndex: number | null; surface?: string; lineId?: string; start?: number; end?: number; section?: string; state?: string; strength?: string }
export interface MatchBranch { branch: string; credit: number; explanation: string; evidence?: EvidenceSpan[]; assumption?: boolean }
export interface MatchOutcome {
  status: string; credit: number | null; applicable: boolean; explanation: string; presence?: boolean; evidence?: EvidenceSpan[]; range?: [number, number]; documented?: [number, number]; explicit?: boolean; relation?: Relation; strength?: Strength;
  strongest?: EvidenceSpan; recency?: string | null; mentions?: number; branch?: string; branches?: MatchBranch[]; seniority?: { job: string; resume: string; gap: number; note: string } | null;
  management?: { jobExpectsManagement: boolean; resumeShowsManagement: boolean; managementRoles: string[]; note: string | null } | null; matchConfidence?: number | null; proficiency?: string | null;
  onet?: string[] | null; overridden?: { from: string; fromCredit: number | null }; assumptions?: unknown;
}
export interface MatchResult extends MatchOutcome { req: Requirement; statusLabel?: string }
export interface Match { results: MatchResult[]; evidence: EvidenceMap; responsibilities: (Responsibility & { terms: string[]; matched: string[]; missing: string[]; coverage: number | null })[] }
export interface RequirementOverrides { excluded?: string[]; status?: Record<string, { status: string; credit?: number | null; note?: string }>; importance?: Record<string, Importance>; text?: Record<string, string> }

export interface EligibilityAnswers {
  workCountries?: string[] | null; needsSponsorship?: boolean | null; citizenships?: string[] | null; clearance?: string | null; canObtainClearance?: boolean | null; languages?: Record<string, string>; residenceCountry?: string;
  acceptsOnsite?: boolean | null; willingToRelocate?: boolean | null; travelPercentMax?: number | null; timezone?: string; availableHours?: string; acceptsEmploymentTypes?: string[]; salaryMin?: number | null; salaryCurrency?: string; salaryPeriod?: string;
  heldCredentials?: string[]; lackingCredentials?: string[]; customQuestions?: { id: string; question: string; answer?: string | null; required: string }[];
}
export type EligibilityStatus = 'met' | 'not_met' | 'unknown' | 'not_applicable';
export interface EligibilityResult { key: string; label: string; requirement: string | undefined; status: EligibilityStatus; statusLabel: string; explanation: string; source: string | null; needsConfirmation: boolean }

// ---------- scoring ----------
/** The default configuration's shape, with its numbers open to change and its tables open to lookup. */
export type Config = { [K in keyof typeof DEFAULT_CONFIG]: (typeof DEFAULT_CONFIG)[K] extends number ? number : Record<string, number> };
export interface Provider {
  id: string; name: string; verified: boolean; hosts?: RegExp[]; facts?: ProviderFact[]; notes?: string[]; acceptedFormats?: { text: string; formats: string[] | null }; sourcesTried?: unknown;
}
export interface ProviderFact { key: string; value?: any; operators?: string[]; [more: string]: unknown } // a fact's value depends on its key
export interface Profile {
  id: string; label: string; expectsMetrics: string; pages: { min?: number; max?: number | null }; notes?: string[]; docType?: string; docTypeLabel: string; lengthInfoOnly?: boolean; educationFirst?: boolean;
  expectsCredentials?: boolean | string; expectsPortfolio?: boolean | string; expectsGithub?: boolean | string; summaryRecommended?: string;
}
export interface Spell { correct(word: string): boolean; suggest(word: string): string[] }

// ---------- rules ----------
export type RuleStatus = 'pass' | 'fail' | 'warning' | 'info' | 'unknown' | 'not_applicable' | 'skipped' | 'error';
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export interface RuleItem {
  lineIndex?: number | null; lineId?: string; page?: number | null; text?: string; section?: string | null; note?: string | null; word?: string; confidence?: number; suggestion?: ReturnType<typeof rewriteTemplate>;
}
export interface RuleOutcome { status: RuleStatus; message?: string; items?: RuleItem[]; confidence?: number | null; data?: unknown; severity?: Severity; recommendation?: string; evidenceClass?: string }
export interface RuleSpec {
  id: string; version?: number; name: string; category: string; subcategory: string; severity: Severity; weight?: number; enabled?: boolean; evidenceClass?: string; description: string; recommendation: string; source?: string; sourceVerifiedAt?: string;
  rootCause?: string; dependsOn?: string[]; requiresJob?: boolean; appliesTo?: string[]; requiredCapabilities?: string[]; defaultConfidence?: number; limitations?: string; check(ctx: RuleContext): RuleOutcome;
}
export interface Rule extends RuleSpec { version: number; weight: number; enabled: boolean }
export interface RuleResult extends Omit<RuleOutcome, 'items'> {
  ruleId: string; ruleVersion: number; name: string; category: string; subcategory: string; severity: Severity; weight: number; evidenceClass?: string; description: string; recommendation: string; source: string | null; sourceVerifiedAt: string | null;
  rootCause: string | null; items: RuleItem[]; totalItems?: number; scored: boolean; unavailable?: boolean; ignored?: boolean; originalStatus?: RuleStatus; suppressedBy?: string;
}
export type AnalyzedBullet = ReturnType<typeof collectBullets>[number] & { a: ReturnType<typeof analyzeBullet> };
export interface RuleContext {
  doc: Doc; resume: Resume; job: Job | null; match: Match | null; evidence: EvidenceMap; tax: Taxonomy; profile: Profile; provider: Provider; config: Config; language: ReturnType<typeof detectLanguage>; effectiveDate: string;
  extractionConfidence: { document: number; sections: Record<string, number>; factors: string[] }; exemptWords: Set<string>; env: { spell: Spell | null }; options: { userDictionary?: string[]; spellingRegion?: string };
  helpers: { seniorityOf(title: string): Seniority | null; isHardSkill(c: Concept | undefined): boolean };
  _bullets?: AnalyzedBullet[]; _spell?: ReturnType<typeof spellCheckLines>;
}
export interface RuleOverrides { disabledRules?: string[]; ignoredRules?: string[]; requirements?: RequirementOverrides }
export interface Deadline { at: number; ms: number }

export type { AtsReport } from './analyze.ts';

/** What a scan takes. */
export interface AtsInput { file?: Uint8Array; fileName?: string; text?: string; jobText?: string; jobUrl?: string; correctedFrom?: { fileName: string; hash: string } }
export interface AtsOptions {
  data: ScannerData; effectiveDate?: string; pdfjs?: PdfJs | null; spell?: Spell | null; profile?: string; docType?: string; provider?: string; config?: Partial<Config>; eligibilityAnswers?: EligibilityAnswers; overrides?: RuleOverrides;
  customSkills?: string[]; userDictionary?: string[]; spellingRegion?: string; limits?: Partial<Limits>; onProgress?: (p: Record<string, unknown>) => void; signal?: AbortSignal | null; cache?: boolean;
}
