// Reads a node --test TAP report and publishes its counts (#145): to the job summary in GitHub
// Actions ($GITHUB_STEP_SUMMARY), and to stdout. Fails when a test failed or was cancelled, when
// none ran, and when any was skipped: the integration tests skip themselves without a database,
// and CI must not pass on a run that never reached PostgreSQL.
//
//   node .github/scripts/test-summary.ts "<title>" <report.tap>

import fs from 'node:fs';

const [title = 'Tests', file] = process.argv.slice(2);
const tap = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const count = (k: string) => Number(tap.match(new RegExp(`^# ${k} (\\d+)$`, 'm'))?.[1] ?? 0);
const c = { tests: count('tests'), pass: count('pass'), fail: count('fail'), cancelled: count('cancelled'), skipped: count('skipped'), todo: count('todo') };
const named = (re: RegExp) => [...tap.matchAll(re)].map((m) => (m[1] ?? '').trim() + (m[2]?.trim() ? ` (${m[2].trim()})` : ''));
const skipped = named(/^\s*ok \d+ - (.*?) # SKIP\s*(.*)$/gm);
const failed = named(/^\s*not ok \d+ - (.*?)(?: # .*)?$/gm);

const problems: string[] = [];
if (!tap) problems.push(`no TAP report at ${file}`);
else if (!c.tests) problems.push('no tests ran');
if (c.fail || c.cancelled) problems.push(`${c.fail} failed, ${c.cancelled} cancelled`);
if (c.skipped) problems.push(`${c.skipped} skipped: a required test did not run`);

const lines = [
  `### ${title}: ${problems.length ? 'FAILED, ' + problems.join('; ') : 'all ran and passed'}`, '',
  '| run | passed | failed | cancelled | skipped | todo |', '|---:|---:|---:|---:|---:|---:|',
  `| ${c.tests} | ${c.pass} | ${c.fail} | ${c.cancelled} | ${c.skipped} | ${c.todo} |`, '',
  ...(failed.length ? ['Failed:', ...failed.slice(0, 30).map((t) => `- ${t}`), ''] : []),
  ...(skipped.length ? ['Skipped:', ...skipped.slice(0, 30).map((t) => `- ${t}`), ''] : []),
];
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
console.log(lines.join('\n'));
if (problems.length) process.exitCode = 1;
