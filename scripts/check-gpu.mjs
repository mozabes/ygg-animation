// GPU slots in a real browser with WebGPU, from the built package (`npm run build` first): shader-drawn
// boxes land where the renderer draws solids of the same size and transform, time and params reach the
// shader, and failures are reported without stopping the rest.
//   node scripts/check-gpu.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'node_modules/.cache/check-gpu');
rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
const put = (name, text) => writeFileSync(path.join(app, name), text);

put('main.js', `
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { PlayerProvider, YggStage } from 'ygg-animation/react';
import { createPlayerFromAnimation, parseYgga, shaderSlot } from 'ygg-animation';

const RED = '#e8452c';
// A box at the root under a moving, skewed parent, and one two precomps down, both partly covered.
const doc = (box) => parseYgga({
  width: 200, height: 150, frameRate: 60, outPoint: 60,
  layers: [
    { type: 'solid', name: 'over', width: 200, height: 10, color: '#2c6fe8', position: [0, 60] },
    { name: 'flat', parent: 'rig', width: 60, height: 40, anchor: [30, 20], position: [0, 0], outPoint: 50, ...box },
    { type: 'null', name: 'rig', skew: 10, position: { keys: [{ t: 0, v: [50, 40] }, { t: 40, v: [80, 55] }] },
      rotation: { keys: [{ t: 0, v: 0 }, { t: 40, v: 35 }] } },
    { type: 'precomp', name: 'deck', refId: 'outer', anchor: [50, 40], position: [140, 95], scale: [95, 105], opacity: 70, clipWidth: 90, clipHeight: 66, startTime: 6 },
    { type: 'solid', name: 'under', width: 200, height: 150, color: '#101820' },
  ],
  precomps: [
    { id: 'outer', layers: [{ type: 'precomp', name: 'mid', refId: 'inner', position: [8, 4], rotation: 8 }] },
    { id: 'inner', layers: [{ name: 'deep', width: 60, height: 40, anchor: [30, 20], position: [45, 35],
      rotation: { keys: [{ t: 0, v: 0 }, { t: 40, v: 50 }] }, opacity: 80, ...box }] },
  ],
});
const gpuDoc = () => doc({ type: 'slot', kind: 'gpu' });
const flat = shaderSlot('@fragment fn fs(in: VertexOut) -> @location(0) vec4f { return vec4f(232.0, 69.0, 44.0, 255.0) / 255.0; }');
// Red is the slot's own time in seconds, green the first param.
const clock = shaderSlot('@fragment fn fs(in: VertexOut) -> @location(0) vec4f { return vec4f(slot.time, slot.params[0].x, 0.0, 1.0); }', { params: () => [0.25] });

window.errors = [];
const onGpuError = (e, slot) => window.errors.push([slot?.path ?? null, e.message]);
const host = document.getElementById('app');
const canvas = document.getElementById('ref');
for (const el of [host, canvas]) { el.style.width = '500px'; el.style.height = '300px'; }
const reference = createPlayerFromAnimation(canvas, doc({ type: 'solid', color: RED }), { cache: false });
let player;
window.start = async (which) => {
  player?.destroy();
  const gpu = {
    painted: { flat, deep: flat },
    clock: { flat: clock, deep: clock },
    none: null,
    broken: { flat: shaderSlot('@fragment fn fs(in: VertexOut) -> @location(0) vec4f { return nonsense; }'), deep: flat },
    throws: { flat: () => () => { throw new Error('boom'); }, deep: flat },
  }[which];
  window.errors = [];
  player = createPlayerFromAnimation(host, gpuDoc(), { cache: false, gpu, onGpuError });
  window.slots = player.slots.map((s) => [s.kind, s.path, s.element]);
  await player.ready;
};
window.seek = (f, r = f) => { player.seek(f); reference.seek(r); return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); };
window.fill = async (which) => { await player.setGpuSlots(which ? { flat, deep: flat } : null); };
window.stop = () => player.destroy();
const anim = gpuDoc();
const content = { flat, deep: flat };
let reactRoot;
window.react = (filled) => {
  player.destroy();
  reactRoot ??= createRoot(host.appendChild(document.createElement('div')));
  reactRoot.render(h(PlayerProvider, { anim, autoplay: false }, h(YggStage, { gpu: filled ? content : null, style: { width: 500, height: 300 } })));
};
`);
put('index.html', `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0;background:#000}#app{position:absolute;left:0;top:0}canvas#ref{position:absolute;left:0;top:320px;display:block}</style><div id="app"></div><canvas id="ref"></canvas><script type="module" src="./main.js"></script>`);

const config = { root: app, configFile: false, logLevel: 'error', build: { outDir: path.join(app, 'dist'), emptyOutDir: true } };
await build(config);
const server = await preview({ ...config, preview: { port: 5197, strictPort: true } });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'],
});

let failed = 0;
const check = (what, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};

const shot = async (page, y) => page.screenshot({ clip: { x: 0, y, width: 500, height: 300 }, encoding: 'base64' });
/**
 * Share of pixels with no like pixel within 1px in the other picture: edges may anti-alias differently, not
 * move. "Like" allows one step of 4x multisampling (a quarter of the colour difference across an edge).
 */
async function difference(page) {
  const [a, b] = [await shot(page, 0), await shot(page, 320)];
  return page.evaluate(async (a, b) => {
    const read = async (s) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
      c.drawImage(img, 0, 0);
      return c.getImageData(0, 0, img.width, img.height);
    };
    const [x, y] = [await read(a), await read(b)];
    const { width: w, height: h } = x;
    const near = (p, q, i, j) => Math.max(Math.abs(p[i] - q[j]), Math.abs(p[i + 1] - q[j + 1]), Math.abs(p[i + 2] - q[j + 2])) <= 64;
    const found = (p, q, col, row) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const cx = col + dx, cy = row + dy;
        if (cx >= 0 && cy >= 0 && cx < w && cy < h && near(p, q, (row * w + col) * 4, (cy * w + cx) * 4)) return true;
      }
      return false;
    };
    let off = 0;
    for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) if (!found(x.data, y.data, col, row) || !found(y.data, x.data, col, row)) off++;
    return off / (w * h);
  }, a, b);
}
/** The colour at a point of the stage. */
async function colorAt(page, x, y) {
  const s = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, encoding: 'base64' });
  return page.evaluate(async (s) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
    const c = new OffscreenCanvas(1, 1).getContext('2d');
    c.drawImage(img, 0, 0);
    return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, s);
}
const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 4);

const open = async (dpr = 1, before) => {
  const page = await browser.newPage();
  await page.setViewport({ width: 520, height: 640, deviceScaleFactor: dpr });
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') problems.push(m.text()); });
  if (before) await page.evaluateOnNewDocument(before);
  await page.goto('http://localhost:5197/');
  await page.waitForFunction(() => window.start);
  return { page, problems };
};

for (const dpr of [1, 2]) {
  const { page, problems } = await open(dpr);
  await page.evaluate(() => window.start('painted'));
  check('slots are listed as GPU slots with no box', await page.evaluate(() => JSON.stringify(window.slots) === '[["gpu","deck/mid/deep",null],["gpu","flat",null]]'));
  for (const frame of [0, 17, 33, 45, 55]) {
    await page.evaluate((f) => window.seek(f), frame);
    const d = await difference(page);
    check(`dpr ${dpr}, frame ${frame}: matches the painted version (${(d * 100).toFixed(3)}% differ)`, d < 0.0005);
  }
  await page.evaluate(() => window.seek(17, 20));
  const off = await difference(page);
  check(`dpr ${dpr}: a three-frame mismatch is caught (${(off * 100).toFixed(3)}% differ)`, off >= 0.0005);

  // Nothing but a GPU canvas where the root box is at frame 30, and inside the nested one.
  await page.evaluate(() => window.start('clock'));
  await page.evaluate(() => window.seek(30));
  // rig at frame 30 is at composition (72.5, 51.25); the picture is shown 2x, 50px in.
  const rootColor = await colorAt(page, 50 + 72 * 2, 50 * 2);
  check(`time and params reach the shader (${rootColor})`, close(rootColor, [128, 64, 0]));
  // The nested one starts 6 frames late (t = 0.4s), at 70% x 80% over what is under it.
  const deepColor = await colorAt(page, 50 + 140 * 2, 95 * 2);
  const mix = (top, under) => Math.round(top * 0.56 + under * 0.44);
  check(`a nested slot has its composition's own time and opacity (${deepColor})`, close(deepColor, [mix(102, 16), mix(64, 24), mix(0, 32)]));

  await page.evaluate(() => window.fill(false));
  await page.evaluate(() => window.seek(30));
  check('taking the content away leaves the slot empty', close(await colorAt(page, 50 + 72 * 2, 50 * 2), [16, 24, 32]));
  await page.evaluate(() => window.fill(true));
  await page.evaluate(() => window.seek(30));
  check('giving it back draws again', close(await colorAt(page, 50 + 72 * 2, 50 * 2), [232, 69, 44]));

  await page.evaluate(() => window.start('none'));
  await page.evaluate(() => window.seek(30));
  check('an unfilled slot draws nothing', close(await colorAt(page, 50 + 72 * 2, 50 * 2), [16, 24, 32]));
  check('no errors or warnings so far', problems.length === 0 && (await page.evaluate(() => window.errors.length === 0)));

  for (const [which, expected] of [['throws', /boom/], ['broken', /nonsense|invalid/i]]) {
    await page.evaluate((w) => window.start(w), which);
    await page.evaluate(() => window.seek(10));
    await page.evaluate(() => window.seek(30));
    await new Promise((r) => setTimeout(r, 200));
    await page.evaluate(() => window.seek(31));
    const errors = await page.evaluate(() => window.errors);
    check(`${which}: reported once, for its slot (${errors.length}: ${errors[0]?.[1].slice(0, 60)})`, errors.length === 1 && errors[0][0] === 'flat' && expected.test(errors[0][1]));
    check(`${which}: the other slot still draws`, close(await colorAt(page, 50 + 140 * 2, 95 * 2), [mix(232, 16), mix(69, 24), mix(44, 32)]));
  }
  await page.evaluate(() => window.stop());
  check('destroying removes the canvases', await page.evaluate(() => document.querySelectorAll('#app *').length === 0));

  // React shows frame 0, where the root box is centred on composition (50, 40).
  const becomes = async (colour) => {
    for (let tries = 0; tries < 40; tries++) {
      if (close(await colorAt(page, 50 + 50 * 2, 40 * 2), colour)) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  await page.evaluate(() => window.react(true));
  check('React: YggStage draws its GPU slots', await becomes([232, 69, 44]));
  await page.evaluate(() => window.react(false));
  check('React: and empties them when the prop goes', await becomes([16, 24, 32]));
  check('no errors or warnings from React', problems.filter((p) => !/boom|nonsense|WGSL|Invalid/.test(p)).length === 0);
  await page.close();
}

{
  const { page, problems } = await open(1, () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }));
  await page.evaluate(() => window.start('painted'));
  await page.evaluate(() => window.seek(30));
  const errors = await page.evaluate(() => window.errors);
  check('without WebGPU it says so', errors.length === 1 && errors[0][0] === null && /not available/.test(errors[0][1]));
  check('without WebGPU the rest still plays', close(await colorAt(page, 60, 10), [16, 24, 32]) && problems.length === 0);
  await page.close();
}

await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(failed ? `${failed} failed` : 'GPU slots pass');
process.exit(failed ? 1 : 0);
