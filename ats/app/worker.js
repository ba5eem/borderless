// Analysis runs here, off the main thread. Nothing in this worker performs network
// requests except same-origin loads of the bundled data files and dictionary.
import { analyze, getTaxonomy } from '../src/analyze.js';
import { ingest } from '../src/ingest/index.js';
import { libraryEntriesFromDoc, searchLibrary } from '../src/library.js';
import { ruleFixImpacts, unresolvable, simulateAdditions } from '../src/whatif.js';
import { compareReports } from '../src/compare.js';
import { runQuery, buildSearchIndex } from '../src/search/boolean.js';
import { buildResume } from '../src/resume/structure.js';
import { ruleCatalog } from '../src/rules/engine.js';
import { ALL_RULES } from '../src/rules/index.js';
import * as pdfjs from './vendor/pdf.min.mjs';
import nspell from './vendor/nspell.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
let dataP = null, spellP = null;
const data = () => (dataP ||= Promise.all([fetch('../src/data/onet.json').then((r) => r.json()), fetch('../src/data/linguist.json').then((r) => r.json())]).then(([onet, linguist]) => ({ onet, linguist })));
const spell = () => (spellP ||= Promise.all([fetch('./vendor/en.aff').then((r) => r.text()), fetch('./vendor/en.dic').then((r) => r.text())]).then(([aff, dic]) => nspell({ aff, dic })).catch(() => null));
let last = null; // { input, options, doc }
let controller = null;

const opts = async (o = {}) => ({ ...o, data: await data(), pdfjs, spell: await spell() });

self.onmessage = async (ev) => {
  const { id, type, payload } = ev.data;
  const reply = (result) => self.postMessage({ id, ok: true, result });
  const fail = (e) => self.postMessage({ id, ok: false, error: e?.message || String(e), name: e?.name });
  try {
    if (type === 'warmup') { await Promise.all([data(), spell()]); getTaxonomy(await data()); return reply({ ready: true }); }
    if (type === 'cancel') { controller?.abort(); return reply({ cancelled: true }); }
    if (type === 'analyze') {
      controller = new AbortController();
      const o = await opts({ ...payload.options, signal: controller.signal, onProgress: (p) => self.postMessage({ id, progress: { phase: p.phase, done: p.done, total: p.total } }) });
      const input = payload.input.file ? { file: new Uint8Array(payload.input.file), fileName: payload.input.fileName, jobText: payload.input.jobText, jobUrl: payload.input.jobUrl } : { text: payload.input.text, jobText: payload.input.jobText, jobUrl: payload.input.jobUrl };
      const fileCopy = input.file ? input.file.slice() : null;
      const report = await analyze(input, o);
      last = { input: { ...input, file: fileCopy }, options: o, report };
      return reply(report);
    }
    if (type === 'catalog') return reply(ruleCatalog(ALL_RULES));
    if (type === 'search') {
      if (!last) throw new Error('Run a scan first.');
      const { tax } = getTaxonomy(last.options.data, last.options.customSkills || []);
      const doc = await ingestLast();
      const index = buildSearchIndex(doc, buildResume(doc, tax, { effectiveDate: last.report.effectiveDate }));
      return reply({ exact: runQuery(payload.query, index, { mode: 'exact', tax }), synonyms: runQuery(payload.query, index, { mode: 'synonyms', tax }) });
    }
    if (type === 'library-import') {
      const o = await opts();
      const { tax } = getTaxonomy(o.data);
      const doc = payload.file ? await ingest(new Uint8Array(payload.file), { fileName: payload.name, pdfjs }) : await ingest(payload.text, { pasted: true });
      if (doc.status === 'blocked') throw new Error(doc.blockedReason.message);
      return reply(libraryEntriesFromDoc(doc, tax, { sourceName: payload.name, effectiveDate: payload.effectiveDate, importedAt: payload.importedAt }));
    }
    if (type === 'library-search') { const o = await opts(); return reply(searchLibrary(payload.entries, payload.report || last?.report, getTaxonomy(o.data).tax, { query: payload.query })); }
    if (type === 'whatif') { if (!last) throw new Error('Run a scan first.'); return reply({ fixes: ruleFixImpacts(last.report), unresolvable: unresolvable(last.report) }); }
    if (type === 'whatif-add') {
      if (!last) throw new Error('Run a scan first.');
      const doc = await ingestLast();
      const { signal, onProgress, ...rest } = last.options;
      return reply(await simulateAdditions(last.report, doc.lines.filter((l) => !l.hidden), payload.entries, { jobText: last.input.jobText }, rest));
    }
    if (type === 'compare') return reply(compareReports(payload.a, payload.b));
    throw new Error('Unknown request ' + type);
  } catch (e) { fail(e); }
};

async function ingestLast() {
  return last.input.text != null ? ingest(last.input.text, { pasted: true }) : ingest(last.input.file.slice(), { fileName: last.input.fileName, pdfjs });
}
