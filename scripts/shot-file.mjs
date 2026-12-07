/** Screenshot ygga | lottie-web | diff for one layer (or all) of a Lottie file: node scripts/shot-file.mjs file.json frame out.png [layerName] */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const [file, frame, out, only] = process.argv.slice(2);
const json = JSON.parse(readFileSync(file, 'utf8'));
if (only) json.layers = json.layers.filter((l) => l.nm === only);
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
p.on('console', (m) => { if ((m.type() === 'warning' || m.type() === 'warn') && /ygg-animation/.test(m.text())) console.log(m.text().slice(0, 300)); });
await p.setViewport({ width: 2200, height: 700 });
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ygg);
console.log(JSON.stringify(await p.evaluate((j, f) => window.__ygg.compareJson(j, f, true), json, Number(frame))));
await (await p.$('main')).screenshot({ path: out });
await b.close();
