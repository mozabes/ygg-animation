/**
 * Layer caching must not change the picture. For every sample (or the names given), render a run of
 * frames with the cache off and with it on, holding on each frame long enough for caches to build,
 * and compare the canvases. Needs the harness (`npm run dev`).
 *
 * Not bit-identical: a cached layer is composited once from its own surface, and a direct draw
 * blends each paint onto the canvas, so anti-aliased edge pixels where paints overlap differ a
 * little. Fails if more than 3% of a frame's pixels differ by more than 48 levels (edges of a
 * 100x100 sample are a few percent of it; a shape in the wrong place is far more).
 *   node scripts/check-cache.mjs [name ...] [--mode=exact|fast]
 */
import puppeteer from 'puppeteer-core';
const args = process.argv.slice(2);
const mode = args.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'exact';
const only = args.filter((a) => !a.startsWith('--'));
const b = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'], protocolTimeout: 300000 });

async function run(cache, names) {
  const p = await b.newPage();
  await p.goto(`http://localhost:5186/?cache=${cache}&optimize=all`, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => window.__ygg?.names);
  const list = names.length ? names : await p.evaluate(() => window.__ygg.names);
  const out = {};
  for (const name of list) {
    out[name] = await p.evaluate(async (n) => {
      await window.__ygg.compare(n, 0);
      const pl = window.__ygg.player();
      await pl.ready;
      pl.pause();
      // Chromium moves a canvas from the GPU to software after repeated readbacks, and the two rasterize
      // edges differently; do that now in both runs so only the cache differs.
      for (let i = 0; i < 12; i++) window.__ygg.pixels();
      const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const hashes = [];
      const total = pl.outPoint - pl.inPoint;
      const frames = [0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9].map((u) => pl.inPoint + Math.floor(u * (total - 1)));
      for (const f of frames) {
        // Hold each frame for several draws (caches build after the matrix is stable), then also step by one.
        for (let i = 0; i < 4; i++) { pl.seek(f); await settle(); }
        hashes.push(window.__ygg.raw());
        for (let i = 0; i < 3; i++) { pl.seek(f + 1); await settle(); }
        hashes.push(window.__ygg.raw());
      }
      return hashes;
    }, name);
  }
  await p.close();
  return out;
}
const names = only;
const off = await run('off', names);
const on = await run(mode, names);
let bad = 0;
for (const name of Object.keys(off)) {
  let worst = 0;
  off[name].forEach((a, i) => {
    const c = on[name][i];
    let n = 0;
    for (let k = 0; k < a.length; k += 4) if (Math.max(Math.abs(a[k] - c[k]), Math.abs(a[k + 1] - c[k + 1]), Math.abs(a[k + 2] - c[k + 2]), Math.abs(a[k + 3] - c[k + 3])) > 48) n++;
    worst = Math.max(worst, (100 * n) / (a.length / 4));
  });
  console.log(name.padEnd(22), worst === 0 ? 'same' : `${worst.toFixed(2)}% of pixels differ at worst`);
  if (worst > 3) bad++;
}
await b.close();
console.log(bad ? `${bad} sample(s) differ` : 'cache output matches');
process.exit(bad && mode === 'exact' ? 1 : 0);
