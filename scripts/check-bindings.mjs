// The <ygg-animation> element and the Vue, Solid and Svelte bindings in a real browser, from the
// built package (`npm run build` first): each draws, follows changed props, and cleans up.
//   node scripts/check-bindings.mjs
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

const NAMES = ['element', 'vue', 'solid', 'svelte'];
for (const n of NAMES) put(`${n}.html`, `<!doctype html><meta charset="utf-8"><div id="app" style="width:300px"></div><script type="module" src="./${n}.js"></script>`);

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
  build: { outDir: path.join(app, 'dist'), emptyOutDir: true, rollupOptions: { input: Object.fromEntries(NAMES.map((n) => [n, path.join(app, `${n}.html`)])) } },
};
await build(config);
const server = await preview({ ...config, preview: { port: 5199, strictPort: true } });

const browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', headless: true });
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
await browser.close();
await new Promise((r) => server.httpServer.close(r));
console.log(failed ? `${failed} failed` : 'all bindings pass');
process.exit(failed ? 1 : 0);
