/**
 * Dev harness: plays a sample with ygg-animation next to lottie-web (svg renderer, the
 * reference) and measures the pixel difference at a frame. Also drives scripts/compare.mjs
 * through window.__ygg.
 */
import lottie, { type AnimationItem } from 'lottie-web';
import { convertLottieToYgganim, createPlayer, deserialize, type YggPlayer } from '../src/index.js';
import * as lib from '../src/index.js';

const samples = import.meta.glob('../samples/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const names = Object.keys(samples).map((p) => p.replace(/^.*\/(.*)\.json$/, '$1')).sort();
const adHoc = new Map<string, unknown>();
const byName = (n: string) => (adHoc.get(n) ?? samples[`../samples/${n}.json`]) as { w: number; h: number; ip: number; op: number; fr: number };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const select = $<HTMLSelectElement>('sample');
const yggCanvas = $<HTMLCanvasElement>('ygg');
const lottieBox = $<HTMLDivElement>('lottie');
const diffView = $<HTMLCanvasElement>('diffview');
const scrub = $<HTMLInputElement>('scrub');
const frameLabel = $<HTMLSpanElement>('frame');
const stats = $<HTMLSpanElement>('stats');

let player: YggPlayer | null = null;
let ref: AnimationItem | null = null;
let current = '';

for (const n of names) select.add(new Option(n, n));

function load(name: string) {
  current = name;
  // Before lottie-web loads: it bakes the full page URL into its mask / clip references.
  // (A query string, not a hash, which would end up inside those references.)
  history.replaceState(null, '', `?s=${name}`);
  const json = structuredClone(byName(name));
  player?.destroy();
  ref?.destroy();
  lottieBox.innerHTML = '';
  for (const el of [yggCanvas, lottieBox, diffView]) {
    el.style.width = `${json.w}px`;
    el.style.height = `${json.h}px`;
  }
  yggCanvas.width = yggCanvas.height = 0;
  // A wide filter region: lottie-web's default is the layer's own box, which cuts off drop shadows.
  ref = lottie.loadAnimation({ container: lottieBox, renderer: 'svg', loop: false, autoplay: false, animationData: structuredClone(json), rendererSettings: { filterSize: { width: '300%', height: '300%', x: '-100%', y: '-100%' } } });
  // ?optimize=1 marks layers as `ygga --optimize` would; ?optimize=all marks every layer it may (cost aside),
  // so check-cache exercises the cache on small samples too.
  const params = new URLSearchParams(location.search);
  const optimize = params.get('optimize');
  const bytes = optimize === '1' || optimize === 'all'
    ? (() => {
        const tree = lib.convertLottie(json as never);
        lib.optimizeAnimation(tree, { margin: optimize === 'all' ? 0 : undefined });
        return lib.packAnimation(tree);
      })()
    : convertLottieToYgganim(json as never);
  player = createPlayer(yggCanvas, bytes, { loop: true, dpr: 1, cache: (new URLSearchParams(location.search).get('cache') ?? 'exact') === 'off' ? false : ((new URLSearchParams(location.search).get('cache') ?? 'exact') as 'exact' | 'fast') });
  scrub.min = String(json.ip);
  scrub.max = String(json.op);
  player.onFrame = (f) => {
    scrub.value = String(f);
    frameLabel.textContent = `${f.toFixed(2)} / ${json.op}`;
    ref?.goToAndStop(f - json.ip, true);
  };
  player.play();
  $('play').textContent = 'Pause';
}

/** Rasterize lottie-web's SVG at its current frame. */
async function rasterizeSvg(w: number, h: number): Promise<ImageData> {
  const svg = lottieBox.querySelector('svg')!;
  let markup = new XMLSerializer().serializeToString(svg);
  // lottie-web writes mask / clip references as absolute URLs; make them local to the image.
  markup = markup.split(location.href).join('');
  if (!markup.includes('xmlns=')) markup = markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const img = new Image(w, h);
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await img.decode();
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

/** Render both players at `frame` (1x) and compare, composited over mid-grey. */
async function compare(name: string, frame: number, show = false) {
  if (name !== current) load(name);
  const json = byName(name);
  const { w, h } = json;
  await player!.ready;
  player!.pause();
  // Play up to the frame the way playback does: bindings, caches and expressions keep state from
  // the frames before it, and a cold read hides bugs there.
  for (const f of [frame - 2, frame - 1]) if (f >= json.ip) player!.seek(f);
  player!.seek(frame);
  ref!.goToAndStop(frame - json.ip, true);
  const a = yggCanvas.getContext('2d')!.getImageData(0, 0, w, h);
  const b = await rasterizeSvg(w, h);
  const over = (d: Uint8ClampedArray, i: number, c: number) => (d[i + c] * d[i + 3] + 128 * (255 - d[i + 3])) / 255;
  let sum = 0;
  let bad = 0;
  let maxDiff = 0;
  const out = new ImageData(w, h);
  for (let i = 0; i < a.data.length; i += 4) {
    let m = 0;
    for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(over(a.data, i, c) - over(b.data, i, c)));
    sum += m;
    if (m > 48) bad++;
    if (m > maxDiff) maxDiff = m;
    out.data[i] = out.data[i + 1] = out.data[i + 2] = Math.min(255, m * 3);
    out.data[i + 3] = 255;
  }
  const px = w * h;
  const result = { name, frame, meanDiff: +(sum / px).toFixed(3), badPct: +((bad / px) * 100).toFixed(3), maxDiff: Math.round(maxDiff) };
  if (show) {
    diffView.width = w;
    diffView.height = h;
    diffView.getContext('2d')!.putImageData(out, 0, 0);
    stats.textContent = `mean ${result.meanDiff} · ${result.badPct}% px off by >48 · max ${result.maxDiff}`;
  }
  return result;
}

/** Play up to `frame` the way playback does and return what the player drew. */
async function drawAt(name: string, frame: number) {
  if (name !== current) load(name);
  const json = byName(name);
  await player!.ready;
  player!.pause();
  for (const f of [frame - 2, frame - 1]) if (f >= json.ip) player!.seek(f);
  player!.seek(frame);
  return yggCanvas.getContext('2d')!.getImageData(0, 0, json.w, json.h);
}

/** The player's picture as a PNG, for a golden file. */
async function golden(name: string, frame: number): Promise<string> {
  const img = await drawAt(name, frame);
  const c = new OffscreenCanvas(img.width, img.height);
  c.getContext('2d')!.putImageData(img, 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** How far the player's picture is from a golden PNG (same measure as `compare`). */
async function goldenDiff(name: string, frame: number, png: string) {
  const a = await drawAt(name, frame);
  const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
  const c = new OffscreenCanvas(a.width, a.height);
  const cx = c.getContext('2d')!;
  cx.drawImage(bmp, 0, 0);
  const b = cx.getImageData(0, 0, a.width, a.height);
  if (bmp.width !== a.width || bmp.height !== a.height) return { size: false, meanDiff: 255, badPct: 100 };
  const over = (d: Uint8ClampedArray, i: number, k: number) => (d[i + k] * d[i + 3] + 128 * (255 - d[i + 3])) / 255;
  let sum = 0;
  let bad = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let m = 0;
    for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(over(a.data, i, k) - over(b.data, i, k)));
    sum += m;
    if (m > 48) bad++;
  }
  const px = a.width * a.height;
  return { size: true, meanDiff: +(sum / px).toFixed(4), badPct: +((bad / px) * 100).toFixed(4) };
}

select.onchange = () => load(select.value);
$('play').onclick = () => {
  if (!player) return;
  if (player.playing) player.pause();
  else player.play();
  $('play').textContent = player.playing ? 'Pause' : 'Play';
};
scrub.oninput = () => player?.seek(parseFloat(scrub.value));
$('diff').onclick = () => void compare(current, player!.currentFrame, true);

declare global {
  interface Window {
    __ygg: { names: string[]; golden: typeof golden; goldenDiff: typeof goldenDiff; compare: typeof compare; compareJson: (json: unknown, frame: number, show?: boolean) => ReturnType<typeof compare>; meta: (n: string) => unknown; deserialize: typeof deserialize; player: () => typeof player; raw: () => number[]; lottie: () => typeof ref; pixels: () => number };
  }
}
/** Compare an arbitrary Lottie JSON (for bisecting a sample down to one layer). */
async function compareJson(json: unknown, frame: number, show = false) {
  const name = `adhoc-${adHoc.size}`;
  adHoc.set(name, json);
  current = '';
  return compare(name, frame, show);
}
window.__ygg = { names, golden, goldenDiff, compare, compareJson, meta: byName, deserialize, player: () => player, raw: () => Array.from(yggCanvas.getContext('2d')!.getImageData(0, 0, yggCanvas.width, yggCanvas.height).data), lottie: () => ref, pixels: () => { const c = yggCanvas.getContext('2d')!; const d = c.getImageData(0, 0, yggCanvas.width, yggCanvas.height).data; let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]) | 0; return h; } };
(window as unknown as { __lottie: typeof lottie }).__lottie = lottie;

const wanted = new URLSearchParams(location.search).get('s') ?? '';
const initial = names.includes(wanted) ? wanted : names[0];
select.value = initial;
load(initial);
(window as unknown as { __yggLib: typeof lib }).__yggLib = lib;
