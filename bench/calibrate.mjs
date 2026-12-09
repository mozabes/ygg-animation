/**
 * Measure what drawing a cached layer costs, to set COST.blit and COST.blitPerPixel in
 * src/ygga/optimize.ts (what `ygga --optimize` uses). Run it offline, on the hardware you care about, and commit the numbers:
 * the player measures nothing at run time.
 *
 *   node bench/calibrate.mjs [--chromium=/usr/bin/chromium] [--runs=7]
 *
 * It draws many different cached surfaces onto a page canvas (what the player draws to), the way a
 * scene does, then reads a pixel back so the drawing has finished inside the timing.
 */
import puppeteer from 'puppeteer-core';

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const runs = Number(opt('runs', 7));
const browser = await puppeteer.launch({ executablePath: opt('chromium', '/usr/bin/chromium'), headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto('http://localhost:5186/bench/render.html', { waitUntil: 'networkidle0' });
const result = await page.evaluate((runs) => {
  const dst = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
  const ctx = dst.getContext('2d');
  const surfaces = (n, w, h) => Array.from({ length: n }, () => {
    const c = new OffscreenCanvas(w, h);
    const x = c.getContext('2d');
    x.fillStyle = '#888';
    x.fillRect(0, 0, w, h);
    return c;
  });
  const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  /** ms per blit of `n` different w x h surfaces, in one frame. */
  const perBlit = (n, w, h) => {
    const s = surfaces(n, w, h);
    const once = () => {
      const t0 = performance.now();
      for (const c of s) ctx.drawImage(c, 0, 0, w, h, 10, 10, w, h);
      ctx.getImageData(0, 0, 1, 1);
      return (performance.now() - t0) / n;
    };
    once();
    return median(Array.from({ length: runs }, once));
  };
  const small = perBlit(100, 16, 16);
  const big = perBlit(12, 256, 256);
  return { small, big, perPixel: Math.max(1e-8, (big - small) / (256 * 256 - 16 * 16)) };
}, runs);
console.log(`Chrome ${await browser.version()}`);
console.log(`blit of a 16x16 surface, among many different ones: ${result.small.toFixed(4)} ms`);
console.log(`blit of a 256x256 surface:                          ${result.big.toFixed(4)} ms`);
console.log(`\nCOST.blit = ${result.small.toFixed(3)};  COST.blitPerPixel = ${result.perPixel.toExponential(2)};`);
await browser.close();
