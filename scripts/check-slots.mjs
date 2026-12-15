// Slot layers in a real browser, from the built package (`npm run build` first): a slot's box lands where
// the renderer draws a solid of the same size and transform, the stack paints in order, clicks reach the
// content, React content keeps its state, and everything is removed on unmount.
//   node scripts/check-slots.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'node_modules/.cache/check-slots');
rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
const put = (name, text) => writeFileSync(path.join(app, name), text);

put('main.js', `
import { createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPlayerFromAnimation, parseYgga } from 'ygg-animation';
import { PlayerProvider, YggStage, usePlayerContext } from 'ygg-animation/react';

const RED = '#e8452c';
// A background, a middle layer under a moving, skewed parent, and a bar over part of it.
const doc = (middle) => parseYgga({
  width: 200, height: 150, outPoint: 60,
  layers: [
    { type: 'solid', name: 'over', width: 200, height: 20, color: '#2c6fe8', position: [0, 70] },
    { name: 'card', parent: 'rig', width: 80, height: 50, anchor: [40, 25], position: [20, 10], rotation: 12, outPoint: 50,
      opacity: { keys: [{ t: 0, v: 100 }, { t: 40, v: 60 }] }, ...middle },
    { type: 'null', name: 'rig', skew: 10,
      position: { keys: [{ t: 0, v: [60, 50] }, { t: 40, v: [110, 90] }] },
      rotation: { keys: [{ t: 0, v: 0 }, { t: 40, v: 35 }] },
      scale: { keys: [{ t: 0, v: [100, 100] }, { t: 40, v: [130, 90] }] } },
    { type: 'solid', name: 'under', width: 200, height: 150, color: '#101820' },
  ],
});
const slotted = doc({ type: 'slot' });
const painted = doc({ type: 'solid', color: RED });

// Two uses of a precomp holding a precomp holding the box: transforms, time, opacity and clips stack up.
const nest = (middle) => parseYgga({
  width: 200, height: 150, outPoint: 60,
  layers: [
    { type: 'solid', name: 'over', width: 200, height: 12, color: '#2c6fe8', position: [0, 66] },
    { type: 'precomp', name: 'left', refId: 'outer', anchor: [50, 40], position: [55, 75], clipWidth: 90, clipHeight: 66,
      rotation: { keys: [{ t: 0, v: 0 }, { t: 59, v: 25 }] }, opacity: 70 },
    { type: 'precomp', name: 'right', refId: 'outer', anchor: [50, 40], position: [145, 75], scale: [90, 110], startTime: 10, timeStretch: 1.5 },
    { type: 'solid', name: 'under', width: 200, height: 150, color: '#101820' },
  ],
  precomps: [
    { id: 'outer', layers: [
      { type: 'precomp', name: 'mid', refId: 'inner', position: [10, 5], skew: 8, clipWidth: 80, clipHeight: 70, opacity: 85, outPoint: 40 },
      { type: 'solid', name: 'floor', width: 100, height: 80, color: '#243040' },
    ] },
    { id: 'inner', layers: [
      { type: 'solid', name: 'dot', width: 10, height: 10, color: '#2c6fe8', position: [20, 20] },
      { name: 'card', width: 60, height: 40, anchor: [30, 20], position: [40, 35],
        rotation: { keys: [{ t: 0, v: 0 }, { t: 40, v: 60 }] }, ...middle },
    ] },
  ],
});

function Card() {
  const [n, setN] = useState(0);
  return h('button', { id: 'card', onClick: () => setN(n + 1), 'data-n': n,
    style: { width: '100%', height: '100%', border: 0, padding: 0, background: RED, display: 'block' } });
}
function Painted({ id }) {
  return h('div', { 'data-which': id, style: { width: '100%', height: '100%', background: RED } });
}
function Expose() {
  const ctx = usePlayerContext();
  window.seek = (f) => ctx.seek(f);
  return null;
}

const canvas = document.getElementById('ref');
canvas.style.width = '500px';
canvas.style.height = '300px';
const reference = createPlayerFromAnimation(canvas, painted, { cache: false });
let current = reference;
window.referenceSeek = (f) => current.seek(f);
window.referenceNest = () => {
  current.destroy();
  current = createPlayerFromAnimation(canvas, nest({ type: 'solid', color: RED }), { cache: false });
};
// The same file with its slot, on a plain canvas.
window.canvasSlots = createPlayerFromAnimation(document.createElement('canvas'), slotted).slots.map((s) => [s.name, s.element]);

const reactRoot = createRoot(document.getElementById('app'));
const render = (anim, width) => reactRoot.render(h(PlayerProvider, { anim, autoplay: false, options: { cache: false } },
  h(YggStage, { slots: { card: h(Card), nothing: h('i') }, style: { width, height: 300 } }), h(Expose)));
render(slotted, 500);
window.resize = (w) => render(slotted, w);
window.reload = () => render(doc({ type: 'slot' }), 500);
const nested = nest({ type: 'slot' });
window.nest = () => reactRoot.render(h(PlayerProvider, { anim: nested, autoplay: false, options: { cache: false } },
  h(YggStage, { style: { width: 500, height: 300 }, slots: { card: h(Painted, { id: 'any' }), 'left/mid/card': h(Painted, { id: 'left' }) } }), h(Expose)));
window.unmount = () => reactRoot.unmount();
`);
put('index.html', `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0;background:#000}#app{position:absolute;left:0;top:0}canvas#ref{position:absolute;left:0;top:320px;display:block}</style><div id="app"></div><canvas id="ref"></canvas><script type="module" src="./main.js"></script>`);

const config = {
  root: app,
  configFile: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: { outDir: path.join(app, 'dist'), emptyOutDir: true },
};
await build(config);
const server = await preview({ ...config, preview: { port: 5198, strictPort: true } });
const browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });

let failed = 0;
const check = (what, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

/** Share of pixels that differ by more than anti-aliasing between the stage and the painted canvas. */
async function difference(page) {
  const shot = (y) => page.screenshot({ clip: { x: 0, y, width: 500, height: 300 }, encoding: 'base64' });
  const a = await shot(0);
  const b = await shot(320);
  return page.evaluate(async (a, b) => {
    const read = async (s) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
      c.drawImage(img, 0, 0);
      return c.getImageData(0, 0, img.width, img.height).data;
    };
    const [x, y] = [await read(a), await read(b)];
    let off = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 40) off++;
    return off / (x.length / 4);
  }, a, b);
}

for (const dpr of [1, 2]) {
  const page = await browser.newPage();
  await page.setViewport({ width: 520, height: 640, deviceScaleFactor: dpr });
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') problems.push(m.text()); });
  await page.goto('http://localhost:5198/');
  await page.waitForSelector('#card');

  for (const frame of [0, 17, 33, 45, 55]) {
    await page.evaluate((f) => { window.seek(f); window.referenceSeek(f); }, frame);
    const d = await difference(page);
    check(`dpr ${dpr}, frame ${frame}: matches the painted version (${(d * 100).toFixed(3)}% differ)`, d < 0.002);
  }

  // The control: one frame apart, the comparison must see it.
  await page.evaluate(() => { window.seek(17); window.referenceSeek(18); });
  const off = await difference(page);
  check(`dpr ${dpr}: a one-frame mismatch is caught (${(off * 100).toFixed(3)}% differ)`, off >= 0.002);

  await page.evaluate(() => window.seek(0));
  check('two canvases around one box, canvases ignore the pointer', await page.evaluate(() => {
    const kids = [...document.querySelector('#app > div').children];
    return kids.map((k) => k.tagName).join() === 'CANVAS,DIV,CANVAS' && kids.filter((k) => k.tagName === 'CANVAS').every((c) => c.style.pointerEvents === 'none');
  }));
  check('a canvas player lists the slot with nowhere to put it', await page.evaluate(() => JSON.stringify(window.canvasSlots) === '[["card",null]]'));

  // A point of the card that the bar above does not cover.
  const clickCard = async () => {
    const at = await page.evaluate(() => {
      const el = document.querySelector('[data-ygg-slot="card"]');
      const p = new DOMMatrix(getComputedStyle(el).transform).transformPoint(new DOMPoint(10, 10));
      return { x: p.x, y: p.y };
    });
    await page.mouse.click(at.x, at.y);
  };
  const count = () => page.evaluate(() => document.getElementById('card').dataset.n);
  await clickCard();
  await clickCard();
  check('clicks reach the content', (await count()) === '2');
  await page.evaluate(() => { window.button = document.getElementById('card'); window.seek(55); });
  check('hidden outside the layer in and out points', await page.evaluate(() => getComputedStyle(document.getElementById('card')).visibility === 'hidden'));
  await page.evaluate(() => window.seek(0));
  check('same element and state when it comes back', (await count()) === '2' && (await page.evaluate(() => window.button === document.getElementById('card'))));
  await page.evaluate(() => window.resize(400));
  await new Promise((r) => setTimeout(r, 200));
  check('survives a resize without remounting', (await count()) === '2');
  check('the box follows the resize', await page.evaluate(() => document.querySelector('#app canvas').width === Math.round(400 * devicePixelRatio)));

  await page.evaluate(() => window.reload());
  await page.waitForFunction(() => document.getElementById('card')?.dataset.n === '0', { timeout: 5000 }).catch(() => {});
  check('a new animation replaces the stage, with one of each', await page.evaluate(() =>
    document.querySelectorAll('#card').length === 1 && document.querySelectorAll('#app canvas').length === 2));

  await page.evaluate(() => { window.nest(); window.referenceNest(); });
  await page.waitForSelector('[data-which="left"]');
  check('a precomp used twice gets a box each, filled by path before name', await page.evaluate(() =>
    [...document.querySelectorAll('[data-ygg-slot]')].map((b) => `${b.dataset.yggSlot}=${b.firstElementChild?.dataset.which}`).sort().join() === 'left/mid/card=left,right/mid/card=any'));
  await page.evaluate(() => window.seek(0));
  check('a box inside a group takes the pointer', await page.evaluate(() => {
    const box = document.querySelector('[data-ygg-slot="right/mid/card"]');
    window.seek(30);
    const p = new DOMMatrix(getComputedStyle(box).transform).transformPoint(new DOMPoint(30, 20));
    return box.contains(document.elementFromPoint(p.x, p.y));
  }));
  for (const frame of [0, 15, 30, 45, 59]) {
    await page.evaluate((f) => { window.seek(f); window.referenceSeek(f); }, frame);
    const d = await difference(page);
    // Group edges are clipped by CSS rather than the canvas, which anti-aliases a little differently.
    check(`dpr ${dpr}, nested frame ${frame}: matches the painted version (${(d * 100).toFixed(3)}% differ)`, d < 0.002);
  }
  await page.evaluate(() => { window.seek(15); window.referenceSeek(18); });
  check('nested: a three-frame mismatch is caught', (await difference(page)) >= 0.002);

  await page.evaluate(() => window.unmount());
  check('unmounting removes everything', await page.evaluate(() => document.querySelectorAll('#app *').length === 0));
  check(`no errors or warnings ${problems.join(' | ').slice(0, 300)}`, problems.length === 0);
  await page.close();
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(failed ? `${failed} failed` : 'slots pass');
process.exit(failed ? 1 : 0);
