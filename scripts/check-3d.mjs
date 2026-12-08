// 3D layers and cameras in a real browser, from the built package (`npm run build` first):
// 1. an imported Lottie file looks like lottie-web's HTML renderer draws it;
// 2. slot boxes and GPU slots land where the renderer draws solids in the same place, through the camera;
// 3. a slot trades places with a vector layer when the camera goes round;
// 4. a tilted layer's kept picture looks like one drawn afresh, and is dropped when its content is changed.
//   node scripts/check-3d.mjs            (SHOTS=<dir> keeps the screenshots)
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'node_modules/.cache/check-3d');
rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
const put = (name, text) => writeFileSync(path.join(app, name), text);

put('main.js', `
import lottie from 'lottie-web';
import { createPlayerFromAnimation, parseYgga, shaderSlot } from 'ygg-animation';
import { convertLottie } from ${JSON.stringify(path.join(root, 'src/convert/lottie-converter.ts'))};

// ── Lottie scenes ──
const k = (v) => ({ k: v });
const ks = (o) => ({ o: k(100), rx: k(0), ry: k(0), rz: k(0), or: k([0, 0, 0]), a: k([0, 0, 0]), p: k([0, 0, 0]), s: k([100, 100, 100]), ...o });
const solid = (ind, color, w, h, o) => ({ ty: 1, ddd: 1, ind, ks: ks({ a: k([w / 2, h / 2, 0]), ...o }), sw: w, sh: h, sc: color, ip: 0, op: 60, st: 0 });
const camera = (o, extra = {}) => ({ ty: 13, ddd: 1, ind: 10, pe: k(500), ks: ks({ p: k([200, 150, -500]), a: k([200, 150, 0]), ...o }), ip: 0, op: 60, st: 0, ...extra });
const planes = [
  solid(1, '#e8452c', 90, 130, { p: k([100, 150, -40]), ry: k(48) }),
  solid(2, '#2c6fe8', 120, 80, { p: k([230, 90, 60]), rx: k(-40), rz: k(15), or: k([0, 20, 0]) }),
  solid(3, '#3ad17a', 100, 100, { p: k([300, 215, 0]), rx: k(30), ry: k(-25), a: k([20, 30, 25]), s: k([120, 90, 100]) }),
];
const scenes = {
  'camera straight on': [...planes, camera({})],
  'camera off to one side': [...planes, camera({ p: k([335, 60, -420]) })],
  'camera turned': [...planes, camera({ p: k([170, 180, -520]), a: k([220, 140, 20]), rx: k(6), ry: k(-9), rz: k(14), or: k([3, 4, 5]) })],
  'camera on a rig': [...planes, camera({ p: k([0, 0, -480]), a: k([0, 0, 0]) }, { parent: 20 }),
    { ty: 3, ddd: 1, ind: 20, ks: ks({ p: k([200, 150, 0]), ry: k(24) }), ip: 0, op: 60, st: 0 }],
  'no camera': planes,
  'moving': [solid(1, '#e8452c', 160, 160, {
    p: { a: 1, k: [{ t: 0, s: [120, 150, 120], o: { x: 0.4, y: 0 }, i: { x: 0.6, y: 1 } }, { t: 40, s: [280, 150, -90] }] },
    ry: { a: 1, k: [{ t: 0, s: [-60], o: { x: 0.4, y: 0 }, i: { x: 0.6, y: 1 } }, { t: 40, s: [55] }] },
  }), camera({})],
};
const lottieFile = (layers) => ({ v: '5.7.0', fr: 60, ip: 0, op: 60, w: 400, h: 300, assets: [], layers });

// ── Slot scenes ──
const RED = '#e8452c';
const RED_ = RED;
const doc = (box) => parseYgga({
  width: 200, height: 150, frameRate: 60, outPoint: 60,
  layers: [
    { type: 'camera', name: 'cam', zoom: 240, position: { keys: [{ t: 0, v: [100, 75] }, { t: 30, v: [190, 20] }] }, positionZ: -240, lookAt: [100, 75] },
    { name: 'tilted', width: 60, height: 40, anchor: [30, 20], position: [55, 50], positionZ: -20, rotationY: 45, rotationX: 15, threeD: true, ...box },
    { type: 'precomp', name: 'deck', refId: 'd', anchor: [40, 30], position: [138, 98], rotationY: -38, rotationX: -20, threeD: true, clipWidth: 80, clipHeight: 60 },
  ],
  precomps: [{ id: 'd', layers: [{ name: 'deep', width: 50, height: 34, anchor: [25, 17], position: [40, 30], rotation: 20, ...box }] }],
});
const painted = () => doc({ type: 'solid', color: RED });
const flat = shaderSlot('@fragment fn fs(in: VertexOut) -> @location(0) vec4f { return vec4f(232.0, 69.0, 44.0, 255.0) / 255.0; }');

// A slot and a solid that swap which is nearer as the camera goes round them.
const swap = () => parseYgga({
  width: 200, height: 150, frameRate: 60, outPoint: 60,
  layers: [
    { type: 'camera', name: 'cam', parent: 'rig', zoom: 240, positionZ: -240 },
    { type: 'null', name: 'rig', threeD: true, position: [100, 75], rotationY: { keys: [{ t: 0, v: 0 }, { t: 30, v: 180 }] } },
    { type: 'solid', name: 'blue', width: 80, height: 80, color: '#2c6fe8', anchor: [40, 40], position: [100, 75], positionZ: 40, threeD: true },
    { type: 'slot', name: 'red', width: 80, height: 80, anchor: [40, 40], position: [100, 75], positionZ: -40, threeD: true },
  ],
});

// ── Pairs that must look alike, drawn by the renderer: [on the left of the comparison, the reference] ──
const cam = { type: 'camera', name: 'cam', zoom: 400, position: [300, 80], positionZ: -380, lookAt: [200, 150] };
const plane = { type: 'solid', name: 'p', width: 160, height: 120, color: RED_, anchor: [80, 60], position: [200, 150], rotationY: 40, rotationX: 20, threeD: true };
const base = (layers, precomps = []) => parseYgga({ width: 400, height: 300, frameRate: 60, outPoint: 60, layers, precomps });
const pairs = {
  'a camera inside a precomp sees as it would at the root': [
    base([{ type: 'precomp', refId: 'c' }], [{ id: 'c', layers: [cam, plane] }]),
    base([cam, plane]),
  ],
  'overrides drive a camera': [
    base([cam, plane]),
    base([{ ...cam, zoom: 900, position: [0, 0], positionZ: -10, lookAt: [0, 0] }, plane]),
    { cam: { 'camera.zoom': 400, 'camera.lookAt': [200, 150], 'transform.position': () => [300, 80], 'transform.positionZ': -380 } },
  ],
  'a mask follows its tilted layer': [
    base([cam, { ...plane, masks: [{ mode: 'add', path: { closed: true, points: [[0, 0], [80, 0], [80, 120], [0, 120]] } }] }]),
    base([cam, { ...plane, width: 80 }]),
  ],
  'a flat matte cuts a tilted layer in screen space': [
    base([cam, { type: 'solid', width: 200, height: 300, color: '#ffffff', isMatteSource: true }, { ...plane, matteType: 'alpha' }]),
    base([{ type: 'precomp', refId: 'c', clipWidth: 200, clipHeight: 300 }], [{ id: 'c', layers: [{ type: 'precomp', refId: 'd' }] }, { id: 'd', layers: [cam, plane] }]),
  ],
  'the farther of two 3D layers paints first, whatever the list says': [
    base([{ ...plane, name: 'far', color: '#2c6fe8', positionZ: 80 }, plane]),
    base([plane, { ...plane, name: 'far', color: '#2c6fe8', positionZ: 80 }]),
  ],
};

// ── Kept pictures: content that holds still, seen by a camera that moves ──
const picture = (color) => {
  const c = Object.assign(document.createElement('canvas'), { width: 80, height: 80 });
  const g = c.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 80, 80);
  g.fillStyle = '#ffffff';
  g.fillRect(10, 10, 30, 30);
  return c;
};
const moving = () => parseYgga({
  width: 400, height: 300, frameRate: 60, outPoint: 60,
  images: [{ id: 'pic', width: 80, height: 80 }],
  layers: [
    { ...cam, position: { keys: [{ t: 0, v: [300, 80] }, { t: 40, v: [120, 190] }] }, positionZ: { keys: [{ t: 0, v: -380 }, { t: 40, v: -250 }] } },
    { type: 'image', name: 'photo', refId: 'pic', anchor: [40, 40], position: [90, 90], rotationY: -30, threeD: true },
    { type: 'shape', name: 'ring', threeD: true, position: [260, 190], rotationX: 50, shapes: [{ type: 'ellipse', size: [150, 150] }, { type: 'stroke', color: '#ffd9a0', width: 14 }] },
    { type: 'precomp', name: 'card', refId: 'c', threeD: true, anchor: [60, 45], position: [130, 200], rotationY: 35, clipWidth: 120, clipHeight: 90 },
    plane,
  ],
  precomps: [{ id: 'c', layers: [{ type: 'solid', width: 100, height: 30, color: '#3ad17a' }, { type: 'solid', width: 120, height: 90, color: '#2c6fe8' }] }],
});

// A tilted precomp with a slot inside: its still vector content is one kept picture.
const stagedScene = () => parseYgga({
  width: 400, height: 300, frameRate: 60, outPoint: 60,
  layers: [
    { type: 'camera', name: 'cam', zoom: 400, position: { keys: [{ t: 0, v: [300, 80] }, { t: 40, v: [120, 190] }] }, positionZ: -380, lookAt: [200, 150] },
    { type: 'precomp', name: 'deck', refId: 'c', threeD: true, anchor: [100, 75], position: [200, 150], rotationY: { keys: [{ t: 0, v: -40 }, { t: 40, v: 35 }] }, clipWidth: 200, clipHeight: 150 },
  ],
  precomps: [{ id: 'c', layers: [
    { type: 'solid', name: 'late', width: 40, height: 40, color: '#ffd9a0', position: [150, 100], inPoint: 20 },
    { type: 'shape', name: 'ring', position: [60, 60], shapes: [{ type: 'ellipse', size: [90, 90] }, { type: 'stroke', color: '#3ad17a', width: 12 }] },
    { type: 'slot', name: 'box', width: 80, height: 50, position: [90, 30] },
    { type: 'solid', width: 200, height: 150, color: '#2c6fe8' },
  ] }],
});

// Two slots and three solids going round: everything changes places, in as few canvases as slots allow.
const COLOURS = { a: '#e8452c', b: '#3ad17a', s: '#ffd9a0', t: '#2c6fe8', u: '#d13ac4' };
const carousel = (asSlots) => parseYgga({
  width: 400, height: 300, frameRate: 60, outPoint: 360,
  layers: [
    { type: 'camera', name: 'cam', parent: 'rig', zoom: 500, positionZ: -500 },
    { type: 'null', name: 'rig', threeD: true, position: [200, 150], rotationY: { keys: [{ t: 0, v: 0 }, { t: 360, v: 360 }] } },
    ...Object.entries(COLOURS).map(([name, color], i) => {
      const angle = (i / 5) * Math.PI * 2;
      const box = { name, width: 110, height: 110, anchor: [55, 55], position: [200 + Math.sin(angle) * 80, 130 + i * 10], positionZ: Math.cos(angle) * 80, threeD: true };
      return asSlots && (name === 'a' || name === 'b') ? { ...box, type: 'slot' } : { ...box, type: 'solid', color };
    }),
  ],
});
window.carousel = async (frame) => {
  if (!window.turning) {
    stop();
    size(host, canvas);
    const ref = createPlayerFromAnimation(canvas, carousel(false), { autoplay: false });
    const staged = createPlayerFromAnimation(host, carousel(true), { autoplay: false });
    players = [ref, staged];
    for (const slot of staged.slots) slot.element.style.background = COLOURS[slot.name];
    window.turning = true;
  }
  for (const p of players) p.seek(frame);
  await settle();
  return host.querySelectorAll('canvas').length;
};

const host = document.getElementById('app');
const canvas = document.getElementById('ref');
let players = [];
let anims = [];
const stop = () => {
  players.forEach((p) => p.destroy());
  anims.forEach((a) => a.destroy());
  players = [];
  anims = [];
  host.replaceChildren();
  host.removeAttribute('style');
};
const size = (...els) => els.forEach((el) => { el.style.width = '400px'; el.style.height = '300px'; });
const settle = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 60))));

window.lottieScene = async (name, frame) => {
  stop();
  const data = lottieFile(scenes[name]);
  const ours = createPlayerFromAnimation(canvas, convertLottie(structuredClone(data)), { cache: false, autoplay: false });
  players = [ours];
  size(host, canvas);
  const theirs = lottie.loadAnimation({ container: host, renderer: 'html', autoplay: false, loop: false, animationData: structuredClone(data) });
  anims = [theirs];
  theirs.goToAndStop(frame, true);
  ours.seek(frame);
  await settle();
};
window.slotScene = async (kind, frame, refFrame = frame) => {
  stop();
  size(host, canvas);
  const ref = createPlayerFromAnimation(canvas, painted(), { cache: false, autoplay: false });
  const staged = createPlayerFromAnimation(host, doc({ type: 'slot', kind }), { cache: false, autoplay: false, gpu: kind === 'gpu' ? { tilted: flat, deep: flat } : undefined });
  players = [ref, staged];
  await staged.ready;
  for (const slot of staged.slots) if (slot.element) slot.element.style.background = RED;
  staged.seek(frame);
  ref.seek(refFrame);
  await settle();
};
window.swapScene = async (frame) => {
  stop();
  size(host);
  const p = createPlayerFromAnimation(host, swap(), { autoplay: false });
  players = [p];
  p.slots[0].element.style.background = RED;
  window.box = p.slots[0].element;
  p.seek(frame);
  await settle();
};
window.pair = async (name) => {
  stop();
  size(host, canvas);
  const left = document.createElement('canvas');
  left.style.cssText = 'display:block;width:400px;height:300px';
  host.append(left);
  const [a, b, overrides] = pairs[name];
  // With overrides, the second file is the one overridden, and must come out as the first.
  players = [createPlayerFromAnimation(left, a, { cache: false, autoplay: false }), createPlayerFromAnimation(canvas, b, { cache: false, autoplay: false, overrides })];
  for (const p of players) p.seek(0);
  await settle();
};
let keeping;
let fresh;
window.keptStart = async () => {
  stop();
  size(host, canvas);
  const left = document.createElement('canvas');
  left.style.cssText = 'display:block;width:400px;height:300px';
  host.append(left);
  const images = { pic: picture('#8a3ad1') };
  keeping = createPlayerFromAnimation(left, moving(), { autoplay: false, images });
  fresh = createPlayerFromAnimation(canvas, moving(), { autoplay: false, cache: false, images });
  players = [keeping, fresh];
  await Promise.all([keeping.ready, fresh.ready]);
};
window.keptAt = async (frame) => {
  for (const p of players) p.seek(frame);
  await settle();
  return keeping.stats().cachedLayers;
};
window.keptChange = async (what) => {
  for (const p of players) {
    if (what === 'colour') p.setOverrides({ ring: { 'shapes/#1.color': '#ff3d7a' } });
    else await p.setImage('pic', picture('#d1a13a'));
  }
  await settle();
};
window.stagedStart = async () => {
  stop();
  size(host);
  canvas.style.display = 'none';
  const other = document.createElement('div');
  other.id = 'other';
  other.style.cssText = 'position:absolute;left:0;top:320px;width:400px;height:300px';
  document.body.append(other);
  keeping = createPlayerFromAnimation(host, stagedScene(), { autoplay: false });
  fresh = createPlayerFromAnimation(other, stagedScene(), { autoplay: false, cache: false });
  players = [keeping, fresh];
};
window.stagedEnd = () => {
  stop();
  document.getElementById('other').remove();
  canvas.style.display = 'block';
};
// A file with no 3D must not start WebGL or WebGPU, on a canvas or an element.
window.flatOnly = async () => {
  stop();
  size(host, canvas);
  const asked = [];
  const protos = [HTMLCanvasElement.prototype, OffscreenCanvas.prototype];
  const real = protos.map((p) => p.getContext);
  protos.forEach((p, i) => { p.getContext = function (kind, ...rest) { asked.push(kind); return real[i].call(this, kind, ...rest); }; });
  const file = () => parseYgga({ width: 400, height: 300, frameRate: 60, outPoint: 60, layers: [
    { type: 'precomp', refId: 'c', rotation: 20, position: [60, 20] },
    { type: 'solid', width: 400, height: 300, color: '#2c6fe8', opacity: 50 },
  ], precomps: [{ id: 'c', layers: [{ type: 'shape', position: [100, 100], shapes: [{ type: 'ellipse', size: [90, 90] }, { type: 'fill', color: '#3ad17a' }] }] }] });
  players = [createPlayerFromAnimation(canvas, file(), { autoplay: false }), createPlayerFromAnimation(host, file(), { autoplay: false })];
  for (const frame of [0, 1, 2, 3]) for (const p of players) p.seek(frame);
  await settle();
  protos.forEach((p, i) => { p.getContext = real[i]; });
  return { others: asked.filter((k) => k !== '2d'), canvases: host.querySelectorAll('canvas').length };
};
window.pairNames = Object.keys(pairs);
window.sceneNames = Object.keys(scenes);
`);
put('index.html', `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{margin:0;background:#000}#app{position:absolute;left:0;top:0;width:400px;height:300px}canvas#ref{position:absolute;left:0;top:320px;display:block}</style><div id="app"></div><canvas id="ref"></canvas><script type="module" src="./main.js"></script>`);

const config = { root: app, configFile: false, logLevel: 'error', build: { outDir: path.join(app, 'dist'), emptyOutDir: true } };
await build(config);
const server = await preview({ ...config, preview: { port: 5198, strictPort: true } });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'],
});

let failed = 0;
const check = (what, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed++;
};
const page = await browser.newPage();
await page.setViewport({ width: 400, height: 640 });
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => { if (['error', 'warn'].includes(m.type()) && !m.text().includes('willReadFrequently')) problems.push(m.text()); });
await page.goto('http://localhost:5198/');
await page.waitForFunction('window.sceneNames');

/**
 * Percent of pixels, of those either picture paints, where the two differ by more than edge smoothing: a pixel
 * counts when no pixel within one of it in the other picture is within 64 of it in every channel.
 */
async function differ(name) {
  const shot = await page.screenshot({ encoding: 'base64' });
  if (process.env.SHOTS) writeFileSync(path.join(process.env.SHOTS, `${name.replace(/\W+/g, '-')}.png`), Buffer.from(shot, 'base64'));
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
    c.drawImage(img, 0, 0);
    const a = c.getImageData(0, 0, 400, 300).data;
    const b = c.getImageData(0, 320, 400, 300).data;
    const near = (p, q, x, y) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const i = ((y + dy) * 400 + x + dx) * 4;
        const j = (y * 400 + x) * 4;
        if (i < 0 || i >= q.length) continue;
        if (Math.max(Math.abs(p[j] - q[i]), Math.abs(p[j + 1] - q[i + 1]), Math.abs(p[j + 2] - q[i + 2])) <= 64) return true;
      }
      return false;
    };
    let painted = 0, off = 0;
    for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) {
      const i = (y * 400 + x) * 4;
      if (a[i] + a[i + 1] + a[i + 2] + b[i] + b[i + 1] + b[i + 2] < 30) continue;
      painted++;
      if (!near(a, b, x, y) || !near(b, a, x, y)) off++;
    }
    return { painted, percent: painted ? (100 * off) / painted : 100 };
  }, shot);
}
const same = async (what, limit = 0.3) => {
  const d = await differ(what);
  check(what, d.painted > 2000 && d.percent < limit, `${d.percent.toFixed(2)}% of ${d.painted} differ`);
};

for (const name of await page.evaluate(() => window.sceneNames)) {
  for (const frame of name === 'moving' ? [0, 17, 40] : [0]) {
    await page.evaluate((n, f) => window.lottieScene(n, f), name, frame);
    await same(`like lottie-web: ${name}${name === 'moving' ? ` at ${frame}` : ''}`);
  }
}

for (const name of await page.evaluate(() => window.pairNames)) {
  await page.evaluate((n) => window.pair(n), name);
  await same(name);
}

for (const kind of ['element', 'gpu']) {
  for (const frame of [0, 14, 30]) {
    await page.evaluate((k, f) => window.slotScene(k, f), kind, frame);
    await same(`${kind} slots match painted solids at frame ${frame}`, 0.8);
  }
  await page.evaluate((k) => window.slotScene(k, 14, 17), kind);
  const d = await differ(`${kind} control`);
  check(`${kind} control: three frames out is noticed`, d.percent > 1, `${d.percent.toFixed(2)}%`);
}

await page.evaluate(() => window.keptStart());
for (const frame of [0, 1, 2, 13, 26, 40, 13]) {
  const kept = await page.evaluate((f) => window.keptAt(f), frame);
  await same(`kept pictures match fresh ones at frame ${frame}`);
  check('and are kept', kept === 4, `${kept} of 4`);
}
for (const what of ['colour', 'image']) {
  await page.evaluate((w) => window.keptChange(w), what);
  await same(`a changed ${what} reaches a kept picture`);
}

await page.evaluate(() => window.stagedStart());
for (const frame of [0, 3, 19, 20, 33, 3]) {
  const kept = await page.evaluate((f) => window.keptAt(f), frame);
  await same(`a tilted precomp with a slot: kept matches fresh at frame ${frame}`);
  check('and is kept', kept > 0, `${kept} kept`);
}
await page.evaluate(() => window.stagedEnd());

const flat2d = await page.evaluate(() => window.flatOnly());
check('a 2D file starts no WebGL or WebGPU', flat2d.others.length === 0, flat2d.others.join(','));
check('and an element holds one canvas', flat2d.canvases === 1, `${flat2d.canvases}`);

for (const frame of [0, 40, 100, 150, 220, 290, 40]) {
  const canvases = await page.evaluate((f) => window.carousel(f), frame);
  await same(`two slots and three solids change places at frame ${frame}`, 0.8);
  check('with a canvas below, between and above the slots', canvases === 3, `${canvases}`);
}

const centre = async () => {
  const png = await page.screenshot({ encoding: 'base64', clip: { x: 200, y: 150, width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(1, 1).getContext('2d');
    c.drawImage(img, 0, 0);
    return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png);
};
const isRed = ([r, , b]) => r > 180 && b < 90;
const isBlue = ([r, , b]) => b > 180 && r < 90;
await page.evaluate(() => window.swapScene(0));
check('the near slot is over the vector layer', isRed(await centre()));
const box = await page.evaluate(() => { window.first = window.box; return document.elementFromPoint(200, 150) === window.box; });
check('and takes the pointer', box);
await page.evaluate(() => window.swapScene(30));
check('seen from behind, the vector layer is over the slot', isBlue(await centre()), (await centre()).join(','));

check('no page errors or warnings', problems.length === 0, problems.slice(0, 3).join(' | '));
await browser.close();
await new Promise((done) => server.httpServer.close(done));
console.log(failed ? `${failed} 3D checks failed` : '3D passes');
process.exit(failed ? 1 : 0);
