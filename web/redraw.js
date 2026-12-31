// A picture of a part of the page for a new issue, without asking to share the tab (#292). The page
// is drawn again on a canvas from what the browser has laid out: every box and every word at the
// place and in the colours it has on your screen, so an overlap or a cut-off text shows as it is.
// Patterned backgrounds are left out. What you type in a password or key field is never drawn.

import { cropFor, encode, MAX_W } from './capture.js';

const px = (v) => parseFloat(v) || 0;
const seen = (colour) => colour && colour !== 'transparent' && !/(?:,|\/)\s*0\)$/.test(colour);
const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const cut = (a, b) => { const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y); return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }; };
const boxOf = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height });
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'OPTION', 'OPTGROUP', 'HEAD', 'VIDEO', 'IFRAME']);
const inTopLayer = (el) => { try { return el.matches('dialog:modal, :popover-open'); } catch { return false; } };

/** Draws the part `s` of the window with `g`, already scaled so that 1 is a CSS pixel. */
async function paint(g, s, view) {
  const top = [];

  function text(str, r, cs, clip) {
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
  /** One line of text in a field, where the browser does not say where its words are. */
  function line(str, x, r, cs, clip) {
    g.save(); g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const w = g.measureText(str).width; g.restore();
    text(str, { x, y: r.y, w, h: r.h }, cs, clip);
  }
  function under(el, r, cs, clip) {
    for (let e = el, i = 0; e && i < 3; e = e.parentElement, i++) {
      const d = getComputedStyle(e);
      if (/underline|line-through/.test(d.textDecorationLine)) {
        const at = cut({ x: r.x, y: d.textDecorationLine.includes('line-through') ? r.y + r.h * 0.55 : r.y + r.h * 0.9, w: r.w, h: 1 }, clip);
        g.fillStyle = d.textDecorationColor; g.fillRect(at.x, at.y, at.w, at.h); return;
      }
      if (d.display !== 'inline') return;
    }
  }
  function words(node, el, cs, clip) {
    const s0 = node.data, range = document.createRange();
    for (const m of s0.matchAll(/\S+/g)) {
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      const rs = range.getClientRects();
      if (rs.length < 2) { if (rs[0]) text(m[0], boxOf(rs[0]), cs, clip); continue; }
      // A word broken over lines: letter by letter.
      let i = m.index;
      for (const c of m[0]) { range.setStart(node, i); range.setEnd(node, i += c.length); const r = range.getClientRects()[0]; if (r) text(c, boxOf(r), cs, clip); }
    }
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) under(el, boxOf(r), cs, clip);
  }
  function box(r, cs, clip) {
    if (!hits(r, clip)) return;
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((k) => ({ w: cs[`border${k}Style`] === 'none' ? 0 : px(cs[`border${k}Width`]), c: cs[`border${k}Color`], d: cs[`border${k}Style`] }));
    const round = Math.min(px(cs.borderTopLeftRadius) * (cs.borderTopLeftRadius.endsWith('%') ? Math.min(r.w, r.h) / 100 : 1), Math.min(r.w, r.h) / 2);
    g.save();
    g.beginPath(); g.rect(clip.x, clip.y, clip.w, clip.h); g.clip();
    if (seen(cs.backgroundColor)) { g.fillStyle = cs.backgroundColor; g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, round); g.fill(); }
    const bar = /^(rgba?\([^)]*\)|color\([^)]*\)|oklab\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px 0px 0px inset$/.exec(cs.boxShadow);
    if (bar) { const [, c, x, y] = bar; g.fillStyle = c; if (+x) g.fillRect(+x > 0 ? r.x : r.x + r.w + +x, r.y, Math.abs(x), r.h); if (+y) g.fillRect(r.x, +y > 0 ? r.y : r.y + r.h + +y, r.w, Math.abs(y)); }
    const [t, ri, b, l] = sides;
    const pen = (e) => { g.strokeStyle = e.c; g.lineWidth = e.w; g.setLineDash(e.d === 'dashed' ? [e.w * 3, e.w * 3] : e.d === 'dotted' ? [e.w, e.w] : []); };
    if (t.w && sides.every((e) => e.w === t.w && e.c === t.c && e.d === t.d)) { if (seen(t.c)) { pen(t); g.beginPath(); g.roundRect(r.x + t.w / 2, r.y + t.w / 2, Math.max(0, r.w - t.w), Math.max(0, r.h - t.w), Math.max(0, round - t.w / 2)); g.stroke(); } }
    else for (const [e, x1, y1, x2, y2] of [[t, r.x, r.y + t.w / 2, r.x + r.w, r.y + t.w / 2], [ri, r.x + r.w - ri.w / 2, r.y, r.x + r.w - ri.w / 2, r.y + r.h], [b, r.x, r.y + r.h - b.w / 2, r.x + r.w, r.y + r.h - b.w / 2], [l, r.x + l.w / 2, r.y, r.x + l.w / 2, r.y + r.h]]) if (e.w && seen(e.c)) { pen(e); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
    g.restore();
  }
  async function image(src, r, clip) {
    if (!r.w || !r.h || !hits(r, clip)) return;
    g.save(); g.beginPath(); g.rect(clip.x, clip.y, clip.w, clip.h); g.clip();
    try { g.drawImage(src, r.x, r.y, r.w, r.h); } catch { /* not loaded */ }
    g.restore();
  }
  async function svg(el, r, clip) {
    if (!r.w || !r.h || !hits(r, clip)) return;
    const copy = el.cloneNode(true), from = [el, ...el.querySelectorAll('*')], to = [copy, ...copy.querySelectorAll('*')];
    const keep = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'display', 'visibility', 'font-size', 'font-weight', 'font-family', 'text-anchor', 'transform'];
    from.forEach((e, i) => { const cs = getComputedStyle(e); to[i].removeAttribute('style'); for (const k of keep) if (k !== 'transform' || cs.transform !== 'none') to[i].style.setProperty(k, cs.getPropertyValue(k)); });
    copy.style.removeProperty('transform');
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', r.w); copy.setAttribute('height', r.h);
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    try { await img.decode(); } catch { return; }
    await image(img, r, clip);
  }
  function field(el, r, cs, clip) {
    const type = el.type, c = cut(r, clip), left = r.x + px(cs.borderLeftWidth) + px(cs.paddingLeft);
    if (type === 'checkbox' || type === 'radio') {
      g.save(); g.strokeStyle = cs.color; g.fillStyle = el.checked ? (cs.accentColor === 'auto' ? '#6ea8fe' : cs.accentColor) : 'transparent'; g.lineWidth = 1;
      g.beginPath(); if (type === 'radio') g.arc(r.x + r.w / 2, r.y + r.h / 2, Math.max(0, r.w / 2 - 1), 0, 7); else g.rect(r.x + 0.5, r.y + 0.5, Math.max(0, r.w - 1), Math.max(0, r.h - 1));
      g.fill(); g.stroke(); g.restore(); return;
    }
    if (/^(range|file|color|hidden)$/.test(type)) return;
    if (el.localName === 'select') { line(el.selectedOptions[0]?.label ?? '', left, r, cs, cs.overflowX === 'visible' ? clip : c); const a = px(cs.fontSize), e = { x: r.x + r.w - a - 1, y: r.y + 1, w: a, h: Math.max(0, r.h - 2) }, over = cut(e, c); g.fillStyle = cs.backgroundColor; g.fillRect(over.x, over.y, over.w, over.h); line('▾', e.x, r, cs, c); return; }
    const value = type === 'password' ? '•'.repeat(Math.min(12, el.value.length)) : el.value || (type === 'date' ? 'mm/dd/yyyy' : '');
    const ink = value ? cs : { ...style(cs), color: getComputedStyle(el, '::placeholder').color };
    const said = value || el.placeholder || '';
    if (el.localName !== 'textarea') { line(said, left, r, ink, c); return; }
    const lh = px(cs.lineHeight) || px(cs.fontSize) * 1.3, wide = r.w - px(cs.paddingLeft) - px(cs.paddingRight);
    g.save(); g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const rows = [];
    for (const para of said.slice(0, 6000).split('\n')) { let row = ''; for (const w of para.split(' ')) { const next = row ? `${row} ${w}` : w; if (row && g.measureText(next).width > wide) { rows.push(row); row = w; } else row = next; } rows.push(row); }
    g.restore();
    rows.forEach((row, i) => line(row, left, { x: left, y: r.y + px(cs.paddingTop) + i * lh - el.scrollTop, w: wide, h: lh }, ink, c));
  }
  const style = (cs) => ({ fontStyle: cs.fontStyle, fontWeight: cs.fontWeight, fontSize: cs.fontSize, fontFamily: cs.fontFamily, letterSpacing: cs.letterSpacing, textTransform: cs.textTransform, color: cs.color });

  async function draw(el, clip, isTop = false) {
    if (SKIP.has(el.nodeName) || el.classList?.contains('picker') || el.classList?.contains('toast')) return;
    if (!isTop && inTopLayer(el)) { top.push(el); return; }
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || +cs.opacity === 0) return;
    const r = boxOf(el.getBoundingClientRect()), shown = cs.visibility === 'visible', flows = cs.display === 'contents';
    if (cs.position === 'fixed') clip = s;
    const alpha = g.globalAlpha;
    g.globalAlpha = alpha * +cs.opacity;
    if (shown && !flows) {
      // An inline element over several lines has a box on each.
      for (const b of cs.display === 'inline' ? [...el.getClientRects()].map(boxOf) : [r]) box(b, cs, clip);
      if (/^(input|select|textarea)$/.test(el.localName)) { field(el, r, cs, clip); g.globalAlpha = alpha; return; }
      if (el.localName === 'svg') { await svg(el, r, clip); g.globalAlpha = alpha; return; }
      if (el.localName === 'img' && el.complete && new URL(el.currentSrc || 'about:blank', location).origin === location.origin) await image(el, r, clip);
      if (el.localName === 'canvas') await image(el, r, clip);
    }
    let inner = clip;
    if (!flows && cs.display !== 'inline' && cs.overflowX !== 'visible') inner = cut(clip, { x: r.x + px(cs.borderLeftWidth), y: r.y + px(cs.borderTopWidth), w: r.w - px(cs.borderLeftWidth) - px(cs.borderRightWidth), h: r.h - px(cs.borderTopWidth) - px(cs.borderBottomWidth) });
    if (inner.w > 0 && inner.h > 0) {
      const dots = cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
      if (dots) { const w = px(cs.fontSize) * 0.9; line('…', inner.x + inner.w - w, r, cs, inner); inner = { ...inner, w: Math.max(0, inner.w - w) }; }
      const before = getComputedStyle(el, '::before'), said = /^"(.+)"$/.exec(before.content)?.[1];
      if (shown && said && before.position === 'static') line(said, r.x + px(cs.borderLeftWidth) + px(cs.paddingLeft), { ...r, h: Math.min(r.h, px(cs.lineHeight) || r.h) }, before, inner);
      if (shown && cs.display === 'list-item' && !/none/.test(cs.listStyleType)) line(el.localName === 'summary' ? (el.parentElement.open ? '▾' : '▸') : '•', r.x - (el.localName === 'summary' ? 0 : px(cs.fontSize)), { ...r, h: px(cs.lineHeight) || px(cs.fontSize) * 1.4 }, cs, clip);
      const later = [];
      for (const n of (el.shadowRoot ?? el).childNodes) {
        if (n.nodeType === 3) { if (shown && n.data.trim()) words(n, el, cs, inner); continue; }
        if (n.nodeType !== 1) continue;
        const c = getComputedStyle(n), z = parseInt(c.zIndex, 10) || 0;
        if (c.position !== 'static' || z) later.push([z, n]); else await draw(n, inner);
      }
      for (const [, n] of later.sort((a, b) => a[0] - b[0])) await draw(n, inner);
    }
    g.globalAlpha = alpha;
  }

  g.fillStyle = [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor).find(seen) ?? '#fff';
  g.fillRect(s.x, s.y, s.w, s.h);
  await draw(document.body, s);
  // Popups are over everything, in the order they opened, each with its veil.
  for (let i = 0; i < top.length; i++) {
    const veil = getComputedStyle(top[i], '::backdrop').backgroundColor;
    if (seen(veil)) { g.fillStyle = veil; g.fillRect(0, 0, view.w, view.h); }
    await draw(top[i], s, true);
  }
}

/** The picture around `rect` (CSS pixels), with the pick outlined, as a data URL. */
export async function redraw(rect) {
  const view = { w: innerWidth, h: innerHeight }, s = cropFor(rect, view), k = Math.min(Math.max(1, devicePixelRatio || 1), 2, MAX_W / s.w);
  await document.fonts?.ready;
  const c = document.createElement('canvas');
  c.width = Math.round(s.w * k); c.height = Math.round(s.h * k);
  const g = c.getContext('2d');
  g.scale(k, k); g.translate(-s.x, -s.y);
  await paint(g, s, view);
  g.globalAlpha = 1; g.strokeStyle = '#ff3b6b'; g.lineWidth = 2; g.setLineDash([]);
  g.strokeRect(rect.x, rect.y, rect.w, rect.h);
  return encode(c);
}
