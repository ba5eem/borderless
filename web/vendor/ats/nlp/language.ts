// Deterministic language identification by stopword profiles.
const PROFILES = {
  en: 'the and of to in a is for with on as at by an be this that from are or have was were will you your our we it not but',
  es: 'de la que el en y a los del se las por un para con no una su al lo como más pero sus le ya o este sí porque esta entre cuando muy sin sobre también',
  fr: 'de la le et les des en un du une que est pour qui dans par sur au plus pas avec ce sont son se aux ne il elle nous vous mais ou',
  de: 'der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach bei',
  pt: 'de a o que e do da em um para com não uma os no se na por mais as dos como mas ao ele das à seu sua ou quando muito',
  it: 'di e il la che in a per un del è non una con sono le si dei nel alla al più gli da come ma anche se ha questo',
  nl: 'de en van het een in is dat op te zijn met voor niet aan er als ook door maar om bij dan zo uit wordt nog',
};
const SETS: Record<string, Set<string>> = Object.fromEntries(Object.entries(PROFILES).map(([k, v]) => [k, new Set(v.split(' '))]));
export const LANGUAGE_NAMES: Record<string, string> = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', it: 'Italian', nl: 'Dutch' };

export function detectLanguage(text: string): { code: string | null; name: string; confidence: number; scores: Record<string, number>; mixed?: string | null } {
  const words = (text.toLowerCase().match(/\p{L}+/gu) || []).slice(0, 5000);
  if (words.length < 20) return { code: null, name: 'Undetermined (too little text)', confidence: 0, scores: {} };
  const scores: Record<string, number> = {};
  for (const [k, set] of Object.entries(SETS)) scores[k] = words.filter((w) => set.has(w)).length / words.length;
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const [top, second] = ranked;
  if (top[1] < 0.03) return { code: null, name: 'Undetermined', confidence: 0, scores };
  const confidence = Math.min(1, (top[1] - second[1]) / top[1] + 0.2);
  return { code: top[0], name: LANGUAGE_NAMES[top[0]], confidence: Math.round(confidence * 100) / 100, scores, mixed: second[1] > top[1] * 0.6 ? second[0] : null };
}
