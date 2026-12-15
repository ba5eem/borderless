state = { sel: 'zapier', q: '', fStatus: 'all', fConf: 'all', fTech: 'all', fSize: 'all', fRemote: 'all', fWarn: false, fWatch: false, fOpen: false, sort: 'name', view: 'company', applied: {}, hideApplied: false, wwOnly: false, scope: 'company', watch: { gitlab: 1, automattic: 1, zapier: 1, doist: 1, ghost: 1, netlify: 1, sourcegraph: 1, n8n: 1, 'better-stack': 1, raycast: 1 }, limit: 80, rows: 40, cmd: '', log: '', open: { medium: 1, watch: 1 }, notes: {} };

rng(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let s = h >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Everything returned by sim() is SIMULATED for the mockup. None of it is in companies.json.
sim(c) {
  const r = this.rng(c.id), sw = [.2, .35, .55, .7, .85, .95, 1, .35][c.sizeIdx];
  const act = Math.min(1, r() * .65 + sw * .4), p1 = Math.floor(r() * 12), p2 = (p1 + 5 + Math.floor(r() * 3)) % 12;
  const bump = (m, p) => { let d = Math.abs(m - p); d = Math.min(d, 12 - d); return Math.exp(-d * d / 2.2); };
  const season = [];
  for (let m = 0; m < 12; m++) season.push(Math.max(0, Math.round(act * 7 * (.2 + bump(m, p1) + .6 * bump(m, p2)) + r() * 1.4 - .6)));
  const T = [['Senior Backend Engineer', 'Engineering'], ['Staff Frontend Engineer', 'Engineering'], ['Full-Stack Engineer', 'Engineering'], ['Site Reliability Engineer', 'Engineering'], ['Engineering Manager', 'Engineering'], ['Senior Product Engineer', 'Engineering'], ['Data Engineer', 'Data'], ['Product Designer', 'Design'], ['Product Manager', 'Product'], ['Technical Support Engineer', 'Support'], ['Customer Support Specialist', 'Support'], ['Content Marketer', 'Marketing'], ['Account Executive', 'Sales']];
  const S = ['Worldwide', 'Worldwide', 'Worldwide', 'Worldwide', 'Americas only', 'EMEA only', 'US only', 'APAC hours'];
  const n = r() < .4 ? 0 : 1 + Math.floor(r() * act * 6), jobs = [];
  for (let i = 0; i < n; i++) {
    const t = T[Math.floor(r() * T.length)], d = Math.floor(r() * r() * 45), rp = r() < .12;
    jobs.push({ id: c.id + '#' + i, title: t[0], dept: t[1], scope: S[Math.floor(r() * S.length)], days: d, state: rp ? 'reposted' : d <= 2 ? 'new' : 'open' });
  }
  jobs.sort((a, b) => a.days - b.days);
  const removed = r() < .07 ? { title: T[Math.floor(r() * T.length)][0], days: Math.floor(r() * 6) } : null;
  const confirmed = Math.floor(act * r() * 16), est = confirmed + Math.floor(r() * act * 22);
  const health = r() < .3 ? null : ['Strong', 'Stable', 'Stable', 'Watch'][Math.floor(r() * 4)];
  const growth = r() < .35 ? null : ['High', 'Moderate', 'Moderate', 'Low'][Math.floor(r() * 4)];
  const head = []; let h = 40 + r() * 40;
  for (let i = 0; i < 8; i++) { h += (r() - .4) * 10; head.push(Math.max(5, Math.round(h))); }
  return { act, season, jobs, removed, confirmed, est, health, growth, head, consistency: Math.round(30 + r() * 65), hiring: Math.round(20 + act * 75), pcts: [Math.round(45 + r() * 40), Math.round(30 + r() * 40), Math.round(20 + r() * 35)] };
}

W(id) { const v = this.state.watch[id]; return v === 1 || v === true; }

db() {
  if (this._db) return this._db;
  const D = this.raw(), me = ['javascript', 'nodejs', 'react', 'sql', 'postgres', 'typescript'];
  this._db = D.rows.map((r) => {
    const c = { id: r[0], name: r[1], sizeIdx: r[2], size: D.size[r[2]], remote: D.remote[r[3]], status: D.status[r[4]], conf: D.conf[r[5]], tech: r[6].map((i) => D.tech[i]), ats: r[7], atsKind: D.kind[r[8]], warn: !!r[9], updated: r[10], flags: r[11].map((i) => D.flags[i]), known: !!r[12], careers: r[13], site: r[14], ev: r[15], src: D.src[r[16]], basis: D.basis[r[17]], aliases: r[18], quote: r[19] };
    c.overlap = c.tech.filter((t) => me.includes(t));
    c.sim = this.sim(c);
    return c;
  });
  return this._db;
}

day(d) { const t = new Date(Date.UTC(2026, 11, 15) - d * 864e5); return this.MON[t.getUTCMonth()] + ' ' + String(t.getUTCDate()).padStart(2, '0'); }
host(u) { return (u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); }
age(u) { if (!u) return null; const m = (2026 - +u.slice(0, 4)) * 12 + (12 - +u.slice(5, 7)); return m < 12 ? m + ' mo' : Math.floor(m / 12) + ' yr ' + (m % 12) + ' mo'; }

MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
L = {
  status: { source_verified_worldwide: 'Source-verified worldwide', requires_verification: 'Requires verification', likely_region_restricted: 'Likely region-restricted' },
  st: { source_verified_worldwide: 'SRC-VER', requires_verification: 'REQ-VER', likely_region_restricted: 'REGION' },
  sk: { source_verified_worldwide: 'ok', requires_verification: 'req', likely_region_restricted: 'reg' },
  remote: { fully_remote: 'Fully remote', remote_first: 'Remote-first', remote_friendly: 'Remote-friendly', hybrid: 'Hybrid' },
  flags: { worldwide_evidence_older_than_2024: 'Worldwide evidence is older than 2024; policy may have changed', worldwide_region_but_source_policy_is_hybrid_review_needed: 'Source says region "worldwide" but policy "hybrid" — contradictory, review needed', worldwide_region_but_source_policy_is_remote_friendly_review_needed: 'Region "worldwide" but only "remote-friendly"; worldwide roles may be the exception', large_enterprise_remote_roles_often_country_specific: 'Large enterprise with list-only evidence; remote roles are usually tied to a country', company_size_unknown: 'Company size is unknown in the source CSV', jobs_url_is_homepage_no_careers_page_found: 'Jobs URL is the homepage; no careers page found', no_direct_careers_page_jobs_url_is_third_party_platform: 'No direct careers page; jobs URL is a third-party platform', merged_duplicate_rows: 'Merged from duplicate CSV rows', website_uses_http: 'Website uses a legacy http:// URL' }
};

filtered() {
  const s = this.state, q = s.q.trim().toLowerCase();
  const L = this.db().filter((c) => (!q || c.name.toLowerCase().includes(q) || c.id.includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q)))
    && (s.fStatus === 'all' || c.status === s.fStatus) && (s.fConf === 'all' || c.conf === s.fConf)
    && (s.fTech === 'all' || c.tech.includes(s.fTech)) && (s.fSize === 'all' || c.size === s.fSize) && (s.fRemote === 'all' || c.remote === s.fRemote)
    && (!s.fWarn || c.warn) && (!s.fWatch || this.W(c.id)) && (!s.fOpen || c.sim.jobs.length));
  const k = s.sort, fit = (c) => { const f = this.fit(c); return f === null ? -1 : f; };
  if (k === 'size') L.sort((a, b) => (b.sizeIdx === 7 ? -1 : b.sizeIdx) - (a.sizeIdx === 7 ? -1 : a.sizeIdx));
  else if (k === 'updated') L.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  else if (k === 'fit') L.sort((a, b) => fit(b) - fit(a));
  else if (k === 'open') L.sort((a, b) => b.sim.jobs.length - a.sim.jobs.length);
  else if (k === 'score') L.sort((a, b) => this.score(b).total - this.score(a).total);
  return L;
}

fit(c) { return c.tech.length ? Math.min(100, 30 + c.overlap.length * 25 + (c.remote === 'fully_remote' || c.remote === 'remote_first' ? 15 : 0)) : null; }
elig(c) { return c.status === 'source_verified_worldwide' ? (c.conf === 'medium' ? 70 : 50) : c.status === 'requires_verification' ? 20 : 10; }

score(c) {
  if (c._score) return c._score;
  const m = c.sim, hN = { Strong: 85, Stable: 65, Watch: 35 }, gN = { High: 85, Moderate: 60, Low: 30 }, f = this.fit(c);
  const rows = [
    ['Worldwide eligibility', this.elig(c), 'Inference', 'from seed evidence', 'real'],
    ['Current hiring activity', m.hiring, 'Estimate', 'simulated', 'sim'],
    ['Confirmed recent hires', Math.min(100, m.confirmed * 7), 'Estimate', 'simulated', 'sim'],
    ['Financial health', m.health ? hN[m.health] : null, 'Estimate', 'simulated', 'sim'],
    ['Growth potential', m.growth ? gN[m.growth] : null, 'Estimate', 'simulated', 'sim'],
    ['Hiring consistency', m.consistency, 'Estimate', 'simulated', 'sim'],
    ['Personal fit', f, 'Inference', 'stack tags vs. your profile', 'real']
  ].map((x) => ({ label: x[0], val: x[1] === null ? 'n/a' : x[1], w: x[1] === null ? 100 : x[1], known: x[1] !== null, unknown: x[1] === null, cert: x[1] === null ? 'Unknown' : x[2], how: x[1] === null ? 'not filled with a guess' : x[3], cls: x[1] === null ? 'unk' : x[4], bar: x[1] === null ? '' : '█'.repeat(Math.round(x[1] / 5)) }));
  const kn = rows.filter((x) => x.known);
  c._score = { rows, total: Math.round(kn.reduce((a, x) => a + x.val, 0) / kn.length), known: kn.length };
  return c._score;
}

job(c, j) {
  const ap = !!this.state.applied[j.id], ww = j.scope === 'Worldwide';
  return { id: j.id, title: j.title, dept: j.dept, scope: j.scope, ww, limited: !ww, posted: this.day(j.days), ageText: j.days + 'd', state: j.state, stateUp: j.state.toUpperCase(), cls: 'j-' + j.state + (ap ? ' ap' : '') + (ww ? ' ww' : ' lim'), applied: ap, notApplied: !ap, btn: ap ? 'Undo' : 'Mark applied', mark: ap ? '[x]' : '[ ]', company: c.name, cid: c.id, pickCo: () => this.setState({ sel: c.id, view: 'company' }), toggle: () => this.setState({ applied: { ...this.state.applied, [j.id]: !ap } }) };
}

feed() {
  if (this._feed) return this._feed;
  const F = [];
  this.db().forEach((c) => {
    c.sim.jobs.forEach((j) => { if (j.days <= 6) F.push({ d: j.days, kind: j.state === 'reposted' ? 'reposted' : 'new', title: j.title, scope: j.scope, c }); });
    if (c.sim.removed) F.push({ d: c.sim.removed.days, kind: 'removed', title: c.sim.removed.title, scope: '', c });
  });
  F.sort((a, b) => a.d - b.d || a.c.name.localeCompare(b.c.name));
  const sym = { new: '+', removed: '−', reposted: '↻' }, word = { new: 'New role', removed: 'Removed', reposted: 'Reposted' };
  this._feed = F.map((e) => ({ day: this.day(e.d), kind: e.kind, sym: sym[e.kind], word: word[e.kind], cls: 'f-' + e.kind, company: e.c.name, title: e.title, scope: e.scope, pick: () => this.setState({ sel: e.c.id, view: 'company' }) }));
  return this._feed;
}

stats() {
  if (this._stats) return this._stats;
  const db = this.db(), N = db.length, cnt = (f) => { const m = {}; db.forEach((c) => { const k = f(c); m[k] = (m[k] || 0) + 1; }); return m; };
  const D = this.raw(), st = cnt((c) => c.status), cf = cnt((c) => c.conf), sz = cnt((c) => c.size), rm = cnt((c) => c.remote || 'none'), yr = cnt((c) => (c.updated || 'none').slice(0, 4)), tk = {};
  db.forEach((c) => c.tech.forEach((t) => { tk[t] = (tk[t] || 0) + 1; }));
  const bar = (n, max) => '█'.repeat(Math.max(n ? 1 : 0, Math.round(n / max * 28)));
  const techTop = Object.keys(tk).sort((a, b) => tk[b] - tk[a]).slice(0, 12).map((t) => ({ t, n: tk[t], w: Math.round(tk[t] / 274 * 100), bar: bar(tk[t], 274), mine: ['javascript', 'sql', 'nodejs', 'react', 'postgres', 'typescript'].includes(t), cls: ['javascript', 'sql'].includes(t) ? 'mine' : '', pick: () => this.setState({ fTech: t, limit: 80 }) }));
  const years = ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026'].map((y) => ({ y, yy: "'" + y.slice(2), n: yr[y] || 0, h: Math.round((yr[y] || 0) / 100 * 100), bar: bar(yr[y] || 0, 100), cls: +y >= 2024 ? 'fresh' : 'stale' }));
  const confs = ['medium', 'low', 'unverified'];
  const matrix = D.size.map((s) => ({ size: s, total: sz[s] || 0, pick: () => this.setState({ fSize: s, fConf: 'all', limit: 80 }), cells: confs.map((k) => { const n = db.filter((c) => c.size === s && c.conf === k).length; return { n, show: n || '·', a: n ? (0.12 + 0.88 * Math.sqrt(n / 100)).toFixed(2) : 0, cls: n > 45 ? 'hi' : '', pick: () => this.setState({ fSize: s, fConf: k, limit: 80 }) }; }) }));
  const pct = (n) => Math.round(n / N * 1000) / 10;
  this._stats = { N, techTop, years, matrix, noDate: yr.none || 0,
    byStatus: D.status.map((k) => ({ k, label: this.L.status[k], n: st[k] || 0, pct: pct(st[k] || 0), bar: bar(st[k] || 0, 384), cls: 's-' + this.L.sk[k] })),
    byConf: ['high', 'medium', 'low', 'unverified'].map((k) => ({ k, label: k, n: cf[k] || 0, pct: pct(cf[k] || 0), bar: bar(cf[k] || 0, 384), cls: 'k-' + k })),
    byRemote: ['fully_remote', 'remote_first', 'remote_friendly', 'hybrid', 'none'].map((k) => ({ k, label: this.L.remote[k] || 'Not collected', n: rm[k] || 0, pct: pct(rm[k] || 0), bar: bar(rm[k] || 0, 384) })),
    bySize: D.size.map((k) => ({ k, label: k, n: sz[k] || 0, pct: pct(sz[k] || 0), bar: bar(sz[k] || 0, 384) })) };
  return this._stats;
}

run(raw) {
  const t = raw.trim().split(/\s+/), cmd = (t[0] || '').toLowerCase().replace(/^bl\./, ''), arg = t.slice(1).join(' ').toLowerCase().replace(/['"()]/g, '');
  const views = { ls: 'ls', dir: 'ls', jobs: 'jobs', tape: 'tape', stats: 'stats', inspect: 'company', open: 'company', cd: 'company' };
  let patch = { cmd: '', log: '' };
  if ((cmd === 'inspect' || cmd === 'open' || cmd === 'cd') && arg) {
    const hit = this.db().find((c) => c.id === arg) || this.db().find((c) => c.name.toLowerCase().startsWith(arg)) || this.db().find((c) => c.name.toLowerCase().includes(arg));
    patch = hit ? { ...patch, sel: hit.id, view: 'company' } : { ...patch, log: 'no company matches "' + arg + '"' };
  } else if (cmd === 'grep' || cmd === 'find') patch = { ...patch, q: arg, view: 'ls', limit: 80 };
  else if (cmd === 'watch') patch = { ...patch, watch: { ...this.state.watch, [this.state.sel]: !this.W(this.state.sel) } };
  else if (cmd === 'clear' || cmd === 'reset') patch = { ...patch, q: '', fStatus: 'all', fConf: 'all', fTech: 'all', fSize: 'all', fRemote: 'all', fWarn: false, fWatch: false, fOpen: false };
  else if (views[cmd]) patch = { ...patch, view: views[cmd] };
  else if (cmd) patch = { ...patch, log: 'bl: command not found: ' + cmd + ' — try inspect <name>, ls, jobs, stats, tape, grep <text>, watch, clear' };
  this.setState(patch);
}

vm() {
  const s = this.state, db = this.db(), list = this.filtered(), st = this.stats(), set = (o) => () => this.setState(o);
  const c = db.find((x) => x.id === s.sel) || db[0], m = c.sim, sc = this.score(c), watched = this.W(c.id);
  const navItem = (x) => ({ id: x.id, name: x.name, file: x.id + '.json', size: x.size, conf: x.conf, code: x.conf[0].toUpperCase(), open: x.sim.jobs.length, openText: x.sim.jobs.length || '·', cls: (x.id === c.id ? 'sel ' : '') + (this.W(x.id) ? 'w ' : '') + 'k-' + x.conf + ' s-' + this.L.sk[x.status], pick: set({ sel: x.id, view: 'company' }) });
  const seg = (key, opts) => opts.map((o) => ({ k: o[0], label: o[1], short: o[2] || o[1], n: o[3], on: s[key] === o[0], cls: s[key] === o[0] ? 'on' : '', pick: set({ [key]: o[0], limit: 80 }) }));
  const tog = (key, label) => ({ label, on: !!s[key], cls: s[key] ? 'on' : '', mark: s[key] ? '[x]' : '[ ]', flip: set({ [key]: !s[key], limit: 80 }) });
  const sel = (key) => (e) => this.setState({ [key]: e.target.value, limit: 80 });
  const N = st.byStatus;

  const smax = Math.max(1, ...m.season);
  const season = m.season.map((n, i) => ({ m: this.MON[i], n, h: Math.round(n / smax * 100), a: (0.1 + 0.9 * n / smax).toFixed(2), bar: '█'.repeat(n * 2) || '·', cls: n === smax ? 'peak' : '' }));
  const forecast = [0, 1, 2].map((i) => { const n = Math.max(0, Math.round(m.season[i] * .9)); return { m: this.MON[i], n, h: Math.round(n / smax * 100), a: (0.1 + 0.9 * n / smax).toFixed(2), bar: '░'.repeat(n * 2) || '·' }; });
  const best = forecast.reduce((a, b) => (b.n > a.n ? b : a), forecast[0]);
  const hmax = Math.max(...m.head), hmin = Math.min(...m.head);
  const allJobs = (s.scope === 'company' ? [c] : s.scope === 'watch' ? db.filter((x) => this.W(x.id)) : db).flatMap((x) => x.sim.jobs.map((j) => this.job(x, j)));
  const jobs = allJobs.filter((j) => (!s.wwOnly || j.ww) && (!s.hideApplied || !j.applied)).slice(0, 80);
  const company = {
    id: c.id, name: c.name, file: c.id + '.json', hasAlias: c.aliases.length > 0, aliasText: c.aliases.join(', '), site: c.site, siteHost: this.host(c.site), careers: c.careers, careersHost: this.host(c.careers),
    status: c.status, statusLabel: this.L.status[c.status], st: this.L.st[c.status], conf: c.conf, confUp: c.conf.toUpperCase(), cls: 'k-' + c.conf + ' s-' + this.L.sk[c.status], basis: c.basis,
    remote: c.remote || 'null', remoteJs: c.remote ? "'" + c.remote + "'" : 'null', remoteLabel: this.L.remote[c.remote] || 'Not collected', remoteKnown: !!c.remote, remoteCert: c.remote ? 'Unverified' : 'Not collected', remoteSrc: c.remote ? 'Remote In Tech profile' : '—',
    size: c.size, sizeLabel: c.size === 'unknown' ? 'Unknown' : c.size + ' employees', hasTech: c.tech.length > 0, noTech: !c.tech.length, techText: c.tech.join(', ') || 'Not collected', techJs: c.tech.map((t) => "'" + t + "'").join(', '), tech: c.tech.map((t) => ({ t, cls: c.overlap.includes(t) ? 'mine' : '' })), techCert: c.tech.length ? 'Unverified' : 'Not collected', techSrc: c.tech.length ? 'Remote In Tech tags' : '—',
    overlapText: c.tech.length ? (c.overlap.length ? c.overlap.join(', ') : 'none') : 'unknown — no stack data', atsLabel: c.ats || (c.atsKind === 'company_hosted_page' ? 'Company-hosted page' : 'Not detected yet'), atsJs: c.ats ? "'" + c.ats + "'" : 'null', atsKind: c.atsKind, warn: c.warn, noWarn: !c.warn,
    updated: c.updated || 'no date', hasDate: !!c.updated, ageText: this.age(c.updated) || 'undated', stale: !!c.updated && c.updated < '2024', ev: c.ev, evHost: this.host(c.ev).slice(0, 44), src: c.src, hasQuote: !!c.quote, quote: c.quote, known: c.known ? 'Well-known' : 'Less known',
    flags: c.flags.map((f) => ({ key: f, text: this.L.flags[f] || f })), hasFlags: c.flags.length > 0, noFlags: !c.flags.length, flagN: c.flags.length,
    watched, notWatched: !watched, watchLabel: watched ? 'Watching' : 'Watch', watchCls: watched ? 'on' : '', toggleWatch: set({ watch: { ...s.watch, [c.id]: !watched } }),
    season, forecast, bestMonth: best.m, bestN: best.n, quiet: this.MON[m.season.indexOf(Math.min(...m.season))], peak: this.MON[m.season.indexOf(smax)], posted: m.season.reduce((a, b) => a + b, 0),
    confirmed: m.confirmed, est: m.est, confW: Math.round(m.confirmed / Math.max(1, m.est) * 100), health: m.health || 'Unknown', healthCert: m.health ? 'Estimate' : 'Unknown', growth: m.growth || 'Unknown', growthCert: m.growth ? 'Estimate' : 'Unknown',
    headPts: m.head.map((v, i) => (i * 100 / 7).toFixed(1) + ',' + (30 - (v - hmin) / Math.max(1, hmax - hmin) * 26 - 2).toFixed(1)).join(' '), headDelta: (m.head[7] >= m.head[0] ? '+' : '') + Math.round((m.head[7] - m.head[0]) / m.head[0] * 100) + '%', spark: m.head.map((v) => '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor((v - hmin) / Math.max(1, hmax - hmin) * 7.99))]).join(''),
    score: sc.total, scoreKnown: sc.known, scoreRows: sc.rows, fit: this.fit(c) === null ? 'n/a' : this.fit(c), openN: m.jobs.length, noOpen: !m.jobs.length, hasOpen: m.jobs.length > 0,
    hires: c.tech.length && m.confirmed >= 4 ? c.tech.slice(0, 3).map((t, i) => ({ t, pct: m.pcts[i], bar: '█'.repeat(Math.round(m.pcts[i] / 5)) })) : [], hiresShown: c.tech.length > 0 && m.confirmed >= 4, hiresHidden: !(c.tech.length > 0 && m.confirmed >= 4),
    note: typeof s.notes[c.id] === 'string' ? s.notes[c.id] : '', onNote: (e) => this.setState({ notes: { ...s.notes, [c.id]: e.target.value } })
  };
  const row = (x) => ({ ...navItem(x), st: this.L.st[x.status], statusLabel: this.L.status[x.status], remoteLabel: this.L.remote[x.remote] || '—', techText: x.tech.slice(0, 4).join(' · ') || '—', ats: x.ats || '—', warn: x.warn, updated: x.updated || '—', overlap: x.tech.length ? x.overlap.length + '/' + x.tech.length : '—', fit: this.fit(x) === null ? '—' : this.fit(x), score: this.score(x).total, perm: (x.status === 'source_verified_worldwide' ? 'w' : x.status === 'likely_region_restricted' ? 'r' : '-') + (x.conf === 'medium' ? 'm' : x.conf === 'low' ? 'l' : '-') + (x.updated && x.updated >= '2024' ? 'f' : '-') + (x.warn ? 'a' : '-') + (this.W(x.id) ? '*' : '-') });
  const group = (key, label, items) => ({ key, label, n: items.length, isOpen: !!s.open[key], arrow: s.open[key] ? '▾' : '▸', toggle: set({ open: { ...s.open, [key]: !s.open[key] } }), items: items.slice(0, 60).map(navItem), more: items.length > 60, moreText: '… ' + (items.length - 60) + ' more — narrow with grep' });
  const appliedN = Object.values(s.applied).filter(Boolean).length;
  const fl = (k, v) => (s[k] !== 'all' ? ' --' + v + '=' + s[k] : '');
  return {
    c: company, total: db.length, shown: list.length, nav: list.slice(0, s.limit).map(navItem), hasMore: list.length > s.limit, moreN: Math.max(0, list.length - s.limit), more: set({ limit: s.limit + 120 }), empty: !list.length,
    rows: list.slice(0, s.rows).map(row), hasMoreRows: list.length > s.rows, moreRows: set({ rows: s.rows + 60 }), rowsShown: Math.min(s.rows, list.length),
    tree: [group('watch', 'watchlist', list.filter((x) => this.W(x.id))), group('medium', 'source-verified.medium', list.filter((x) => x.conf === 'medium')), group('low', 'source-verified.low', list.filter((x) => x.status === 'source_verified_worldwide' && x.conf === 'low')), group('req', 'requires-verification', list.filter((x) => x.status === 'requires_verification')), group('reg', 'region-restricted', list.filter((x) => x.status === 'likely_region_restricted'))],
    q: s.q, onQ: (e) => this.setState({ q: e.target.value, limit: 80 }), fTech: s.fTech, onTech: sel('fTech'), fSize: s.fSize, onSize: sel('fSize'), fRemote: s.fRemote, onRemote: sel('fRemote'), fConf: s.fConf, onConf: sel('fConf'), sort: s.sort, onSort: sel('sort'),
    statusOpts: seg('fStatus', [['all', 'All', 'ALL', db.length], ['source_verified_worldwide', 'Source-verified', 'SRC-VER', N[0].n], ['requires_verification', 'Needs verification', 'REQ-VER', N[1].n], ['likely_region_restricted', 'Region-restricted', 'REGION', N[2].n]]),
    scopeOpts: seg('scope', [['company', c.name, 'THIS CO'], ['watch', 'Watchlist', 'WATCHLIST'], ['all', 'All companies', 'ALL']]),
    sortOpts: seg('sort', [['name', 'Name'], ['fit', 'Stack fit'], ['updated', 'Evidence date'], ['size', 'Size'], ['open', 'Open roles'], ['score', 'Score']]),
    tWarn: tog('fWarn', 'ATS warning'), tWatch: tog('fWatch', 'Watchlist'), tOpen: tog('fOpen', 'Open roles'), tHide: tog('hideApplied', 'Hide applied'), tWW: tog('wwOnly', 'Worldwide only'),
    reset: set({ q: '', fStatus: 'all', fConf: 'all', fTech: 'all', fSize: 'all', fRemote: 'all', fWarn: false, fWatch: false, fOpen: false, limit: 80 }),
    flagLine: fl('fStatus', 'status') + fl('fConf', 'confidence') + fl('fTech', 'stack') + fl('fSize', 'size') + fl('fRemote', 'model') + (s.fWarn ? ' --ats-warning' : '') + (s.fWatch ? ' --watched' : '') + (s.fOpen ? ' --open' : '') + (s.q ? ' | grep -i ' + s.q : ''),
    jobs, jobsN: jobs.length, noJobs: !jobs.length, appliedN, feed: this.feed().slice(0, 60), feedN: this.feed().length,
    st, techTop: st.techTop, years: st.years, matrix: st.matrix, byStatus: st.byStatus, byConf: st.byConf, byRemote: st.byRemote, bySize: st.bySize, noDate: st.noDate,
    watchN: Object.values(s.watch).filter(Boolean).length,
    cmd: s.cmd, log: s.log, hasLog: !!s.log, onCmd: (e) => this.setState({ cmd: e.target.value }), onCmdKey: (e) => { if (e.key === 'Enter') this.run(e.target.value); },
    tabs: (defs) => defs.map((d) => ({ k: d[0], label: d[1], hint: d[2] || '', on: s.view === d[0], cls: s.view === d[0] ? 'on' : '', pick: set({ view: d[0] }) })), is: (v) => s.view === v
  };
}
