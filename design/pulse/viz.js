// ---- Shared visualization helpers for the round-2 mockups ----
yr(u) { return u ? +u.slice(0, 4) + (+u.slice(5, 7) - 1) / 12 + (+u.slice(8, 10) - 1) / 365 : null; }
f1(v) { return (Math.round(v * 10) / 10).toString(); }
LEVEL = { unverified: 1, low: 2, medium: 3, high: 4 };
DEPTS = [['Engineering', 'eng'], ['Product & design', 'pd'], ['Data', 'dat'], ['Support', 'sup'], ['Sales & marketing', 'gtm']];

mix(c) {
  const r = this.rng(c.id + 'mix'), w = [3 + r() * 5, .5 + r() * 1.5, r() * 1.5, .5 + r() * 2, .5 + r() * 2.5], t = w.reduce((a, b) => a + b, 0);
  return w.map((x) => x / t);
}

daily(c, days) {
  const r = this.rng(c.id + 'day'), out = [];
  for (let d = 0; d < days; d++) out.push({ nw: c.sim.jobs.filter((j) => j.days === d).length, rm: r() < c.sim.act * .07 ? 1 : 0 });
  return out;
}

fcast(c) { return [0, 1, 2].map((i) => Math.max(0, Math.round(c.sim.season[i] * .9))); }

wedge(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => (cx + r * Math.cos(a)).toFixed(1) + ' ' + (cy + r * Math.sin(a)).toFixed(1);
  return 'M' + p(r0, a0) + 'L' + p(r1, a0) + 'A' + r1.toFixed(1) + ' ' + r1.toFixed(1) + ' 0 0 1 ' + p(r1, a1) + 'L' + p(r0, a1) + 'A' + r0 + ' ' + r0 + ' 0 0 0 ' + p(r0, a0) + 'Z';
}

// Radial "hiring clock": 12 months of 2026 plus a forecast ring for Jan–Mar 2027. Simulated.
clock(c, cx, cy, r0, R) {
  const m = c.sim, F = this.fcast(c), max = Math.max(1, ...m.season, ...F), st = Math.PI / 6, g = .045, top = -Math.PI / 2;
  let bars = '', peak = '', track = '', fc = '';
  const pk = m.season.indexOf(Math.max(...m.season)), labels = [];
  m.season.forEach((n, i) => {
    const a0 = top + i * st + g, a1 = top + (i + 1) * st - g, am = top + (i + .5) * st, w = this.wedge(cx, cy, r0, r0 + Math.max(1.5, n / max * (R - r0)), a0, a1);
    track += this.wedge(cx, cy, r0, R, a0, a1);
    if (i === pk && n) peak += w; else bars += w;
    const lr = i < 3 ? R + 30 : R + 12;
    labels.push({ l: this.MON[i].slice(0, 1), n, x: this.f1(50 + (lr * Math.cos(am)) / (cx * 2) * 100), y: this.f1(50 + (lr * Math.sin(am)) / (cy * 2) * 100), cls: i === pk ? 'pk' : '' });
  });
  F.forEach((n, i) => { if (n) fc += this.wedge(cx, cy, R + 5, R + 5 + Math.max(2, n / max * 16), top + i * st + g, top + (i + 1) * st - g); });
  return { bars: bars || 'M0 0', peak: peak || 'M0 0', track, fc: fc || 'M0 0', labels, total: m.season.reduce((a, b) => a + b, 0), F, fText: F.join(' · ') };
}

// Scatter of every company. Positions in % of the plot box so it scales with the panel.
scatter(list, xm, ym) {
  const s = this.state, on = new Set(list.map((c) => c.id)), X0 = 9, X1 = 98.5, Y0 = 3, Y1 = 85;
  const xv = (c) => (xm === 'size' ? c.sizeIdx : this.yr(c.updated)), yv = (c) => (ym === 'score' ? this.score(c).total : this.fit(c));
  const xs = (v) => (xm === 'size' ? X0 + (v + .5) * (X1 - X0) / 8 : X0 + (v - 2018) / 9 * (X1 - X0)), ys = (v) => Y1 - (v - 20) / 80 * (Y1 - Y0);
  const dots = [], corner = { all: 0, on: 0 };
  let sel = null;
  this.db().forEach((c) => {
    const r = this.rng(c.id + 'j'), a = r(), b = r(), x = xv(c), y = yv(c), inn = on.has(c.id);
    if (x === null && y === null) { corner.all++; if (inn) corner.on++; return; }
    const X = x === null ? 1 + a * 5.5 : xs(x) + (xm === 'size' ? (a - .5) * 8 : 0), Y = y === null ? 89 + b * 8.5 : ys(y) + (b - .5) * (ym === 'fit' ? 6.5 : 2.5);
    const d = { x: this.f1(X), y: this.f1(Y), d: [6, 7, 8, 9, 11, 12, 14, 7][c.sizeIdx], cls: 'dt k-' + c.conf + ' s-' + this.L.sk[c.status] + (inn ? '' : ' off') + (this.W(c.id) ? ' w' : '') + (c.id === s.sel ? ' sel' : ''), tip: c.name + ' — ' + c.conf + ', evidence ' + (c.updated || 'undated') + ', stack fit ' + (this.fit(c) === null ? 'unknown' : this.fit(c)), name: c.name, pick: () => this.setState({ sel: c.id }), z: c.id === s.sel ? 3 : inn ? 2 : 1 };
    if (c.id === s.sel) sel = d;
    dots.push(d);
  });
  dots.sort((p, q) => p.z - q.z);
  const xt = xm === 'size' ? ['1-10', '11-50', '51-250', '251-1k', '1k-5k', '5k-10k', '10k+', '?'].map((l, i) => ({ l, x: this.f1(xs(i)) })) : [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027].map((v) => ({ l: "'" + String(v).slice(2), x: this.f1(xs(v)) }));
  const yt = [20, 40, 60, 80, 100].map((v) => ({ l: v, y: this.f1(ys(v)) }));
  // marginal histograms (filtered list)
  let top = [];
  if (xm === 'size') { const n = Array(8).fill(0); list.forEach((c) => n[c.sizeIdx]++); const mx = Math.max(1, ...n); top = n.map((k, i) => ({ k, h: Math.round(k / mx * 100), x: this.f1(xs(i) - 4.5), w: 9 })); }
  else { const n = Array(9).fill(0); list.forEach((c) => { if (c.updated) n[+c.updated.slice(0, 4) - 2018]++; }); const mx = Math.max(1, ...n); top = n.map((k, i) => ({ k, h: Math.round(k / mx * 100), x: this.f1(xs(2018 + i) + .3), w: this.f1((X1 - X0) / 9 - .6) })); }
  const bins = Array(8).fill(0); list.forEach((c) => { const v = yv(c); if (v !== null) bins[Math.min(7, Math.floor((v - 20) / 10))]++; });
  const bmx = Math.max(1, ...bins), side = bins.map((k, i) => ({ k, w: Math.round(k / bmx * 100), y: this.f1(ys(20 + (i + 1) * 10) + .3), h: this.f1((Y1 - Y0) / 8 - .6) })).reverse();
  const q = xm === 'date' && ym === 'fit', qn = list.filter((c) => c.updated && c.updated >= '2024' && this.fit(c) !== null && this.fit(c) >= 70).length;
  return { dots, xt, yt, top, side, sel: sel || { x: 0, y: 0, name: '' }, hasSel: !!sel, corner, showCorner: xm === 'date' && ym === 'fit', showLeftLane: xm === 'date', showBottomLane: ym === 'fit', q, qn, qx: this.f1(xs(2024)), qw: this.f1(X1 - xs(2024)), qy: this.f1(ys(100)), qh: this.f1(ys(70) - ys(100)), xLabel: xm === 'size' ? 'Company size band (real)' : 'Evidence last updated (real)', yLabel: ym === 'score' ? 'Composite score (simulated)' : 'Stack fit with you (inference from real tags)' };
}

// Evidence timeline position for one company (2018 → today), plus the 90-day verification window.
etl(c) {
  const v = this.yr(c.updated), x = (y) => this.f1((y - 2018) / (2027 - 2018) * 100);
  return { has: v !== null, none: v === null, x: v === null ? 0 : x(v), win: x(2026.71), winW: this.f1((2026.96 - 2026.71) / 9 * 100), now: x(2026.96) };
}

// Unit chart: every company as one square, stacked by size band, ordered by confidence.
units(list) {
  const on = new Set(list.map((c) => c.id)), s = this.state, order = { medium: 0, low: 1, unverified: 2 };
  const bands = this.raw().size.map((label, i) => {
    const cs = this.db().filter((c) => c.sizeIdx === i).sort((a, b) => (a.status === 'likely_region_restricted') - (b.status === 'likely_region_restricted') || order[a.conf] - order[b.conf] || a.name.localeCompare(b.name));
    return { label, n: cs.length, on: cs.filter((c) => on.has(c.id)).length, cells: cs.map((c) => ({ tip: c.name + ' · ' + c.conf + ' · ' + this.L.status[c.status], cls: 'u k-' + c.conf + ' s-' + this.L.sk[c.status] + (on.has(c.id) ? '' : ' off') + (this.W(c.id) ? ' w' : '') + (c.id === s.sel ? ' sel' : ''), pick: () => this.setState({ sel: c.id }) })) };
  });
  return bands;
}

// One row of the dot-strip ranking: the seven score inputs on a shared 0–100 axis.
strip(c) {
  const sc = this.score(c), short = ['Elig', 'Act', 'Hires', 'Fin', 'Grow', 'Cons', 'Fit'];
  return { total: sc.total, tx: sc.total, known: sc.known, dots: sc.rows.map((r, i) => ({ x: r.unknown ? 0 : r.val, cls: 'sd ' + r.cls, tip: r.label + ': ' + r.val + ' (' + r.cert + ')', k: short[i] })), unk: sc.rows.filter((r) => r.unknown).length, hasUnk: sc.rows.some((r) => r.unknown) };
}

// Parallel coordinates for up to four companies across the seven inputs. Unknown = gap in the line.
para(ids) {
  const W = 700, H = 200, P = 20, step = (W - 2 * P) / 6, cols = ['pc0', 'pc1', 'pc2', 'pc3'];
  return ids.map((id, k) => {
    const c = this.db().find((x) => x.id === id); if (!c) return null;
    let d = '', pen = false, marks = [];
    this.score(c).rows.forEach((r, i) => {
      const x = P + i * step;
      if (r.unknown) { pen = false; marks.push({ x: this.f1(x / W * 100), cls: cols[k] }); return; }
      const y = P + (1 - r.val / 100) * (H - 2 * P);
      d += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); pen = true;
    });
    return { id, name: c.name, d, cls: cols[k], marks, score: this.score(c).total, unpin: () => this.setState({ pins: (this.state.pins || []).filter((p) => p !== id) }), isSel: id === this.state.sel };
  }).filter(Boolean);
}

spark(vals, W, H) {
  const mx = Math.max(...vals), mn = Math.min(...vals);
  return vals.map((v, i) => (i * W / (vals.length - 1)).toFixed(1) + ',' + (H - 2 - (v - mn) / Math.max(1, mx - mn) * (H - 4)).toFixed(1)).join(' ');
}

glance(c) {
  const lv = this.LEVEL[c.conf], e = this.etl(c);
  return { lv, steps: ['Unverified', 'Low', 'Medium', 'High'].map((l, i) => ({ l, cls: i < lv ? 'on' : '' })), e, sizePos: c.sizeIdx === 7 ? null : this.f1((c.sizeIdx + .5) / 7 * 100), sizeKnown: c.sizeIdx !== 7, sizeUnknown: c.sizeIdx === 7,
    pips: c.tech.length ? c.tech.slice(0, 9).map((t) => ({ t, cls: c.overlap.includes(t) ? 'on' : '' })) : [], noTech: !c.tech.length };
}
