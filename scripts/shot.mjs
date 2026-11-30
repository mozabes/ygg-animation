/** Screenshot the harness (ygganim | lottie-web | difference) for one sample at one frame. */
import puppeteer from 'puppeteer-core';
const [name, frame, out] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1700, height: 900 });
await page.goto(`http://localhost:5186/?s=${name}`, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => window.__ygg);
const r = await page.evaluate((n, f) => window.__ygg.compare(n, f, true), name, Number(frame));
console.log(JSON.stringify(r));
const main = await page.$('main');
await main.screenshot({ path: out });
await browser.close();
