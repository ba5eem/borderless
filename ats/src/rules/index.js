import { PARSE_RULES } from './parse-rules.js';
import { FORMAT_RULES } from './format-rules.js';
import { SECTION_RULES, CONTACT_RULES } from './section-rules.js';
import { WRITING_RULES, SUMMARY_RULES } from './writing-rules.js';
import { GRAMMAR_RULES } from './grammar-rules.js';
import { CREDIBILITY_RULES, SKILL_RULES } from './credibility-rules.js';

export const ALL_RULES = [...PARSE_RULES, ...FORMAT_RULES, ...SECTION_RULES, ...CONTACT_RULES, ...WRITING_RULES, ...SUMMARY_RULES, ...GRAMMAR_RULES, ...CREDIBILITY_RULES, ...SKILL_RULES];
// Which readiness bucket each rule category feeds (§3 scoring).
export const CATEGORY_BUCKET = { parseability: 'parseability', contact: 'parseability', sections: 'content', writing: 'content', summary: 'content', grammar: 'content', skills: 'content', formatting: 'formatting', consistency: 'consistency', informational: null };
export const CATEGORY_LABELS = { parseability: 'Parseability', contact: 'Contact information', sections: 'Sections', formatting: 'Formatting', writing: 'Writing & impact', summary: 'Summary', grammar: 'Grammar & spelling', consistency: 'Consistency & credibility', skills: 'Skills evidence', informational: 'Informational' };
