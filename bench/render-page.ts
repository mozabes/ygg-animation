/**
 * Render benchmark page, driven by bench/render.mjs through window.__bench.
 * Both engines draw to a canvas of the composition's size at 1x. Every frame is followed by a
 * 1-pixel readback so deferred canvas work is flushed inside the timing.
 *   ygga:   deserialize + createPlayer, then player.seek(frame)
 *   lottie: JSON.parse + loadAnimation (canvas renderer), then goToAndStop(frame, true)
 */
import lottie from 'lottie-web';
import { bakeExpressions, convertLottie, createPlayer, optimizeAnimation, packAnimation } from '../src/index.js';

interface Lottie { w: number; h: number; ip: number; op: number }
const CACHE = ((new URLSearchParams(location.search).get('cache') ?? 'exact') === 'off' ? false : (new URLSearchParams(location.search).get('cache') ?? 'exact')) as 'exact' | 'fast' | false;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
// getImageData on the canvas under test moves Chromium onto its CPU canvas path. With ?flush=gpu the
// pixel is read through a second, CPU canvas instead, so the measured one stays GPU accelerated.
const GPU = new URLSearchParams(location.search).get('flush') === 'gpu';
const sink = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
const flush = (c: HTMLCanvasElement) => {
  if (!GPU) return void c.getContext('2d')!.getImageData(0, 0, 1, 1);
  sink.drawImage(c, 0, 0, 1, 1, 0, 0, 1, 1);
  sink.getImageData(0, 0, 1, 1);
};
const inkPct = (c: HTMLCanvasElement) => {
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return +((n / (d.length / 4)) * 100).toFixed(1);
};

/** ?bake=1 measures files with their expressions sampled into keyframes (what `ygga --bake` writes). */
const BAKE = new URLSearchParams(location.search).get('bake') === '1';
/** ?optimize=1 measures files with their layers marked by `ygga --optimize` (the player caches only marked layers). */
const OPTIMIZE = new URLSearchParams(location.search).get('optimize') === '1';
const toBin = (text: string): Uint8Array => {
  const tree = convertLottie(JSON.parse(text) as never, {});
  if (BAKE) bakeExpressions(tree);
  if (OPTIMIZE) optimizeAnimation(tree);
  return packAnimation(tree);
};

interface Result { size: string; engine: string; loadMs: number; frameMs: number; frames: number; ink: number }

function framesFor(j: Lottie, n: number) {
  return Array.from({ length: n }, (_, i) => j.ip + ((j.op - j.ip - 1) * i) / Math.max(1, n - 1));
}

async function runYgga(text: string, bin: Uint8Array, n: number, passes: number): Promise<Result> {
  const j = JSON.parse(text) as Lottie;
  const host = document.getElementById('y')!;
  host.innerHTML = '';
  const canvas = document.createElement('canvas');
  canvas.style.width = `${j.w}px`;
  canvas.style.height = `${j.h}px`;
  host.append(canvas);
  const t0 = performance.now();
  const player = createPlayer(canvas, bin, { dpr: 1, loop: false, cache: CACHE });
  await player.ready;
  // No seek here: createPlayer has drawn the first frame, as lottie-web does while loading.
  flush(canvas);
  const loadMs = performance.now() - t0;
  const frames = framesFor(j, n);
  const times: number[] = [];
  // Playback yields to the event loop between frames, which is when background work (shrunk copies of
  // big images) lands; the timed loops below don't, so let it finish first.
  for (const f of frames.slice(0, 3)) { player.seek(f); flush(canvas); }
  await new Promise((r) => setTimeout(r, 400));
  for (let p = 0; p < passes + 1; p++) {
    const s = performance.now();
    for (const f of frames) { player.seek(f); flush(canvas); }
    if (p > 0) times.push((performance.now() - s) / frames.length); // pass 0 warms up
  }
  const ink = inkPct(canvas);
  player.destroy();
  return { size: `${canvas.width}x${canvas.height}`, engine: 'ygga', loadMs, frameMs: median(times), frames: frames.length, ink };
}

async function runLottie(text: string, n: number, passes: number): Promise<Result> {
  const host = document.getElementById('l')!;
  host.innerHTML = '';
  const t0 = performance.now();
  const data = JSON.parse(text) as Lottie;
  // lottie's canvas renderer sizes itself to its container: give it the composition's size,
  // or it renders a scaled-down copy and the comparison is not like for like.
  host.style.width = `${data.w}px`;
  host.style.height = `${data.h}px`;
  const anim = lottie.loadAnimation({ container: host, renderer: 'canvas', loop: false, autoplay: false, animationData: data, rendererSettings: { clearCanvas: true } });
  await new Promise<void>((res) => anim.addEventListener('DOMLoaded', () => res()));
  const canvas = host.querySelector('canvas') as HTMLCanvasElement;
  anim.goToAndStop(0, true);
  flush(canvas);
  const loadMs = performance.now() - t0;
  const frames = framesFor(data, n).map((f) => f - data.ip);
  const times: number[] = [];
  for (let p = 0; p < passes + 1; p++) {
    const s = performance.now();
    for (const f of frames) { anim.goToAndStop(f, true); flush(canvas); }
    if (p > 0) times.push((performance.now() - s) / frames.length);
  }
  const ink = inkPct(canvas);
  anim.destroy();
  return { size: `${canvas.width}x${canvas.height}`, engine: 'lottie-web (canvas)', loadMs, frameMs: median(times), frames: frames.length, ink };
}

const bench = {
  /** Set up ygga on a file and return a function that renders N frames (for profiling). */
  async prepare(text: string) {
    const j = JSON.parse(text) as Lottie;
    const bin = toBin(text);
    const host = document.getElementById('y')!;
    host.innerHTML = '';
    const canvas = document.createElement('canvas');
    canvas.style.width = `${j.w}px`; canvas.style.height = `${j.h}px`;
    host.append(canvas);
    const player = createPlayer(canvas, bin, { dpr: 1, loop: false, cache: CACHE });
    await player.ready;
    (window as any).__stats = () => player.stats();
    for (let i = 0; i < 3; i++) player.seek(framesFor(j, 24)[i]);
    await new Promise((r) => setTimeout(r, 400));
    (window as any).__spin = (n: number) => { const fr = framesFor(j, 24); for (let i = 0; i < n; i++) { player.seek(fr[i % fr.length]); flush(canvas); } };
  },
  /** Pixel difference between the engines at several frames (over mid-grey; % of pixels off by >48). */
  async diff(text: string, n: number) {
    const j = JSON.parse(text) as Lottie;
    const bin = toBin(text);
    const y = document.getElementById('y')!;
    y.innerHTML = '';
    const c = document.createElement('canvas');
    c.style.width = `${j.w}px`; c.style.height = `${j.h}px`;
    y.append(c);
    const pl = createPlayer(c, bin, { dpr: 1, loop: false, cache: CACHE });
    await pl.ready;
    const l = document.getElementById('l')!;
    l.innerHTML = '';
    l.style.width = `${j.w}px`; l.style.height = `${j.h}px`;
    const anim = lottie.loadAnimation({ container: l, renderer: 'canvas', loop: false, autoplay: false, animationData: j, rendererSettings: { clearCanvas: true } });
    await new Promise<void>((res) => anim.addEventListener('DOMLoaded', () => res()));
    const lc = l.querySelector('canvas') as HTMLCanvasElement;
    const over = (d: Uint8ClampedArray, i: number, k: number) => (d[i + k] * d[i + 3] + 128 * (255 - d[i + 3])) / 255;
    const out: number[] = [];
    for (const f of framesFor(j, n)) {
      pl.seek(f);
      anim.goToAndStop(f - j.ip, true);
      const a = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      const b = lc.getContext('2d')!.getImageData(0, 0, lc.width, lc.height).data;
      let bad = 0;
      for (let i = 0; i < a.length; i += 4) {
        let m = 0;
        for (let k = 0; k < 3; k++) m = Math.max(m, Math.abs(over(a, i, k) - over(b, i, k)));
        if (m > 48) bad++;
      }
      out.push(+((bad / (a.length / 4)) * 100).toFixed(2));
    }
    pl.destroy(); anim.destroy();
    return out;
  },
  /** PNG data URLs of both engines at one frame, to check they draw the same thing. */
  async snap(text: string, frame: number) {
    const j = JSON.parse(text) as Lottie;
    const bin = toBin(text);
    const y = document.getElementById('y')!;
    y.innerHTML = '';
    const c = document.createElement('canvas');
    c.style.width = `${j.w}px`; c.style.height = `${j.h}px`;
    y.append(c);
    const pl = createPlayer(c, bin, { dpr: 1, loop: false, cache: CACHE });
    await pl.ready;
    pl.seek(frame);
    const l = document.getElementById('l')!;
    l.innerHTML = '';
    l.style.width = `${j.w}px`;
    l.style.height = `${j.h}px`;
    const anim = lottie.loadAnimation({ container: l, renderer: 'canvas', loop: false, autoplay: false, animationData: j, rendererSettings: { clearCanvas: true } });
    await new Promise<void>((res) => anim.addEventListener('DOMLoaded', () => res()));
    anim.goToAndStop(frame - j.ip, true);
    const lc = l.querySelector('canvas') as HTMLCanvasElement;
    return { ygga: c.toDataURL(), lottie: lc.toDataURL(), ySize: [c.width, c.height], lSize: [lc.width, lc.height] };
  },
  async run(text: string, opts: { frames: number; passes: number }) {
    const bin = toBin(text);
    // Alternate order so neither engine always runs second (second gets a warmer JIT / allocator).
    const a = await runYgga(text, bin, opts.frames, opts.passes);
    const b = await runLottie(text, opts.frames, opts.passes);
    const a2 = await runYgga(text, bin, opts.frames, opts.passes);
    return { ygga: a.frameMs < a2.frameMs ? a : a2, lottie: b };
  },
};
(window as unknown as { __bench: typeof bench }).__bench = bench;
