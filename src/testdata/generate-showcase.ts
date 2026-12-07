/**
 * The showcase scenes: our own animations, from light to heavy, used on the site's home page and as
 * the benchmark corpus (`npm run bench:render`). Deterministic. Writes samples/showcase/*.json
 * (the form the comparison tools read) and the .yggab each converts to.
 * Run: npx tsx src/testdata/generate-showcase.ts
 */
import { snapPaths } from './grid.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertLottieToYgganim } from '../convert/lottie-converter.js';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../samples/showcase');

// ─── Lottie building blocks ──────────────────────────────────────────────

type Json = Record<string, unknown>;
const st = (k: unknown) => ({ a: 0, k });
const an = (k: unknown[]) => ({ a: 1, k });
const ease = { o: { x: [0.4], y: [0] }, i: { x: [0.6], y: [1] } };
const lin = { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } };
const kf = (t: number, s: number | number[], e: Json = ease): Json => ({ t, s: Array.isArray(s) ? s : [s], ...e });
const last = (t: number, s: number | number[]): Json => ({ t, s: Array.isArray(s) ? s : [s] });
/** A value that loops: keys at 0, mid and the end, back to the start. */
const loop = (op: number, a: number | number[], b: number | number[], e: Json = ease) => an([kf(0, a, e), kf(op / 2, b, e), last(op, a)]);
const spin = (op: number, turns = 1) => an([kf(0, 0, lin), last(op, 360 * turns)]);

const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const tr = (o: { p?: unknown; a?: unknown; s?: unknown; r?: unknown; o?: unknown } = {}): Json => ({
  ty: 'tr', p: o.p ?? st([0, 0]), a: o.a ?? st([0, 0]), s: o.s ?? st([100, 100]), r: o.r ?? st(0), o: o.o ?? st(100), sk: st(0), sa: st(0),
});
const ks = (o: Parameters<typeof tr>[0] = {}): Json => {
  const t = tr(o);
  delete t.ty;
  return t;
};
const gr = (items: Json[], o: Parameters<typeof tr>[0] = {}): Json => ({ ty: 'gr', it: [...items, tr(o)] });
const rc = (p: number[], s: number[], r = 0): Json => ({ ty: 'rc', d: 1, p: st(p), s: st(s), r: st(r) });
const el = (p: number[], s: number[]): Json => ({ ty: 'el', d: 1, p: st(p), s: st(s) });
const sh = (v: number[][], c = true): Json => ({
  ty: 'sh', ks: st({ v, i: v.map(() => [0, 0]), o: v.map(() => [0, 0]), c }),
});
const fl = (c: string, o = 100): Json => ({ ty: 'fl', c: st([...hex(c), 1]), o: st(o), r: 1 });
const sk = (c: string, w: number, o = 100): Json => ({ ty: 'st', c: st([...hex(c), 1]), o: st(o), w: st(w), lc: 2, lj: 2 });
const tm = (s: unknown, e: unknown, o: unknown = st(0)): Json => ({ ty: 'tm', s, e, o, m: 1 });
/** Linear gradient fill from (x0, y0) to (x1, y1); stops are [position, color]. */
/** `copies` copies of the shapes above it, each moved by `step`. */
const rp = (copies: number, step: number[]): Json => ({
  ty: 'rp', c: st(copies), o: st(0), m: 1,
  tr: { ty: 'tr', p: st(step), a: st([0, 0]), s: st([100, 100]), r: st(0), so: st(100), eo: st(100) },
});
const gf = (x0: number, y0: number, x1: number, y1: number, stops: [number, string][]): Json => ({
  ty: 'gf', o: st(100), r: 1, t: 1, s: st([x0, y0]), e: st([x1, y1]),
  g: { p: stops.length, k: st(stops.flatMap(([p, c]) => [p, ...hex(c)])) },
});

/** A small deterministic random sequence, so the files never change between runs. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Scene {
  layers: Json[] = [];
  private n = 1;
  constructor(readonly name: string, readonly w: number, readonly h: number, readonly op: number) {}
  /** Add a layer (the first added is the bottom one) and return its index. */
  add(base: Json): number {
    const ind = this.n++;
    this.layers.unshift({ ddd: 0, ind, nm: `${base.nm ?? 'layer'} ${ind}`, ip: 0, op: this.op, st: 0, sr: 1, ...base });
    return ind;
  }
  shape(shapes: Json[], o: Parameters<typeof ks>[0] = {}, extra: Json = {}) {
    return this.add({ ty: 4, ks: ks(o), shapes, ...extra });
  }
  nul(o: Parameters<typeof ks>[0] = {}, extra: Json = {}) {
    return this.add({ ty: 3, ks: ks(o), ...extra });
  }
  solid(color: string) {
    return this.add({ ty: 1, nm: 'background', sw: this.w, sh: this.h, sc: color, ks: ks() });
  }
  json(): Json {
    return { v: '5.7.0', nm: this.name, fr: 30, ip: 0, op: this.op, w: this.w, h: this.h, ddd: 0, assets: [], layers: this.layers };
  }
}

// ─── Scenes ──────────────────────────────────────────────────────────────

/** Light: a ring that draws itself while eight dots pulse in turn. */
function loader(): Json {
  const s = new Scene('loader', 320, 320, 90);
  s.solid('#10131f');
  s.shape([gr([el([0, 0], [180, 180]), sk('#ffffff', 10, 12)])], { p: st([160, 160]) });
  s.shape([gr([el([0, 0], [180, 180]), sk('#ff6a3d', 10), tm(an([kf(0, 0), kf(45, 55), last(90, 0)]), an([kf(0, 20), kf(45, 100), last(90, 20)]))])], { p: st([160, 160]), r: spin(90) });
  const dots: Json[] = [];
  for (let i = 0; i < 8; i++) {
    const d = i * 8; // each dot pulses a little after the one before it
    const keys = [d > 0 && kf(0, [40, 40]), d > 0 && kf(d, [40, 40]), kf(d + 8, [130, 130]), kf(d + 24, [40, 40]), last(90, [40, 40])].filter(Boolean) as Json[];
    dots.push(gr([el([0, -62], [14, 14]), fl(i % 2 ? '#ffd166' : '#ff6a3d')], { r: st(i * 45), s: an(keys) }));
  }
  s.shape(dots, { p: st([160, 160]) });
  return s.json();
}

/** Light-medium: planets and moons on nested parents. */
function orbits(): Json {
  const s = new Scene('orbits', 400, 400, 180);
  s.solid('#0b0e1c');
  const c: [number, number] = [200, 200];
  for (const r of [70, 115, 160]) s.shape([gr([el([0, 0], [r * 2, r * 2]), sk('#ffffff', 1.5, 14)])], { p: st(c) });
  const planets: [number, string, number, number, number][] = [[70, '#5ec8ff', 14, 1, 0], [115, '#ff6a3d', 18, 2, 0], [160, '#ffd166', 12, 3, 1]];
  planets.forEach(([r, col, size, turns, withMoon]) => {
    const arm = s.nul({ p: st(c), r: spin(180, turns) });
    const planet = s.shape([gr([el([0, 0], [size * 2, size * 2]), fl(col)])], { p: st([r, 0]) }, { parent: arm });
    if (withMoon) {
      const moonArm = s.nul({ p: st([0, 0]), r: spin(180, -4) }, { parent: planet });
      s.shape([gr([el([0, 0], [10, 10]), fl('#e8e8f0')])], { p: st([26, 0]) }, { parent: moonArm });
    }
  });
  s.shape([
    gr([el([0, 0], [92, 92]), gf(-30, -30, 30, 30, [[0, '#fff1b8'], [1, '#ff9d2e']])], { s: loop(180, [100, 100], [108, 108]) }),
    gr([el([0, 0], [140, 140]), fl('#ffb347', 18)], { s: loop(180, [100, 100], [120, 120]) }),
  ], { p: st(c) });
  return s.json();
}

/** Medium: ribbons of morphing gradient light over a starfield. */
function aurora(): Json {
  const s = new Scene('aurora', 480, 300, 180);
  s.shape([gr([rc([240, 150], [480, 300]), gf(240, 0, 240, 300, [[0, '#050816'], [1, '#16264a']])])]);
  const r = rng(7);
  const stars: Json[] = [];
  for (let i = 0; i < 70; i++) {
    const x = r() * 480, y = r() * 190, d = 1 + r() * 1.6;
    const animated = i % 3 === 0;
    stars.push(gr([el([x, y], [d, d]), fl('#ffffff')], animated ? { o: an([kf(0, 30), kf(30 + Math.floor(r() * 100), 100), last(180, 30)]) } : { o: st(40 + r() * 60) }));
  }
  s.shape(stars);
  const bands: [string, string, number, number][] = [['#2cffb0', '#0b6e8a', 150, 0], ['#7a5cff', '#1a8fbf', 120, 60], ['#2cffb0', '#4a2cc4', 175, 120]];
  bands.forEach(([a, b, y, shift]) => {
    const wave = (phase: number) => {
      const v: number[][] = [];
      for (let i = 0; i <= 8; i++) v.push([i * 60 - 0, y - 55 - 28 * Math.sin(i * 0.9 + phase)]);
      for (let i = 8; i >= 0; i--) v.push([i * 60, y + 25 - 18 * Math.sin(i * 0.9 + phase + 0.7)]);
      return v;
    };
    const path = (v: number[][]) => ({ v, i: v.map(() => [0, 0]), o: v.map(() => [0, 0]), c: true });
    s.add({
      ty: 4, nm: 'ribbon', bm: 2, ks: ks({ o: st(85) }),
      shapes: [gr([
        { ty: 'sh', ks: an([
          { t: 0, s: [path(wave(shift / 20))], ...ease },
          { t: 90, s: [path(wave(shift / 20 + 2.4))], ...ease },
          { t: 180, s: [path(wave(shift / 20))] },
        ]) },
        gf(0, y - 70, 0, y + 30, [[0, a], [1, b]]),
      ])],
    });
  });
  return s.json();
}

/** Heavy and all moving: 360 shapes drifting on their own loops. */
function swarm(): Json {
  const s = new Scene('swarm', 520, 520, 180);
  s.solid('#0d1020');
  const r = rng(21);
  const colors = ['#ff6a3d', '#ffd166', '#5ec8ff', '#9b7bff', '#3ddc97', '#ff7eb6'];
  for (let i = 0; i < 360; i++) {
    const cx = 40 + r() * 440, cy = 40 + r() * 440, rad = 18 + r() * 70, size = 5 + r() * 15;
    const ang = r() * Math.PI * 2;
    const at = (t: number) => [cx + Math.cos(ang + t * Math.PI * 2) * rad, cy + Math.sin(ang + t * Math.PI * 2) * rad];
    const kind = i % 3;
    const col = colors[i % colors.length];
    const body = kind === 0 ? el([0, 0], [size, size]) : kind === 1 ? rc([0, 0], [size, size], 3) : sh([[0, -size / 2], [size / 2, size / 2], [-size / 2, size / 2]]);
    s.shape([gr([body, fl(col, 90)], { r: spin(180, kind === 2 ? 2 : 0) })], {
      p: an([0, 1, 2, 3, 4].map((q) => (q === 4 ? last(180, at(1)) : kf(q * 45, at(q / 4), lin)))),
      s: loop(180, [100, 100], [60 + r() * 120, 60 + r() * 120]),
      o: loop(180, 100, 40 + r() * 40),
    });
  }
  return s.json();
}

/** Heavy and mostly still: a night skyline of 140 static layers, with a moving moon, clouds and blinking lights. */
function skyline(): Json {
  const s = new Scene('skyline', 640, 360, 240);
  s.shape([gr([rc([320, 180], [640, 360]), gf(320, 0, 320, 360, [[0, '#0a1030'], [0.6, '#3b2a6b'], [1, '#e8734a']])])]);
  const r = rng(5);
  for (let i = 0; i < 60; i++) {
    const x = r() * 640, y = r() * 170, d = 1 + r() * 1.5;
    s.shape([gr([el([x, y], [d, d]), fl('#ffffff')])], { o: st(50 + r() * 50) });
  }
  s.shape([gr([el([0, 0], [64, 64]), fl('#fff6d6')]), gr([el([14, -6], [58, 58]), fl('#3b2a6b', 0)])], {
    p: an([kf(0, [80, 120], lin), last(240, [560, 120])]),
  });
  // A detailed ridgeline: one path with a few hundred points, filled with a gradient.
  const ridge: number[][] = [[0, 360]];
  for (let i = 0; i <= 320; i++) {
    const x = (i / 320) * 640;
    ridge.push([x, 235 + 26 * Math.sin(i * 0.05) + 14 * Math.sin(i * 0.17 + 1) + 7 * Math.sin(i * 0.61 + 2) + 3 * Math.sin(i * 1.7)]);
  }
  ridge.push([640, 360]);
  s.shape([gr([sh(ridge), gf(0, 200, 0, 300, [[0, '#4a3680'], [1, '#2a2250']])])]);
  const rows: [number, string, number, number][] = [[250, '#2a2250', 34, 0.55], [285, '#171335', 44, 0.8], [330, '#0b0a1e', 56, 1]];
  rows.forEach(([base, col, wMax, windowAmount], row) => {
    let x = -10;
    while (x < 650) {
      const w = wMax * (0.6 + r() * 0.7), h = 40 + r() * (150 - row * 30);
      const cols = Math.max(1, Math.floor((w - 6) / 12)), rowsN = Math.max(1, Math.floor((h - 12) / 14));
      const shade = (c: string) => gf(x, 0, x + w, 0, [[0, c], [1, windowAmount > 0.7 ? '#05040f' : '#14102e']]);
      const items: Json[] = [gr([rc([x + w / 2, base - h / 2 + (360 - base)], [w, h + (360 - base)]), shade(col), sk('#ffffff', 0.6, 10 * windowAmount)])];
      if (windowAmount > 0.7) {
        // A grid of windows, made by two repeaters (rows, then columns).
        items.push(gr([rc([x + 8, base - h + 10 + (360 - base)], [6, 8], 1), fl(r() < 0.5 ? '#ffd98a' : '#ffb35e'), rp(rowsN, [0, 14]), rp(cols, [12, 0])], { o: st(70 + r() * 30) }));
        if (r() < 0.5) items.push(gr([sh([[x + w / 2, base - h - 22], [x + w / 2 + 1.5, base - h], [x + w / 2 - 1.5, base - h]]), fl('#0b0a1e')]));
      }
      s.shape(items);
      x += w + 2 + r() * 8;
    }
  });
  // A few lit windows that blink.
  for (let i = 0; i < 6; i++) {
    const x = 60 + r() * 520, y = 260 + r() * 70, on = Math.floor(r() * 120);
    s.shape([gr([rc([x, y], [6, 8]), fl('#fff0b0')])], { o: an([kf(0, 100, lin), kf(on + 1, 0, lin), kf(on + 60, 0, lin), kf(on + 61, 100, lin), last(240, 100)]) });
  }
  for (let i = 0; i < 5; i++) {
    const y = 40 + r() * 90, w = 80 + r() * 70, speed = 0.5 + r() * 0.8;
    s.shape([gr([el([0, 0], [w, w * 0.28]), el([w * 0.25, -6], [w * 0.55, w * 0.3]), fl('#ffffff', 16)])], {
      p: an([kf(0, [-w, y], lin), last(240, [640 + w * speed, y])]),
    });
  }
  return s.json();
}

// ─── Write ───────────────────────────────────────────────────────────────

const scenes: [string, () => Json][] = [['loader', loader], ['orbits', orbits], ['aurora', aurora], ['swarm', swarm], ['skyline', skyline]];
fs.mkdirSync(out, { recursive: true });
for (const [name, make] of scenes) {
  const json = snapPaths(make());
  const text = JSON.stringify(json);
  fs.writeFileSync(path.join(out, `${name}.json`), text);
  const bin = convertLottieToYgganim(json as never, { onUnsupported: (f) => console.warn(`${name}: dropped ${f}`) });
  fs.writeFileSync(path.join(out, `${name}.yggab`), bin);
  console.log(`${name.padEnd(10)} ${((json.layers as unknown[]).length + '').padStart(4)} layers  ${(text.length / 1024).toFixed(1).padStart(7)} KB -> ${(bin.length / 1024).toFixed(1).padStart(7)} KB`);
}
