/** Print lottie-web's SVG for a sample at a frame (debugging): node scripts/lottie-dom.mjs name frame */
import puppeteer from 'puppeteer-core';
const [name, frame] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
const logs = [];
p.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await p.goto(`http://localhost:5186/?s=${name}`, { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ygg);
await p.evaluate((n, f) => window.__ygg.compare(n, f), name, Number(frame));
console.log(await p.evaluate(() => document.querySelector('#lottie svg').outerHTML.replace(/></g, '>\n<').slice(0, 6000)));
console.log(logs.join('\n'));
await b.close();
