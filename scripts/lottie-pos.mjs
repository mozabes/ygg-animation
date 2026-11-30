/** Print lottie-web's layer positions for a sample at a frame: node scripts/lottie-pos.mjs name frame */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const [name, frame] = process.argv.slice(2);
const j = JSON.parse(readFileSync(`samples/${name}.json`, 'utf8'));
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__lottie);
console.log(await p.evaluate((jj, f) => {
  const div = document.createElement('div');
  document.body.append(div);
  const a = window.__lottie.loadAnimation({ container: div, renderer: 'svg', autoplay: false, loop: false, animationData: jj });
  a.goToAndStop(f, true);
  return JSON.stringify({ currentFrame: a.currentFrame, layers: a.renderer.elements.map((e) => e && Array.from(e.finalTransform.mat.props).filter((_, i) => [0, 1, 4, 5, 12, 13].includes(i)).map((v) => +v.toFixed(3))) });
}, j, Number(frame)));
await b.close();
