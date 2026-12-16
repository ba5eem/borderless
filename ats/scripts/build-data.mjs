// Reproducible import of public datasets into compact local indexes.
// Usage: node scripts/build-data.mjs <onet_text_dir> <linguist_languages.yml>
//   onet_text_dir: unzipped https://www.onetcenter.org/dl_files/database/db_31_1_text.zip
//   languages.yml: https://raw.githubusercontent.com/github-linguist/linguist/<commit>/lib/linguist/languages.yml
// Output: src/data/onet.json, src/data/linguist.json (each with a `meta` block: source, version, license, attribution).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const [onetDir, linguistYml, linguistCommit = 'main'] = process.argv.slice(2);
if (!onetDir || !linguistYml) { console.error('usage: build-data.mjs <onet_dir> <languages.yml> [linguist_commit]'); process.exit(1); }
const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../src/data');

// Dictionary used only to skip dataset entries that are ordinary English words (e.g. "Ring", "Red").
const nspell = require('nspell');
const dictDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../node_modules/dictionary-en');
const spell = nspell({ aff: fs.readFileSync(path.join(dictDir, 'index.aff')), dic: fs.readFileSync(path.join(dictDir, 'index.dic')) });
const isWord = (w) => /^[a-z]+$/i.test(w) && spell.correct(w.toLowerCase());

function tsv(file) {
  const lines = fs.readFileSync(path.join(onetDir, file), 'utf8').split(/\r?\n/).filter(Boolean);
  const head = lines.shift().split('\t');
  return lines.map((l) => { const c = l.split('\t'); const o = {}; head.forEach((h, i) => (o[h] = c[i])); return o; });
}
const normTitle = (s) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();

// ---- O*NET occupations, titles, related, software ----
const occ = tsv('Occupation Data.txt');
const occupations = {};
for (const o of occ) occupations[o['O*NET-SOC Code']] = { t: o.Title };
const titles = {};
const addTitle = (t, code) => { const k = normTitle(t); if (!k) return; (titles[k] ||= []); if (!titles[k].includes(code)) titles[k].push(code); };
for (const o of occ) addTitle(o.Title.replace(/s$/, ''), o['O*NET-SOC Code']);
for (const r of tsv('Job Titles.txt')) { addTitle(r['Job Title'], r['O*NET-SOC Code']); if (r['Short Title'] && r['Short Title'] !== 'n/a') addTitle(r['Short Title'], r['O*NET-SOC Code']); }
for (const r of tsv('Sample of Reported Titles.txt')) addTitle(r['Reported Job Title'], r['O*NET-SOC Code']);
const related = {};
for (const r of tsv('Related Occupations.txt')) {
  if (!/^Primary/.test(r['Relatedness Tier'])) continue;
  (related[r['O*NET-SOC Code']] ||= []).push(r['Related O*NET-SOC Code']);
}
const software = {};
// "Extensible markup language XML" -> ["XML", "Extensible markup language"]; "Human resource information system (HRIS)" -> ["HRIS", ...]
function aliasesFor(name) {
  const m = /^(.*?)\s*\(?([A-Z][A-Z0-9]{1,6})\)?$/.exec(name);
  if (!m || m[1].split(' ').length < 2) return [];
  const words = m[1].split(/\s+/).filter((w) => /^[a-z]/i.test(w));
  const initials = words.map((w) => w[0].toUpperCase()).join('');
  if (!initials.includes(m[2][0])) return [];
  return [m[2], m[1]];
}
let skippedWords = 0;
for (const r of tsv('Software Skills.txt')) {
  const name = r['Workplace Example'].trim();
  // Generic category labels ("Email software", "SAP software") are not specific tools.
  if (name.length < 3 || /\bsoftware$/i.test(name)) continue;
  if (!/\s/.test(name) && isWord(name)) { skippedWords++; continue; }
  const s = (software[name] ||= { hot: false, c: [], a: aliasesFor(name) });
  if (r['Hot Technology'] === 'Y') s.hot = true;
  if (!s.c.includes(r['O*NET-SOC Code'])) s.c.push(r['O*NET-SOC Code']);
}
const readme = fs.readFileSync(path.join(onetDir, 'Read Me.txt'), 'utf8');
const ver = (readme.match(/O\*NET\s+([0-9.]+)\s+Database/) || [])[1] || '31.1';
const onet = {
  meta: {
    source: 'O*NET Database', version: ver, url: 'https://www.onetcenter.org/database.html',
    license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    attribution: `This product includes information from the O*NET ${ver} Database by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA). Used under the CC BY 4.0 license. O*NET® is a trademark of USDOL/ETA. Éleve has modified all or some of this information (normalized titles, filtered software names). USDOL/ETA has not approved, endorsed, or tested these modifications.`,
    files: ['Occupation Data.txt', 'Job Titles.txt', 'Sample of Reported Titles.txt', 'Related Occupations.txt', 'Software Skills.txt'],
    notes: `Software examples whose single-word name is an ordinary English dictionary word were skipped (${skippedWords}) to avoid false keyword matches.`,
  },
  occupations, titles, related, software,
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'onet.json'), JSON.stringify(onet));

// ---- GitHub Linguist programming languages ----
const yaml = fs.readFileSync(linguistYml, 'utf8');
const langs = [];
let cur = null;
for (const line of yaml.split('\n')) {
  let m;
  if ((m = /^([^\s#][^:]*):\s*$/.exec(line)) || (m = /^"([^"]+)":\s*$/.exec(line))) { cur = { name: m[1].replace(/^"|"$/g, ''), type: null, aliases: [] }; langs.push(cur); continue; }
  if (!cur) continue;
  if ((m = /^  type: (\w+)/.exec(line))) cur.type = m[1];
  if ((m = /^  - (.+)$/.exec(line)) && cur._inAliases) cur.aliases.push(m[1].replace(/^"|"$/g, ''));
  if (/^  aliases:/.test(line)) cur._inAliases = true; else if (/^  \S/.test(line)) cur._inAliases = false;
}
const linguist = {
  meta: { source: 'GitHub Linguist languages.yml', commit: linguistCommit, url: 'https://github.com/github-linguist/linguist', license: 'MIT', attribution: 'Programming language names and aliases from GitHub Linguist (MIT License, Copyright (c) 2017 GitHub, Inc.).', notes: 'Only type: programming. Names that are ordinary English words or shorter than 2 characters are excluded unless curated.' },
  languages: langs.filter((l) => l.type === 'programming').map((l) => ({ name: l.name, aliases: l.aliases.filter((a) => a.length > 2 && !isWord(a)) })).filter((l) => l.name.length > 1 && !isWord(l.name.split(' ')[0]) || l.name.includes(' ')),
};
fs.writeFileSync(path.join(OUT, 'linguist.json'), JSON.stringify(linguist));
console.log('occupations', Object.keys(occupations).length, 'titles', Object.keys(titles).length, 'software', Object.keys(software).length, 'skipped words', skippedWords, 'linguist', linguist.languages.length);
