/**
 * Compare any Lottie JSON files against lottie-web's svg renderer (the reference), at evenly
 * spaced frames. Needs the harness (`npm run dev`).
 *   node scripts/compare-file.mjs a.json [b.json ...] [--frames=6]
 */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const frames = Number(args.find((a) => a.startsWith('--frames='))?.split('=')[1] ?? 6);
const files = args.filter((a) => !a.startsWith('--'));
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'], protocolTimeout: 600000 });
const p = await b.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ygg);
for (const f of files) {
  const json = JSON.parse(readFileSync(f, 'utf8'));
  const out = [];
  for (let i = 0; i < frames; i++) {
    const frame = json.ip + ((json.op - json.ip - 1) * i) / Math.max(1, frames - 1);
    try { out.push((await p.evaluate((j, fr) => window.__ygg.compareJson(j, fr), json, frame)).badPct); }
    catch (e) { out.push('ERR'); errs.push(String(e.message).split('\n')[0]); }
  }
  console.log(basename(f, '.json').padEnd(14), 'bad%', out.join('  '));
}
if (errs.length) console.log('errors:', [...new Set(errs)].slice(0, 4));
await b.close();
