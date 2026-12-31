// Minimal HTML → text helpers. Good enough for job descriptions and careers pages;
// no DOM parser needed.

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', bull: '•' };

export function decodeEntities(s: unknown): string {
  return String(s ?? '').replace(/\u0000/g, '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m: string, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html: unknown): string {
  if (!html) return '';
  const text = String(html)
    .replace(/\u0000/g, '')
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6]|\/tr|li|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(text)
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const MULTI_PART_TLDS = new Set(['co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'com.br', 'co.in', 'com.sg', 'co.za', 'com.mx']);

function siteDomain(hostname: string) {
  const parts = hostname.toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  return MULTI_PART_TLDS.has(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

/** Same-site links whose text or href looks like a jobs page. */
export function jobsLinks(html: string, baseUrl: string): string[] {
  const out = new Set<string>();
  let base: URL;
  try { base = new URL(baseUrl); } catch { return []; }
  const baseDomain = siteDomain(base.hostname);
  for (const m of String(html).matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = htmlToText(m[2]).toLowerCase();
    const href = m[1];
    if (/\bopening[- ]keynote\b/i.test(`${href} ${label}`)) continue;
    if (!/\b(jobs?|careers?|openings?|open[- ]roles?|positions?|vacanc\w*|join[- ]us|join[- ]our[- ]team|hiring|work[- ]with[- ]us)\b/i.test(`${href} ${label}`)) continue;
    try {
      const u = new URL(href, base);
      if (!/^https?:$/.test(u.protocol)) continue;
      if (siteDomain(u.hostname) !== baseDomain) continue;
      u.hash = '';
      if (u.href !== base.href) out.add(u.href);
    } catch { /* bad href */ }
  }
  return [...out];
}
