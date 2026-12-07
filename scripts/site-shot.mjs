/**
 * Screenshot a site page (dev server on :5187), optionally seeking every animation to a frame fraction.
 *   node scripts/site-shot.mjs /sheet out.png [--width=1200] [--full] [--clip=y,height] [--dark]
 */
import puppeteer from 'puppeteer-core';
const [route, out, ...rest] = process.argv.slice(2);
const opt = Object.fromEntries(rest.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')).map(([k, v]) => [k, v ?? true]));
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
await p.setViewport({ width: Number(opt.width ?? 1200), height: Number(opt.height ?? 900), deviceScaleFactor: 1 });
const errors = [];
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.text()));
p.on('pageerror', (e) => errors.push(String(e)));
await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: opt.dark ? 'dark' : 'light' }]);
await p.goto('http://localhost:' + (process.env.SITE_PORT ?? 5187) + '/ygg-animation' + route, { waitUntil: 'networkidle0' });
await new Promise((r) => setTimeout(r, 700));
const clip = opt.clip ? (([y, h]) => ({ x: 0, y: Number(y), width: Number(opt.width ?? 1200), height: Number(h) }))(opt.clip.split(',')) : undefined;
await p.screenshot({ path: out, fullPage: !clip && 'full' in opt, clip, captureBeyondViewport: !!clip });
if (errors.length) console.log('console:', [...new Set(errors)].slice(0, 8).join('\n'));
await b.close();
