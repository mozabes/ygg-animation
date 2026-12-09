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

// ─── Write ───────────────────────────────────────────────────────────────

const pieces: [string, () => Json][] = [['success', success], ['tiles', tiles]];
fs.mkdirSync(out, { recursive: true });
for (const [name, make] of pieces) {
  const json = snapPaths(make());
  const text = JSON.stringify(json);
  fs.writeFileSync(path.join(out, `${name}.json`), text);
  const bin = convertLottieToYgganim(json as never, { onUnsupported: (f) => console.warn(`${name}: dropped ${f}`) });
  fs.writeFileSync(path.join(out, `${name}.yggab`), bin);
  console.log(`${name.padEnd(10)} ${((json.layers as unknown[]).length + '').padStart(4)} layers  ${(text.length / 1024).toFixed(1).padStart(7)} KB -> ${(bin.length / 1024).toFixed(1).padStart(7)} KB`);
}
