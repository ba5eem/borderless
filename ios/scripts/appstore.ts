// App Store screenshots (#231): frames the raw Simulator screens (ios/scripts/screenshots.sh, the
// "appstore-raw" artifact of the iOS app workflow) in a device on a soft gradient, under a caption,
// at the sizes App Store Connect takes: iPhone 6.9" (1320 x 2868) and iPad 13" (2064 x 2752).
// Needs Playwright (npm i playwright, or the one in scanner/). Usage:
//   node ios/scripts/appstore.ts RAW_DIR [OUT_DIR]
// RAW_DIR holds iPhone-16-Pro-Max_<screen>.png and iPad-Pro-13_<screen>.png.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, '../../scanner/package.json'));
const { chromium } = require('playwright');

const RAW = process.argv[2];
const OUT = process.argv[3] ?? path.join(here, '../AppStore');
if (!RAW) { console.error('usage: node ios/scripts/appstore.ts RAW_DIR [OUT_DIR]'); process.exit(1); }

/**
 * In App Store order: the screen, the caption over it, and the devices it is used on. Applications
 * is left out: on demo data it has nothing in it. The iPad Watchlist is mostly empty space.
 */
export const SHOTS = [
  ['discover', 'Remote companies that hire worldwide.', 'Checked against their own job boards.', 'phone ipad'],
  ['pulse', 'See who is hiring, month by month.', 'A year of openings at a glance.', 'phone ipad'],
  ['company-gitlab', 'Proof, not promises.', 'Each company checked against its own sources.', 'phone ipad'],
  ['opportunities', 'The roles that fit you.', 'Filtered by where you can work from.', 'phone ipad'],
  ['watchlist', 'Watch a company. Catch new roles first.', 'A daily digest of what opened and closed.', 'phone'],
  ['intelligence', 'Know the market before you apply.', 'Trends across every tracked company.', 'phone ipad'],
];
interface Device { out: string; w: number; h: number; phone: boolean }
const DEVICES: Record<string, Device> = {
  'iPhone-16-Pro-Max': { out: 'iphone-6.9', w: 1320, h: 2868, phone: true },
  'iPad-Pro-13': { out: 'ipad-13', w: 2064, h: 2752, phone: false },
};

const font = (f: string) => `data:font/woff2;base64,${fs.readFileSync(path.join(here, '../../web/fonts', f)).toString('base64')}`;
const png = (f: string) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;

function page({ w, h, phone }: Device, img: string, imgW: number, imgH: number, title: string, sub: string, i: number) {
  // The device: as wide as fits under the caption, its screen at the raw image's aspect.
  const top = Math.round(h * (phone ? 0.175 : 0.155));
  const bez = Math.round(w * (phone ? 0.018 : 0.014));
  const maxH = h - top - Math.round(h * 0.045);
  let sw = Math.round(w * (phone ? 0.78 : 0.84)), sh = Math.round(sw * imgH / imgW);
  if (sh + 2 * bez > maxH) { sh = maxH - 2 * bez; sw = Math.round(sh * imgW / imgH); }
  const r = Math.round(sw * (phone ? 0.135 : 0.035));
  // A gradient per screen, so the set reads as one strip with some movement.
  const hue = [212, 206, 200, 216, 196, 222, 204][i % 7];
  return `<!doctype html><html><head><style>
  @font-face { font-family: Archivo; src: url(${font('archivo-latin.woff2')}) format('woff2'); font-weight: 100 900; }
  @font-face { font-family: Mono; src: url(${font('redhatmono-latin.woff2')}) format('woff2'); font-weight: 100 900; }
  html, body { margin: 0; width: ${w}px; height: ${h}px; overflow: hidden; }
  body { position: relative; font-family: Archivo, sans-serif; color: #0F141B;
    background: radial-gradient(120% 70% at 85% 8%, hsl(${hue} 100% 94%) 0%, transparent 60%),
      radial-gradient(90% 60% at 0% 100%, hsl(${hue + 14} 80% 74%) 0%, transparent 70%),
      linear-gradient(170deg, hsl(${hue} 92% 88%) 0%, hsl(${hue} 78% 76%) 55%, hsl(${hue + 6} 62% 62%) 100%); }
  .cap { position: absolute; left: 0; right: 0; top: ${Math.round(h * (phone ? 0.055 : 0.05))}px; text-align: center; padding: 0 ${Math.round(w * 0.08)}px; }
  h1 { margin: 0; font-size: ${Math.round(w * (phone ? 0.068 : 0.046))}px; line-height: 1.12; font-weight: 650; letter-spacing: -0.02em; text-wrap: balance; }
  p { margin: ${Math.round(w * 0.018)}px 0 0; font-size: ${Math.round(w * (phone ? 0.034 : 0.022))}px; font-weight: 450; color: #24364A; text-wrap: balance; }
  .dev { position: absolute; left: 50%; top: ${top}px; transform: translateX(-50%); padding: ${bez}px; border-radius: ${r + bez}px; background: #0B0E12;
    box-shadow: 0 0 0 ${Math.max(3, Math.round(w * 0.0025))}px #8A96A3, 0 0 0 ${Math.max(5, Math.round(w * 0.004))}px #4B5560,
      0 ${Math.round(h * 0.02)}px ${Math.round(h * 0.05)}px rgba(15, 30, 55, .38), 0 ${Math.round(h * 0.004)}px ${Math.round(h * 0.01)}px rgba(15, 30, 55, .3); }
  .scr { position: relative; width: ${sw}px; height: ${sh}px; border-radius: ${r}px; overflow: hidden; background: #0F141B; }
  .scr img { display: block; width: 100%; height: 100%; }
  .island { position: absolute; left: 50%; transform: translateX(-50%); top: ${Math.round(sw * 0.025)}px; width: ${Math.round(sw * 0.286)}px; height: ${Math.round(sw * 0.084)}px; border-radius: 999px; background: #000; }
  .cam { position: absolute; left: 50%; top: ${Math.round(bez / 2)}px; transform: translate(-50%, -50%); width: ${Math.round(bez * 0.35)}px; height: ${Math.round(bez * 0.35)}px; border-radius: 50%; background: #1E2630; }
  </style></head><body>
  <div class="cap"><h1>${title}</h1><p>${sub}</p></div>
  <div class="dev">${phone ? '' : '<div class="cam"></div>'}<div class="scr"><img src="${img}">${phone ? '<div class="island"></div>' : ''}</div></div>
  <script>
  window.place = () => {
  // Under the caption, however many lines it takes; smaller if it would run off the bottom.
  const cap = document.querySelector('.cap'), dev = document.querySelector('.dev'), scr = document.querySelector('.scr');
  const top = Math.max(${top}, cap.getBoundingClientRect().bottom + ${Math.round(h * 0.035)});
  const room = ${h} - top - ${Math.round(h * 0.045)} - 2 * ${bez};
  if (${sh} > room) { scr.style.height = room + 'px'; scr.style.width = Math.round(room * ${imgW} / ${imgH}) + 'px'; }
  dev.style.top = top + 'px';
  };
  </script>
  </body></html>`;
}

/** Width and height of a PNG, from its header. */
const size = (f: string) => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

const browser = await chromium.launch();
fs.mkdirSync(OUT, { recursive: true });
let n = 0;
for (const [prefix, dev] of Object.entries(DEVICES)) {
  const ctx = await browser.newContext({ viewport: { width: dev.w, height: dev.h }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  let i = 0;
  for (const [screen, title, sub, on] of SHOTS) {
    if (!on.split(' ').includes(dev.phone ? 'phone' : 'ipad')) continue;
    const raw = path.join(RAW, `${prefix}_${screen}.png`);
    if (!fs.existsSync(raw)) { console.warn(`missing ${raw}`); continue; }
    const [iw, ih] = size(raw);
    await p.setContent(page(dev, png(raw), iw, ih, title, sub, i), { waitUntil: 'load' });
    await p.evaluate(async () => { await document.fonts.ready; (window as any).place(); });
    i++;
    // JPEG: App Store Connect takes it, and it has no alpha channel to reject.
    const file = path.join(OUT, `${dev.out}-${String(i).padStart(2, '0')}-${screen}.jpg`);
    await p.screenshot({ path: file, type: 'jpeg', quality: 92 });
    n++;
  }
  await ctx.close();
}
await browser.close();
console.log(`${n} screenshots in ${OUT}`);
