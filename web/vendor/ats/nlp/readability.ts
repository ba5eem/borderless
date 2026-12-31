// Readability statistics (Flesch Reading Ease). Resume fragments are expected;
// these metrics are informational, not pass/fail criteria.
export function syllables(word: string) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const s = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, s ? s.length : 1);
}
export function readability(sentences: string[]) {
  const ws = sentences.flatMap((s) => s.match(/[A-Za-z][A-Za-z'-]*/g) || []);
  if (!sentences.length || !ws.length) return null;
  const syl = ws.reduce((a, w) => a + syllables(w), 0);
  const asl = ws.length / sentences.length, asw = syl / ws.length;
  return { sentences: sentences.length, words: ws.length, avgSentenceLength: Math.round(asl * 10) / 10, avgSyllablesPerWord: Math.round(asw * 100) / 100, fleschReadingEase: Math.round((206.835 - 1.015 * asl - 84.6 * asw) * 10) / 10, complexWordShare: Math.round((ws.filter((w) => syllables(w) >= 3).length / ws.length) * 1000) / 10 };
}
