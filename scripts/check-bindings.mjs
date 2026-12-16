// The <ygg-animation> element and the React, Vue, Solid and Svelte bindings in a real browser, from the
// built package (`npm run build` first): each draws, follows changed props, fills slots, and cleans up.
//   node scripts/check-bindings.mjs
// NO_GPU=1 leaves the GPU slots out, for a machine without WebGPU (CI).
import { mkdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { compile } from 'svelte/compiler';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'node_modules/.cache/check-bindings');
rmSync(app, { recursive: true, force: true });
mkdirSync(path.join(app, 'public'), { recursive: true });
copyFileSync(path.join(root, 'samples/showcase/loader.yggab'), path.join(app, 'public/a.yggab'));
copyFileSync(path.join(root, 'samples/showcase/orbits.yggab'), path.join(app, 'public/b.yggab'));
const put = (name, text) => writeFileSync(path.join(app, name), text);

// Every page exposes the same hooks: set(props), unmount(), and a log of events.
const common = `
window.log = []; window.errors = [];
const note = (n) => () => window.log.push(n);
`;

put('element.js', `${common}
import 'ygg-animation/element';
const el = document.createElement('ygg-animation');
for (const n of ['ready', 'complete']) el.addEventListener(n, note(n));
el.addEventListener('error', note('error'));
el.src = '/a.yggab'; el.autoplay = true; el.loop = true; el.label = 'first';
document.getElementById('app').append(el);
window.canvas = () => el.shadowRoot.querySelector('canvas');
window.player = () => el.player;
window.set = (p) => Object.assign(el, p);
window.unmount = () => el.remove();
`);

put('react.js', `${common}
import { createElement as h, createRef, StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { YggAnimation } from 'ygg-animation/react';
let props = { src: '/a.yggab', autoplay: true, loop: true, label: 'first' };
const handle = createRef();
const root = createRoot(document.getElementById('app'));
// New handlers on every render, as inline ones are: they must not start the player over.
const draw = () => flushSync(() => root.render(h(StrictMode, null, h(YggAnimation, { ...props, ref: handle, onReady: note('ready'), onComplete: note('complete'), onError: note('error') }))));
draw();
window.canvas = () => document.querySelector('canvas');
window.player = () => handle.current?.player;
window.set = (p) => { props = { ...props, ...p }; draw(); };
window.unmount = () => root.unmount();
`);

put('vue.js', `${common}
import { createApp, h, reactive, ref } from 'vue';
import { YggAnimation } from 'ygg-animation/vue';
const props = reactive({ src: '/a.yggab', autoplay: true, loop: true, label: 'first' });
const handle = ref();
const app = createApp({ render: () => h(YggAnimation, { ...props, ref: handle, onReady: note('ready'), onComplete: note('complete'), onError: note('error') }) });
app.mount('#app');
window.canvas = () => document.querySelector('canvas');
window.player = () => handle.value?.player;
window.set = (p) => Object.assign(props, p);
window.unmount = () => app.unmount();
`);

put('solid.js', `${common}
import { createComponent, createSignal } from 'solid-js';
import { render } from '@solidjs/web';
import { YggAnimation } from 'ygg-animation/solid';
const [props, setProps] = createSignal({ src: '/a.yggab', autoplay: true, loop: true, label: 'first' });
let controller;
const live = { onController: (c) => (controller = c), onReady: note('ready'), onComplete: note('complete'), onError: note('error') };
for (const k of ['src', 'autoplay', 'loop', 'label', 'speed', 'overrides', 'cache']) Object.defineProperty(live, k, { enumerable: true, get: () => props()[k] });
const dispose = render(() => createComponent(YggAnimation, live), document.getElementById('app'));
window.canvas = () => document.querySelector('canvas');
window.player = () => controller?.player;
window.set = (p) => setProps((old) => ({ ...old, ...p }));
window.unmount = () => dispose();
`);

put('App.svelte', `<script>
  import { ygg } from 'ygg-animation/svelte';
  let controller;
  const note = (n) => () => window.log.push(n);
  let props = $state.raw({ src: '/a.yggab', autoplay: true, loop: true });
  let label = $state('first');
  let shown = $state(true);
  const events = { onController: (c) => (controller = c), onReady: note('ready'), onComplete: note('complete'), onError: note('error') };
  window.canvas = () => document.querySelector('canvas');
  window.player = () => controller?.player;
  window.set = (p) => { if ('label' in p) label = p.label; props = { ...props, ...p }; };
  window.unmount = () => (shown = false);
</script>
{#if shown}<canvas aria-label={label} use:ygg={{ ...props, ...events }} style="width: 100%"></canvas>{/if}
`);
put('svelte.js', `${common}
import { mount } from 'svelte';
import App from './App.svelte';
mount(App, { target: document.getElementById('app') });
`);

// ─── The same five, filling a slot that is inside a precomp ───

writeFileSync(path.join(app, 'public/s.ygga'), JSON.stringify({
  width: 200, height: 100, outPoint: 60,
  layers: [
    { type: 'precomp', name: 'deck', refId: 'deck', position: [20, 10] },
    { type: 'solid', width: 200, height: 100, color: '#101820' },
  ],
  precomps: [{ id: 'deck', layers: [
    { type: 'slot', name: 'card', width: 40, height: 30, position: [30, 20] },
    { type: 'slot', kind: 'gpu', name: 'glow', width: 40, height: 30, position: [100, 20] },
  ] }],
}));
const noGpu = !!process.env.NO_GPU;
const gpu = noGpu ? 'const gpu = {};' : `
import { shaderSlot } from 'ygg-animation';
const gpu = { glow: shaderSlot('@fragment fn fs(in: VertexOut) -> @location(0) vec4f { return vec4f(0.0, 1.0, 0.0, 1.0); }') };
`;
// A button that counts its clicks, filling the box.
const button = `
const button = () => {
  const b = Object.assign(document.createElement('button'), { id: 'card', onclick: () => (b.dataset.n = Number(b.dataset.n) + 1) });
  b.dataset.n = 0;
  b.style.cssText = 'display:block;width:100%;height:100%;border:0;padding:0';
  return b;
};
`;
put('element-slots.js', `${common}${button}${gpu}
import 'ygg-animation/element';
const el = document.createElement('ygg-animation');
el.addEventListener('error', note('error'));
el.src = '/s.ygga'; el.autoplay = true; el.loop = true;
el.append(Object.assign(button(), { slot: 'card' }));
el.gpu = gpu;
document.getElementById('app').append(el);
window.set = (p) => Object.assign(el, p);
window.unmount = () => el.remove();
`);
put('react-slots.js', `${common}${gpu}
import { createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { YggAnimation } from 'ygg-animation/react';
let props = { src: '/s.ygga', autoplay: true, loop: true };
const Card = () => { const [n, setN] = useState(0); return h('button', { id: 'card', 'data-n': n, onClick: () => setN(n + 1), style: { display: 'block', width: '100%', height: '100%', border: 0, padding: 0 } }); };
const root = createRoot(document.getElementById('app'));
const draw = () => root.render(h(YggAnimation, { ...props, gpu, className: 'mine', onError: note('error'), slots: { 'deck/card': h(Card) } }));
draw();
window.set = (p) => { props = { ...props, ...p }; draw(); };
window.unmount = () => root.unmount();
window.extra = () => !!document.querySelector('div.mine');
`);
put('vue-slots.js', `${common}${gpu}
import { createApp, h, reactive, ref } from 'vue';
import { YggAnimation } from 'ygg-animation/vue';
const props = reactive({ src: '/s.ygga', autoplay: true, loop: true });
const Card = { setup() { const n = ref(0); return () => h('button', { id: 'card', 'data-n': n.value, onClick: () => n.value++, style: 'display:block;width:100%;height:100%;border:0;padding:0' }); } };
const app = createApp({ render: () => h(YggAnimation, { ...props, gpu, class: 'mine', onError: note('error') }, { 'deck/card': () => h(Card) }) });
app.mount('#app');
window.set = (p) => Object.assign(props, p);
window.unmount = () => app.unmount();
window.extra = () => !!document.querySelector('div.mine');
`);
put('solid-slots.js', `${common}${button}${gpu}
import { createComponent, createSignal } from 'solid-js';
import { render } from '@solidjs/web';
import { YggAnimation } from 'ygg-animation/solid';
const [src, setSrc] = createSignal('/s.ygga');
const live = { autoplay: true, loop: true, gpu, onError: note('error'), slots: { card: button } };
Object.defineProperty(live, 'src', { enumerable: true, get: () => src() });
const dispose = render(() => createComponent(YggAnimation, live), document.getElementById('app'));
window.set = (p) => setSrc(p.src);
window.unmount = () => dispose();
`);
put('Slots.svelte', `<script>
  import { ygg } from 'ygg-animation/svelte';
  import { shaderSlot } from 'ygg-animation';
  const gpu = ${noGpu ? '{}' : "{ glow: shaderSlot('@fragment fn fs(in: VertexOut) -> @location(0) vec4f { return vec4f(0.0, 1.0, 0.0, 1.0); }') }"};
  let src = $state('/s.ygga');
  let shown = $state(true);
  let n = $state(0);
  window.set = (p) => (src = p.src);
  window.unmount = () => (shown = false);
</script>
{#if shown}<div use:ygg={{ src, gpu, autoplay: true, loop: true, onError: () => window.log.push('error') }}>
  <div data-slot="card" style="width: 100%; height: 100%"><button id="card" data-n={n} onclick={() => n++} style="display:block;width:100%;height:100%;border:0;padding:0" aria-label="card"></button></div>
</div>{/if}
`);
put('svelte-slots.js', `${common}
import { mount } from 'svelte';
import App from './Slots.svelte';
mount(App, { target: document.getElementById('app') });
`);

const NAMES = ['element', 'react', 'vue', 'solid', 'svelte'];
const SLOTTED = NAMES.map((n) => `${n}-slots`);
for (const n of [...NAMES, ...SLOTTED]) put(`${n}.html`, `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><div id="app" style="width:300px"></div><script type="module" src="./${n}.js"></script>`);

const svelte = {
  name: 'svelte-compile',
  transform: (code, id) => (id.endsWith('.svelte') ? compile(code, { filename: id, css: 'injected' }).js : null),
};
const config = {
  root: app,
  configFile: false,
  logLevel: 'error',
  plugins: [svelte],
  resolve: { conditions: ['browser', 'module', 'import', 'default'] },
  define: { __VUE_OPTIONS_API__: false, __VUE_PROD_DEVTOOLS__: false, __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: false },
  build: { outDir: path.join(app, 'dist'), emptyOutDir: true, rollupOptions: { input: Object.fromEntries([...NAMES, ...SLOTTED].map((n) => [n, path.join(app, `${n}.html`)])) } },
};
await build(config);
const server = await preview({ ...config, preview: { port: 5199, strictPort: true } });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox', ...(noGpu ? [] : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'])],
});
let failed = 0;
for (const name of NAMES) {
  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') problems.push(m.text()); });
  const check = (what, ok) => { if (!ok) { failed++; console.log(`  FAIL ${name}: ${what}`); } };
  const wait = (fn) => page.waitForFunction(fn, { timeout: 5000 }).then(() => true, () => false);
  await page.goto(`http://localhost:5199/${name}.html`);

  check('loads and says ready', await wait(() => window.log.includes('ready')));
  check('has a player that is playing', await wait(() => window.player()?.playing));
  check('draws something', await page.evaluate(() => {
    const c = window.canvas();
    const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d');
    copy.drawImage(c, 0, 0);
    return c.width > 0 && copy.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  }));
  check('labels the canvas', await page.evaluate(() => window.canvas().getAttribute('aria-label') === 'first'));

  await page.evaluate(() => { window.first = window.player(); window.set({ speed: 3, loop: 2, label: 'second' }); });
  check('applies speed and loop to the same player', await wait(() => window.player() === window.first && window.first.speed === 3 && window.first.loop === 2));
  check('updates the label', await wait(() => window.canvas().getAttribute('aria-label') === 'second'));

  await page.evaluate(() => window.set({ src: '/b.yggab' }));
  check('a new src makes a new player', await wait(() => window.player() && window.player() !== window.first));
  check('the new player says ready', await wait(() => window.log.filter((n) => n === 'ready').length === 2));

  await page.evaluate(() => window.set({ loop: false, speed: 40 }));
  check('plays once and completes', await wait(() => window.log.includes('complete')));

  await page.evaluate(() => window.set({ src: '/missing.yggab' }));
  check('reports a failed load', await wait(() => window.log.includes('error')));

  await page.evaluate(() => window.set({ src: '/a.yggab', loop: true, speed: 1 }));
  await wait(() => window.player()?.playing);
  await page.evaluate(() => { window.last = window.player(); window.unmount(); });
  check('unmounting stops the player', await wait(() => window.last && !window.last.playing));

  // The 404 above is expected.
  const unexpected = problems.filter((p) => !p.includes('404'));
  check(`no errors or warnings (${unexpected.join(' | ').slice(0, 300)})`, unexpected.length === 0);
  console.log(`${name}: checked`);
  await page.close();
}
for (const name of SLOTTED) {
  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') problems.push(m.text()); });
  const check = (what, ok) => { if (!ok) { failed++; console.log(`  FAIL ${name}: ${what}`); } };
  const wait = (fn) => page.waitForFunction(fn, { timeout: 5000 }).then(() => true, () => false);
  await page.goto(`http://localhost:5199/${name}.html`);

  // Where the box is: the composition is shown 1.5x, and the slot is at (50, 30) in it, 40 x 30.
  const placed = () => {
    const b = document.getElementById('card');
    if (!b || !b.checkVisibility({ visibilityProperty: true })) return false;
    const r = b.getBoundingClientRect();
    const app = document.getElementById('app').getBoundingClientRect();
    return Math.abs(r.x - app.x - 75) < 1 && Math.abs(r.y - app.y - 45) < 1 && Math.abs(r.width - 60) < 1 && Math.abs(r.height - 45) < 1;
  };
  const click = async () => {
    const r = await page.evaluate(() => document.getElementById('card').getBoundingClientRect().toJSON());
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  };
  const clicked = (n) => page.waitForFunction((n) => document.getElementById('card')?.dataset.n === n, { timeout: 5000 }, n).then(() => true, () => false);

  // The GPU slot's box is at (120, 30) in the composition: look at its middle.
  const glowing = async () => {
    for (let tries = 0; tries < 50; tries++) {
      const at = await page.evaluate(() => document.getElementById('app').getBoundingClientRect().toJSON());
      const shot = await page.screenshot({ clip: { x: at.x + 210, y: at.y + 67, width: 1, height: 1 }, encoding: 'base64' });
      const [r, g] = await page.evaluate(async (s) => {
        const c = new OffscreenCanvas(1, 1).getContext('2d');
        c.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()), 0, 0);
        return [...c.getImageData(0, 0, 1, 1).data];
      }, shot);
      if (g > 240 && r < 20) return true;
      await new Promise((done) => setTimeout(done, 100));
    }
    return false;
  };
  check('shows the content in its box', await wait(placed));
  if (!noGpu) check('draws the GPU slot', await glowing());
  await click();
  check('the content is clickable', await clicked('1'));
  if (name === 'vue-slots') check('class goes to the element', await page.evaluate(() => window.extra()));

  await page.evaluate(() => window.set({ src: '/a.yggab' }));
  check('a file without the slot hides the content', await wait(() => !document.getElementById('card')?.checkVisibility({ visibilityProperty: true })));
  await page.evaluate(() => window.set({ src: '/s.ygga' }));
  check('and it comes back with the slot', await wait(placed));
  if (!noGpu) check('and so does the GPU slot', await glowing());
  await page.evaluate(() => (window.before = Number(document.getElementById('card').dataset.n)));
  await click();
  check('still clickable', await wait(() => Number(document.getElementById('card').dataset.n) === window.before + 1));

  await page.evaluate(() => window.unmount());
  check('unmounting removes it', await wait(() => !document.getElementById('card')));
  check(`no errors or warnings (${problems.join(' | ').slice(0, 300)})`, problems.length === 0);
  check('no load errors', await page.evaluate(() => !window.log.includes('error')));
  console.log(`${name}: checked`);
  await page.close();
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(failed ? `${failed} failed` : 'all bindings pass');
process.exit(failed ? 1 : 0);
