// The four small marks of "where you stand" (choose-ui.ts) and the ticks of its steps, drawn in one stroke weight.
import type { Mark } from './choose.ts';

const NS = 'http://www.w3.org/2000/svg';
const PATH: Record<Mark, string> = { yes: 'M3 8.5l3.2 3.2L13 4.8', part: 'M3 8h10', no: 'M4 4l8 8M12 4l-8 8', unknown: 'M5.6 6a2.4 2.4 0 1 1 3.3 2.2c-.6.3-.9.7-.9 1.4M8 12.4v.1' };
const SAYS: Record<Mark, string> = { yes: 'Speaks for it', part: 'Worth checking', no: 'Speaks against it', unknown: 'Not known' };
export function markEl(m: Mark, says = SAYS[m]): SVGSVGElement {
  const el = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', class: `mk ${m}`, role: 'img', 'aria-label': says })) el.setAttribute(k, v);
  p.setAttribute('d', PATH[m]);
  el.append(p);
  return el;
}
