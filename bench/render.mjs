/**
 * Render time against lottie-web's canvas renderer, in headless Chromium.
 * Needs the dev server (`npm run dev`, :5186).
 *
 *   node bench/render.mjs <dir-with-lottie-json> [--frames=24] [--passes=3] [--chromium=/usr/bin/chromium]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import puppeteer from 'puppeteer-core';

/** Files lottie-web draws with features we do not have, so the pictures differ and timings do not compare. */
const GAPS = {};

const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const dir = args.find((a) => !a.startsWith('--'));
const frames = Number(opt('frames', 24));
const passes = Number(opt('passes', 3));

const browser = await puppeteer.launch({ executablePath: opt('chromium', '/usr/bin/chromium'), headless: true, args: ['--no-sandbox'], protocolTimeout: 600_000 });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:5186/bench/render.html' + '?cache=' + (process.env.CACHE ?? 'exact') + (process.env.BAKE ? '&bake=1' : '') + (process.env.OPTIMIZE ? '&optimize=1' : '') + (process.env.FLUSH ? '&flush=' + process.env.FLUSH : ''), { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__bench);
console.log(await browser.version(), '| frames/pass', frames, '| passes', passes, '| 1x DPR, native composition size\n');

const h = (s) => s.padStart(10);
console.log('file'.padEnd(12) + ' |' + ['load lw', 'load ygga', 'speedup'].map(h).join('') + ' |' + ['ms/f lw', 'ms/f ygga', 'speedup'].map(h).join('') + ' |' + ['ink lw', 'ink ygga'].map(h).join(''));
const tot = { ll: 0, ly: 0, fl: 0, fy: 0 };
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'list.json').sort()) {
  const text = JSON.stringify(JSON.parse(readFileSync(join(dir, f), 'utf-8')));
  let r;
  try { r = await page.evaluate((t, o) => window.__bench.run(t, o), text, { frames, passes }); }
  catch (e) { console.log(basename(f, '.json').padEnd(12), 'failed:', String(e.message).split('\n')[0]); continue; }
  const { lottie: l, ygga: y } = r;
  if (l.size !== y.size) console.log(`  ! canvas sizes differ for ${f}: lottie ${l.size}, ygga ${y.size}`);
  const gap = GAPS[basename(f, '.json')];
  if (!gap) { tot.ll += l.loadMs; tot.ly += y.loadMs; tot.fl += l.frameMs; tot.fy += y.frameMs; }
  const n = (v) => v.toFixed(2).padStart(10);
  const x = (a, b) => (a / b).toFixed(2).padStart(9) + 'x';
  console.log(basename(f, '.json').padEnd(12) + ' |' + [n(l.loadMs), n(y.loadMs), x(l.loadMs, y.loadMs)].join('') + ' |' + [n(l.frameMs), n(y.frameMs), x(l.frameMs, y.frameMs)].join('') + ' |' + [l.ink, y.ink].map((v) => String(v + '%').padStart(10)).join('') + (gap ? `   (excluded: ${gap})` : ''));
}
const n = (v) => v.toFixed(2).padStart(10);
console.log('TOTAL*'.padEnd(12) + ' |' + [n(tot.ll), n(tot.ly), (tot.ll / tot.ly).toFixed(2).padStart(9) + 'x'].join('') + ' |' + [n(tot.fl), n(tot.fy), (tot.fl / tot.fy).toFixed(2).padStart(9) + 'x'].join(''));
if (errors.length) console.log('\npage errors:', [...new Set(errors)].slice(0, 5));
await browser.close();

console.log('* totals exclude files with features we do not have (see GAPS)');
