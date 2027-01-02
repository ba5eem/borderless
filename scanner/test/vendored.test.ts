// Other people's libraries in web/vendor/ are the versions written down for them, so that a security notice can be matched (#560).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { VERSION } from '../vendor-pdfjs.ts';

const read = (f: string) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('pdf.js and its worker are the version in scanner/vendor-pdfjs.ts', () => {
  assert.ok(read('web/vendor/pdfjs/pdf.js').includes(`apiVersion:"${VERSION}"`), 'run npm run vendor:pdfjs');
  assert.ok(read('web/vendor/pdfjs/pdf.worker.js').includes(`"${VERSION}"`), 'run npm run vendor:pdfjs');
  assert.ok(read('web/vendor/pdfjs/pdf.d.ts').includes(VERSION), 'its description says which version it is');
});

test('the Claude SDK in the browser is the version in package.json', () => {
  const at = JSON.parse(read('scanner/package.json')).devDependencies['@anthropic-ai/sdk'];
  assert.ok(read('web/vendor/anthropic-sdk.js').startsWith(`// @anthropic-ai/sdk ${at} (`), 'run npm run vendor:sdk');
});
