// Éleve ATS Scanner — browser UI. All analysis happens in ./worker.js on this device.
// Untrusted text (resume, job posting) is only ever inserted with textContent.
import * as store from './store.js';
import { toMarkdown, toText, redact } from '../src/export.js';
import { CAREER_PROFILES } from '../src/profiles/career.js';
import { PROVIDERS } from '../src/providers/profiles.js';
import { CATEGORY_LABELS } from '../src/rules/index.js';

// ---------- tiny DOM helper (no innerHTML) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const $main = document.getElementById('main');
const fmt = (x, d = 1) => (x == null ? '—' : typeof x === 'number' ? (Math.round(x * 10 ** d) / 10 ** d).toString() : String(x));
const today = () => new Date().toISOString().slice(0, 10);
const STATUS_LABEL = { pass: 'Pass', fail: 'Fail', warning: 'Warning', info: 'Info', unknown: 'Unknown', not_applicable: 'Not applicable', skipped: 'Unavailable', error: 'Error' };
const EVIDENCE_LABEL = { observed_failure: 'Observed failure', documented_provider_behavior: 'Documented vendor behavior', potential_compatibility_risk: 'Compatibility risk', resume_writing_guidance: 'Writing guidance', experimental_heuristic: 'Experimental heuristic' };

// ---------- worker RPC ----------
const worker = new Worker('./worker.js', { type: 'module' });
let seq = 0; const pending = new Map();
worker.onmessage = (e) => { const { id, ok, result, error, progress } = e.data; const p = pending.get(id); if (!p) return; if (progress) return p.onProgress?.(progress); pending.delete(id); ok ? p.resolve(result) : p.reject(Object.assign(new Error(error), { name: e.data.name })); };
worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error('The analysis worker failed to start: ' + (e.message || 'unknown error'))); pending.clear(); };
function call(type, payload, onProgress, transfer = []) { const id = ++seq; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject, onProgress }); worker.postMessage({ id, type, payload }, transfer); }); }
call('warmup').catch(() => {});

// ---------- state ----------
const state = { view: 'scan', report: null, input: null, overrides: { disabledRules: [], ignoredRules: [], requirements: { excluded: [], status: {}, importance: {} } }, tab: 'overview', settings: null, lastPreview: null };
async function loadSettings() {
  const s = (await store.get('settings', 'settings').catch(() => null)) || {};
  state.settings = { id: 'settings', saveHistory: true, userDictionary: '', customSkills: '', spellingRegion: 'US', config: '', eligibility: {}, ...s };
}
const saveSettings = () => store.put('settings', state.settings).catch(() => {});

// ---------- navigation ----------
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
function show(view) {
  state.view = view;
  document.querySelectorAll('[data-view]').forEach((b) => (b.dataset.view === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $main.replaceChildren();
  ({ scan: renderScan, library: renderLibrary, history: renderHistory, settings: renderSettings })[view]();
  $main.focus?.();
}

// ---------- scan view ----------
let fileBuf = null, fileName = null;
function renderScan() {
  const s = state.settings; const el = s.eligibility || {};
  const fileInput = h('input', { type: 'file', id: 'file', accept: '.pdf,.docx,.rtf,.txt,.md,.text,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,application/rtf', class: 'visually-hidden' });
  const fileLabel = h('p', { class: 'small', 'aria-live': 'polite', text: fileName ? `Selected: ${fileName}` : 'PDF, DOCX, RTF or TXT, up to 10 MB.' });
  const paste = h('textarea', { id: 'paste', 'aria-describedby': 'paste-hint', placeholder: 'Or paste your resume text here' });
  const drop = h('div', { class: 'drop' }, h('label', { for: 'file', class: 'btn small', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } } }, 'Choose a resume file'), fileInput, fileLabel, h('span', { class: 'or', text: 'or drop the file here' }));
  const takeFile = async (f) => { if (!f) return; fileBuf = await f.arrayBuffer(); fileName = f.name; fileLabel.textContent = `Selected: ${f.name} (${(f.size / 1024).toFixed(0)} KB)`; paste.value = ''; };
  fileInput.addEventListener('change', () => takeFile(fileInput.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); takeFile(e.dataTransfer.files[0]); });
  paste.addEventListener('input', () => { if (paste.value.trim()) { fileBuf = null; fileName = null; fileLabel.textContent = 'Using pasted text (layout checks will be unavailable).'; } });

  const job = h('textarea', { id: 'job', placeholder: 'Paste the full job posting: title, requirements, nice-to-haves.' });
  const jobUrl = h('input', { type: 'url', id: 'joburl', placeholder: 'https://boards.greenhouse.io/…', inputmode: 'url' });
  const profile = h('select', { id: 'profile' }, h('option', { value: '' }, 'Detect automatically'), Object.values(CAREER_PROFILES).map((p) => h('option', { value: p.id }, p.label)));
  const provider = h('select', { id: 'provider' }, h('option', { value: '' }, 'Detect from the posting URL'), Object.values(PROVIDERS).map((p) => h('option', { value: p.id }, p.name + (p.verified ? '' : p.id === 'generic' ? '' : ' (unverified)'))));
  const date = h('input', { type: 'date', id: 'date', value: today() });

  // Eligibility answers (never inferred from the resume; optional)
  const tri = (name, label, val) => h('fieldset', {}, h('legend', { text: label }), h('div', { class: 'checks' }, ['unanswered', 'yes', 'no'].map((v) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: (val == null ? 'unanswered' : val ? 'yes' : 'no') === v }), v === 'unanswered' ? 'Not answered' : v === 'yes' ? 'Yes' : 'No'))));
  const elig = h('details', { class: 'more' }, h('summary', {}, 'Eligibility answers (optional, kept separate from scores)'), h('div', { class: 'inner' },
    h('p', { class: 'hint', text: 'Used only to check stated knockout requirements such as work authorization. Nothing here is inferred from your resume, and none of it changes a score.' }),
    h('div', { class: 'block', style: 'margin-top: var(--space-md)' },
      h('div', { class: 'cell' }, h('label', { for: 'e-countries', text: 'Countries where you are authorized to work' }), h('input', { type: 'text', id: 'e-countries', value: (el.workCountries || []).join(', '), placeholder: 'e.g. US, PH' })),
      h('div', { class: 'cell' }, h('label', { for: 'e-res', text: 'Country of residence' }), h('input', { type: 'text', id: 'e-res', value: el.residenceCountry || '', placeholder: 'e.g. US' })),
      h('div', { class: 'cell s4' }, tri('e-spons', 'Will you need visa sponsorship?', el.needsSponsorship)),
      h('div', { class: 'cell s4' }, tri('e-onsite', 'Can you work on-site?', el.acceptsOnsite)),
      h('div', { class: 'cell s4' }, tri('e-reloc', 'Willing to relocate?', el.willingToRelocate)),
      h('div', { class: 'cell s4' }, h('label', { for: 'e-clear', text: 'Current security clearance' }), h('select', { id: 'e-clear' }, [['', 'Not answered'], ['none', 'None'], ['public_trust', 'Public trust'], ['secret', 'Secret'], ['top_secret', 'Top secret']].map(([v, t]) => h('option', { value: v, selected: (el.clearance || '') === v }, t)))),
      h('div', { class: 'cell s4' }, h('label', { for: 'e-travel', text: 'Maximum travel (%)' }), h('input', { type: 'number', id: 'e-travel', min: '0', max: '100', value: el.travelPercentMax ?? '' })),
      h('div', { class: 'cell s4' }, h('label', { for: 'e-lang', text: 'Languages (language: level)' }), h('input', { type: 'text', id: 'e-lang', value: Object.entries(el.languages || {}).map(([k, v]) => `${k}: ${v}`).join(', '), placeholder: 'English: native, Spanish: professional' })),
      h('div', { class: 'cell s12' }, h('fieldset', {}, h('legend', { text: 'Employment types you accept' }), h('div', { class: 'checks' }, ['full_time', 'part_time', 'contract', 'temporary', 'internship', 'freelance'].map((t) => h('label', {}, h('input', { type: 'checkbox', name: 'e-emp', value: t, checked: (el.acceptsEmploymentTypes || []).includes(t) }), t.replace('_', '-')))))),
      h('div', { class: 'cell s4' }, h('label', { for: 'e-sal', text: 'Minimum salary' }), h('input', { type: 'number', id: 'e-sal', min: '0', value: el.salaryMin ?? '' })),
      h('div', { class: 'cell s4' }, h('label', { for: 'e-cur', text: 'Currency' }), h('input', { type: 'text', id: 'e-cur', value: el.salaryCurrency || '', placeholder: 'USD' })),
      h('div', { class: 'cell s4' }, h('label', { for: 'e-per', text: 'Pay period' }), h('select', { id: 'e-per' }, [['', 'Not answered'], ['year', 'Per year'], ['month', 'Per month'], ['hour', 'Per hour']].map(([v, t]) => h('option', { value: v, selected: (el.salaryPeriod || '') === v }, t)))),
      h('div', { class: 'cell s12' }, h('label', { for: 'e-lack', text: 'Required credentials you do NOT hold (comma-separated, e.g. PMP, CISSP)' }), h('input', { type: 'text', id: 'e-lack', value: (el.lackingNames || []).join(', ') })),
    )));

  const status = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  const bar = h('div', { class: 'progress', hidden: true }, h('i'));
  const errBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const go = h('button', { type: 'submit', class: 'btn primary' }, 'Scan resume');
  const cancel = h('button', { type: 'button', class: 'btn', hidden: true, onclick: () => call('cancel') }, 'Cancel');

  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    const text = paste.value.trim();
    if (!fileBuf && !text) { errBox.hidden = false; errBox.textContent = 'Choose a resume file or paste resume text first.'; paste.setAttribute('aria-invalid', 'true'); return; }
    paste.removeAttribute('aria-invalid');
    const answers = readEligibility(form);
    state.settings.eligibility = answers; saveSettings();
    state.input = { file: fileBuf ? fileBuf.slice(0) : null, fileName, text: fileBuf ? null : text, jobText: job.value, jobUrl: jobUrl.value.trim() || null, profile: profile.value || null, provider: provider.value || null, effectiveDate: date.value || today() };
    state.overrides = { disabledRules: [], ignoredRules: [], requirements: { excluded: [], status: {}, importance: {} } };
    go.setAttribute('aria-busy', 'true'); go.disabled = true; cancel.hidden = false; bar.hidden = false;
    try {
      await runScan((p) => { status.textContent = phaseText(p); bar.style.setProperty('--p', p.total ? (p.done / p.total) * 0.8 + 0.2 : 0.1); });
      status.textContent = `Scan finished in ${state.report.timings.ms} ms on this device.`;
    } catch (err) {
      status.textContent = '';
      errBox.hidden = false; errBox.textContent = err.name === 'AbortError' ? 'Scan cancelled.' : 'The scan could not finish: ' + err.message;
    } finally { go.removeAttribute('aria-busy'); go.disabled = false; cancel.hidden = true; bar.hidden = true; }
  } },
  h('div', { class: 'block' },
    h('div', { class: 'cell' }, h('span', { class: 'label', text: 'Resume' }), drop, h('label', { for: 'paste', class: 'visually-hidden', text: 'Paste resume text' }), paste, h('p', { id: 'paste-hint', class: 'hint', text: 'Pasted text has no layout, so formatting checks are reported as unavailable rather than passed.' })),
    h('div', { class: 'cell' }, h('label', { for: 'job', text: 'Job posting (optional)' }), job, h('p', { class: 'hint', text: 'Without a posting you get document checks only; no match score is shown.' })),
    h('div', { class: 'cell s4' }, h('label', { for: 'joburl', text: 'Posting URL (optional, never opened)' }), jobUrl),
    h('div', { class: 'cell s3' }, h('label', { for: 'profile', text: 'Career profile' }), profile),
    h('div', { class: 'cell s3' }, h('label', { for: 'provider', text: 'Applicant tracking system' }), provider),
    h('div', { class: 'cell', style: 'grid-column: span 2' }, h('label', { for: 'date', text: 'Scan date' }), date),
  ),
  elig,
  h('div', { class: 'actions' }, go, cancel, status), bar, errBox);

  $main.append(h('h1', { class: 'view-title', text: 'Scan a resume' }), h('p', { class: 'intro', text: 'Every check is a written rule you can read. The same file, posting and date always give the same result.' }), form, h('div', { id: 'results' }));
  if (state.report) renderResults();
}

function readEligibility(form) {
  const v = (id) => form.querySelector('#' + id)?.value.trim();
  const tri = (n) => { const x = form.querySelector(`input[name="${n}"]:checked`)?.value; return x === 'yes' ? true : x === 'no' ? false : null; };
  const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
  const langs = {}; for (const p of list(v('e-lang'))) { const [k, l] = p.split(':').map((x) => x.trim()); if (k) langs[k] = (l || 'professional').toLowerCase(); }
  const lackingNames = list(v('e-lack'));
  return {
    workCountries: v('e-countries') ? list(v('e-countries')) : null, residenceCountry: v('e-res') || null,
    needsSponsorship: tri('e-spons'), acceptsOnsite: tri('e-onsite'), willingToRelocate: tri('e-reloc'),
    clearance: v('e-clear') || null, travelPercentMax: v('e-travel') ? +v('e-travel') : null, languages: Object.keys(langs).length ? langs : null,
    acceptsEmploymentTypes: [...form.querySelectorAll('input[name="e-emp"]:checked')].map((x) => x.value),
    salaryMin: v('e-sal') ? +v('e-sal') : null, salaryCurrency: v('e-cur')?.toUpperCase() || null, salaryPeriod: v('e-per') || null,
    lackingNames,
  };
}

const PHASES = { ingest: 'Reading the document', taxonomy: 'Loading skill vocabularies', structure: 'Finding sections, roles and dates', job: 'Parsing the job posting', rules: 'Running checks' };
const phaseText = (p) => (PHASES[p.phase] || p.phase) + (p.total ? ` (${p.done + 1}/${p.total})` : '') + '…';

async function runScan(onProgress) {
  const s = state.settings; const i = state.input;
  let config; try { config = s.config.trim() ? JSON.parse(s.config) : undefined; } catch { throw new Error('The scoring configuration in Settings is not valid JSON.'); }
  const answers = { ...(s.eligibility || {}) };
  const options = {
    effectiveDate: i.effectiveDate, profile: i.profile, provider: i.provider, config, eligibilityAnswers: answers,
    customSkills: s.customSkills.split(/[\n,]/).map((x) => x.trim()).filter(Boolean),
    userDictionary: s.userDictionary.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean),
    spellingRegion: s.spellingRegion, overrides: state.overrides,
  };
  // Map credential names the user lacks to concept IDs after a first pass (names → ids via report labels)
  const payload = { input: i.file ? { file: i.file.slice(0), fileName: i.fileName, jobText: i.jobText, jobUrl: i.jobUrl } : { text: i.text, jobText: i.jobText, jobUrl: i.jobUrl }, options };
  let report = await call('analyze', payload, onProgress);
  if (answers.lackingNames?.length && report.requirements) {
    const ids = report.requirements.filter((r) => r.kind === 'certification' && r.labels.some((l) => answers.lackingNames.some((n) => l.toLowerCase().includes(n.toLowerCase())))).flatMap((r) => r.conceptIds);
    if (ids.length) { options.eligibilityAnswers = { ...answers, lackingCredentials: ids }; payload.input = i.file ? { ...payload.input, file: i.file.slice(0) } : payload.input; report = await call('analyze', payload, onProgress); }
  }
  state.report = report;
  if (s.saveHistory && report.status !== 'blocked') store.put('scans', { id: report.inputHashes.resume + '|' + (report.inputHashes.job || '') + '|' + report.effectiveDate, savedAt: new Date().toISOString(), report }).catch(() => {});
  renderResults();
}

// ---------- results ----------
const TABS = [['overview', 'Overview'], ['requirements', 'Requirements'], ['checks', 'All checks'], ['text', 'What a parser reads'], ['search', 'Recruiter search'], ['whatif', 'What if'], ['export', 'Export']];
function renderResults() {
  const host = document.getElementById('results'); if (!host) return;
  const r = state.report;
  const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Report sections' });
  const panels = {};
  for (const [k, label] of TABS) {
    if ((k === 'requirements' || k === 'search') && !r.requirements) continue;
    const b = h('button', { type: 'button', role: 'tab', class: 'tab', id: 'tab-' + k, 'aria-controls': 'panel-' + k, 'aria-selected': String(state.tab === k), tabindex: state.tab === k ? '0' : '-1', onclick: () => select(k), onkeydown: (e) => { const keys = [...tablist.querySelectorAll('[role=tab]')]; const i = keys.indexOf(e.currentTarget); if (e.key === 'ArrowRight') keys[(i + 1) % keys.length].focus(); if (e.key === 'ArrowLeft') keys[(i - 1 + keys.length) % keys.length].focus(); } }, label);
    tablist.append(b);
    panels[k] = h('section', { class: 'panel', role: 'tabpanel', id: 'panel-' + k, 'aria-labelledby': 'tab-' + k, hidden: state.tab !== k });
  }
  if (!panels[state.tab]) state.tab = 'overview';
  function select(k) { state.tab = k; for (const [key, p] of Object.entries(panels)) { p.hidden = key !== k; const t = document.getElementById('tab-' + key); t.setAttribute('aria-selected', String(key === k)); t.tabIndex = key === k ? 0 : -1; } fill(k); }
  const filled = new Set();
  function fill(k) { if (filled.has(k)) return; filled.add(k); ({ overview: pOverview, requirements: pRequirements, checks: pChecks, text: pText, search: pSearch, whatif: pWhatif, export: pExport })[k](panels[k], r); }
  host.replaceChildren(h('h2', { class: 'sec', text: r.input.fileName ? `Report: ${r.input.fileName}` : 'Report: pasted text' }), tablist, ...Object.values(panels));
  fill(state.tab);
}

function scoreCell(label, value, formula, note) {
  return h('div', { class: 'score' }, h('span', { class: 'k', text: label }), h('span', { class: 'v', text: fmt(value) }), value != null ? h('div', { class: 'dim', 'aria-hidden': 'true' }, h('i', { style: `left: calc(${Math.max(0, Math.min(100, value))}% - 1px)` })) : null, note ? h('span', { class: 'small muted', text: note }) : null, formula ? h('span', { class: 'f', text: formula }) : null);
}

function pOverview(el, r) {
  if (r.status === 'blocked') {
    el.append(h('div', { class: 'error' }, h('h3', { text: 'The document could not be read' }), h('p', { text: r.blockedReason.message })), h('p', { class: 'muted', style: 'margin-top: var(--space-md)', text: 'No scores are shown for a document that cannot be read: a number would be made up.' }));
    return;
  }
  const c = r.scores.compatibility; const st = r.scores.standalone;
  el.append(h('div', { class: 'scores' },
    scoreCell('Application readiness', r.scores.readiness?.score ?? null, r.scores.readiness?.formula, r.scores.readiness?.score == null ? (r.scores.readiness?.reason || '') : null),
    scoreCell('Job compatibility', c?.score ?? null, c?.formula, c ? `${c.range ? `Range ${c.range[0]}–${c.range[1]}; ` : ''}coverage ${fmt(c.coverage != null ? c.coverage * 100 : null, 0)}%${c.provisional ? ' (provisional)' : ''}` : 'Add a job posting'),
    scoreCell('Parseability', st.parseability), scoreCell('Content', st.content), scoreCell('Formatting', st.formatting), scoreCell('Consistency', st.consistency)));
  el.append(h('p', { class: 'small muted', style: 'margin-top: var(--space-sm)', text: r.scores.notes.join(' ') + ' ' + st.formula }));

  if (c?.keywordCoverage) {
    const kc = c.keywordCoverage;
    el.append(h('p', { style: 'margin-top: var(--space-md)' }, h('strong', {}, 'Keyword presence: '), [['mandatory', 'required'], ['preferred', 'preferred'], ['unknown', 'unlabelled']].filter(([k]) => kc[k]).map(([k, t]) => `${kc[k].found} of ${kc[k].total} ${t}`).join('; ') + '. Presence counts a term or its equivalent anywhere visible; evidence strength is scored separately.'));
  }
  if (c?.unmetMandatory?.length) el.append(h('div', { class: 'error' }, h('strong', {}, 'Required items with no supporting text: '), c.unmetMandatory.map((u) => u.label).join(', ') + '.'));

  const left = h('div', {}, h('h3', { text: 'Fix these first' }), h('ol', { class: 'list recs' }, r.recommendations.slice(0, 10).map((x) => h('li', {}, h('span', { class: 'n', text: String(x.rank).padStart(2, '0') }), h('div', {}, h('strong', { text: x.title }), x.message ? h('p', { class: 'small muted', text: x.message }) : null, x.recommendation ? h('p', { class: 'small', text: x.recommendation }) : null)))));
  if (!r.recommendations.length) left.append(h('p', { class: 'muted', text: 'Nothing urgent found.' }));
  const right = h('div', {});
  if (r.eligibility?.length) right.append(h('h3', { text: 'Eligibility (not scored)' }), h('ul', { class: 'list' }, r.eligibility.map((e) => h('li', {}, h('span', { class: 'tag ' + e.status, text: e.statusLabel }), ' ', h('strong', { text: e.label }), h('p', { class: 'small muted', text: e.explanation })))));
  right.append(h('h3', { style: 'margin-top: var(--space-lg)', text: 'What was read' }), h('ul', { class: 'list small' },
    h('li', {}, `Format ${r.input.format.toUpperCase()}; ${r.document.extraction.wordCount} words; extraction confidence ${fmt(r.extractionConfidence.document, 2)}${r.extractionConfidence.factors.length ? ` (${r.extractionConfidence.factors.join('; ')})` : ''}.`),
    h('li', {}, `Language: ${r.language.name}. Profile: ${r.profile.label}${r.profile.suggested && !state.input?.profile ? ` (${r.profile.suggested.reason})` : ''}. System: ${r.provider.name}${r.provider.verified ? ' (documented facts applied)' : ''}.`),
    r.resume.totalExperience ? h('li', {}, `Dated experience: ${monthsText(r.resume.totalExperience.minMonths)}–${monthsText(r.resume.totalExperience.maxMonths)}, overlaps counted once.`) : null,
    h('li', {}, `${r.resume.experience.length} roles, ${r.resume.education.length} education entries, ${r.resume.certifications.length} certifications, ${r.resume.skills.length} recognized skills and tools.`),
    r.job ? h('li', {}, `Posting: ${r.job.title || 'untitled'}; ${r.job.requirementCount} requirements found${r.job.noQualifications ? ' (no clear qualifications — low confidence)' : ''}.`) : null));
  if (r.profile.notes?.length) right.append(h('p', { class: 'small muted', style: 'margin-top: var(--space-sm)', text: r.profile.notes.join(' ') }));
  el.append(h('div', { class: 'two', style: 'margin-top: var(--space-xl)' }, left, right));
  el.append(h('details', { class: 'more' }, h('summary', {}, 'Limitations of this scan'), h('div', { class: 'inner' }, h('ul', { class: 'list small' }, r.limitations.map((x) => h('li', { text: x }))))));
}
const monthsText = (n) => (n == null ? '—' : `${Math.floor(n / 12)} yr ${n % 12} mo`);

function pRequirements(el, r) {
  el.append(h('p', { class: 'intro', text: 'One row per requirement found in the posting. Alternatives (A or B) are one row. Change importance, override a status you can verify, or exclude a row; the scan reruns.' }));
  const ov = state.overrides.requirements;
  const rows = r.requirements.map((q) => {
    const imp = h('select', { 'aria-label': 'Importance for ' + (q.labels?.join(' or ') || q.text), onchange: (e) => { ov.importance[q.id] = e.target.value; rescan(); } }, ['mandatory', 'preferred', 'unknown'].map((v) => h('option', { value: v, selected: q.importance === v }, v)));
    const stat = h('select', { 'aria-label': 'Override status', onchange: (e) => { if (e.target.value) ov.status[q.id] = { status: e.target.value, credit: e.target.value === 'met' ? 1 : 0, note: 'confirmed by user' }; else delete ov.status[q.id]; rescan(); } }, h('option', { value: '' }, 'automatic'), h('option', { value: 'met', selected: q.overridden && q.status === 'met' }, 'I meet this'), h('option', { value: 'not_met', selected: q.overridden && q.status === 'not_met' }, 'I do not'));
    const ex = h('input', { type: 'checkbox', 'aria-label': 'Exclude', checked: ov.excluded.includes(q.id), onchange: (e) => { e.target.checked ? ov.excluded.push(q.id) : ov.excluded.splice(ov.excluded.indexOf(q.id), 1); rescan(); } });
    return h('tr', { class: q.status === 'excluded' ? 'ignored' : '' },
      h('td', { class: 't' }, q.labels?.join(' or ') || q.text, q.inferred ? h('p', { class: 'small muted', text: 'From responsibilities (half weight)' }) : null, q.mentions > 1 ? h('p', { class: 'small muted', text: `Mentioned ${q.mentions} times` }) : null),
      h('td', {}, h('span', { class: 'small muted', text: q.kind.replace('_', ' ') })), h('td', {}, imp),
      h('td', {}, h('span', { class: 'tag ' + q.status, text: q.statusLabel || q.status }), h('p', { class: 'small mono', text: q.credit == null ? (q.range ? `range ${q.range.join('–')}` : 'not scored') : `credit ${fmt(q.credit, 2)}` })),
      h('td', {}, h('p', { class: 'small', text: q.explanation || '' }), q.evidence?.length ? h('ul', { class: 'items small' }, q.evidence.slice(0, 3).map((ev) => h('li', {}, h('span', { class: 'loc', text: ev.lineId || '' }), ev.text || ev.surface || ''))) : null),
      h('td', {}, stat, h('label', { class: 'small', style: 'display: flex; gap: var(--space-2xs); margin-top: var(--space-xs)' }, ex, 'Exclude')));
  });
  el.append(h('div', { class: 'scroll' }, h('table', { class: 'register' }, h('thead', {}, h('tr', {}, ['Requirement', 'Type', 'Importance', 'Status', 'Evidence and reasoning', 'Your input'].map((t) => h('th', { scope: 'col', text: t })))), h('tbody', {}, rows))));
  const c = r.scores.compatibility;
  if (c) el.append(h('h3', { style: 'margin-top: var(--space-xl)', text: 'How the compatibility score is built' }), h('table', { class: 'register' }, h('thead', {}, h('tr', {}, ['Category', 'Weight', 'Score', 'Coverage', 'Formula'].map((t) => h('th', { text: t })))), h('tbody', {}, c.categories.map((k) => h('tr', {}, h('td', { class: 't', text: k.key.replace(/_/g, ' ') }), h('td', { class: 'mono', text: k.weight }), h('td', { class: 'mono', text: fmt(k.score) }), h('td', { class: 'mono', text: k.coverage == null ? '—' : Math.round(k.coverage * 100) + '%' }), h('td', { class: 'small mono', text: k.formula })))) ));
  if (r.responsibilities?.length) el.append(h('h3', { style: 'margin-top: var(--space-xl)', text: 'Responsibilities coverage' }), h('ul', { class: 'list small' }, r.responsibilities.map((x) => h('li', {}, h('strong', { text: x.coverage == null ? '—' : Math.round(x.coverage * 100) + '% ' }), x.text, x.missing.length ? h('p', { class: 'muted', text: 'Terms not found in your experience: ' + x.missing.slice(0, 10).join(', ') }) : null))));
}

async function rescan() {
  const host = document.getElementById('results');
  host?.setAttribute('aria-busy', 'true');
  try { await runScan(() => {}); } catch (e) { alert('Rescan failed: ' + e.message); } finally { host?.removeAttribute('aria-busy'); }
}

function pChecks(el, r) {
  const cats = [...new Set(r.rules.map((x) => x.category))];
  const fCat = h('select', {}, h('option', { value: '' }, 'All categories'), cats.map((c) => h('option', { value: c }, CATEGORY_LABELS[c] || c)));
  const fStatus = h('select', {}, h('option', { value: 'issues' }, 'Issues (fail, warning, info)'), h('option', { value: '' }, 'Everything'), Object.entries(STATUS_LABEL).map(([k, v]) => h('option', { value: k }, v)));
  const fEv = h('select', {}, h('option', { value: '' }, 'Any evidence class'), Object.entries(EVIDENCE_LABEL).map(([k, v]) => h('option', { value: k }, v)));
  const list = h('div', {});
  const counts = {}; r.rules.forEach((x) => (counts[x.status] = (counts[x.status] || 0) + 1));
  const draw = () => {
    const sel = r.rules.filter((x) => (!fCat.value || x.category === fCat.value) && (fStatus.value === '' || (fStatus.value === 'issues' ? ['fail', 'warning', 'info'].includes(x.status) : x.status === fStatus.value)) && (!fEv.value || x.evidenceClass === fEv.value));
    list.replaceChildren(...sel.map(finding));
    if (!sel.length) list.append(h('p', { class: 'muted', text: 'No checks match these filters.' }));
  };
  [fCat, fStatus, fEv].forEach((s) => s.addEventListener('change', draw));
  el.append(h('p', { class: 'intro', text: `${r.rules.length} checks ran: ${Object.entries(counts).map(([k, v]) => `${v} ${STATUS_LABEL[k].toLowerCase()}`).join(', ')}. "Unavailable" means this input format cannot answer the check; it is neither passed nor failed.` }),
    h('div', { class: 'filters' }, h('label', {}, 'Category', fCat), h('label', {}, 'Status', fStatus), h('label', {}, 'Evidence', fEv)), list);
  draw();
}

function finding(x) {
  const ign = state.overrides.ignoredRules.includes(x.ruleId);
  return h('details', { class: 'finding' + (x.ignored ? ' ignored' : '') },
    h('summary', {}, h('span', {}, h('span', { class: 'tag ' + x.status, text: STATUS_LABEL[x.status] })), h('span', { class: 'small muted cat', text: CATEGORY_LABELS[x.category] || x.category }), h('span', {}, h('strong', { text: x.name }), h('span', { class: 'small muted', text: '  ' + (x.message || '') }))),
    h('div', { class: 'body' },
      h('p', { class: 'msg', text: x.description }),
      x.items?.length ? h('ul', { class: 'items small' }, x.items.map((it) => h('li', {}, it.lineId ? h('span', { class: 'loc', text: it.lineId + (it.page ? ` p${it.page}` : '') }) : null, it.text || '', it.note ? h('span', { class: 'muted', text: ' — ' + it.note }) : null, it.suggestion ? h('div', { class: 'tpl' }, h('span', { class: 'small muted', text: 'Restructured with your own words: ' }), it.suggestion.template, h('p', { class: 'small muted', text: it.suggestion.note })) : null))) : null,
      x.totalItems > (x.items?.length || 0) ? h('p', { class: 'small muted', text: `${x.totalItems - x.items.length} more not shown.` }) : null,
      x.recommendation && ['fail', 'warning', 'info'].includes(x.status) ? h('p', {}, h('strong', {}, 'What to do: '), x.recommendation) : null,
      h('div', { class: 'meta' }, h('span', { class: 'mono', text: `${x.ruleId} v${x.ruleVersion}` }), h('span', { text: EVIDENCE_LABEL[x.evidenceClass] || '' }), h('span', { text: 'Severity ' + x.severity }), x.confidence != null ? h('span', { text: 'Confidence ' + fmt(x.confidence, 2) }) : null, x.suppressedBy ? h('span', { text: 'Grouped under ' + x.suppressedBy }) : null, x.source ? h('a', { href: x.source, target: '_blank', rel: 'noopener noreferrer' }, `Source (checked ${x.sourceVerifiedAt})`) : null),
      ['fail', 'warning', 'info'].includes(x.status) || x.ignored ? h('div', {}, h('button', { type: 'button', class: 'btn small', onclick: () => { const L = state.overrides.ignoredRules; ign ? L.splice(L.indexOf(x.ruleId), 1) : L.push(x.ruleId); rescan(); } }, ign ? 'Count this check again' : 'Ignore this check for this resume')) : null));
}

function pText(el, r) {
  if (r.status === 'blocked') { el.append(h('p', { text: 'No text could be extracted.' })); return; }
  const sec = {}; r.resume.sections.forEach((s) => { if (s.headingLineIndex != null) sec[s.headingLineIndex] = s; });
  el.append(h('p', { class: 'intro', text: 'This is the text in reading order, as reconstructed here. Lines marked header, footer, table or text box come from those regions; struck-through lines are hidden (white, invisible or tiny) and earn no credit.' }),
    h('div', { class: 'lines' }, r.document.lines.map((l, i) => h('div', { class: 'line' + (l.hidden ? ' hidden' : '') + (sec[i] ? ' heading' : '') }, h('span', { class: 'id', text: l.id }), h('span', { class: 'where small', text: [l.page ? 'p' + l.page : null, l.region !== 'body' ? l.region : null, l.column != null ? 'col ' + (l.column + 1) : null, sec[i] ? 'heading: ' + sec[i].type : null, l.hidden ? 'hidden' : null].filter(Boolean).join(', ') }), h('span', { class: 'txt', text: l.text })))));
}

function pSearch(el, r) {
  const s = r.searches;
  el.append(h('p', { class: 'intro', text: s.note }));
  if (s.providerSyntax) el.append(h('p', { class: 'small' }, h('strong', {}, `${r.provider.name}: `), s.providerSyntax.text, ' ', h('a', { href: s.providerSyntax.source, target: '_blank', rel: 'noopener noreferrer' }, 'Source')));
  const row = (q) => h('tr', {}, h('td', { class: 't', text: q.label }), h('td', { class: 'mono small', text: q.query }), h('td', {}, h('span', { class: 'tag ' + (q.exact.match ? 'met' : 'not_met'), text: q.exact.ok ? (q.exact.match ? 'Found' : 'Not found') : 'Error' })), h('td', {}, h('span', { class: 'tag ' + (q.synonyms.match ? 'met' : 'not_met'), text: q.synonyms.ok ? (q.synonyms.match ? 'Found' : 'Not found') : 'Error' })), h('td', { class: 'small', text: (q.exact.terms || []).map((t) => `${t.term} ${t.matched ? 'yes' : 'no'}`).join('; ') }));
  el.append(h('div', { class: 'scroll' }, h('table', { class: 'register' }, h('thead', {}, h('tr', {}, ['Search', 'Query', 'Exact match', 'With synonyms', 'Terms (exact)'].map((t) => h('th', { text: t })))), h('tbody', {}, s.results.map(row)))));
  const input = h('input', { type: 'search', id: 'q', placeholder: '("product manager" OR "product owner") AND SQL -intern', 'aria-describedby': 'qh' });
  const out = h('div', { 'aria-live': 'polite' });
  el.append(h('h3', { style: 'margin-top: var(--space-xl)', text: 'Try your own Boolean search' }), h('form', { class: 'actions', onsubmit: async (e) => { e.preventDefault(); out.replaceChildren(); try { const res = await call('search', { query: input.value }); if (!res.exact.ok) { out.append(h('p', { class: 'error', text: res.exact.error })); return; } out.append(h('p', {}, h('strong', {}, `Exact: ${res.exact.match ? 'match' : 'no match'}. With synonyms: ${res.synonyms.match ? 'match' : 'no match'}.`)), ...res.exact.warnings.map((w) => h('p', { class: 'small muted', text: w.message })), h('ul', { class: 'items small' }, res.exact.terms.map((t, i) => h('li', { text: `${t.term} in ${t.field}: ${t.matched ? 'found' : 'not found'} exactly; ${res.synonyms.terms[i]?.matched ? 'found' : 'not found'} with synonyms` })))); } catch (err) { out.append(h('p', { class: 'error', text: err.message })); } } }, h('label', { for: 'q', class: 'visually-hidden', text: 'Boolean query' }), h('div', { style: 'flex: 1 1 320px' }, input), h('button', { class: 'btn', type: 'submit' }, 'Run search')),
    h('p', { id: 'qh', class: 'hint', text: 'AND, OR, NOT (or a leading minus), "quoted phrases", parentheses, trailing * wildcard, and fields title:, skills:, experience:, education:, company:. NOT binds tightest, then AND, then OR.' }), out);
}

async function pWhatif(el, r) {
  if (r.status === 'blocked') { el.append(h('p', { text: 'Nothing to simulate: the document could not be read.' })); return; }
  el.append(h('p', { class: 'muted', text: 'Calculating…' }));
  let w; try { w = await call('whatif'); } catch (e) { el.replaceChildren(h('p', { class: 'error', text: e.message })); return; }
  el.replaceChildren(h('p', { class: 'intro', text: `Each row recomputes the ${w.fixes.metric} as if that one finding were fully fixed. "All together" is recomputed once, so overlapping fixes are not double counted. ${w.fixes.note}` }));
  el.append(h('div', { class: 'scores' }, scoreCell('Now', w.fixes.base), scoreCell('All findings fixed', w.fixes.allFixed)));
  if (w.fixes.each.length) el.append(h('table', { class: 'register', style: 'margin-top: var(--space-lg)' }, h('thead', {}, h('tr', {}, ['Fix', 'From', 'Score after', 'Change'].map((t) => h('th', { text: t })))), h('tbody', {}, w.fixes.each.map((f) => h('tr', {}, h('td', { class: 't', text: `${f.name} (${f.ruleId})` }), h('td', { text: f.from }), h('td', { class: 'mono', text: fmt(f.scoreAfter) }), h('td', { class: 'mono', text: (f.delta >= 0 ? '+' : '') + fmt(f.delta) }))))));
  el.append(h('h3', { style: 'margin-top: var(--space-xl)', text: 'Not fixable by editing the resume' }), w.unresolvable.length ? h('ul', { class: 'list' }, w.unresolvable.map((u) => h('li', {}, h('strong', { text: u.label }), h('p', { class: 'small muted', text: u.why })))) : h('p', { class: 'muted', text: 'None found.' }));
  el.append(h('p', { class: 'small', style: 'margin-top: var(--space-lg)' }, 'To estimate adding content you already wrote elsewhere, import older resumes in ', h('button', { type: 'button', class: 'btn small', onclick: () => show('library') }, 'Library'), '.'));
}

function pExport(el, r) {
  const red = h('input', { type: 'checkbox', id: 'redact' });
  const dl = (name, type, content) => { const a = h('a', { href: URL.createObjectURL(new Blob([content], { type })), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); };
  const base = (r.input.fileName || 'pasted-resume').replace(/\.[^.]+$/, '') + '-ats-report';
  const rep = () => (red.checked ? redact(r) : r);
  el.append(h('p', { class: 'intro', text: 'Reports are created on this device. The JSON contains every finding, its evidence and all version numbers, so the scan can be reproduced.' }),
    h('label', { class: 'checks', for: 'redact' }, red, 'Remove my name, contact details and resume text from the export'),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => dl(base + '.json', 'application/json', JSON.stringify(rep(), null, 2)) }, 'JSON'), h('button', { type: 'button', class: 'btn', onclick: () => dl(base + '.md', 'text/markdown', toMarkdown(rep())) }, 'Markdown'), h('button', { type: 'button', class: 'btn', onclick: () => dl(base + '.txt', 'text/plain', toText(rep())) }, 'Plain text'), h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Print')),
    h('p', { class: 'small muted', style: 'margin-top: var(--space-md)', text: `Scanner ${r.versions.scanner}, rules ${r.versions.ruleset}, scoring ${r.versions.scoring}, taxonomy ${r.versions.taxonomy}, O*NET ${r.versions.onet}, scan date ${r.effectiveDate}, resume hash ${r.inputHashes.resume?.slice(0, 16)}…` }));
}

// ---------- library ----------
async function renderLibrary() {
  const entries = await store.all('library').catch(() => []);
  const file = h('input', { type: 'file', id: 'lib-file', multiple: true, accept: '.pdf,.docx,.rtf,.txt', class: 'visually-hidden' });
  const msg = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  file.addEventListener('change', async () => {
    let n = 0;
    for (const f of file.files) {
      msg.textContent = `Importing ${f.name}…`;
      try { const buf = await f.arrayBuffer(); const es = await call('library-import', { file: buf, name: f.name, effectiveDate: today(), importedAt: new Date().toISOString() }, null, [buf]); for (const e of es) await store.put('library', e); n += es.length; } catch (e) { msg.textContent = `${f.name}: ${e.message}`; return; }
    }
    msg.textContent = `Added ${n} entries.`; renderLibraryAgain();
  });
  const q = h('input', { type: 'search', id: 'lib-q', placeholder: 'Search your library (e.g. Kubernetes, budget, Python)' });
  const results = h('div', {});
  const showEntries = (list) => results.replaceChildren(list.length ? h('ul', { class: 'list' }, list.map((e) => h('li', {}, h('p', { text: e.text }), h('p', { class: 'small muted', text: provenance(e) }), h('button', { type: 'button', class: 'btn small', onclick: async () => { await store.del('library', e.id); renderLibraryAgain(); } }, 'Remove')))) : h('p', { class: 'muted', text: 'No entries.' }));
  q.addEventListener('input', () => { const s = q.value.trim().toLowerCase(); showEntries(s ? entries.filter((e) => e.text.toLowerCase().includes(s) || (e.provenance.source || '').toLowerCase().includes(s)) : entries.slice(0, 50)); });

  $main.append(h('h1', { class: 'view-title', text: 'Content library' }), h('p', { class: 'intro', text: 'Import older resumes. The scanner can then point out things you already wrote that match the current job but are missing from this resume. Suggestions are your own lines, word for word, with their source; nothing is generated.' }),
    h('div', { class: 'actions' }, h('label', { for: 'lib-file', class: 'btn primary', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } }, 'Import resumes'), file, h('button', { type: 'button', class: 'btn', disabled: !entries.length, onclick: async () => { if (confirm('Delete every library entry on this device?')) { await store.clear('library'); renderLibraryAgain(); } } }, 'Delete library'), msg),
    h('p', { class: 'small muted', text: `${entries.length} entries stored in this browser.` }));

  if (state.report?.requirements && entries.length) {
    const sug = await call('library-search', { entries, report: state.report }).catch(() => null);
    if (sug) {
      const chosen = new Set();
      const out = h('div', { 'aria-live': 'polite' });
      $main.append(h('h2', { class: 'sec', text: 'For the current job' }),
        sug.results.length ? h('ul', { class: 'list' }, sug.results.map((g) => h('li', {}, h('strong', { text: `${g.requirement} (${g.importance})` }), h('p', { class: 'small muted', text: g.explanation }), h('ul', { class: 'items' }, g.suggestions.map((s) => h('li', {}, h('label', { style: 'display: flex; gap: var(--space-xs)' }, h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? chosen.add(s.entry) : chosen.delete(s.entry)) }), h('span', {}, s.entry.text, h('span', { class: 'small muted', text: ' — ' + provenance(s.entry) })))))))))
          : h('p', { class: 'muted', text: 'No stored content matches the unmet requirements.' }),
        sug.gaps.length ? h('div', {}, h('h3', { style: 'margin-top: var(--space-lg)', text: 'Possible genuine gaps' }), h('p', { class: 'small muted', text: 'Nothing in your library evidences these. Add them only if they are true.' }), h('p', { text: sug.gaps.map((g) => g.requirement).join(', ') })) : null,
        sug.results.length ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: async () => { out.replaceChildren(h('p', { class: 'muted', text: 'Recomputing…' })); try { const w = await call('whatif-add', { entries: [...chosen] }); state.lastPreview = w.previewText; out.replaceChildren(h('p', {}, h('strong', {}, `Compatibility (text only): ${fmt(w.compatibilityBefore)} → ${fmt(w.compatibilityAfter)}`)), h('p', { class: 'small muted', text: w.note }), w.changedRequirements.length ? h('ul', { class: 'list small' }, w.changedRequirements.map((c) => h('li', { text: `${c.label}: ${c.from} → ${c.to}` }))) : null, h('h3', { text: 'Preview (your resume is not changed)' }), h('pre', { class: 'preview', text: w.previewText }), h('button', { type: 'button', class: 'btn small', onclick: () => navigator.clipboard?.writeText(w.previewText) }, 'Copy preview text')); } catch (e) { out.replaceChildren(h('p', { class: 'error', text: e.message })); } } }, 'Preview with selected')) : null, out);
    }
  } else if (entries.length) $main.append(h('p', { class: 'muted', style: 'margin-top: var(--space-lg)', text: 'Scan a resume against a job posting to see matching library content.' }));
  $main.append(h('h2', { class: 'sec', text: 'All entries' }), h('label', { for: 'lib-q', class: 'visually-hidden', text: 'Search library' }), q, results);
  showEntries(entries.slice(0, 50));
}
const renderLibraryAgain = () => { $main.replaceChildren(); renderLibrary(); };
const provenance = (e) => [e.provenance.title, e.provenance.employer || e.provenance.institution, e.provenance.dates, 'from ' + e.provenance.source].filter(Boolean).join(', ');

// ---------- history & compare ----------
async function renderHistory() {
  const scans = (await store.all('scans').catch(() => [])).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const picked = [];
  const out = h('div', { 'aria-live': 'polite' });
  const cmp = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: async () => {
    const [a, b] = picked.map((id) => scans.find((s) => s.id === id).report);
    const c = await call('compare', { a, b });
    out.replaceChildren(h('h2', { class: 'sec', text: 'Comparison' }), c.note ? h('p', { class: 'error', text: c.note }) : null,
      h('table', { class: 'register' }, h('thead', {}, h('tr', {}, ['Score', a.input.fileName || 'A', b.input.fileName || 'B', 'Change'].map((t) => h('th', { text: t })))), h('tbody', {}, Object.entries(c.scores).map(([k, v]) => h('tr', {}, h('td', { class: 't', text: k }), h('td', { class: 'mono', text: fmt(v.a) }), h('td', { class: 'mono', text: fmt(v.b) }), h('td', { class: 'mono', text: v.delta == null ? '—' : (v.delta >= 0 ? '+' : '') + fmt(v.delta) }))))),
      h('div', { class: 'two', style: 'margin-top: var(--space-lg)' },
        h('div', {}, h('h3', { text: 'Skills added' }), h('p', { class: 'small', text: c.keywordsAdded.join(', ') || 'None' }), h('h3', { text: 'Skills removed' }), h('p', { class: 'small', text: c.keywordsRemoved.join(', ') || 'None' })),
        h('div', {}, h('h3', { text: 'Checks improved' }), h('ul', { class: 'list small' }, c.improved.map((x) => h('li', { text: `${x.name}: ${x.from} → ${x.to}` }))), h('h3', { text: 'Checks regressed' }), h('ul', { class: 'list small' }, c.regressed.map((x) => h('li', { text: `${x.name}: ${x.from} → ${x.to}` }))))),
      c.requirementChanges.length ? h('div', {}, h('h3', { text: 'Requirement changes (same posting)' }), h('ul', { class: 'list small' }, c.requirementChanges.map((x) => h('li', { text: `${x.label}: ${x.from} → ${x.to}` })))) : null,
      h('p', { class: 'small muted', text: `Extraction: ${c.extraction.a.format} ${c.extraction.a.words} words (confidence ${c.extraction.a.confidence}) vs ${c.extraction.b.format} ${c.extraction.b.words} words (confidence ${c.extraction.b.confidence}).` }));
  } }, 'Compare two selected');
  $main.append(h('h1', { class: 'view-title', text: 'History' }), h('p', { class: 'intro', text: 'Scans saved in this browser only. Select two to compare versions of a resume, or the PDF and DOCX of the same resume.' }),
    scans.length ? h('table', { class: 'register' }, h('thead', {}, h('tr', {}, ['', 'Saved', 'Resume', 'Job', 'Readiness', 'Compatibility', ''].map((t) => h('th', { text: t })))), h('tbody', {}, scans.map((s) => h('tr', {},
      h('td', {}, h('input', { type: 'checkbox', 'aria-label': 'Select for comparison', onchange: (e) => { e.target.checked ? picked.push(s.id) : picked.splice(picked.indexOf(s.id), 1); cmp.disabled = picked.length !== 2; } })),
      h('td', { class: 'small mono', text: s.savedAt.slice(0, 16).replace('T', ' ') }), h('td', { text: s.report.input.fileName || 'pasted text' }), h('td', { class: 'small', text: s.report.job?.title || '—' }), h('td', { class: 'mono', text: fmt(s.report.scores.readiness?.score) }), h('td', { class: 'mono', text: fmt(s.report.scores.compatibility?.score) }),
      h('td', {}, h('button', { type: 'button', class: 'btn small', onclick: () => { state.report = s.report; state.input = null; state.tab = 'overview'; show('scan'); } }, 'Open'), ' ', h('button', { type: 'button', class: 'btn small', onclick: async () => { await store.del('scans', s.id); $main.replaceChildren(); renderHistory(); } }, 'Delete')))))) : h('p', { class: 'muted', text: 'No saved scans yet.' }),
    h('div', { class: 'actions' }, cmp), out);
}

// ---------- settings ----------
function renderSettings() {
  const s = state.settings;
  const hist = h('input', { type: 'checkbox', id: 's-hist', checked: s.saveHistory });
  const dict = h('textarea', { id: 's-dict', style: 'min-height: 120px' }); dict.value = s.userDictionary;
  const skills = h('textarea', { id: 's-skills', style: 'min-height: 120px' }); skills.value = s.customSkills;
  const region = h('select', { id: 's-region' }, [['US', 'American English'], ['GB', 'British English']].map(([v, t]) => h('option', { value: v, selected: s.spellingRegion === v }, t)));
  const cfg = h('textarea', { id: 's-cfg', style: 'min-height: 160px', class: 'mono', placeholder: '{ "readinessWeights": { "compatibility": 60 } }' }); cfg.value = s.config;
  const msg = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  $main.append(h('h1', { class: 'view-title', text: 'Settings' }), h('p', { class: 'intro', text: 'Everything here is stored in this browser. Clearing site data or using "Delete all data" removes it.' }),
    h('div', { class: 'block' },
      h('div', { class: 'cell s12' }, h('label', { style: 'display: flex; gap: var(--space-xs); align-items: center' }, hist, 'Save scans to history on this device')),
      h('div', { class: 'cell' }, h('label', { for: 's-dict', text: 'Personal dictionary (words never flagged as misspelled)' }), dict),
      h('div', { class: 'cell' }, h('label', { for: 's-skills', text: 'Extra skills to recognize (one per line)' }), skills),
      h('div', { class: 'cell s4' }, h('label', { for: 's-region', text: 'Spelling region' }), region),
      h('div', { class: 'cell s8' }, h('label', { for: 's-cfg', text: 'Scoring weights (JSON, merged over the defaults)' }), cfg, h('p', { class: 'hint', text: 'Defaults: readiness parseability 20, compatibility 50, content 15, formatting 10, consistency 5; credit exact/equivalent 1, contextual 0.6, related 0.25. These are adjustable product estimates, not industry standards.' }))),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => { if (cfg.value.trim()) { try { JSON.parse(cfg.value); } catch { msg.textContent = 'Scoring weights are not valid JSON.'; cfg.setAttribute('aria-invalid', 'true'); return; } } cfg.removeAttribute('aria-invalid'); Object.assign(s, { saveHistory: hist.checked, userDictionary: dict.value, customSkills: skills.value, spellingRegion: region.value, config: cfg.value }); saveSettings(); msg.textContent = 'Saved.'; } }, 'Save settings'),
      h('button', { type: 'button', class: 'btn', onclick: async () => { const dump = { exportedAt: new Date().toISOString(), settings: s, scans: await store.all('scans'), library: await store.all('library') }; const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(dump)], { type: 'application/json' })), download: 'eleve-ats-data.json' }); document.body.append(a); a.click(); a.remove(); } }, 'Export my data'),
      h('button', { type: 'button', class: 'btn', onclick: async () => { if (!confirm('Delete all scans, library entries and settings stored by this app in this browser?')) return; await store.wipeAll(); state.report = null; await loadSettings(); msg.textContent = 'All local data deleted.'; } }, 'Delete all data'), msg));
}

await loadSettings();
show('scan');
