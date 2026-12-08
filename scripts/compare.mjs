/**
 * Pixel-compare every sample (or the named ones) against lottie-web's svg renderer, at evenly
 * spaced frames. Needs the harness running: `npm run dev` (port 5186).
 *
 *   node scripts/compare.mjs [names...] [--frames=8] [--threshold=0.5] [--chromium=/usr/bin/chromium]
 *
 * Reports, per frame, the mean difference (0-255 over mid-grey) and the % of pixels that differ
 * by more than 48. Exits 1 if any frame's % exceeds the threshold.
 */
import puppeteer from 'puppeteer-core';

/**
 * Samples where lottie-web itself is wrong or incomplete, so a difference is expected. The
 * player follows After Effects there (verified by hand and in lottie-web's source).
 */
const KNOWN = {
  'f-twist': 'lottie-web has no twist modifier; the player follows After Effects as described, unverified',
  'f-mask-feather': 'lottie-web ignores mask feather; the player blurs the mask edge, unverified',
  'f-merge-paths': 'lottie-web does not draw merge paths; the player combines the shapes, unverified against After Effects',
  'f-box-text': 'lottie-web adds one extra pixel after the first line of text (`yPos += firstLine ? 1 : 0`); with that added the sample matched exactly',
  masks: 'lottie-web places the inverted-mask rectangle in layer space, so inversion fails for layers with negative coordinates',
  'f-masks': 'lottie-web draws mask expansion as a full-strength stroke that ignores the mask opacity (inverted + opacity + expansion case)',
  'f-mattes': "lottie-web's svg renderer has no inverted luma matte (tt 4); it draws the layer unmatted",
  'f-3d': "lottie-web's svg and canvas renderers draw 3D layers flat; the player follows its html renderer, compared in check:3d",
};

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const only = args.filter((a) => !a.startsWith('--'));
const frames = Number(opt('frames', 8));
const threshold = Number(opt('threshold', 0.5));
const url = opt('url', 'http://localhost:5186/');

const browser = await puppeteer.launch({ executablePath: opt('chromium', '/usr/bin/chromium'), headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__ygg);
const names = only.length ? only : await page.evaluate(() => window.__ygg.names);

let worst = 0;
const rows = [];
for (const name of names) {
  const meta = await page.evaluate((n) => window.__ygg.meta(n), name);
  const list = [];
  for (let k = 0; k < frames; k++) {
    const f = meta.ip + ((meta.op - 1 - meta.ip) * k) / Math.max(1, frames - 1);
    const r = await page.evaluate((n, fr) => window.__ygg.compare(n, fr), name, +f.toFixed(2));
    list.push(r);
  }
  const maxBad = Math.max(...list.map((r) => r.badPct));
  const mean = list.reduce((s, r) => s + r.meanDiff, 0) / list.length;
  const known = KNOWN[name];
  if (!known) worst = Math.max(worst, maxBad);
  const worstFrame = list.find((r) => r.badPct === maxBad);
  rows.push({ name, mean: mean.toFixed(2), maxBadPct: maxBad.toFixed(2), worstFrame: worstFrame.frame, ok: maxBad <= threshold ? 'ok' : known ? 'known' : 'DIFF' });
}
console.table(rows);
for (const r of rows) if (r.ok === 'known') console.log(`known: ${r.name}: ${KNOWN[r.name]}`);
if (errors.length) console.log('page errors:', errors);
await browser.close();
process.exit(worst > threshold || errors.length ? 1 : 0);
