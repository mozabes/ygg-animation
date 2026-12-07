/**
 * Screenshot a Storybook story (default port 6007), optionally after clicking the nth radio button.
 *   node scripts/story-shot.mjs <story-id> <out.png> [radioIndex] [port]
 */
import puppeteer from 'puppeteer-core';

const [id, out, radio, port = '6007'] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
await p.setViewport({ width: 900, height: 900 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
await p.goto(`http://localhost:${port}/iframe.html?id=${id}&viewMode=story`, { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 1500));
if (radio !== undefined) {
  const radios = await p.$$('input[type=radio]');
  await radios[Number(radio)].click();
  await new Promise((r) => setTimeout(r, 1000));
}
await p.screenshot({ path: out });
await b.close();
