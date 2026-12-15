/**
 * Golden frames: what the player draws for every sample at three frames, kept as small PNGs in
 * `golden/` and compared on every run. Catches a change in the player's own output, with no reference
 * player involved. Needs the harness running (`npm run dev`).
 *
 *   node scripts/golden.mjs [names...]            check
 *   node scripts/golden.mjs --update [names...]   write the golden files, new ones included (review the diff!)
 *
 * A picture fails when more than 0.3% of its pixels differ by more than 48/255 (anti-aliasing noise
 * between machines stays under that; a real change does not).
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const update = args.includes('--update');
const only = args.filter((a) => !a.startsWith('--'));
const url = opt('url', 'http://localhost:5186/');
const limit = Number(opt("threshold", 0.3));
mkdirSync('golden', { recursive: true });

const browser = await puppeteer.launch({ executablePath: opt('chromium', '/usr/bin/chromium'), headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] }); // WebGL (3D layers) where there is no GPU, as in CI
const page = await browser.newPage();
await page.goto(url, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__ygg);
const names = only.length ? only : await page.evaluate(() => window.__ygg.names);

let failed = 0;
let written = 0;
for (const name of names) {
  const meta = await page.evaluate((n) => window.__ygg.meta(n), name);
  for (const k of [0, 1, 2]) {
    const frame = +(meta.ip + ((meta.op - 1 - meta.ip) * [0.05, 0.5, 0.95][k])).toFixed(2);
    const file = `golden/${name}-${k}.png`;
    if (!update && !existsSync(file)) {
      failed++;
      console.log(`MISSING ${file}: make it with --update ${name}, look at it, and commit it`);
      continue;
    }
    if (update) {
      writeFileSync(file, Buffer.from(await page.evaluate((n, f) => window.__ygg.golden(n, f), name, frame), 'base64'));
      written++;
      continue;
    }
    const png = readFileSync(file).toString('base64');
    const r = await page.evaluate((n, f, p) => window.__ygg.goldenDiff(n, f, p), name, frame, png);
    if (!r.size || r.badPct > limit) {
      failed++;
      console.log(`DIFF ${file} (frame ${frame}): ${r.size ? `${r.badPct}% of pixels differ` : 'size changed'}`);
    }
  }
}
await browser.close();
if (written) console.log(`wrote ${written} golden file${written === 1 ? '' : 's'}`);
console.log(failed ? `${failed} golden frame${failed === 1 ? '' : 's'} changed or missing` : 'golden frames match');
process.exit(failed ? 1 : 0);
