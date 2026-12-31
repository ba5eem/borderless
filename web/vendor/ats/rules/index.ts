import { PARSE_RULES } from './parse-rules.ts';
import { FORMAT_RULES } from './format-rules.ts';
import { SECTION_RULES, CONTACT_RULES } from './section-rules.ts';
import { WRITING_RULES, SUMMARY_RULES } from './writing-rules.ts';
import { GRAMMAR_RULES } from './grammar-rules.ts';
import { CREDIBILITY_RULES, SKILL_RULES } from './credibility-rules.ts';

export const ALL_RULES = [...PARSE_RULES, ...FORMAT_RULES, ...SECTION_RULES, ...CONTACT_RULES, ...WRITING_RULES, ...SUMMARY_RULES, ...GRAMMAR_RULES, ...CREDIBILITY_RULES, ...SKILL_RULES];
// Which readiness bucket each rule category feeds (§3 scoring).
export const CATEGORY_BUCKET: Record<string, string | null> = { parseability: 'parseability', contact: 'parseability', sections: 'content', writing: 'content', summary: 'content', grammar: 'content', skills: 'content', formatting: 'formatting', consistency: 'consistency', informational: null };
export const CATEGORY_LABELS: Record<string, string> = { parseability: 'Parseability', contact: 'Contact information', sections: 'Sections', formatting: 'Formatting', writing: 'Writing & impact', summary: 'Summary', grammar: 'Grammar & spelling', consistency: 'Consistency & credibility', skills: 'Skills evidence', informational: 'Informational' };
