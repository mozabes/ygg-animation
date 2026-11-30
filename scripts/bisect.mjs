/** Compare each layer of a Lottie file on its own against lottie-web: node scripts/bisect.mjs file.json frame */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const [file, frame] = process.argv.slice(2);
const json = JSON.parse(readFileSync(file, 'utf8'));
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ygg);
for (const layer of json.layers) {
  const one = { ...json, layers: [layer] };
  const r = await p.evaluate((j, f) => window.__ygg.compareJson(j, f), one, Number(frame));
  const masks = (layer.masksProperties || []).map((m) => m.mode + (m.inv ? '-inv' : '')).join(',');
  console.log(layer.nm.padEnd(16), masks.padEnd(14), 'bad%', r.badPct);
}
await b.close();
