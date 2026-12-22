// What unit tests cannot see: pixels, real animation frames, web fonts, React mounting, and the `ygga` command.
// From the built package (`npm run build && npm run build:cli` first).
//   node scripts/check-player.mjs
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'node_modules/.cache/check-player');
rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
writeFileSync(path.join(app, 'main.js'), `
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { createPlayerFromAnimation, parseYgga } from 'ygg-animation';
import { PlayerProvider, YggCanvas } from 'ygg-animation/react';
window.make = (doc, options = {}, target = document.body.appendChild(document.createElement('canvas'))) => {
  target.style.cssText = 'width:' + doc.width + 'px;height:' + doc.height + 'px';
  const player = createPlayerFromAnimation(target, parseYgga(doc), { dpr: 1, autoplay: false, ...options });
  const canvas = player.canvas;
  return { player, canvas, at: (x, y) => [...canvas.getContext('2d').getImageData(x, y, 1, 1).data] };
};
const app = createRoot(document.getElementById('app'));
let anim;
window.events = [];
window.provide = (props) => app.render(h(PlayerProvider, { ...props, onReady: (p) => { window.player = p; window.events.push('ready'); }, onLoop: () => window.events.push('loop'), onComplete: () => window.events.push('complete') },
  h(YggCanvas, { key: 'events', style: { width: 100, height: 100 } })));
window.parse = parseYgga;
window.failing = (onError) => app.render(h(PlayerProvider, { data: new Uint8Array(64), onError }, h(YggCanvas, { key: 'bad' })));
window.react = (doc, key) => {
  anim ??= parseYgga(doc);
  app.render(h(PlayerProvider, { anim, autoplay: false, options: { dpr: 1 } }, key ? h(YggCanvas, { key, style: { width: 100, height: 100 } }) : null));
};
`);
writeFileSync(path.join(app, 'index.html'), '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><div id="app"></div><script type="module" src="./main.js"></script>');
const config = { root: app, configFile: false, logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' }, build: { outDir: path.join(app, 'dist'), emptyOutDir: true } };
await build(config);
const server = await preview({ ...config, preview: { port: 5189, strictPort: true } });
const chromium = process.env.CHROMIUM ?? '/usr/bin/chromium';
const browser = await puppeteer.launch({ executablePath: chromium, headless: true, args: ['--no-sandbox'] });

let failed = 0;
const check = (what, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
};
const page = await browser.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(String(e)));
await page.goto('http://localhost:5189/');
await page.waitForFunction(() => window.make);

const square = (color, more = {}) => [{ type: 'rect', size: [60, 60] }, { type: 'fill', color, ...more }];
const doc = (layers, more = {}) => ({ width: 100, height: 100, frameRate: 30, outPoint: 60, layers, ...more });

// A frame's timestamp can be earlier than the play() that asked for it, most often on a busy page.
const early = await page.evaluate(async (d) => {
  let ended = 0;
  for (let i = 0; i < 100; i++) {
    const { player, canvas } = window.make(d, { loop: false });
    await new Promise((r) => setTimeout(r, Math.random() * 20));
    for (const t = performance.now(), busy = Math.random() * 40; performance.now() - t < busy;);
    player.onComplete = () => ended++;
    player.play();
    await new Promise((r) => setTimeout(r, 40));
    player.destroy();
    canvas.remove();
  }
  return ended;
}, doc([{ type: 'shape', position: [50, 50], shapes: square('#ff0000') }]));
check('a two second clip never ends at once on a busy page', early === 0, early);

// What a browser does to a canvas when its graphics process restarts: empties it, then says it can be drawn to.
const restored = await page.evaluate(async (d) => {
  const lose = (c) => (c.getContext('2d').reset(), c.dispatchEvent(new Event('contextrestored')));
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const alone = window.make(d);
  const box = document.body.appendChild(document.createElement('div'));
  const staged = window.make(d, {}, box);
  for (const c of [alone.canvas, staged.canvas]) lose(c);
  const lost = [alone, staged].map((m) => m.at(50, 50)[3]);
  await frames();
  const back = [alone, staged].map((m) => m.at(50, 50));
  for (const m of [alone, staged]) m.player.destroy();
  lose(alone.canvas);
  await frames();
  const after = alone.at(50, 50)[3];
  alone.canvas.remove();
  box.remove();
  return { lost, back, after };
}, doc([{ type: 'shape', position: [50, 50], shapes: square('#ff0000') }]));
check('a canvas the browser emptied is drawn again', String(restored.lost) === '0,0' && restored.back.every((c) => String(c) === '255,0,0,255'), restored);
check('and not once the player is destroyed', restored.after === 0, restored);

const fade = { keys: [{ t: 0, v: 100, ease: [0.3, 0, 0.5, 1.4] }, { t: 59, v: 0 }] };
const alphas = (layer) => page.evaluate((d) => {
  const { player, at } = window.make(d);
  return [20, 30, 40, 45, 50, 55].map((f) => (player.seek(f), at(50, 50)[3]));
}, doc([layer]));
for (const [what, layer] of [
  ['fill', { type: 'shape', position: [50, 50], shapes: square('#ff0000', { opacity: fade }) }],
  ['mask', { type: 'shape', position: [50, 50], shapes: square('#ff0000'), masks: [{ path: { points: [[-40, -40], [40, -40], [40, 40], [-40, 40]], closed: true }, opacity: fade }] }],
]) {
  const a = await alphas(layer).catch((e) => String(e));
  check(`a ${what} opacity that overshoots below zero draws nothing`, Array.isArray(a) && a[0] > 100 && a.slice(2).every((v) => v === 0), a);
}

const blurred = (more) => ({ type: 'shape', position: [100, 100], filters: [{ type: 'gaussianBlur', blurriness: 40 }], shapes: square('#ffffff'), ...more });
const wide = { width: 200, height: 200 };
const edge = (d) => page.evaluate((d) => {
  const { player, at } = window.make(d);
  player.seek(0);
  return [100, 125, 133, 140, 150].map((x) => at(x, 100)[3]);
}, d);
const alone = await edge(doc([blurred()], wide));
const matted = await edge(doc([blurred({ isMatteSource: true }), { type: 'solid', width: 200, height: 200, color: '#ff0000', matteType: 'alpha' }], wide));
check('a blurred matte keeps its soft edge', matted.every((v, i) => Math.abs(v - alone[i]) <= 2) && matted[4] > 0, [matted, alone]);

// Text in a page font that arrives late: cached and uncached must agree.
const text = (cache) => doc([{ type: 'text', name: 't', position: [10, 40], cache, documents: [{ text: 'iiiiiiiiii WWWWWWWW iiiiiiiiii lllll', font: 'L', size: 20, fill: '#000000' }] }],
  { width: 400, height: 60, fonts: [{ name: 'L', family: 'LateFont', style: 'Regular' }] });
const late = await page.evaluate(async (a, b) => {
  const made = [window.make(a), window.make(b)];
  const ink = ({ canvas }) => {
    const d = canvas.getContext('2d').getImageData(0, 0, 400, 60).data;
    let right = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) right = Math.max(right, (i >> 2) % 400);
    return right;
  };
  for (let f = 0; f < 6; f++) for (const m of made) m.player.seek(f);
  const cached = made[0].player.stats().cachedLayers;
  const before = made.map(ink);
  const face = new FontFace('LateFont', 'local("DejaVu Sans Mono"), local("Liberation Mono"), local("Noto Sans Mono"), local("JetBrainsMono Nerd Font"), local("Courier New")');
  const loaded = await face.load().then(() => true, () => false);
  if (!loaded) return { loaded };
  document.fonts.add(face);
  for (let f = 6; f < 20; f++) for (const m of made) m.player.seek(f);
  return { loaded, cached, before, after: made.map(ink) };
}, text(true), text(false));
if (!late.loaded) console.log('skip cached text and a late font: no monospace font installed');
else check('cached text takes a font that arrives late', late.cached === 1 && late.after[0] === late.after[1] && late.after[0] !== late.before[0], late);

const red = doc([{ type: 'shape', position: [50, 50], shapes: square('#ff0000') }]);
const shown = () => page.waitForFunction(() => {
  const c = document.querySelector('#app canvas');
  return c && c.width === 100 && c.getContext('2d').getImageData(50, 50, 1, 1).data[0] > 200;
}, { timeout: 3000 }).then(() => true, () => false);
await page.evaluate((d) => window.react(d, null), red);
await new Promise((r) => setTimeout(r, 100));
await page.evaluate((d) => window.react(d, 'one'), red);
check('React: a canvas shown after its provider draws', await shown());
await page.evaluate((d) => window.react(d, 'two'), red);
check('React: a canvas put in place of another draws', await shown());
await page.evaluate((d) => window.provide({ anim: (window.short ??= window.parse(d)), options: { loop: 2, speed: 8 } }), red);
check('React: onReady, onLoop and onComplete', await page.waitForFunction(() => window.events.join() === 'ready,loop,complete', { timeout: 4000 }).then(() => true, () => false), await page.evaluate(() => window.events));
await page.evaluate((d) => window.provide({ anim: (window.long ??= window.parse(d)), options: { loop: true } }), red);
await page.waitForFunction(() => window.player?.playing && window.player.loop === true);
const seenPlaying = async (y) => {
  await page.evaluate((y) => { document.body.style.minHeight = '6000px'; scrollTo(0, y); }, y);
  await new Promise((r) => setTimeout(r, 300));
  return page.evaluate(() => window.player.playing);
};
const away = await seenPlaying(5000);
const back = await seenPlaying(0);
check('React: pauses out of view and goes on in view', !away && back, [away, back]);
const read = await page.evaluate(async () => {
  window.failing((e) => (window.bad = e.message));
  await new Promise((r) => setTimeout(r, 200));
  return window.bad;
});
check('React: onError gets a file that cannot be read', /not a ygg-animation file/.test(read), read);
check('no page errors', problems.length === 0, problems);

// ─── The command ───

const dir = mkdtempSync(path.join(tmpdir(), 'ygga-check-'));
const put = (name, data) => {
  mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  writeFileSync(path.join(dir, name), typeof data === 'string' ? data : JSON.stringify(data));
  return path.join(dir, name);
};
const ygga = (...args) => {
  const r = spawnSync(process.execPath, [path.join(root, 'bin/ygga.js'), ...args], { encoding: 'utf8', env: { ...process.env, CHROMIUM: chromium } });
  return { code: r.status, out: r.stdout + r.stderr };
};
const moving = put('moving.ygga', { width: 300, height: 100, frameRate: 30, outPoint: 60, layers: [{
  type: 'shape', name: 'dot', position: { keys: [{ t: 0, v: [30, 50] }, { t: 30, v: [270, 50] }] },
  expressions: [{ path: 'transform.position', source: "$bm_rt = loopOut('pingpong');" }],
  shapes: [{ type: 'ellipse', size: [40, 40] }, { type: 'fill', color: '#e8452c' }],
}] });
const drawn = ygga('--preview', moving);
const places = drawn.code ? [] : await page.evaluate(async (b64) => {
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
  const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
  c.drawImage(img, 0, 0);
  const cellH = Math.floor(img.height / 2);
  return [0, 1, 2, 3, 4, 5].map((k) => {
    const d = c.getImageData(8 + (k % 3) * 328, 8 + Math.floor(k / 3) * cellH, 320, cellH - 30).data;
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 110 && d[i + 2] < 90) { sum += (i >> 2) % 320; n++; }
    return n ? Math.round(sum / n) : -1;
  });
}, readFileSync(path.join(dir, 'moving.preview.png'), 'base64'));
check('--preview draws each frame of an animation with expressions', places[1] > places[0] + 50 && places[2] > places[1] + 50 && places[4] < places[3] && places[5] < places[4], [places, drawn.out]);

ygga(moving);
const binary = path.join(dir, 'moving.yggab');
const before = readFileSync(binary);
const baked = ygga('--bake', '--z', binary);
check('--bake rewrites a binary, and --z writes the gzip beside it', baked.code === 0 && !before.equals(readFileSync(binary)) && readFileSync(path.join(dir, 'moving.yggabz'))[0] === 0x1f, baked.out);
check('and then there is nothing left to bake', /no expressions/.test(ygga('--bake', binary).out));
const typo = ygga('--optimise', moving);
check('a misspelled option is an error with a suggestion', typo.code === 1 && /--optimize/.test(typo.out), typo.out);

put('secret.txt', 'pretend secret');
put('in/near.png', 'pretend picture');
const asset = (id, u, p) => ({ id, u, p, w: 1, h: 1, e: 0 });
const lottie = put('in/a.json', { v: '5.9.0', w: 1, h: 1, fr: 30, ip: 0, op: 1, layers: [], assets: [asset('a', '../', 'secret.txt'), asset('b', '', 'near.png')] });
const bad = put('in/0bad.json', '{bad');
const batch = ygga(bad, lottie);
const out = readFileSync(path.join(dir, 'in/a.yggab'), 'latin1');
check('a broken file fails by name and the rest are still converted', batch.code === 1 && /0bad\.json: /.test(batch.out), batch.out);
check('a Lottie embeds images from its folder and nothing from outside it', out.includes('pretend picture') && !out.includes('pretend secret') && /outside/.test(batch.out), batch.out);
rmSync(dir, { recursive: true });

await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(failed ? `${failed} failed` : 'the player and the command pass');
process.exit(failed ? 1 : 0);
