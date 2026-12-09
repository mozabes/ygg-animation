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

/** After Effects effect controls as exported (lottie-web needs `ix` on each value). */
const control = (ty: number, nm: string, ix: number, v: unknown): Json => ({ ty, nm, mn: `ctl-${ix}`, ix, v: { ...(val(v, 0) as Json), ix } });
const gaussianBlur = (blurriness: unknown, dimensions = 1): Json => ({
  ty: 29, nm: 'Gaussian Blur', mn: 'ADBE Gaussian Blur 2', ix: 1, en: 1, np: 5,
  ef: [control(0, 'Blurriness', 1, blurriness), control(7, 'Blur Dimensions', 2, dimensions), control(7, 'Repeat Edge Pixels', 3, 0)],
});
const dropShadow = (o: { color?: number[]; opacity?: unknown; direction?: unknown; distance?: unknown; softness?: unknown }): Json => ({
  ty: 25, nm: 'Drop Shadow', mn: 'ADBE Drop Shadow', ix: 1, en: 1, np: 8,
  ef: [
    control(2, 'Shadow Color', 1, [...(o.color ?? [0, 0, 0]), 1]), control(0, 'Opacity', 2, o.opacity ?? 128),
    control(1, 'Direction', 3, o.direction ?? 135), control(0, 'Distance', 4, o.distance ?? 5),
    control(0, 'Softness', 5, o.softness ?? 0), control(7, 'Shadow Only', 6, 0),
  ],
});

function filters(): Json {
  return comp('filters', [
    // Blur growing from nothing, on a layer that is also scaled (the blur is in layer space).
    shapeLayer([gr([el([0, 0], [56, 56]), fl(RED)])], { ks: ks({ p: [52, 52], s: [130, 130] }), ef: [gaussianBlur(an([kf(0, 0), end(59, 24)]))] }),
    // A soft shadow that swings round and moves out.
    shapeLayer([gr([rc([0, 0], [60, 44], 6), fl(BLUE)])], { ks: ks({ p: [146, 56], r: 12 }), ef: [dropShadow({ direction: an([kf(0, 90), end(59, 270)]), distance: an([kf(0, 4), end(59, 14)]), softness: 16, opacity: 200 })] }),
    // Horizontal blur only, then a coloured hard shadow on the same layer.
    shapeLayer([gr([rc([0, 0], [70, 26], 4), fl(GREEN)])], { ks: ks({ p: [56, 150] }), ef: [gaussianBlur(10, 2), dropShadow({ color: [0.9, 0.7, 0.1], distance: 8, softness: 0, opacity: 255 })] }),
    // Over the right edge of the frame: what lies outside still blurs in.
    shapeLayer([gr([rc([0, 0], [60, 60]), fl(YELLOW)])], { ks: ks({ p: [196, 150] }), ef: [gaussianBlur(16)] }),
  ]);
}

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

const star5 = (p: number[]): Json => ({ ty: 'sr', sy: 1, d: 1, p: st(p), pt: st(5), r: st(0), or: st(36), os: st(0), ir: st(18), is: st(0) });
const openCurve = (y: number): Json => sh([[20, y], [100, y - 20], [180, y]], [[0, 0], [-30, 0], [-20, -30]], [[20, -30], [30, 0], [0, 0]], false);

function zigZags(): Json {
  const zz = (s: unknown, r: unknown, pt: number): Json => ({ ty: 'zz', s: val(s, 0), r: val(r, 0), pt: st(pt) });
  return comp('zig zag', [
    shapeLayer([gr([rc([55, 55], [60, 60]), zz(an([kf(0, 0), end(59, 8)]), 5, 1), sk(RED, 2)])]),
    shapeLayer([gr([el([145, 55], [60, 60]), zz(6, 4, 2), fl(BLUE)])]),
    shapeLayer([gr([openCurve(125), zz(7, an([kf(0, 1), end(59, 8)]), 1), sk(GREEN, 3)])]),
    shapeLayer([gr([openCurve(175), zz(-6, 3, 2), sk(YELLOW, 3)])]),
  ]);
}

function offsetPaths(): Json {
  const op = (a: unknown, lj: number): Json => ({ ty: 'op', a: val(a, 0), lj, ml: st(4) });
  return comp('offset path', [
    shapeLayer([gr([star5([50, 50]), op(an([kf(0, -4), end(59, 10)]), 1), sk(RED, 2)])]),
    shapeLayer([gr([star5([145, 50]), op(8, 2), fl(BLUE)])]),
    shapeLayer([gr([rc([50, 145], [50, 50]), op(12, 3), fl(GREEN)])]),
    shapeLayer([gr([el([145, 125], [40, 40]), op(an([kf(0, 0), end(59, 15)]), 2), sk(YELLOW, 2)])]),
    shapeLayer([gr([openCurve(185), op(6, 2), sk(WHITE, 1)])]),
  ]);
}

function puckerBloats(): Json {
  const pb = (a: unknown): Json => ({ ty: 'pb', a: val(a, 0) });
  return comp('pucker & bloat', [
    shapeLayer([gr([rc([55, 55], [60, 60]), pb(an([kf(0, -60), end(59, 60)])), fl(RED)])]),
    shapeLayer([gr([star5([145, 55]), pb(40), fl(YELLOW)])]),
    shapeLayer([gr([el([55, 145], [70, 70]), pb(-45), sk(BLUE, 3)])]),
    shapeLayer([gr([star5([145, 145]), pb(an([kf(0, 0), end(59, -70)])), fl(GREEN)])]),
  ]);
}

/** Block "letters" with different shapes and widths, so wrapping and placement mistakes show. */
function glyphFont(): Json {
  const poly = (points: number[][]): Json => ({ ty: 'gr', it: [{ ty: 'sh', ks: st({ v: points, i: points.map(() => [0, 0]), o: points.map(() => [0, 0]), c: true }) }] });
  const glyph = (ch: string, w: number, points: number[][] | null): Json => ({ ch, fFamily: 'Blocks', style: 'Regular', size: 100, w, data: { shapes: [points ? poly(points) : { ty: 'gr', it: [] }] } });
  return {
    fonts: { list: [{ fName: 'Blocks', fFamily: 'Blocks', fStyle: 'Regular', ascent: 75 }] },
    chars: [
      glyph('a', 60, [[5, 0], [55, 0], [55, -50], [5, -50]]),
      glyph('b', 50, [[5, 0], [45, 0], [5, -70]]),
      glyph('c', 70, [[35, 0], [65, -35], [35, -70], [5, -35]]),
      glyph('i', 30, [[10, 0], [20, 0], [20, -60], [10, -60]]),
      glyph(' ', 35, null),
    ],
  };
}
const textLayer = (text: string, doc: Json, extra: Json = {}, t: Json = {}): Json => ({
  ddd: 0, ty: 5, ind: nextInd++, nm: 'text', ip: 0, op: 60, st: 0, sr: 1, ks: ks(),
  t: { d: { k: [{ t: 0, s: { t: text, f: 'Blocks', s: 20, j: 0, tr: 0, lh: 24, ls: 0, fc: [1, 1, 1], ...doc } }] }, p: {}, m: { g: 1, a: st([0, 0]) }, a: [], ...t },
  ...extra,
});

function boxText(): Json {
  const words = 'abc bacab ca iiii abacabacabac bb';
  return comp('box text', [
    textLayer(words, { sz: [80, 120], ps: [10, 10] }),
    textLayer(words, { sz: [80, 120], ps: [110, 10], j: 1, tr: 50, fc: [1, 0.8, 0.15] }),
    textLayer('ab cab\rbac abc ab', { sz: [150, 60], ps: [25, 135], j: 2, ls: 4, fc: [0.3, 0.8, 1] }),
  ], glyphFont());
}

function textOnPath(): Json {
  const mask = (v: number[][], i: number[][], o: number[][], c: boolean): Json => ({ inv: false, mode: 'n', pt: st({ v, i, o, c }), o: st(100), x: st(0) });
  const wave = mask([[15, 60], [100, 40], [185, 60]], [[0, 0], [-30, 0], [-20, -30]], [[20, -30], [30, 0], [0, 0]], false);
  const circle = mask([[100, 90], [140, 130], [100, 170], [60, 130]], [[-22, 0], [0, -22], [22, 0], [0, 22]], [[22, 0], [0, 22], [-22, 0], [0, -22]], true);
  const p = (extra: Json = {}): Json => ({ p: { m: 0, f: st(0), l: st(0), r: 0, p: 1, a: 0, ...extra } });
  return comp('text on a path', [
    textLayer('abacab abc', {}, { hasMask: true, masksProperties: [wave] }, p({ f: an([kf(0, 0), end(59, 60)]) })),
    textLayer('cab bac abc iab', { j: 0, tr: 40, fc: [1, 0.8, 0.15] }, { hasMask: true, masksProperties: [circle] }, p({ f: an([kf(0, 0), end(59, 200)]) })),
    textLayer('abcab', { j: 2, fc: [0.3, 0.8, 1] }, { hasMask: true, masksProperties: [mask([[20, 195], [180, 175]], [[0, 0], [0, 0]], [[0, 0], [0, 0]], false)] }, p()),
  ], glyphFont());
}

// No lottie-web counterpart for these three: golden frames only pin down what the player draws.
function twists(): Json {
  const tw = (a: unknown, c: number[]): Json => ({ ty: 'tw', a: val(a, 0), c: st(c) });
  return comp('twist', [
    shapeLayer([gr([rc([55, 55], [70, 70]), tw(an([kf(0, 0), end(59, 120)]), [55, 55]), fl(RED)])]),
    shapeLayer([gr([star5([145, 55]), tw(90, [145, 55]), fl(YELLOW)])]),
    shapeLayer([gr([rc([100, 145], [150, 40]), tw(-100, [100, 145]), sk(BLUE, 3)])]),
  ]);
}

function merges(): Json {
  const mm = (mode: number): Json => ({ ty: 'mm', mm: mode });
  const pair = (x: number, y: number, mode: number, color: number[]): Json =>
    shapeLayer([gr([rc([x - 10, y - 10], [40, 40]), gr([el([0, 0], [42, 42])], { p: an([kf(0, [x + 6, y + 6]), end(59, [x + 20, y + 20])]) }), mm(mode), fl(color), sk(WHITE, 1.5)])]);
  return comp('merge paths', [pair(45, 45, 2, RED), pair(140, 45, 3, BLUE), pair(45, 140, 4, GREEN), pair(140, 140, 5, YELLOW)]);
}

function feathers(): Json {
  const square = (x: number, y: number, s: number): Json => st({ v: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], c: true });
  const layer = (color: number[], pt: Json, f: unknown, extra: Json = {}): Json =>
    shapeLayer([gr([rc([100, 100], [200, 200]), fl(color)])], { hasMask: true, masksProperties: [{ inv: false, mode: 'a', pt, o: st(100), x: st(0), f: val(f, [0, 0]), ...extra }] });
  return comp('mask feather', [
    layer(RED, square(20, 20, 70), [16, 16]),
    layer(BLUE, square(110, 20, 70), an([kf(0, [0, 0]), end(59, [30, 30])])),
    layer(GREEN, square(20, 110, 70), [20, 20], { x: st(8) }),
    layer(YELLOW, square(110, 110, 70), [14, 14], { inv: true, o: st(60) }),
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

/** Masked solids, which the player paints without surfaces of their own where it can. */
function solidMasks(): Json {
  const poly = (...v: number[][]) => ({ a: 0, k: { c: true, v, i: v.map(() => [0, 0]), o: v.map(() => [0, 0]) } });
  const mask = (mode: string, pt: Json, o = 100, x = 0): Json => ({ mode, inv: false, pt, o: st(o), x: st(x) });
  const solid = (ind: number, sc: string, at: number[], masksProperties: Json[], extra: Json = {}): Json => ({
    ddd: 0, ty: 1, ind, nm: `solid ${ind}`, sc, sw: 80, sh: 80, ip: 0, op: 60, st: 0, sr: 1,
    ks: { p: st([at[0], at[1], 0]), a: st([40, 40, 0]), s: st([100, 100, 100]), r: an([kf(0, 0), end(59, 70)]), o: st(100), ...extra },
    hasMask: true, masksProperties,
  });
  return { ...comp('masked solids', []), layers: [
    // Adds that overlap, inside the solid; one grown.
    solid(1, '#e8452c', [50, 50], [mask('a', poly([8, 8], [50, 14], [20, 55])), mask('a', poly([30, 30], [70, 34], [44, 68]), 100, 5), mask('a', poly([48, 8], [72, 8], [72, 26]), 60)]),
    // Adds reaching past the solid.
    solid(2, '#2748d6', [150, 50], [mask('a', poly([-20, 20], [60, -15], [50, 60])), mask('a', poly([30, 40], [100, 50], [40, 100]))]),
    // Starts by intersecting: the solid's own edge is the picture's.
    solid(3, '#2f9e6e', [50, 150], [mask('i', poly([-30, -30], [110, -30], [110, 110], [-30, 110])), mask('s', poly([20, 20], [60, 24], [40, 62]))]),
    solid(4, '#f2b632', [150, 150], [mask('a', poly([6, 6], [74, 10], [70, 74], [10, 70])), mask('s', poly([24, 20], [58, 40], [26, 60])), mask('i', poly([-10, 40], [40, -10], [90, 40], [40, 90]))], { o: st(70) }),
  ] };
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

/** 3D: an orbiting camera, tilted shape layers with strokes and masks, a tilted precomp, depth order and a flat title. */
function depth(): Json {
  const three = (o: Json): Json => ({ o: st(100), rx: st(0), ry: st(0), rz: st(0), or: st([0, 0, 0]), a: st([0, 0, 0]), p: st([0, 0, 0]), s: st([100, 100, 100]), ...o });
  const layer = (ind: number, ks: Json, extra: Json): Json => ({ ddd: 1, ind, ip: 0, op: 60, st: 0, sr: 1, ks: three(ks), ...extra });
  const card = (color: number[]) => [gr([rc([0, 0], [90, 90], 12), sk(WHITE, 6), fl(color)])];
  const move = (a: number[], b: number[]) => an([kf(0, a), end(59, b)]);
  const layers: Json[] = [
    // Not 3D: stays put over everything.
    { ddd: 0, ty: 4, ind: 1, nm: 'title bar', ip: 0, op: 60, st: 0, sr: 1, ks: ks(), shapes: [gr([rc([100, 188], [180, 10]), fl(WHITE)])] },
    { ddd: 1, ty: 13, ind: 2, nm: 'camera', ip: 0, op: 60, st: 0, pe: st(260), ks: three({ p: move([20, 40, -250], [200, 130, -230]), a: st([100, 100, 0]) }) },
    layer(3, { p: st([62, 80, -20]), ry: move([0], [70]) }, { ty: 4, nm: 'turning', shapes: card(RED) }),
    layer(4, { p: move([130, 100, 60], [130, 100, -70]), rx: st(35), rz: st(20) }, { ty: 4, nm: 'passing', shapes: card(BLUE) }),
    layer(5, { p: st([110, 130, 20]), ry: st(-40), o: st(60), a: st([50, 50, 0]) }, {
      ty: 1, nm: 'masked', sw: 100, sh: 100, sc: '#33cc66',
      hasMask: true, masksProperties: [{ mode: 'a', inv: false, o: st(100), x: st(0), pt: st({ c: true, v: [[0, 0], [100, 0], [50, 100]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]] }) }],
    }),
    layer(6, { p: st([100, 100, 90]), a: st([100, 100, 0]), rx: st(-20), ry: move([-30], [30]) }, { ty: 0, nm: 'back wall', refId: 'wall', w: 200, h: 200 }),
  ];
  const wall: Json[] = [1, 2, 3, 4].map((i) => ({ ddd: 0, ty: 4, ind: i, ip: 0, op: 60, st: 0, sr: 1, ks: ks(), shapes: [gr([el([40 * i, 40 * i], [60, 60]), sk(GREEN, 4)])] }));
  return { ...comp('3d: camera, tilt, mask, precomp, depth order', []), assets: [{ id: 'wall', layers: wall }], layers };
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
  ['f-zig-zag', zigZags],
  ['f-offset-path', offsetPaths],
  ['f-pucker-bloat', puckerBloats],
  ['f-box-text', boxText],
  ['f-text-path', textOnPath],
  ['f-twist', twists],
  ['f-mask-feather', feathers],
  ['f-merge-paths', merges],
  ['f-masks', masks],
  ['f-solid-masks', solidMasks],
  ['f-solids-images', solidsImages],
  ['f-images', images],
  ['f-time-remap', timeRemap],
  ['f-gradients', gradients],
  ['f-style-order', styleOrder],
  ['f-legacy-keyframes', oldFormat],
  ['f-mattes', mattes],
  ['f-3d', depth],
  ['f-filters', filters],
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
