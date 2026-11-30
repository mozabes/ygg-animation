/** Compare an edited copy of a sample: node scripts/try-json.mjs name frame "<js expression mutating j>" */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const [name, frame, mutate] = process.argv.slice(2);
const j = JSON.parse(readFileSync(`samples/${name}.json`, 'utf8'));
new Function('j', mutate)(j);
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
p.on('pageerror', (e) => console.log('pageerror', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ygg);
console.log(JSON.stringify(await p.evaluate((jj, f) => window.__ygg.compareJson(jj, f), j, Number(frame))));
console.log('lottie layers drawn:', await p.evaluate(() => document.querySelector('#lottie svg > g').children.length));
await b.close();
