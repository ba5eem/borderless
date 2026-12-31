// Default scoring configuration. These are PRODUCT-DEFINED, ADJUSTABLE STARTING
// VALUES from the specification, not validated industry standards or employer weights.
import type { Config } from '../types.ts';

export const DEFAULT_CONFIG = {
  readinessWeights: { parseability: 20, compatibility: 50, content: 15, formatting: 10, consistency: 5 },
  compatibilityWeights: { mandatory_hard_skills: 35, experience: 20, responsibilities: 10, title: 10, preferred: 10, education_certs: 10, soft_skills: 5 },
  relationshipCredit: { exact: 1, equivalent: 1, contextual: 0.6, related: 0.25 },
  evidenceCredit: { demonstrated: 1, applied: 0.8, listed: 0.5, learning: 0.1, unsupported: 0 },
  importanceWeight: { mandatory: 1, unknown: 0.75, preferred: 0.5 },
  inferredRequirementWeight: 0.5, // skills only mentioned in responsibilities
  repetitionBonusPerMention: 0.05, repetitionBonusCap: 0.25,
  ruleStatusCredit: { pass: 1, warning: 0.5, fail: 0 },
  severityWeight: { critical: 4, high: 3, medium: 2, low: 1, info: 0 },
  provisionalCoverageThreshold: 0.6,
  equivalentExperienceYears: { associate: 2, bachelor: 4, master: 6, doctorate: 8, any_degree: 4 },
  stuffingRepeatThreshold: 8,
  bulletWordsMin: 5, bulletWordsMax: 40,
  smallFontPt: 9, tinyFontPt: 7, narrowMarginPt: 36, maxFontFamilies: 3,
};
export function mergeConfig(user: Partial<Config> = {}): Config {
  const c = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, number | Record<string, number>>;
  for (const [k, v] of Object.entries(user || {})) c[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(c[k] as Record<string, number>), ...v } : v;
  return c as unknown as Config;
}
