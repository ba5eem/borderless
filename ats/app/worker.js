// Analysis runs here, off the main thread. Nothing in this worker performs network
// requests except same-origin loads of the bundled data files and dictionary.
import { analyze, getTaxonomy } from '../src/analyze.js';
import { ingest } from '../src/ingest/index.js';
import { libraryEntriesFromDoc, searchLibrary } from '../src/library.js';
import { ruleFixImpacts, unresolvable, simulateAdditions, requirementImpacts, bestAttainable } from '../src/whatif.js';
import { PROVIDERS } from '../src/providers/profiles.js';
import { compareReports } from '../src/compare.js';
import { runQuery, buildSearchIndex } from '../src/search/boolean.js';
import { buildResume } from '../src/resume/structure.js';
import { ruleCatalog } from '../src/rules/engine.js';
import { ALL_RULES } from '../src/rules/index.js';
import * as pdfjs from './vendor/pdf.min.mjs';
import nspell from './vendor/nspell.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
let dataP = null, spellP = null;
const fetchOk = (url, kind) => fetch(url).then((r) => { if (!r.ok) throw new Error(`Failed to load ${url} (HTTP ${r.status})`); return r[kind](); });
const data = () => (dataP ||= Promise.all([fetchOk('../src/data/onet.json', 'json'), fetchOk('../src/data/linguist.json', 'json')]).then(([onet, linguist]) => ({ onet, linguist })).catch((e) => { dataP = null; throw e; }));
const spell = () => (spellP ||= Promise.all([fetchOk('./vendor/en.aff', 'text'), fetchOk('./vendor/en.dic', 'text')]).then(([aff, dic]) => nspell({ aff, dic })).catch(() => { spellP = null; return null; }));
let last = null; // { input, options, report }
let controller = null;

const opts = async (o = {}) => ({ ...o, data: await data(), pdfjs, spell: await spell() });

self.onmessage = async (ev) => {
  const { id, type, payload } = ev.data;
  const reply = (result) => self.postMessage({ id, ok: true, result });
  const fail = (e) => self.postMessage({ id, ok: false, error: e?.message || String(e), name: e?.name });
  try {
    if (type === 'warmup') { await Promise.all([data(), spell()]); getTaxonomy(await data()); return reply({ ready: true }); }
    if (type === 'cancel') { controller?.abort(); return reply({ cancelled: true }); }
    if (type === 'clear') { controller?.abort(); last = null; return reply({ cleared: true }); }
    if (type === 'analyze') {
      controller?.abort();
      const myController = new AbortController();
      controller = myController;
      const o = await opts({ ...payload.options, signal: myController.signal, onProgress: (p) => self.postMessage({ id, progress: { phase: p.phase, done: p.done, total: p.total } }) });
      const common = { jobText: payload.input.jobText, jobUrl: payload.input.jobUrl, correctedFrom: payload.input.correctedFrom || undefined };
      const input = payload.input.file ? { file: new Uint8Array(payload.input.file), fileName: payload.input.fileName, ...common } : { text: payload.input.text, ...common };
      const fileCopy = input.file ? input.file.slice() : null;
      const report = await analyze(input, o);
      if (!myController.signal.aborted) last = { input: { ...input, file: fileCopy }, options: o, report };
      return reply(report);
    }
    if (type === 'catalog') return reply(ruleCatalog(ALL_RULES));
    if (type === 'search') {
      const rep = payload?.report || last?.report;
      if (!rep) throw new Error('Run a scan first.');
      const d = await data();
      const sameAsLast = last && last.report?.inputHashes?.resume === rep.inputHashes?.resume && last.report?.effectiveDate === rep.effectiveDate;
      const { tax } = getTaxonomy(d, sameAsLast ? (last.options.customSkills || []) : []);
      const doc = sameAsLast ? await ingestLast() : { ...rep.document, lines: rep.document.lines || [] };
      const index = buildSearchIndex(doc, buildResume(doc, tax, { effectiveDate: rep.effectiveDate }));
      const operators = PROVIDERS[rep.provider?.id]?.facts?.find((f) => f.key === 'boolean')?.operators || null;
      return reply({ exact: runQuery(payload.query, index, { mode: 'exact', tax, operators }), synonyms: runQuery(payload.query, index, { mode: 'synonyms', tax, operators }) });
    }
    if (type === 'library-import') {
      const o = await opts();
      const { tax } = getTaxonomy(o.data);
      const doc = payload.file ? await ingest(new Uint8Array(payload.file), { fileName: payload.name, pdfjs }) : await ingest(payload.text, { pasted: true });
      if (doc.status === 'blocked') throw new Error(doc.blockedReason.message);
      return reply(libraryEntriesFromDoc(doc, tax, { sourceName: payload.name, effectiveDate: payload.effectiveDate, importedAt: payload.importedAt }));
    }
    if (type === 'library-search') { const o = await opts(); return reply(searchLibrary(payload.entries, payload.report || last?.report, getTaxonomy(o.data).tax, { query: payload.query })); }
    if (type === 'whatif') {
      const rep = payload?.report || last?.report;
      if (!rep) throw new Error('Run a scan first.');
      let verified = [];
      if (payload?.entries?.length && rep.requirements) { const o = await opts(); verified = searchLibrary(payload.entries, rep, getTaxonomy(o.data).tax).results.map((x) => x.requirementId); }
      return reply({ fixes: ruleFixImpacts(rep), unresolvable: unresolvable(rep), requirements: requirementImpacts(rep), best: bestAttainable(rep, verified), libraryEvidenced: verified.length });
    }
    if (type === 'ingest-text') {
      const doc = await ingest(new Uint8Array(payload.file), { fileName: payload.name, pdfjs });
      if (doc.status === 'blocked') throw new Error(doc.blockedReason.message);
      return reply({ text: doc.lines.filter((l) => !l.hidden).map((l) => l.text).join('\n') });
    }
    if (type === 'whatif-add') {
      const rep = payload?.report;
      if (!last || (rep && (last.report?.inputHashes?.resume !== rep.inputHashes?.resume || last.report?.inputHashes?.job !== rep.inputHashes?.job))) {
        throw new Error('Rescan the resume with the job posting to preview library additions.');
      }
      const doc = await ingestLast();
      const { signal, onProgress, ...rest } = last.options;
      return reply(await simulateAdditions(last.report, doc.lines.filter((l) => !l.hidden), payload.entries, { jobText: last.input.jobText, jobUrl: last.input.jobUrl }, rest));
    }
    if (type === 'compare') return reply(compareReports(payload.a, payload.b));
    throw new Error('Unknown request ' + type);
  } catch (e) { fail(e); }
};

async function ingestLast() {
  return last.input.text != null ? ingest(last.input.text, { pasted: true }) : ingest(last.input.file.slice(), { fileName: last.input.fileName, pdfjs });
}
