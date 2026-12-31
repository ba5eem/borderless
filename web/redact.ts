/** Removes your keys and tokens, and anything shaped like one, from text that is shown, stored or sent. */
export function redact(text: unknown, secrets: unknown[] = []): string {
  let s = String(text ?? '');
  for (const x of secrets) if (typeof x === 'string' && x.length >= 6) s = s.split(x).join('[redacted]');
  return s.replace(/sk-ant-[A-Za-z0-9_-]+/g, '[key]')
    .replace(/([?&][^=&#\s]*(key|token|secret|auth|sig)[^=&#\s]*=)[^&#\s]+/gi, '$1[redacted]')
    .replace(/\b(bearer)\s+[A-Za-z0-9._~+/-]+=*/gi, '$1 [redacted]');
}
