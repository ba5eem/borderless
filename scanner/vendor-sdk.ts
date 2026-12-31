// Bundles the official Anthropic TypeScript SDK into web/vendor/anthropic-sdk.js so the browser
// can load it from this server (the Content-Security-Policy allows no third-party scripts).
//   npm run vendor:sdk   (after npm install, which brings the pinned SDK and esbuild)
import { build } from 'esbuild';
import fs from 'node:fs';

const version = JSON.parse(fs.readFileSync(new URL('./node_modules/@anthropic-ai/sdk/package.json', import.meta.url), 'utf8')).version;
await build({
  stdin: { contents: "export { default } from '@anthropic-ai/sdk';", resolveDir: new URL('.', import.meta.url).pathname },
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'eof',
  banner: { js: `// @anthropic-ai/sdk ${version} (MIT), bundled by scanner/vendor-sdk.ts. Do not edit.` },
  outfile: new URL('../web/vendor/anthropic-sdk.js', import.meta.url).pathname,
});
console.log(`web/vendor/anthropic-sdk.js: @anthropic-ai/sdk ${version}`);
