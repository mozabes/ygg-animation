/** Screenshot one layer of a Lottie file in the harness: node scripts/shot-layer.mjs file.json layerName frame out.png */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const [file, layerName, frame, out] = process.argv.slice(2);
const json = JSON.parse(readFileSync(file, 'utf8'));
const one = { ...json, layers: json.layers.filter((l) => l.nm === layerName || l.td === 1) };
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
await p.setViewport({ width: 1700, height: 900 });
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ygg);
console.log(JSON.stringify(await p.evaluate((j, f) => window.__ygg.compareJson(j, f, true), one, Number(frame))));
await (await p.$('main')).screenshot({ path: out });
await b.close();
