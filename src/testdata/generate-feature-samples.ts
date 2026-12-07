/**
 * Feature samples: one Lottie file per player feature, each built to expose a specific
 * mistake when compared against lottie-web (scripts/compare.mjs). Writes JSON + .yggab.
 * Run: npx tsx src/testdata/generate-feature-samples.ts
 */
import { snapPaths } from './grid.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { convertLottieToYgganim } from '../convert/lottie-converter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.resolve(__dirname, '../../samples');

// ─── Lottie building blocks ──────────────────────────────────────────────

type Json = Record<string, unknown>;
const st = (k: unknown) => ({ a: 0, k });
const an = (k: unknown[]) => ({ a: 1, k });
const easeOut = { o: { x: [0.333], y: [0] }, i: { x: [0.667], y: [1] } };
const linear = { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } };
/** Keyframe with easing to the next one. */
const kf = (t: number, s: number | number[], extra: Json = {}): Json => ({ t, s: Array.isArray(s) ? s : [s], ...easeOut, ...extra });
/** Final keyframe. */
const end = (t: number, s: number | number[]): Json => ({ t, s: Array.isArray(s) ? s : [s] });

interface TrOpts {
  p?: unknown; a?: unknown; s?: unknown; r?: unknown; o?: unknown; sk?: unknown; sa?: unknown;
}
const val = (v: unknown, d: unknown) => (v && typeof v === 'object' && 'a' in (v as Json) ? v : st(v ?? d));
const tr = (o: TrOpts = {}): Json => ({
  ty: 'tr', p: val(o.p, [0, 0]), a: val(o.a, [0, 0]), s: val(o.s, [100, 100]), r: val(o.r, 0), o: val(o.o, 100), sk: val(o.sk, 0), sa: val(o.sa, 0),
});
const ks = (o: TrOpts = {}): Json => {
  const t = tr(o);
  delete t.ty;
  return t;
};
const gr = (items: Json[], o: TrOpts = {}): Json => ({ ty: 'gr', it: [...items, tr(o)] });
const rc = (p: number[], s: number[], r: unknown = 0, d = 1): Json => ({ ty: 'rc', d, p: st(p), s: st(s), r: val(r, 0) });
const el = (p: number[], s: number[], d = 1): Json => ({ ty: 'el', d, p: st(p), s: st(s) });
const sh = (v: number[][], i: number[][], o: number[][], c: boolean): Json => ({ ty: 'sh', ks: st({ v, i, o, c }) });
const fl = (c: number[], o: unknown = 100): Json => ({ ty: 'fl', c: st([...c, 1]), o: val(o, 100), r: 1 });
const sk = (c: number[], w: unknown, extra: Json = {}): Json => ({ ty: 'st', c: st([...c, 1]), o: st(100), w: val(w, 1), lc: 2, lj: 2, ...extra });
const tm = (s: unknown, e: unknown, o: unknown = 0, m = 1): Json => ({ ty: 'tm', s: val(s, 0), e: val(e, 100), o: val(o, 0), m });
/** Stroke dash entries as After Effects writes them (lottie-web needs `nm` and `ix`). */
const dash = (n: 'd' | 'g' | 'o', v: unknown, ix: number): Json => ({ n, nm: { d: 'dash', g: 'gap', o: 'offset' }[n], v: { ...(val(v, 0) as Json), ix } });

const RED = [0.9, 0.2, 0.25];
const BLUE = [0.2, 0.45, 0.95];
const GREEN = [0.2, 0.8, 0.4];
const YELLOW = [1, 0.8, 0.15];
const WHITE = [1, 1, 1];

let nextInd = 1;
function shapeLayer(shapes: Json[], extra: Json = {}): Json {
  return { ddd: 0, ty: 4, ind: nextInd++, nm: 'shape', ip: 0, op: 60, st: 0, sr: 1, ks: ks(), shapes, ...extra };
}
function comp(nm: string, layers: Json[], extra: Json = {}): Json {
  nextInd = 1;
  return { v: '5.7.0', nm, fr: 30, ip: 0, op: 60, w: 200, h: 200, ddd: 0, assets: [], layers, ...extra };
}

// ─── Samples ─────────────────────────────────────────────────────────────

function parenting(): Json {
  nextInd = 1;
  const parent = { ddd: 0, ty: 3, ind: 1, nm: 'null parent', ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: an([kf(0, [60, 100]), end(59, [140, 100])]), r: an([kf(0, 0), end(59, 180)]), o: 50 }) };
  const child = { ddd: 0, ty: 4, ind: 2, parent: 1, nm: 'child', ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [40, 0], s: an([kf(0, [100, 100]), end(59, [60, 140])]) }), shapes: [gr([rc([0, 0], [30, 30]), fl(RED)])] };
  const grand = { ddd: 0, ty: 4, ind: 3, parent: 2, nm: 'grandchild', ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [0, 30], r: an([kf(0, 0), end(59, -360)]) }), shapes: [gr([el([0, 0], [16, 16]), fl(BLUE)])] };
  return { ...comp('parenting', []), layers: [grand, child, parent] };
}

function holdKeyframes(): Json {
  return comp('hold keyframes', [
    shapeLayer([gr([rc([0, 0], [40, 40]), fl(GREEN)], {
      p: an([kf(0, [50, 100], { h: 1 }), kf(20, [100, 100], { h: 1 }), kf(40, [150, 100]), end(59, [150, 160])]),
    })]),
    shapeLayer([gr([el([0, 0], [30, 30]), { ty: 'fl', c: an([kf(0, [1, 0, 0, 1], { h: 1 }), kf(30, [0, 0, 1, 1]), end(59, [0, 1, 0, 1])]), o: st(100), r: 1 }], { p: [100, 40] })]),
  ]);
}

function motionPath(): Json {
  const arrow = sh([[-12, -8], [12, 0], [-12, 8]], [[0, 0], [0, 0], [0, 0]], [[0, 0], [0, 0], [0, 0]], true);
  return comp('motion path + auto-orient', [
    shapeLayer([gr([arrow, fl(YELLOW)])], {
      ao: 1,
      ks: ks({ p: an([
        { t: 0, s: [30, 160], to: [40, -120], ti: [-60, 0], ...easeOut },
        { t: 30, s: [150, 50], to: [60, 0], ti: [0, -80], ...linear },
        end(59, [170, 170]),
      ]) }),
    }),
    // A path-following dot without auto-orient, on the same curve.
    shapeLayer([gr([el([0, 0], [10, 10]), fl(BLUE)])], {
      ks: ks({ p: an([
        { t: 0, s: [30, 160], to: [40, -120], ti: [-60, 0], ...easeOut },
        { t: 30, s: [150, 50], to: [60, 0], ti: [0, -80], ...linear },
        end(59, [170, 170]),
      ]) }),
    }),
  ]);
}

function splitPositionSkew(): Json {
  return comp('split position + skew', [
    shapeLayer([gr([rc([0, 0], [50, 50]), fl(BLUE)])], {
      ks: {
        a: st([0, 0]),
        p: { s: true, x: an([kf(0, 40), end(59, 160)]), y: an([{ t: 0, s: [60], o: { x: [0.8], y: [0] }, i: { x: [0.2], y: [1] } }, end(59, [140])]) },
        s: st([100, 100]),
        r: st(0),
        o: st(100),
        sk: an([kf(0, 0), end(59, 30)]),
        sa: an([kf(0, 0), end(59, 90)]),
      },
    }),
  ]);
}

function axisEasing(): Json {
  return comp('per-axis easing', [
    shapeLayer([gr([el([0, 0], [24, 24]), fl(RED)], {
      p: an([{ t: 0, s: [30, 30], o: { x: [0, 0.9], y: [0, 0] }, i: { x: [1, 0.1], y: [1, 1] } }, end(59, [170, 170])]),
      s: an([{ t: 0, s: [100, 100], o: { x: [0.9, 0], y: [0, 0] }, i: { x: [0.1, 1], y: [1, 1] } }, end(59, [300, 50])]),
    })]),
  ]);
}

function trimPaths(): Json {
  const anim = (from: number, to: number) => an([kf(0, from), end(59, to)]);
  return comp('trim paths', [
    // Simultaneous trim over three shapes, end animating.
    shapeLayer([gr([el([40, 40], [50, 50]), rc([100, 40], [40, 40]), el([160, 40], [40, 30]), tm(0, anim(0, 100)), sk(RED, 4)])]),
    // Individually: the window runs through the shapes one after another.
    shapeLayer([gr([el([40, 100], [40, 40]), rc([100, 100], [40, 40]), el([160, 100], [40, 40]), tm(0, anim(0, 100), 0, 2), sk(BLUE, 4)])]),
    // Offset wrap past the start of closed shapes (counter-clockwise rect too).
    shapeLayer([gr([rc([60, 165], [60, 40], 8, 3), el([140, 165], [50, 50]), tm(10, 40, anim(0, 720)), sk(GREEN, 5)])]),
  ]);
}

function dashes(): Json {
  return comp('dashes', [
    shapeLayer([gr([el([100, 70], [120, 80]), sk(RED, 6, { d: [dash('d', 16, 1), dash('g', 8, 2), dash('o', an([kf(0, 0), end(59, 96)]), 7)] })])]),
    shapeLayer([gr([rc([100, 160], [140, 40], 10), {
      ty: 'gs', t: 1, s: st([30, 160]), e: st([170, 160]), g: { p: 2, k: st([0, 1, 0.3, 0.3, 1, 0.3, 0.3, 1]) }, o: st(100), w: st(5), lc: 1, lj: 1, ml: 4,
      d: [dash('d', 4, 1), dash('g', 6, 2)],
    }])]),
  ]);
}

function polystar(): Json {
  const star = (p: number[], extra: Json): Json => ({ ty: 'sr', sy: 1, d: 1, p: st(p), pt: st(5), r: st(0), or: st(40), os: st(0), ir: st(18), is: st(0), ...extra });
  return comp('stars + polygons', [
    shapeLayer([gr([star([55, 55], { r: an([kf(0, 0), end(59, 72)]) }), fl(YELLOW)])]),
    shapeLayer([gr([star([145, 55], { os: st(60), is: st(40), pt: an([kf(0, 4), end(59, 8)]) }), fl(RED)])]),
    shapeLayer([gr([{ ty: 'sr', sy: 2, d: 1, p: st([55, 145]), pt: st(6), r: st(0), or: st(40), os: st(0) }, sk(BLUE, 4)])]),
    shapeLayer([gr([{ ty: 'sr', sy: 2, d: 3, p: st([145, 145]), pt: st(3), r: an([kf(0, 0), end(59, 120)]), or: st(40), os: st(30) }, fl(GREEN), tm(0, 70)])]),
  ]);
}

function roundCorners(): Json {
  const tri = sh([[100, 130], [170, 180], [30, 180]], [[0, 0], [0, 0], [0, 0]], [[0, 0], [0, 0], [0, 0]], true);
  return comp('round corners', [
    shapeLayer([gr([rc([60, 60], [80, 60]), { ty: 'rd', r: an([kf(0, 0), end(59, 30)]) }, fl(BLUE)])]),
    shapeLayer([gr([{ ty: 'sr', sy: 1, d: 1, p: st([150, 60]), pt: st(5), r: st(0), or: st(40), os: st(0), ir: st(18), is: st(0) }, { ty: 'rd', r: st(6) }, fl(YELLOW)])]),
    shapeLayer([gr([tri, { ty: 'rd', r: st(14) }, sk(RED, 4)])]),
  ]);
}

function repeater(): Json {
  const rp = (m: number, extra: Json): Json => ({
    ty: 'rp', c: st(6), o: st(0), m,
    tr: { ty: 'tr', p: st([18, 0]), a: st([0, 0]), s: st([90, 90]), r: st(15), so: st(100), eo: st(25), ...extra },
  });
  return comp('repeater', [
    shapeLayer([gr([rc([20, 50], [24, 24]), fl(RED), rp(1, {})])]),
    shapeLayer([gr([rc([20, 110], [24, 24]), fl(BLUE), rp(2, {})])]),
    // Fill below the repeater applies to all copies as one path; animated offset and copies.
    shapeLayer([gr([el([100, 165], [20, 20]), { ty: 'rp', c: an([kf(0, 2), end(59, 9)]), o: an([kf(0, 0), end(59, 1.5)]), m: 1, tr: { ty: 'tr', p: st([0, 0]), a: st([100, 150]), s: st([100, 100]), r: st(40), so: st(100), eo: st(100) } }, fl(GREEN)])]),
  ]);
}

function masks(): Json {
  const box = (p: number[]) => sh(
    [[p[0] - 25, p[1] - 25], [p[0] + 25, p[1] - 25], [p[0] + 25, p[1] + 25], [p[0] - 25, p[1] + 25]],
    [[0, 0], [0, 0], [0, 0], [0, 0]], [[0, 0], [0, 0], [0, 0], [0, 0]], true).ks;
  const circle = (cx: number, cy: number, r: number) => {
    const k = r * 0.5523;
    return { a: 0, k: { c: true, v: [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]], i: [[-k, 0], [0, -k], [k, 0], [0, k]], o: [[k, 0], [0, k], [-k, 0], [0, -k]] } };
  };
  const target = (x: number, y: number, masksProperties: Json[]) =>
    shapeLayer([gr([rc([x, y], [70, 70]), fl(RED)])], { hasMask: true, masksProperties });
  return comp('masks: modes, inverted, opacity, expansion', [
    target(50, 50, [{ mode: 'a', inv: false, pt: circle(50, 50, 30), o: st(100), x: st(0) }]),
    target(150, 50, [{ mode: 's', inv: false, pt: circle(150, 50, 22), o: st(100), x: st(0) }]),
    target(50, 150, [{ mode: 'a', inv: false, pt: box([40, 140]), o: st(100), x: st(0) }, { mode: 'i', inv: false, pt: circle(62, 162, 28), o: st(100), x: st(0) }]),
    target(150, 150, [{ mode: 'a', inv: true, pt: circle(150, 150, 22), o: an([kf(0, 100), end(59, 40)]), x: an([kf(0, 0), end(59, 8)]) }]),
  ]);
}

/** A tiny RGBA PNG (encoded by hand, so the sample needs no image tools). */
function png(w: number, h: number, pixel: (x: number, y: number) => [number, number, number, number]): string {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(pixel(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString('base64')}`;
}

function solidsImages(): Json {
  const checker = png(64, 64, (x, y) => (((x >> 3) + (y >> 3)) % 2 ? [255, 200, 40, 255] : [40, 120, 255, 255]));
  const c = comp('solids + images', []);
  c.assets = [{ id: 'img_0', w: 64, h: 64, u: '', p: checker, e: 1 }];
  c.layers = [
    { ddd: 0, ty: 2, ind: 1, nm: 'image', refId: 'img_0', ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [130, 120], a: [32, 32], r: an([kf(0, 0), end(59, 90)]) }) },
    { ddd: 0, ty: 1, ind: 2, nm: 'solid', sc: '#e0405a', sw: 120, sh: 70, ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [20, 20], o: 70 }) },
  ];
  return c;
}


/** Images: scaled down hard, scaled up, rotated, blended, masked, matted, in a precomp, and an asset whose size differs from its pixels. */
function images(): Json {
  // 256x256 with 1px lines every 8px (resampling shows up as moire), colored quadrants and an alpha vignette.
  const detail = png(256, 256, (x, y) => {
    const line = x % 8 === 0 || y % 8 === 0;
    const base: [number, number, number] = x < 128 ? (y < 128 ? [230, 60, 70] : [60, 160, 90]) : y < 128 ? [60, 110, 230] : [250, 200, 40];
    const d = Math.hypot(x - 127.5, y - 127.5) / 128;
    const a = Math.max(0, Math.min(255, Math.round(255 * (1.15 - d))));
    return line ? [20, 20, 30, a] : [...base, a];
  });
  const icon = png(40, 40, (x, y) => ((x + y) % 10 < 5 ? [255, 255, 255, 255] : [30, 30, 60, 255]));
  const small = png(128, 128, (x, y) => [x * 2, y * 2, 160, x > 10 && y > 10 ? 255 : 90]);
  const c = comp('images', [], { w: 300, h: 300 });
  const img = (ind: number, nm: string, ref: string, o: Json, extra: Json = {}): Json => ({ ddd: 0, ty: 2, ind, nm, refId: ref, ip: 0, op: 60, st: 0, sr: 1, ks: ks(o), ...extra });
  const mask = { inv: false, mode: 'a', pt: st({ v: [[-90, 0], [0, -90], [90, 0], [0, 90]], i: [[0, -50], [50, 0], [0, 50], [-50, 0]], o: [[0, 50], [-50, 0], [0, -50], [50, 0]], c: true }), o: st(100), x: st(0) };
  c.assets = [
    { id: 'img_detail', w: 256, h: 256, u: '', p: detail, e: 1 },
    { id: 'img_icon', w: 40, h: 40, u: '', p: icon, e: 1 },
    // The file is 128 pixels wide but the asset says 64: lottie-web draws it into 64x64.
    { id: 'img_small', w: 64, h: 64, u: '', p: small, e: 1 },
    { id: 'comp_img', layers: [img(1, 'inner', 'img_detail', { p: [50, 50], a: [128, 128], s: [18, 18] })] },
  ];
  c.layers = [
    img(1, 'down + rotate', 'img_detail', { p: [55, 55], a: [128, 128], s: [22, 22], r: an([kf(0, 0), end(59, 120)]) }),
    img(2, 'up', 'img_icon', { p: [205, 55], a: [20, 20], s: an([kf(0, [250, 250]), end(59, [320, 320])]) }),
    img(3, 'multiply 60%', 'img_detail', { p: [55, 155], a: [128, 128], s: [24, 24], o: 60 }, { bm: 1 }),
    img(4, 'masked', 'img_detail', { p: [150, 155], a: [128, 128], s: [30, 30] }, { hasMask: true, masksProperties: [{ ...mask, pt: st({ v: [[40, 128], [128, 40], [216, 128], [128, 216]], i: [[0, 48], [-48, 0], [0, -48], [48, 0]], o: [[0, -48], [48, 0], [0, 48], [-48, 0]], c: true }) }] }),
    img(5, 'asset size', 'img_small', { p: [245, 155], a: [32, 32], s: [100, 100], r: -20 }),
    { ddd: 0, ty: 0, ind: 6, nm: 'in precomp', refId: 'comp_img', w: 100, h: 100, ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [55, 245], a: [50, 50], s: an([kf(0, [100, 100]), end(59, [140, 140])]) }) },
    img(7, 'matte', 'img_detail', { p: [215, 245], a: [128, 128], s: [32, 32] }, { td: 1 }),
    { ddd: 0, ty: 1, ind: 8, nm: 'matted solid', sc: '#ff7a1a', sw: 100, sh: 100, tt: 1, ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [165, 195] }) },
  ];
  return c;
}

function timeRemap(): Json {
  const inner = {
    id: 'comp_spin',
    layers: [{ ddd: 0, ty: 4, ind: 1, nm: 'spinner', ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [50, 50], r: an([kf(0, 0, linear), end(59, 360)]) }), shapes: [gr([rc([0, 0], [60, 14]), fl(BLUE)])] }],
  };
  const pre = (ind: number, x: number, extra: Json): Json => ({ ddd: 0, ty: 0, ind, nm: `precomp ${ind}`, refId: 'comp_spin', w: 100, h: 100, ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: [x, 100], a: [50, 50] }), ...extra });
  const c = comp('time remap + stretch', []);
  c.assets = [inner];
  c.layers = [
    pre(1, 50, {}),
    // Time remapped: runs backwards then holds (tm is in seconds).
    pre(2, 150, { tm: an([kf(0, 1.9), kf(40, 0), end(59, 0)]) }),
    // Stretched to half speed and started late.
    { ...pre(3, 100, { sr: 2, st: 10 }), ks: ks({ p: [100, 175], a: [50, 50], s: [50, 50] }) },
  ];
  return c;
}

function gradients(): Json {
  return comp('gradients: opacity stops, highlight, animated', [
    // Opacity stops at positions different from the color stops.
    shapeLayer([gr([rc([100, 40], [180, 50]), { ty: 'gf', t: 1, s: st([10, 40]), e: st([190, 40]), o: st(100), r: 1, g: { p: 3, k: st([0, 1, 0, 0, 0.5, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0.3, 0.2, 0.8, 1, 1, 0.6]) } }])]),
    // Radial with a highlight (focal point off centre).
    shapeLayer([gr([el([60, 130], [100, 100]), { ty: 'gf', t: 2, s: st([60, 130]), e: st([110, 130]), h: an([kf(0, 0), end(59, 80)]), a: st(45), o: st(100), r: 1, g: { p: 2, k: st([0, 1, 1, 1, 1, 0.1, 0.2, 0.6]) } }])]),
    // Animated stops.
    shapeLayer([gr([rc([150, 130], [70, 100]), { ty: 'gf', t: 1, s: st([150, 80]), e: st([150, 180]), o: st(100), r: 1, g: { p: 2, k: an([kf(0, [0, 1, 0, 0, 1, 1, 1, 0]), end(59, [0, 0, 0, 1, 1, 0, 1, 0])]) } }])]),
  ]);
}

function styleOrder(): Json {
  return comp('style stacking and transforms', [
    // Stroke listed above the fill draws on top; the fill outside the group fills the group's shapes.
    shapeLayer([gr([el([60, 60], [70, 70]), sk(WHITE, 8)]), fl(RED)]),
    // A stroke outside a scaled group: the group's scale moves the shape but not the stroke width.
    shapeLayer([gr([rc([0, 0], [20, 20])], { p: [150, 60], s: an([kf(0, [100, 100]), end(59, [300, 300])]) }), sk(BLUE, 3)]),
    // Group opacity applies to its styles; two overlapping strokes build up separately.
    shapeLayer([gr([el([70, 150], [60, 60]), el([110, 150], [60, 60]), sk(GREEN, 10)], { o: 60 })]),
    // Fill above the shape it should not affect, and a nested group inheriting the outer fill.
    shapeLayer([fl(BLUE), gr([el([160, 150], [40, 40]), gr([rc([160, 150], [20, 20])], {})]), fl(YELLOW)]),
  ]);
}

function oldFormat(): Json {
  return comp('legacy keyframes (s / e)', [
    shapeLayer([gr([rc([0, 0], [40, 40]), fl(RED)], {
      p: { a: 1, k: [{ t: 0, s: [40, 100], e: [160, 100], ...easeOut }, { t: 30, s: [160, 100], e: [100, 160], ...easeOut }, { t: 59 }] },
      r: { a: 1, k: [{ t: 0, s: [0], e: [90], ...easeOut }, { t: 59 }] },
    })]),
  ]);
}

function mattes(): Json {
  const circle = (x: number) => gr([el([x, 100], [70, 70]), fl(WHITE)]);
  const grad = (x: number) => gr([rc([x, 100], [80, 140]), { ty: 'gf', t: 1, s: st([x, 30]), e: st([x, 170]), o: st(100), r: 1, g: { p: 2, k: st([0, 0, 0, 0, 1, 1, 1, 1]) } }]);
  nextInd = 1;
  const layers: Json[] = [
    // tp: the matte source is named explicitly and isn't adjacent.
    { ddd: 0, ty: 4, ind: 1, nm: 'target A', tt: 2, tp: 3, ip: 0, op: 60, st: 0, sr: 1, ks: ks(), shapes: [gr([rc([55, 100], [90, 150]), fl(RED)])] },
    { ddd: 0, ty: 4, ind: 2, nm: 'bystander', ip: 0, op: 60, st: 0, sr: 1, ks: ks(), shapes: [gr([el([100, 20], [30, 30]), fl(GREEN)])] },
    { ddd: 0, ty: 4, ind: 3, nm: 'source A', td: 1, ip: 0, op: 60, st: 0, sr: 1, ks: ks({ p: an([kf(0, [0, 0]), end(59, [0, 40])]) }), shapes: [circle(55)] },
    // Inverted luma against a gradient.
    { ddd: 0, ty: 4, ind: 4, nm: 'source B', td: 1, ip: 0, op: 60, st: 0, sr: 1, ks: ks(), shapes: [grad(145)] },
    { ddd: 0, ty: 4, ind: 5, nm: 'target B', tt: 4, ip: 0, op: 60, st: 0, sr: 1, ks: ks(), shapes: [gr([rc([145, 100], [90, 150]), fl(BLUE)])] },
  ];
  return { ...comp('mattes: tp, inverted alpha, inverted luma', []), layers };
}

// ─── Write ───────────────────────────────────────────────────────────────

const samples: [string, () => Json][] = [
  ['f-parenting', parenting],
  ['f-hold-keyframes', holdKeyframes],
  ['f-motion-path', motionPath],
  ['f-split-position-skew', splitPositionSkew],
  ['f-axis-easing', axisEasing],
  ['f-trim-paths', trimPaths],
  ['f-dashes', dashes],
  ['f-polystar', polystar],
  ['f-round-corners', roundCorners],
  ['f-repeater', repeater],
  ['f-masks', masks],
  ['f-solids-images', solidsImages],
  ['f-images', images],
  ['f-time-remap', timeRemap],
  ['f-gradients', gradients],
  ['f-style-order', styleOrder],
  ['f-legacy-keyframes', oldFormat],
  ['f-mattes', mattes],
];

for (const [name, make] of samples) {
  const json = snapPaths(make());
  const text = JSON.stringify(json, null, 2);
  fs.writeFileSync(path.join(samplesDir, `${name}.json`), text);
  const bin = convertLottieToYgganim(json as never, { onUnsupported: (f) => console.warn(`${name}: dropped ${f}`) });
  fs.writeFileSync(path.join(samplesDir, `${name}.yggab`), bin);
  console.log(`${name.padEnd(24)} ${(text.length / 1024).toFixed(1).padStart(6)} KB -> ${(bin.length / 1024).toFixed(1).padStart(6)} KB`);
}

// A file for the external-image checks (scripts/check-images.mjs): left, top half blue / bottom half yellow.
const fixtures = path.join(path.dirname(samplesDir), 'src', '__tests__', 'fixtures', 'images');
fs.mkdirSync(fixtures, { recursive: true });
fs.writeFileSync(path.join(fixtures, 'checker.png'), Buffer.from(png(64, 64, (x, y) => (y < 32 ? [40, 120, 255, 255] : [255, 200, 40, 255])).split(',')[1], 'base64'));
