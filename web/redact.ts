// What the keys of the services we support look like (#378): Claude, OpenAI, OpenRouter and Gemini. Services
// cover part of a key with stars in their own errors, so stars count. The plain old OpenAI form has no
// prefix of its own: it must be long and hold a digit, so ordinary words are left alone.
const KEYS = [
  /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_*-]+/g,
  /(?<![A-Za-z0-9])sk-(?:proj|svcacct|admin|or-v\d+)-[A-Za-z0-9_*-]{8,}/g,
  /(?<![A-Za-z0-9])sk-(?=[A-Za-z*]*\d)[A-Za-z0-9*]{20,}/g,
  /(?<![A-Za-z0-9])AIza[A-Za-z0-9_*-]{20,}/g,
  /(?<![A-Za-z0-9])AQ\.[A-Za-z0-9_*-]{20,}/g,
];

/** Removes your keys and tokens, and anything shaped like one, from text that is shown, stored or sent. */
export function redact(text: unknown, secrets: unknown[] = []): string {
  let s = String(text ?? '');
  for (const x of secrets) if (typeof x === 'string' && x.length >= 6) s = s.split(x).join('[redacted]');
  for (const re of KEYS) s = s.replace(re, '[key]');
  return s.replace(/([?&][^=&#\s]*(key|token|secret|auth|sig)[^=&#\s]*=)[^&#\s]+/gi, '$1[redacted]')
    // A word after "bearer" is a token when it holds a digit or joined parts, or is very long: not "bearer of news".
    .replace(/\b(bearer)\s+(?=[A-Za-z._~+/-]*\d|[A-Za-z]+[._~+/-][A-Za-z]|[A-Za-z]{20})[A-Za-z0-9._~+/-]+=*/gi, '$1 [redacted]');
}
