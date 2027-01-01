// What the app, its documents and the MCP server say about when boards are read. Scans run every hour
// (deploy/docker/crontab, deploy/systemd), and only the backup is nightly (#498).
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.join(import.meta.dirname, '..', '..');
// The iOS app has its own test (ios-words.test.ts). web/vendor is other people's code, web/changelog-data.ts tells what was.
const PLACES = ['web', 'deploy', 'mcp', 'extension', 'scanner/src', 'scanner/package.json', 'scanner/README.md', 'README.md', 'PROJECT.md', 'docs/MCP.md', 'docs/RELEASE.md'];
const SKIP = new Set(['web/vendor', 'web/semantic', 'web/data', 'web/changelog-data.ts']);
/** Lines that may say it: about the backup, what was agreed first, and the setting for someone who scans once a day. */
const FINE = /back(?:s|ed)? ?up|borderless-YYYY|`SCAN_TZ`\)|agreed as nightly; hourly since|HEALTH_STALE_HOURS changes it/i;

function files(at: string): string[] {
  if (SKIP.has(at) || at.endsWith('node_modules')) return [];
  const full = path.join(root, at);
  return fs.statSync(full).isDirectory() ? fs.readdirSync(full).flatMap((f) => files(`${at}/${f}`)) : /\.(?:png|ico|svg|woff2?|webp|jpg|onnx|wasm|gif)$/.test(at) ? [] : [at];
}

test('nothing says that boards are read nightly: they are read every hour (#498)', () => {
  assert.match(fs.readFileSync(path.join(root, 'deploy/docker/crontab'), 'utf8'), /^5 \* \* \* \* .*cli\.js daily$/m, 'the scan is hourly: if that changes, so do the words');
  const wrong = PLACES.flatMap(files).flatMap((f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n')
    .map((l, i) => ({ l, at: `${f}:${i + 1}` })).filter(({ l }) => /\bnightly\b|\bevery night\b/i.test(l) && !FINE.test(l)).map(({ l, at }) => `${at}: ${l.trim().slice(0, 160)}`));
  assert.deepEqual(wrong, []);
});
