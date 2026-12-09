/**
 * Motion-graphics pieces: plain 2D shape and line animation whose quality comes from timing and easing.
 * Deterministic. Writes samples/motion/*.json (Lottie, for the comparison tools) and the .yggab each converts to.
 * Run: npx tsx src/testdata/generate-motion.ts
 */
import { snapPaths } from './grid.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertLottieToYgganim } from '../convert/lottie-converter.js';

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../samples/motion');

type Json = Record<string, unknown>;
type Ease = Json;
const st = (k: unknown) => ({ a: 0, k });
const an = (k: unknown[]) => ({ a: 1, k });
/** A cubic-bezier ease, as CSS writes it. */
const bz = (x1: number, y1: number, x2: number, y2: number): Ease => ({ o: { x: [x1], y: [y1] }, i: { x: [x2], y: [y2] } });
const OUT = bz(0.16, 1, 0.3, 1); // expo-ish out: fast, then a long settle
const INOUT = bz(0.65, 0, 0.35, 1);
const IN = bz(0.55, 0, 0.9, 0.4);
const BACK = bz(0.34, 1.56, 0.64, 1); // lands past and settles
const LIN = bz(0, 0, 1, 1);
const HOLD: Ease = { h: 1 };
const arr = (v: number | number[]) => (Array.isArray(v) ? v : [v]);
/** Keys: [frame, value, ease of the segment that starts there]; the last row needs no ease. */
const keys = (...rows: [number, number | number[], Ease?][]) =>
  an(rows.map(([t, v, e], i) => (i === rows.length - 1 ? { t, s: arr(v) } : { t, s: arr(v), ...(e ?? OUT) })));

const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
interface T { p?: unknown; a?: unknown; s?: unknown; r?: unknown; o?: unknown }
const tr = (o: T = {}): Json => ({ ty: 'tr', p: o.p ?? st([0, 0]), a: o.a ?? st([0, 0]), s: o.s ?? st([100, 100]), r: o.r ?? st(0), o: o.o ?? st(100), sk: st(0), sa: st(0) });
const ks = (o: T = {}): Json => {
  const t = tr(o);
  delete t.ty;
  return t;
};
const gr = (items: Json[], o: T = {}): Json => ({ ty: 'gr', it: [...items, tr(o)] });
const rc = (s: number[], r: unknown = st(0), p = [0, 0]): Json => ({ ty: 'rc', d: 1, p: st(p), s: st(s), r: typeof r === 'number' ? st(r) : r });
const el = (s: number[] | Json, p = [0, 0]): Json => ({ ty: 'el', d: 1, p: st(p), s: Array.isArray(s) ? st(s) : s });
const sh = (v: number[][], c = false): Json => ({ ty: 'sh', ks: st({ v, i: v.map(() => [0, 0]), o: v.map(() => [0, 0]), c }) });
const fl = (c: string | Json, o: unknown = 100): Json => ({ ty: 'fl', c: typeof c === 'string' ? st([...hex(c), 1]) : c, o: typeof o === 'number' ? st(o) : o, r: 1 });
const sk = (c: string, w: unknown, o: unknown = 100): Json => ({ ty: 'st', c: st([...hex(c), 1]), o: typeof o === 'number' ? st(o) : o, w: typeof w === 'number' ? st(w) : w, lc: 2, lj: 2 });
const tm = (s: unknown, e: unknown, o: unknown = st(0)): Json => ({ ty: 'tm', s, e, o, m: 1 });
/** An animated colour from [frame, hex, ease] rows. */
const colorKeys = (...rows: [number, string, Ease?][]) => an(rows.map(([t, c, e], i) => (i === rows.length - 1 ? { t, s: [...hex(c), 1] } : { t, s: [...hex(c), 1], ...(e ?? INOUT) })));

class Scene {
  layers: Json[] = [];
  private n = 1;
  constructor(readonly name: string, readonly w: number, readonly h: number, readonly op: number) {}
  add(base: Json): number {
    const ind = this.n++;
    this.layers.unshift({ ddd: 0, ind, nm: `${base.nm ?? 'layer'} ${ind}`, ip: 0, op: this.op, st: 0, sr: 1, ...base });
    return ind;
  }
  shape(nm: string, shapes: Json[], o: T = {}, extra: Json = {}) {
    return this.add({ ty: 4, nm, ks: ks(o), shapes, ...extra });
  }
  solid(color: string) {
    return this.add({ ty: 1, nm: 'background', sw: this.w, sh: this.h, sc: color, ks: ks() });
  }
  json(): Json {
    return { v: '5.7.0', nm: this.name, fr: 30, ip: 0, op: this.op, w: this.w, h: this.h, ddd: 0, assets: [], layers: this.layers };
  }
}

// ─── success: a confirmation, looping ────────────────────────────────────

function success(): Json {
  const s = new Scene('success', 400, 400, 120);
  s.solid('#f4f1ea');
  const C = [200, 200];
  const GREEN = '#19b47a';
  const INK = '#1d2433';
  const R = 70;
  // The whole mark breathes out at the end: a touch bigger, then down to nothing, back in at the loop.
  const outro = (from = 100): [number, number[], Ease?][] => [[96, [from, from], OUT], [102, [from * 1.06, from * 1.06], IN], [114, [0, 0]]];

  // A soft ground shadow that grows with the mark.
  s.shape('shadow', [gr([el([150, 18]), fl(INK, 8)])], { p: st([200, 300]), s: keys([0, [0, 0]], [14, [0, 0], OUT], [44, [100, 100]], ...outro()) });

  // Burst: 10 lines that shoot out (trim offset), alternating with 10 dots that fly out and shrink.
  const burst: Json[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    const dir = [Math.cos(a), Math.sin(a)];
    const p0 = [dir[0] * (R + 14), dir[1] * (R + 14)];
    const p1 = [dir[0] * (R + 70), dir[1] * (R + 70)];
    burst.push(gr([sh([p0, p1]), sk(i % 2 ? '#ffb020' : '#2f6bff', 6), tm(keys([48, 0, OUT], [70, 100]), keys([44, 0, OUT], [62, 100]))]));
    const b = a + Math.PI / 10;
    const q = [Math.cos(b), Math.sin(b)];
    const d = i % 3 === 0 ? 12 : 8;
    burst.push(gr([el([d, d]), fl(['#ff5a5f', '#ffb020', '#2f6bff'][i % 3])], {
      p: keys([44, [q[0] * (R + 6), q[1] * (R + 6)], OUT], [72, [q[0] * (R + 58), q[1] * (R + 58)]]),
      s: keys([44, [0, 0], OUT], [50, [100, 100], IN], [74, [0, 0]]),
    }));
  }
  s.shape('burst', burst, { p: st(C) }, { ip: 44, op: 76 });

  // The disc: a green fill that blooms out from the centre once the ring has closed.
  s.shape('disc', [gr([el([R * 2, R * 2]), fl(GREEN)])], {
    p: st(C),
    s: keys([0, [0, 0]], [34, [0, 0], OUT], [50, [100, 100]], ...outro()),
  });
  // The ring draws round while the whole mark turns, then squashes as the fill lands.
  s.shape('ring', [gr([el([R * 2, R * 2]), sk(GREEN, 8), tm(st(0), keys([8, 0, INOUT], [38, 100]))])], {
    p: st(C),
    r: keys([8, -90, OUT], [44, 0]),
    s: keys([0, [0, 0]], [2, [0, 0], BACK], [12, [100, 100]], [38, [100, 100], OUT], [42, [90, 90], BACK], [52, [100, 100]], ...outro()),
  });
  // The tick draws in two strokes' worth of time, pops, and goes with the rest.
  s.shape('tick', [gr([sh([[-30, 2], [-8, 24], [32, -20]]), sk('#ffffff', 12), tm(st(0), keys([48, 0, bz(0.5, 0, 0.2, 1)], [64, 100]))])], {
    p: st(C),
    s: keys([60, [100, 100], OUT], [64, [112, 112], OUT], [72, [100, 100]], ...outro()),
  });
  return s.json();
}

// ─── tiles: a 3x3 grid, a staggered wave of turns, morphs and colour swaps ──

function tiles(): Json {
  const s = new Scene('tiles', 480, 480, 192);
  const PAL = ['#ff5a3c', '#ffb020', '#2f6bff', '#13c296', '#1d2433'];
  s.solid('#f4f1ea');
  const PHASE = 48; // four phases make the loop
  const MOVE = 26; // frames a move takes
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const delay = (i + j) * 5; // a diagonal wave from the top left
      const cx = 96 + i * 144;
      const cy = 96 + j * 144;
      const k = (i * 2 + j * 3) % 5;
      // Phase p's colours; the fourth move goes back to phase 0's so the loop closes.
      const bgAt = (p: number) => PAL[(k + p) % 5];
      const fgAt = (p: number) => PAL[(k + p + 2) % 5];
      // Rows for each property: hold, then move over MOVE frames, in each phase.
      const bg: [number, string, Ease?][] = [[0, bgAt(0), HOLD]];
      const fg: [number, string, Ease?][] = [[0, fgAt(0), HOLD]];
      const turn: [number, number, Ease?][] = [[0, 0]];
      const round: [number, number, Ease?][] = [[0, 8]];
      const squash: [number, number[], Ease?][] = [[0, [100, 100]]];
      for (let p = 0; p < 4; p++) {
        const t = p * PHASE + delay;
        const next = (p + 1) % 4;
        // Colours cut (no tween: through RGB they go muddy) at the bottom of the dip, where the squash hides it.
        bg.push([t + 6, bgAt(next === 0 ? 0 : p + 1), HOLD]);
        fg.push([t + 6, fgAt(next === 0 ? 0 : p + 1), HOLD]);
        turn.push([t, p * 90, INOUT], [t + MOVE, (p + 1) * 90]);
        round.push([t, p % 2 ? 36 : 8, INOUT], [t + MOVE, p % 2 ? 8 : 36]);
        // Anticipate: dip, then overshoot as the move lands.
        squash.push([t, [100, 100], OUT], [t + 6, [86, 86], BACK], [t + MOVE, [100, 100]]);
      }
      const end = (rows: [number, unknown, Ease?][], v: unknown) => {
        if ((rows[rows.length - 1][0] as number) < 192) rows.push([192, v as never]);
        return rows;
      };
      const loopTurn = end(turn, 360) as [number, number, Ease?][];
      s.shape(`tile ${i},${j}`, [
        // The mark: a rounded square that turns into a circle and back, with a dot that orbits its corner.
        gr([el([16, 16], [26, -26]), fl('#f4f1ea')], { r: keys(...(loopTurn.map(([t, v, e]) => [t, -v * 2, e]) as [number, number, Ease?][])) }),
        gr([rc([72, 72], keys(...(end(round, 8) as [number, number, Ease?][]))), fl(colorKeys(...(end(fg, fgAt(0)) as [number, string, Ease?][])))], { r: keys(...loopTurn) }),
        gr([rc([120, 120], 22), fl(colorKeys(...(end(bg, bgAt(0)) as [number, string, Ease?][])))]),
      ], { p: st([cx, cy]), s: keys(...(end(squash, [100, 100]) as [number, number[], Ease?][])) });
    }
  }
  return s.json();
}

// ─── toggle: a day / night switch ────────────────────────────────────────

function toggle(): Json {
  const s = new Scene('toggle', 480, 300, 150);
  s.solid('#f4f1ea');
  const C = [240, 150];
  const DAY = '#8fd3ff';
  const NIGHT = '#1f2550';
  const SUN = '#ffc93c';
  const MOON = '#ecebff';
  // Day 0-20, to night 20-44, night to 90, to day 90-114, day to 150.
  const [n0, n1, d0, d1] = [20, 44, 90, 114];
  const X = 66; // knob travel either side of centre
  const both = <V,>(day: V, night: V, eIn: Ease = INOUT): [number, V, Ease?][] => [[n0, day, eIn], [n1, night], [d0, night, eIn], [d1, day]];

  // Track, with a soft drop shadow below it.
  s.shape('shadow', [gr([rc([250, 18], 9), fl('#1d2433', 8)])], { p: st([240, 228]) });
  s.shape('track', [gr([rc([268, 128], 64), fl(colorKeys([0, DAY], ...both(DAY, NIGHT)))])], { p: st(C) });

  // Clouds on the night side of the track slide out to the right as night comes, and back.
  const cloud = (x: number, y: number, k: number) => gr([el([34 * k, 22 * k], [0, 0]), el([24 * k, 18 * k], [-16 * k, 4 * k]), el([26 * k, 18 * k], [16 * k, 4 * k]), rc([52 * k, 14 * k], 7 * k, [0, 8 * k]), fl('#ffffff')], { p: st([x, y]) });
  s.shape('clouds', [cloud(30, -14, 1), cloud(70, 20, 0.7)], {
    p: keys([0, C], [n0, C, bz(0.5, 0, 0.75, 0)], [n0 + 16, [C[0] + 90, C[1]]], [d0 + 6, [C[0] + 90, C[1]], OUT], [d1 + 4, C]),
    o: keys([0, 100], [n0 + 6, 100, LIN], [n0 + 14, 0], [d0 + 8, 0, LIN], [d0 + 16, 100]),
  });
  // Stars on the day side pop in one after another at night, twinkle, and go.
  const stars: [number, number, number][] = [[-86, -26, 10], [-50, 18, 7], [-100, 22, 6], [-30, -32, 5]];
  stars.forEach(([x, y, r], i) => {
    const t = n1 - 6 + i * 3;
    s.shape(`star ${i}`, [gr([
      { ty: 'sr', sy: 1, d: 1, pt: st(4), p: st([0, 0]), r: st(0), ir: st(r * 0.38), is: st(0), or: st(r), os: st(0) },
      fl('#fff3c4'),
    ])], {
      p: st([C[0] + x, C[1] + y]),
      s: keys([0, [0, 0]], [t, [0, 0], BACK], [t + 8, [100, 100]], [t + 20, [100, 100], INOUT], [t + 28, [70, 70], INOUT], [t + 36, [100, 100]], [d0 - 2 + i, [100, 100], IN], [d0 + 6 + i, [0, 0]]),
      r: keys([t, -45, OUT], [t + 14, 0]),
    });
  });

  // The knob: slides with a squash, and lands past its stop.
  const slide = (from: number, to: number, t0: number): [number, number[], Ease?][] => [[t0, [from, 0], bz(0.7, 0, 0.2, 1)], [t0 + 20, [to + (to > from ? 6 : -6), 0], OUT], [t0 + 26, [to, 0]]];
  const knobP = keys([0, [-X, 0]], ...slide(-X, X, n0), ...slide(X, -X, d0));
  const squash = keys([0, [100, 100]], [n0, [100, 100], OUT], [n0 + 8, [124, 84], INOUT], [n0 + 20, [94, 106], OUT], [n0 + 28, [100, 100]], [d0, [100, 100], OUT], [d0 + 8, [124, 84], INOUT], [d0 + 20, [94, 106], OUT], [d0 + 28, [100, 100]]);
  const knob = s.add({ ty: 3, nm: 'knob', ks: ks({ p: an((knobP.k as Json[]).map((k) => ({ ...k, s: [(k.s as number[])[0] + C[0], C[1]] }))), s: squash }) });
  // Sun rays: short strokes round the knob that draw back in as night comes.
  const rays: Json[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rays.push(sh([[Math.cos(a) * 58, Math.sin(a) * 58], [Math.cos(a) * 70, Math.sin(a) * 70]]));
  }
  s.shape('rays', [gr([...rays, sk(SUN, 6), tm(keys([0, 0], [n0 - 2, 0, IN], [n0 + 8, 100], [d1 - 4, 100, OUT], [d1 + 10, 0]), st(100))])], { r: keys([0, 0, LIN], [150, 90]) }, { parent: knob });
  // The disc, with craters that fade in with the night. A bite cuts it into a crescent: an inverted alpha matte
  // (never drawn itself) that rests off the disc by day and slides over it at night.
  s.shape('disc', [
    gr([el([14, 14], [-16, 10]), el([9, 9], [4, 24]), el([11, 11], [-24, -14]), fl('#cfcdec')], { o: keys([0, 0], [n1 - 4, 0, OUT], [n1 + 6, 100], [d0, 100, IN], [d0 + 8, 0]) }),
    gr([el([96, 96]), fl(colorKeys([0, SUN], ...both(SUN, MOON)))]),
  ], {}, { parent: knob, tt: 2 });
  s.shape('bite', [gr([el([84, 84]), fl('#000000')])], {
    p: keys([0, [110, 0]], [n0 + 8, [110, 0], OUT], [n1 + 4, [22, -16]], [d0, [22, -16], IN], [d0 + 12, [110, 0]]),
  }, { parent: knob, td: 1 });
  return s.json();
}

// ─── morph: one shape through circle, square, triangle, star, with echoes ──

function morph(): Json {
  const s = new Scene('morph', 400, 400, 180);
  s.solid('#141826');
  const N = 72;
  const R = 92;
  /** A closed outline of N points from the top, clockwise, so any two morph point to point. */
  const outline = (f: (u: number) => [number, number]) => Array.from({ length: N }, (_, i) => f(i / N));
  const polygon = (corners: [number, number][]) => outline((u) => {
    const n = corners.length;
    const x = u * n;
    const k = Math.floor(x) % n;
    const t = x - Math.floor(x);
    const a = corners[k];
    const b = corners[(k + 1) % n];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as [number, number];
  });
  const circle = outline((u) => [Math.sin(u * Math.PI * 2) * R, -Math.cos(u * Math.PI * 2) * R]);
  // Corners turned 45 degrees from the circle's start, so the top point lands mid-edge.
  const square = polygon([[0, -R], [R, 0], [0, R], [-R, 0]].map(([x, y]) => [(x - y) * 0.62, (x + y) * 0.62] as [number, number]));
  const triangle = polygon([0, 1, 2].map((i) => [Math.sin((i / 3) * Math.PI * 2) * R * 1.12, -Math.cos((i / 3) * Math.PI * 2) * R * 1.12 + 14] as [number, number]));
  const star = polygon(Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? R * 0.48 : R * 1.08;
    return [Math.sin((i / 10) * Math.PI * 2) * r, -Math.cos((i / 10) * Math.PI * 2) * r] as [number, number];
  }));
  const shapes = [circle, square, triangle, star, circle];
  const colors = ['#ff5a3c', '#ffb020', '#2f6bff', '#13c296', '#ff5a3c'];
  const path = (v: [number, number][]) => ({ v: v.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), i: v.map(() => [0, 0]), o: v.map(() => [0, 0]), c: true });
  const STEP = 45;
  // Where each shape comes to rest: a turn that lands it upright (the triangle on its base, the star on a point).
  const TURN = [0, 90, 120, 216, 360];
  const MORPH = 28;
  /** The piece's keys, `lag` frames late (the echoes follow the shape). */
  const build = (lag: number, fill: boolean, opacity: number) => {
    const pk: Json[] = [];
    const ck: [number, string, Ease?][] = [[0, colors[0], HOLD]];
    const rk: [number, number, Ease?][] = [[0, 0]];
    const sk2: [number, number[], Ease?][] = [[0, [100, 100]]];
    for (let i = 0; i < 4; i++) {
      const t = 12 + i * STEP + lag;
      pk.push({ t, s: [path(shapes[i])], ...INOUT }, { t: t + MORPH, s: [path(shapes[i + 1])], ...INOUT });
      ck.push([t + MORPH / 2, colors[i + 1], HOLD]);
      rk.push([t, TURN[i], INOUT], [t + MORPH + 4, TURN[i + 1]]);
      sk2.push([t, [100, 100], OUT], [t + 8, [84, 84], BACK], [t + MORPH + 6, [100, 100]]);
    }
    pk[pk.length - 1] = { t: (pk[pk.length - 1] as Json).t, s: (pk[pk.length - 1] as Json).s };
    const paint = fill ? fl(colorKeys(...ck)) : { ...sk('#ffffff', 2.5, opacity), c: colorKeys(...ck) };
    const lastT = (rows: [number, unknown, Ease?][]) => rows[rows.length - 1][0] as number;
    if (lastT(rk) < 180) rk.push([180, 360]);
    if (lastT(sk2) < 180) sk2.push([180, [100, 100]]);
    return [gr([{ ty: 'sh', ks: an([{ t: 0, s: [path(shapes[0])], ...HOLD }, ...pk]) }, paint], { r: keys(...rk), s: keys(...sk2) })];
  };
  [[9, 18], [6, 32], [3, 55]].forEach(([lag, o]) => s.shape(`echo ${lag}`, build(lag, false, o), { p: st([200, 200]), o: st(o) }));
  s.shape('shape', build(0, true, 100), { p: st([200, 200]) });
  return s.json();
}

// ─── Write ───────────────────────────────────────────────────────────────

const pieces: [string, () => Json][] = [['success', success], ['tiles', tiles], ['toggle', toggle], ['morph', morph]];
fs.mkdirSync(out, { recursive: true });
for (const [name, make] of pieces) {
  const json = snapPaths(make());
  const text = JSON.stringify(json);
  fs.writeFileSync(path.join(out, `${name}.json`), text);
  const bin = convertLottieToYgganim(json as never, { onUnsupported: (f) => console.warn(`${name}: dropped ${f}`) });
  fs.writeFileSync(path.join(out, `${name}.yggab`), bin);
  console.log(`${name.padEnd(10)} ${((json.layers as unknown[]).length + '').padStart(4)} layers  ${(text.length / 1024).toFixed(1).padStart(7)} KB -> ${(bin.length / 1024).toFixed(1).padStart(7)} KB`);
}
