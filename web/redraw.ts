// A picture of a part of the page for a new issue, without asking to share the tab (#292). The page
// is drawn again on a canvas from what the browser has laid out: every box and every word at the
// place and in the colours it has on your screen, so an overlap or a cut-off text shows as it is.
// Patterned backgrounds are left out. The picture is public, so what is yours is a grey bar as long as the words (private.ts, #578):
// what you typed in any field, your files, notes and conversations. The boxes, buttons and labels are drawn as they are.

import { cropFor, encode, MAX_W } from './capture.ts';
import { popups } from './dom.ts';
import { masked, personalAt, viewOf, within } from './private.ts';
import { sure } from './sure.ts';
import type { View } from './private.ts';

/** A part of the window, in CSS pixels. */
interface Box { x: number; y: number; w: number; h: number }
/** The styles text is drawn with. */
type TextStyle = Pick<CSSStyleDeclaration, 'fontStyle' | 'fontWeight' | 'fontSize' | 'fontFamily' | 'letterSpacing' | 'textTransform' | 'color'>;
/** An input, select or textarea; each has only some of these. */
interface Field extends Element { type: string; value: string; checked: boolean; placeholder: string; selectedOptions: HTMLCollectionOf<HTMLOptionElement> }
/** One side of a border: width, colour and style. */
interface Edge { w: number; c: string; d: string }

const px = (v: string) => parseFloat(v) || 0;
const seen = (colour: string) => colour && colour !== 'transparent' && !/(?:,|\/)\s*0\)$/.test(colour);
const hits = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const cut = (a: Box, b: Box): Box => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y); return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }; };
const boxOf = (r: DOMRect): Box => ({ x: r.left, y: r.top, w: r.width, h: r.height });
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'OPTION', 'OPTGROUP', 'HEAD', 'VIDEO', 'IFRAME']);
const inTopLayer = (el: Element) => { try { return el.matches('dialog:modal, :popover-open'); } catch { return false; } };

/** Draws the part `s` of the window with `g`, already scaled so that 1 is a CSS pixel. */
async function paint(g: CanvasRenderingContext2D, s: Box, view: { w: number; h: number }) {
  const top: Element[] = [];

  function text(str: string, r: Box, cs: TextStyle, clip: Box) {
    if (!r.w || !hits(r, clip)) return;
    g.save();
    g.beginPath(); g.rect(clip.x, clip.y, clip.w, clip.h); g.clip();
    g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ('letterSpacing' in g) g.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    g.fillStyle = cs.color;
    const said = cs.textTransform === 'uppercase' ? str.toUpperCase() : cs.textTransform === 'lowercase' ? str.toLowerCase() : cs.textTransform === 'capitalize' ? str.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : str;
    const m = g.measureText(said), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
    // The width on the page is right also where the canvas has no such narrow cut of the font.
    g.translate(r.x, r.y + (r.h - up - down) / 2 + up);
    if (m.width) g.scale(r.w / m.width, 1);
    g.fillText(said, 0, 0);
    g.restore();
  }
  /** A bar in the place of words that are yours. */
  function bar(r: Box, cs: TextStyle, clip: Box) {
    const h = px(cs.fontSize) * 0.6, at = cut({ x: r.x, y: r.y + (r.h - h) / 2, w: r.w, h }, clip), alpha = g.globalAlpha;
    g.globalAlpha = alpha * 0.35; g.fillStyle = cs.color; g.fillRect(at.x, at.y, at.w, at.h); g.globalAlpha = alpha;
  }
  /** One line of text in a field, where the browser does not say where its words are. hide: as bars. */
  function line(str: string, x: number, r: Box, cs: TextStyle, clip: Box, hide = false) {
    g.save(); g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const wide = (t: string) => g.measureText(t).width, w = wide(str), bars = hide ? [...str.matchAll(/\S+/g)].map((m) => ({ x: x + wide(str.slice(0, m.index)), y: r.y, w: wide(m[0]), h: r.h })) : [];
    g.restore();
    if (!hide) text(str, { x, y: r.y, w, h: r.h }, cs, clip);
    for (const b of bars) bar(b, cs, clip);
  }
  function under(el: Element, r: Box, clip: Box) {
    for (let e: Element | null = el, i = 0; e && i < 3; e = e.parentElement, i++) {
      const d = getComputedStyle(e);
      if (/underline|line-through/.test(d.textDecorationLine)) {
        const at = cut({ x: r.x, y: d.textDecorationLine.includes('line-through') ? r.y + r.h * 0.55 : r.y + r.h * 0.9, w: r.w, h: 1 }, clip);
        g.fillStyle = d.textDecorationColor; g.fillRect(at.x, at.y, at.w, at.h); return;
      }
      if (d.display !== 'inline') return;
    }
  }
  function words(node: Text, el: Element, cs: CSSStyleDeclaration, clip: Box, hide: boolean) {
    const s0 = node.data, range = document.createRange(), personal = personalAt(s0);
    for (const m of s0.matchAll(/\S+/g)) {
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      const rs = range.getClientRects();
      if (hide || personal(m.index, m.index + m[0].length)) { for (const r of rs) bar(boxOf(r), cs, clip); continue; }
      if (rs.length < 2) { if (rs[0]) text(m[0], boxOf(rs[0]), cs, clip); continue; }
      // A word broken over lines: letter by letter.
      let i = m.index;
      for (const c of m[0]) { range.setStart(node, i); range.setEnd(node, i += c.length); const r = range.getClientRects()[0]; if (r) text(c, boxOf(r), cs, clip); }
    }
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) under(el, boxOf(r), clip);
  }
  function box(r: Box, cs: CSSStyleDeclaration, clip: Box) {
    if (!hits(r, clip)) return;
    const side = (k: 'Top' | 'Right' | 'Bottom' | 'Left'): Edge => ({ w: cs[`border${k}Style`] === 'none' ? 0 : px(cs[`border${k}Width`]), c: cs[`border${k}Color`], d: cs[`border${k}Style`] });
    const t = side('Top'), ri = side('Right'), b = side('Bottom'), l = side('Left'), sides = [t, ri, b, l];
    const round = Math.min(px(cs.borderTopLeftRadius) * (cs.borderTopLeftRadius.endsWith('%') ? Math.min(r.w, r.h) / 100 : 1), Math.min(r.w, r.h) / 2);
    g.save();
    g.beginPath(); g.rect(clip.x, clip.y, clip.w, clip.h); g.clip();
    if (seen(cs.backgroundColor)) { g.fillStyle = cs.backgroundColor; g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, round); g.fill(); }
    const bar = /^(rgba?\([^)]*\)|color\([^)]*\)|oklab\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px 0px 0px inset$/.exec(cs.boxShadow);
    if (bar) { const [, c = '', x = '0', y = '0'] = bar; g.fillStyle = c; if (+x) g.fillRect(+x > 0 ? r.x : r.x + r.w + +x, r.y, Math.abs(+x), r.h); if (+y) g.fillRect(r.x, +y > 0 ? r.y : r.y + r.h + +y, r.w, Math.abs(+y)); }
    const pen = (e: Edge) => { g.strokeStyle = e.c; g.lineWidth = e.w; g.setLineDash(e.d === 'dashed' ? [e.w * 3, e.w * 3] : e.d === 'dotted' ? [e.w, e.w] : []); };
    if (t.w && sides.every((e) => e.w === t.w && e.c === t.c && e.d === t.d)) { if (seen(t.c)) { pen(t); g.beginPath(); g.roundRect(r.x + t.w / 2, r.y + t.w / 2, Math.max(0, r.w - t.w), Math.max(0, r.h - t.w), Math.max(0, round - t.w / 2)); g.stroke(); } }
    else for (const [e, x1, y1, x2, y2] of [[t, r.x, r.y + t.w / 2, r.x + r.w, r.y + t.w / 2], [ri, r.x + r.w - ri.w / 2, r.y, r.x + r.w - ri.w / 2, r.y + r.h], [b, r.x, r.y + r.h - b.w / 2, r.x + r.w, r.y + r.h - b.w / 2], [l, r.x + l.w / 2, r.y, r.x + l.w / 2, r.y + r.h]] as [Edge, number, number, number, number][]) if (e.w && seen(e.c)) { pen(e); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
    g.restore();
  }
  async function image(src: CanvasImageSource, r: Box, clip: Box) {
    if (!r.w || !r.h || !hits(r, clip)) return;
    g.save(); g.beginPath(); g.rect(clip.x, clip.y, clip.w, clip.h); g.clip();
    try { g.drawImage(src, r.x, r.y, r.w, r.h); } catch { /* not loaded */ }
    g.restore();
  }
  async function svg(el: SVGSVGElement, r: Box, clip: Box, hide: boolean) {
    if (!r.w || !r.h || !hits(r, clip)) return;
    const copy = el.cloneNode(true) as SVGSVGElement, from = [el, ...el.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll<SVGElement>('*')];
    const keep = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'display', 'visibility', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'transform'];
    from.forEach((e, i) => { const cs = getComputedStyle(e), it = to[i]; if (!it) return; it.removeAttribute('style'); for (const k of keep) if (k !== 'transform' || cs.transform !== 'none') it.style.setProperty(k, cs.getPropertyValue(k)); });
    if (hide) { const dots = (n: Node) => { if (n.nodeType === 3) n.textContent = (n.textContent ?? '').replace(/\S/g, '•'); else n.childNodes.forEach(dots); }; copy.querySelectorAll('text').forEach(dots); }
    copy.style.removeProperty('transform');
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', String(r.w)); copy.setAttribute('height', String(r.h));
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    try { await img.decode(); } catch { return; }
    await image(img, r, clip);
  }
  function field(el: Field, r: Box, cs: CSSStyleDeclaration, clip: Box, v: View) {
    const type = el.type, c = cut(r, clip), left = r.x + px(cs.borderLeftWidth) + px(cs.paddingLeft);
    if (type === 'checkbox' || type === 'radio') {
      if (v !== 'open') { grey(r, clip); return; } // which box you ticked can say something about you
      g.save(); g.strokeStyle = cs.color; g.fillStyle = el.checked ? (cs.accentColor === 'auto' ? '#6ea8fe' : cs.accentColor) : 'transparent'; g.lineWidth = 1;
      g.beginPath(); if (type === 'radio') g.arc(r.x + r.w / 2, r.y + r.h / 2, Math.max(0, r.w / 2 - 1), 0, 7); else g.rect(r.x + 0.5, r.y + 0.5, Math.max(0, r.w - 1), Math.max(0, r.h - 1));
      g.fill(); g.stroke(); g.restore(); return;
    }
    if (/^(range|file|color|hidden)$/.test(type)) return;
    if (el.localName === 'select') { line(el.selectedOptions[0]?.label ?? '', left, r, cs, cs.overflowX === 'visible' ? clip : c, v !== 'open'); const a = px(cs.fontSize), e = { x: r.x + r.w - a - 1, y: r.y + 1, w: a, h: Math.max(0, r.h - 2) }, over = cut(e, c); g.fillStyle = cs.backgroundColor; g.fillRect(over.x, over.y, over.w, over.h); line('▾', e.x, r, cs, c); return; }
    const value = type === 'password' ? '•'.repeat(Math.min(12, el.value.length)) : el.value || (type === 'date' ? 'mm/dd/yyyy' : '');
    const ink = value ? cs : { ...style(cs), color: getComputedStyle(el, '::placeholder').color };
    // Everything typed is a bar; what the page itself wrote in the field stays.
    const said = value || el.placeholder || '', hide = v === 'yours' || (!!el.value && !/^(?:password|button|submit|reset)$/.test(type));
    if (el.localName !== 'textarea') { line(said, left, r, ink, c, hide); return; }
    const lh = px(cs.lineHeight) || px(cs.fontSize) * 1.3, wide = r.w - px(cs.paddingLeft) - px(cs.paddingRight);
    g.save(); g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const rows: string[] = [];
    for (const para of said.slice(0, 6000).split('\n')) { let row = ''; for (const w of para.split(' ')) { const next = row ? `${row} ${w}` : w; if (row && g.measureText(next).width > wide) { rows.push(row); row = w; } else row = next; } rows.push(row); }
    g.restore();
    rows.forEach((row, i) => line(row, left, { x: left, y: r.y + px(cs.paddingTop) + i * lh - el.scrollTop, w: wide, h: lh }, ink, c, hide));
  }
  /** A box without what is in it. */
  function grey(r: Box, clip: Box) { const at = cut(r, clip); g.fillStyle = 'rgba(128,128,128,.4)'; g.fillRect(at.x, at.y, at.w, at.h); }
  const style = (cs: TextStyle): TextStyle => ({ fontStyle: cs.fontStyle, fontWeight: cs.fontWeight, fontSize: cs.fontSize, fontFamily: cs.fontFamily, letterSpacing: cs.letterSpacing, textTransform: cs.textTransform, color: cs.color });

  async function draw(el: Element, clip: Box, around: View, isTop = false) {
    if (SKIP.has(el.nodeName) || el.classList?.contains('picker') || el.classList?.contains('toast')) return;
    if (!isTop && inTopLayer(el)) { top.push(el); return; }
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || +cs.opacity === 0) return;
    const v = isTop ? viewOf(el) : within(el, around), hide = masked(v);
    const r = boxOf(el.getBoundingClientRect()), shown = cs.visibility === 'visible', flows = cs.display === 'contents';
    if (cs.position === 'fixed') clip = s;
    const alpha = g.globalAlpha;
    g.globalAlpha = alpha * +cs.opacity;
    if (shown && !flows) {
      // An inline element over several lines has a box on each.
      for (const b of cs.display === 'inline' ? [...el.getClientRects()].map(boxOf) : [r]) box(b, cs, clip);
      if (/^(input|select|textarea)$/.test(el.localName)) { field(el as Field, r, cs, clip, v); g.globalAlpha = alpha; return; }
      if (el.localName === 'svg') { await svg(el as SVGSVGElement, r, clip, hide); g.globalAlpha = alpha; return; }
      if (hide && /^(img|canvas)$/.test(el.localName)) grey(r, clip);
      else if (el.localName === 'img' && (el as HTMLImageElement).complete && new URL((el as HTMLImageElement).currentSrc || 'about:blank', location.href).origin === location.origin) await image(el as HTMLImageElement, r, clip);
      else if (el.localName === 'canvas') await image(el as HTMLCanvasElement, r, clip);
    }
    let inner = clip;
    if (!flows && cs.display !== 'inline' && cs.overflowX !== 'visible') inner = cut(clip, { x: r.x + px(cs.borderLeftWidth), y: r.y + px(cs.borderTopWidth), w: r.w - px(cs.borderLeftWidth) - px(cs.borderRightWidth), h: r.h - px(cs.borderTopWidth) - px(cs.borderBottomWidth) });
    if (inner.w > 0 && inner.h > 0) {
      const dots = cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
      if (dots) { const w = px(cs.fontSize) * 0.9; line('…', inner.x + inner.w - w, r, cs, inner); inner = { ...inner, w: Math.max(0, inner.w - w) }; }
      const before = getComputedStyle(el, '::before'), said = /^"(.+)"$/.exec(before.content)?.[1];
      if (shown && said && before.position === 'static') line(said, r.x + px(cs.borderLeftWidth) + px(cs.paddingLeft), { ...r, h: Math.min(r.h, px(cs.lineHeight) || r.h) }, before, inner, hide);
      if (shown && cs.display === 'list-item' && !/none/.test(cs.listStyleType)) line(el.localName === 'summary' ? ((el.parentElement as HTMLDetailsElement).open ? '▾' : '▸') : '•', r.x - (el.localName === 'summary' ? 0 : px(cs.fontSize)), { ...r, h: px(cs.lineHeight) || px(cs.fontSize) * 1.4 }, cs, clip);
      const later: [z: number, n: Element][] = [];
      for (const n of (el.shadowRoot ?? el).childNodes) {
        if (el.localName === 'details' && !(el as HTMLDetailsElement).open && n.nodeName !== 'SUMMARY') continue; // folded: its words have a place, but are not on screen
        if (n.nodeType === 3) { if (shown && (n as Text).data.trim()) words(n as Text, el, cs, inner, hide); continue; }
        if (n.nodeType !== 1) continue;
        const c = getComputedStyle(n as Element), z = parseInt(c.zIndex, 10) || 0;
        if (c.position !== 'static' || z) later.push([z, n as Element]); else await draw(n as Element, inner, v);
      }
      for (const [, n] of later.sort((a, b) => a[0] - b[0])) await draw(n, inner, v);
    }
    g.globalAlpha = alpha;
  }

  g.fillStyle = [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor).find(seen) ?? '#fff';
  g.fillRect(s.x, s.y, s.w, s.h);
  await draw(document.body, s, 'open');
  // Popups are over everything, in the order they opened, each with its veil.
  const order: Element[] = popups(), last = (el: Element) => (order.includes(el) ? order.indexOf(el) : order.length);
  for (const el of top.sort((a, b) => last(a) - last(b))) { // one that is drawn can add the ones inside it
    const veil = getComputedStyle(el, '::backdrop').backgroundColor;
    if (seen(veil)) { g.fillStyle = veil; g.fillRect(0, 0, view.w, view.h); }
    await draw(el, s, 'open', true);
  }
}

/** The picture around `rect` (CSS pixels), with the pick outlined, as a data URL. */
export async function redraw(rect: Box) {
  const view = { w: innerWidth, h: innerHeight }, s = cropFor(rect, view), k = Math.min(Math.max(1, devicePixelRatio || 1), 2, MAX_W / s.w);
  await document.fonts?.ready;
  const c = document.createElement('canvas');
  c.width = Math.round(s.w * k); c.height = Math.round(s.h * k);
  const g = sure(c.getContext('2d'), 'the canvas of the picture');
  g.scale(k, k); g.translate(-s.x, -s.y);
  await paint(g, s, view);
  g.globalAlpha = 1; g.strokeStyle = '#ff3b6b'; g.lineWidth = 2; g.setLineDash([]);
  g.strokeRect(rect.x, rect.y, rect.w, rect.h);
  return encode(c);
}
