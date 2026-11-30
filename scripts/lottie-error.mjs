/** Load a sample straight into lottie-web and report any exception: node scripts/lottie-error.mjs name */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const j = JSON.parse(readFileSync(`samples/${process.argv[2]}.json`, 'utf8'));
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__lottie);
console.log(await p.evaluate((jj) => {
  const div = document.createElement('div');
  document.body.append(div);
  const errors = [];
  try {
    const a = window.__lottie.loadAnimation({ container: div, renderer: 'svg', autoplay: false, loop: false, animationData: jj });
    for (const ev of ['error', 'config_error', 'data_failed', 'render_error']) a.addEventListener(ev, (e) => errors.push(`${ev}: ${e?.nativeError?.stack ?? JSON.stringify(e)}`));
    a.goToAndStop(10, true);
    return `ok, layers: ${div.querySelector("svg > g")?.children.length}\n` + errors.map((e) => e.split("\n").slice(0, 3).join(" | ")).join("\n");
  } catch (e) {
    return String(e.stack).split('\n').slice(0, 6).join('\n');
  }
}, j));
await b.close();
