// The few signs of Chat (#418), drawn in one stroke weight.
const NS = 'http://www.w3.org/2000/svg';
const PATH = {
  heart: 'M12 20s-7.500-4.600-9-9.200C1.900 7.300 4 4.500 7 4.500c2.100 0 3.900 1.200 5 3 1.100-1.800 2.900-3 5-3 3 0 5.100 2.800 4 6.300-1.500 4.600-9 9.200-9 9.200z', x: 'M6 6l12 12M18 6L6 18', tick: 'M5 12.500l4.500 4.500L19 7.500', file: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  out: 'M9 6h9v9M18 6L7 17', send: 'M12 19V5M6 11l6-6 6 6', back: 'M15 5l-7 7 7 7', more: 'M5 7h14M5 12h14M5 17h14',
} as const;
/** label: said by a screen reader. Without one it is decoration. */
export function icon(name: keyof typeof PATH, label = ''): SVGSVGElement {
  const el = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: `ct-i i-${name}`, ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) })) el.setAttribute(k, v);
  p.setAttribute('d', PATH[name]);
  el.append(p);
  return el;
}
