#!/usr/bin/env node
// Command-line scanner. Runs fully offline.
//   node scripts/cli.mjs <resume.pdf|.docx|.rtf|.txt|-> [--job job.txt] [--job-url URL] [--date YYYY-MM-DD]
//        [--format json|md|txt] [--profile ID] [--provider ID] [--redact] [--no-spell] [--out file]
//   node scripts/cli.mjs --batch <dir> [--job job.txt]       (one summary line per resume)
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.js';
import { toMarkdown, toText, redact } from '../src/export.js';
import { strongestForJob } from '../src/compare.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const has = (n) => args.includes(n);
if (!args.length || has('--help')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 6).join('\n').replace(/^\/\/ ?/gm, '')); process.exit(0); }

const data = { onet: JSON.parse(readFileSync(join(ROOT, 'src/data/onet.json'))), linguist: JSON.parse(readFileSync(join(ROOT, 'src/data/linguist.json'))) };
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => import('../app/vendor/pdf.min.mjs'));
let spell = null;
if (!has('--no-spell')) { const { default: nspell } = await import('../app/vendor/nspell.mjs'); spell = nspell({ aff: readFileSync(join(ROOT, 'app/vendor/en.aff'), 'utf8'), dic: readFileSync(join(ROOT, 'app/vendor/en.dic'), 'utf8') }); }
const jobText = flag('--job') ? readFileSync(flag('--job'), 'utf8') : '';
const options = { data, pdfjs, spell, effectiveDate: flag('--date') || new Date().toISOString().slice(0, 10), profile: flag('--profile'), provider: flag('--provider') };

async function scan(path) {
  if (path === '-') return analyze({ text: readFileSync(0, 'utf8'), jobText, jobUrl: flag('--job-url') }, options);
  return analyze({ file: new Uint8Array(readFileSync(path)), fileName: basename(path), jobText, jobUrl: flag('--job-url') }, options);
}

if (flag('--batch')) {
  const dir = flag('--batch');
  const reports = [];
  for (const f of readdirSync(dir).sort()) { const p = join(dir, f); if (!statSync(p).isFile()) continue; const r = await scan(p); reports.push(r); console.log([f, r.status, 'readiness=' + (r.scores.readiness?.score ?? '—'), 'compat=' + (r.scores.compatibility?.score ?? '—'), 'fails=' + r.rules.filter((x) => x.status === 'fail').length].join('\t')); }
  if (jobText) console.log('\n' + JSON.stringify(strongestForJob(reports), null, 2));
} else {
  let report = await scan(args[0]);
  if (has('--redact')) report = redact(report);
  const fmt = flag('--format') || 'md';
  const out = fmt === 'json' ? JSON.stringify(report, null, 2) : fmt === 'txt' ? toText(report) : toMarkdown(report);
  if (flag('--out')) writeFileSync(flag('--out'), out); else process.stdout.write(out + '\n');
}
