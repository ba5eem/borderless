// Small DOM helpers shared by the Pulse modules. No innerHTML anywhere: text from job boards
// and from Claude is always set as text, never parsed as HTML.

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);
export const ext = (href, text) => (safeUrl(href) ? h('a', { href: safeUrl(href), target: '_blank', rel: 'noopener noreferrer' }, text) : null);
export const host = (u) => (u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
export const fmtDay = (d) => (d ? `${MON[+d.slice(5, 7) - 1]} ${d.slice(8, 10)}` : '');
export const usd = (n) => (n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`);
export const num = (n) => n.toLocaleString('en-US');
