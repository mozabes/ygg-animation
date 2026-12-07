/**
 * Path geometry: Lottie's shape outlines, exact bezier arc length and splitting, trim paths and
 * round corners. Paths use absolute tangent points, like lottie-web's internal model, so the
 * algorithms below line up with the reference player point for point.
 */
import type { Mat2D } from './matrix.js';

export type Pt = [number, number];

/** One contour. `i[k]` / `o[k]` are the absolute in / out control points of vertex k. */
export interface SubPath {
  v: Pt[];
  i: Pt[];
  o: Pt[];
  closed: boolean;
}

/** Everything one shape item (path, rect, ellipse, star) produces: one or more contours. */
export type ShapePaths = SubPath[];

/** Lottie's circle constant for cubic arcs (lottie-web's `roundCorner`). */
export const KAPPA = 0.5519;

// ─── Construction ────────────────────────────────────────────────────────

/** From the stored layout [x, y, inX, inY, outX, outY] (tangents relative to the vertex). */
export function fromFlat(vertices: number[], closed: boolean): SubPath {
  const n = Math.floor(vertices.length / 6);
  const v: Pt[] = [];
  const i: Pt[] = [];
  const o: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const x = vertices[k * 6];
    const y = vertices[k * 6 + 1];
    v.push([x, y]);
    i.push([x + vertices[k * 6 + 2], y + vertices[k * 6 + 3]]);
    o.push([x + vertices[k * 6 + 4], y + vertices[k * 6 + 5]]);
  }
  return { v, i, o, closed };
}

function path(closed: boolean): SubPath {
  return { v: [], i: [], o: [], closed };
}

/** lottie-web's setTripleAt(v, o, i). */
function triple(p: SubPath, vx: number, vy: number, ox: number, oy: number, ix: number, iy: number) {
  p.v.push([vx, vy]);
  p.o.push([ox, oy]);
  p.i.push([ix, iy]);
}

/** Lottie rectangle (convertRectToPath): starts top-right, direction 3 runs counter-clockwise. */
export function rectPath(px: number, py: number, w: number, h: number, roundness: number, direction: number): SubPath {
  const v0 = w / 2;
  const v1 = h / 2;
  const round = Math.min(v0, v1, roundness);
  const cp = round * (1 - KAPPA);
  const p = path(true);
  if (direction === 2 || direction === 1) {
    triple(p, px + v0, py - v1 + round, px + v0, py - v1 + round, px + v0, py - v1 + cp);
    triple(p, px + v0, py + v1 - round, px + v0, py + v1 - cp, px + v0, py + v1 - round);
    if (round !== 0) {
      triple(p, px + v0 - round, py + v1, px + v0 - round, py + v1, px + v0 - cp, py + v1);
      triple(p, px - v0 + round, py + v1, px - v0 + cp, py + v1, px - v0 + round, py + v1);
      triple(p, px - v0, py + v1 - round, px - v0, py + v1 - round, px - v0, py + v1 - cp);
      triple(p, px - v0, py - v1 + round, px - v0, py - v1 + cp, px - v0, py - v1 + round);
      triple(p, px - v0 + round, py - v1, px - v0 + round, py - v1, px - v0 + cp, py - v1);
      triple(p, px + v0 - round, py - v1, px + v0 - cp, py - v1, px + v0 - round, py - v1);
    } else {
      triple(p, px - v0, py + v1, px - v0 + cp, py + v1, px - v0, py + v1);
      triple(p, px - v0, py - v1, px - v0, py - v1 + cp, px - v0, py - v1);
    }
  } else {
    triple(p, px + v0, py - v1 + round, px + v0, py - v1 + cp, px + v0, py - v1 + round);
    if (round !== 0) {
      triple(p, px + v0 - round, py - v1, px + v0 - round, py - v1, px + v0 - cp, py - v1);
      triple(p, px - v0 + round, py - v1, px - v0 + cp, py - v1, px - v0 + round, py - v1);
      triple(p, px - v0, py - v1 + round, px - v0, py - v1 + round, px - v0, py - v1 + cp);
      triple(p, px - v0, py + v1 - round, px - v0, py + v1 - cp, px - v0, py + v1 - round);
      triple(p, px - v0 + round, py + v1, px - v0 + round, py + v1, px - v0 + cp, py + v1);
      triple(p, px + v0 - round, py + v1, px + v0 - cp, py + v1, px + v0 - round, py + v1);
      triple(p, px + v0, py + v1 - round, px + v0, py + v1 - round, px + v0, py + v1 - cp);
    } else {
      triple(p, px - v0, py - v1, px - v0 + cp, py - v1, px - v0, py - v1);
      triple(p, px - v0, py + v1, px - v0, py + v1 - cp, px - v0, py + v1);
      triple(p, px + v0, py + v1, px + v0 - cp, py + v1, px + v0, py + v1);
    }
  }
  return p;
}

/** Lottie ellipse (convertEllToPath): four arcs starting at the top. */
export function ellipsePath(px: number, py: number, w: number, h: number, direction: number): SubPath {
  const s0 = w / 2;
  const s1 = h / 2;
  const cw = direction !== 3;
  const k = KAPPA;
  const p = path(true);
  p.v = [
    [px, py - s1],
    [cw ? px + s0 : px - s0, py],
    [px, py + s1],
    [cw ? px - s0 : px + s0, py],
  ];
  p.i = [
    [cw ? px - s0 * k : px + s0 * k, py - s1],
    [cw ? px + s0 : px - s0, py - s1 * k],
    [cw ? px + s0 * k : px - s0 * k, py + s1],
    [cw ? px - s0 : px + s0, py + s1 * k],
  ];
  p.o = [
    [cw ? px + s0 * k : px - s0 * k, py - s1],
    [cw ? px + s0 : px - s0, py + s1 * k],
    [cw ? px - s0 * k : px + s0 * k, py + s1],
    [cw ? px - s0 : px + s0, py - s1 * k],
  ];
  return p;
}

/**
 * Lottie star / polygon (convertStarToPath / convertPolygonToPath). Angles in radians,
 * roundness as fractions (percent / 100).
 */
export function polystarPath(
  star: boolean,
  px: number,
  py: number,
  points: number,
  rotation: number,
  outerRadius: number,
  outerRoundness: number,
  innerRadius: number,
  innerRoundness: number,
  direction: number,
): SubPath {
  const p = path(true);
  const dir = direction === 3 ? -1 : 1;
  let ang = -Math.PI / 2 + rotation;
  const add = (rad: number, roundness: number, perim: number) => {
    let x = rad * Math.cos(ang);
    let y = rad * Math.sin(ang);
    const len = Math.sqrt(x * x + y * y);
    const ox = len === 0 ? 0 : y / len;
    const oy = len === 0 ? 0 : -x / len;
    x += px;
    y += py;
    const k = perim * roundness * dir;
    triple(p, x, y, x - ox * k, y - oy * k, x + ox * k, y + oy * k);
  };
  if (star) {
    const n = Math.floor(points) * 2;
    if (n <= 0) return p;
    const step = (Math.PI * 2) / n;
    const longPerim = (2 * Math.PI * outerRadius) / (n * 2);
    const shortPerim = (2 * Math.PI * innerRadius) / (n * 2);
    for (let k = 0; k < n; k++) {
      const long = k % 2 === 0;
      add(long ? outerRadius : innerRadius, long ? outerRoundness : innerRoundness, long ? longPerim : shortPerim);
      ang += step * dir;
    }
  } else {
    const n = Math.floor(points);
    if (n <= 0) return p;
    const step = (Math.PI * 2) / n;
    const perim = (2 * Math.PI * outerRadius) / (n * 4);
    for (let k = 0; k < n; k++) {
      add(outerRadius, outerRoundness, perim);
      ang += step * dir;
    }
  }
  return p;
}

export function transformPath(p: SubPath, m: Mat2D): SubPath {
  const map = (q: Pt) => m.apply(q[0], q[1]);
  return { v: p.v.map(map), i: p.i.map(map), o: p.o.map(map), closed: p.closed };
}

export function clonePath(p: SubPath): SubPath {
  return { v: p.v.map((q) => [q[0], q[1]]), i: p.i.map((q) => [q[0], q[1]]), o: p.o.map((q) => [q[0], q[1]]), closed: p.closed };
}

// ─── Drawing ─────────────────────────────────────────────────────────────

/** What a canvas path (or Path2D) offers; spelled out so this file needs no DOM types (the CLI uses it). */
interface PathSink {
  moveTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}

/** Append contours to a canvas path, optionally mapped through `m`. */
export function tracePaths(ctx: PathSink, paths: ShapePaths, m?: Mat2D) {
  for (const p of paths) {
    const n = p.v.length;
    if (n === 0) continue;
    const map = m ? (q: Pt) => m.apply(q[0], q[1]) : (q: Pt) => q;
    const v0 = map(p.v[0]);
    ctx.moveTo(v0[0], v0[1]);
    for (let k = 1; k < n; k++) {
      const c1 = map(p.o[k - 1]);
      const c2 = map(p.i[k]);
      const v = map(p.v[k]);
      ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], v[0], v[1]);
    }
    if (p.closed) {
      const c1 = map(p.o[n - 1]);
      const c2 = map(p.i[0]);
      ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], v0[0], v0[1]);
      ctx.closePath();
    }
  }
}

// ─── Cubic bezier math ───────────────────────────────────────────────────

/** A cubic as [x0, y0, x1, y1, x2, y2, x3, y3]. */
export type Cubic = [number, number, number, number, number, number, number, number];

/** The k-th segment of a contour (the closing segment is k = n - 1 on closed paths). */
export function segmentOf(p: SubPath, k: number): Cubic {
  const n = p.v.length;
  const j = (k + 1) % n;
  return [p.v[k][0], p.v[k][1], p.o[k][0], p.o[k][1], p.i[j][0], p.i[j][1], p.v[j][0], p.v[j][1]];
}

export function segmentCount(p: SubPath): number {
  const n = p.v.length;
  if (n === 0) return 0;
  return p.closed ? n : n - 1;
}

/** Point on a cubic. */
export function cubicPoint(c: Cubic, t: number): Pt {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const cc = 3 * mt * t * t;
  const d = t * t * t;
  return [a * c[0] + b * c[2] + cc * c[4] + d * c[6], a * c[1] + b * c[3] + cc * c[5] + d * c[7]];
}

function speedAt(c: Cubic, t: number): number {
  const mt = 1 - t;
  const dx = 3 * (mt * mt * (c[2] - c[0]) + 2 * mt * t * (c[4] - c[2]) + t * t * (c[6] - c[4]));
  const dy = 3 * (mt * mt * (c[3] - c[1]) + 2 * mt * t * (c[5] - c[3]) + t * t * (c[7] - c[5]));
  return Math.sqrt(dx * dx + dy * dy);
}

// 8-point Gauss-Legendre on [0, 1].
const GL_X = [0.0198550717512319, 0.1016667612931866, 0.2372337950418355, 0.4082826787521751, 0.5917173212478249, 0.7627662049581645, 0.8983332387068134, 0.9801449282487681];
const GL_W = [0.0506142681451881, 0.1111905172266872, 0.1568533229389436, 0.1813418916891810, 0.1813418916891810, 0.1568533229389436, 0.1111905172266872, 0.0506142681451881];

function gauss(c: Cubic, t0: number, t1: number): number {
  const h = t1 - t0;
  let sum = 0;
  for (let k = 0; k < 8; k++) sum += GL_W[k] * speedAt(c, t0 + h * GL_X[k]);
  return sum * h;
}

/** Arc length of a cubic between t0 and t1, adaptively refined to ~1e-7 relative. */
export function cubicLength(c: Cubic, t0 = 0, t1 = 1): number {
  const whole = gauss(c, t0, t1);
  return refine(c, t0, t1, whole, 0);
}

function refine(c: Cubic, t0: number, t1: number, whole: number, depth: number): number {
  const mid = (t0 + t1) / 2;
  const left = gauss(c, t0, mid);
  const right = gauss(c, mid, t1);
  const both = left + right;
  if (depth >= 12 || Math.abs(both - whole) <= 1e-7 * Math.max(1, both)) return both;
  return refine(c, t0, mid, left, depth + 1) + refine(c, mid, t1, right, depth + 1);
}

/** The curve parameter at arc length `target` from t = 0 (Newton with bisection fallback). */
export function cubicTAtLength(c: Cubic, target: number, total = cubicLength(c)): number {
  if (target <= 0) return 0;
  if (target >= total) return 1;
  let lo = 0;
  let hi = 1;
  let t = target / total;
  for (let k = 0; k < 30; k++) {
    // Two Gauss panels are plenty here: the Newton steps only need the length to ~1e-9 of the total.
    const err = gauss(c, 0, t / 2) + gauss(c, t / 2, t) - target;
    if (Math.abs(err) < 1e-9 * Math.max(1, total)) return t;
    if (err > 0) hi = t;
    else lo = t;
    const s = speedAt(c, t);
    let next = s > 1e-12 ? t - err / s : (lo + hi) / 2;
    if (!(next > lo && next < hi)) next = (lo + hi) / 2;
    t = next;
  }
  return t;
}

/** The part of a cubic between parameters t0 and t1. */
export function cubicSub(c: Cubic, t0: number, t1: number): Cubic {
  let cur = c;
  if (t1 < 1) cur = splitAt(cur, t1)[0];
  if (t0 > 0) cur = splitAt(cur, t1 > 0 ? t0 / t1 : 0)[1];
  return cur;
}

function splitAt(c: Cubic, t: number): [Cubic, Cubic] {
  const lerp = (a: number, b: number) => a + (b - a) * t;
  const x01 = lerp(c[0], c[2]), y01 = lerp(c[1], c[3]);
  const x12 = lerp(c[2], c[4]), y12 = lerp(c[3], c[5]);
  const x23 = lerp(c[4], c[6]), y23 = lerp(c[5], c[7]);
  const x012 = x01 + (x12 - x01) * t, y012 = y01 + (y12 - y01) * t;
  const x123 = x12 + (x23 - x12) * t, y123 = y12 + (y23 - y12) * t;
  const x = x012 + (x123 - x012) * t, y = y012 + (y123 - y012) * t;
  return [
    [c[0], c[1], x01, y01, x012, y012, x, y],
    [x, y, x123, y123, x23, y23, c[6], c[7]],
  ];
}

/** A contour's segments, their lengths and the sum; worked out once per path object (paths are not edited once built). */
export interface PathMetrics {
  cubics: Cubic[];
  lengths: number[];
  total: number;
}
const metricsCache = new WeakMap<SubPath, PathMetrics>();

export function pathMetrics(p: SubPath): PathMetrics {
  let m = metricsCache.get(p);
  if (m) return m;
  const n = segmentCount(p);
  const cubics: Cubic[] = new Array(n);
  const lengths: number[] = new Array(n);
  let total = 0;
  for (let k = 0; k < n; k++) {
    cubics[k] = segmentOf(p, k);
    lengths[k] = cubicLength(cubics[k]);
    total += lengths[k];
  }
  m = { cubics, lengths, total };
  metricsCache.set(p, m);
  return m;
}

/** Segment lengths of a contour, and their sum. Read only: the arrays are shared. */
export function contourLengths(p: SubPath): { lengths: number[]; total: number } {
  return pathMetrics(p);
}

function uncachedTotal(p: SubPath): number {
  let t = 0;
  for (let k = 0, n = segmentCount(p); k < n; k++) t += cubicLength(segmentOf(p, k));
  return t;
}

// ─── Trim paths ──────────────────────────────────────────────────────────

/** Normalized trim window, as lottie-web's TrimModifier.processShapes computes it. */
export function trimWindow(startPct: number, endPct: number, offsetDeg: number): { s: number; e: number } {
  let o = (offsetDeg % 360) / 360;
  if (o < 0) o += 1;
  const clamp = (v: number) => (v > 1 ? 1 : v < 0 ? 0 : v);
  let s = clamp(startPct / 100) + o;
  let e = clamp(endPct / 100) + o;
  if (s > e) [s, e] = [e, s];
  s = Math.round(s * 10000) * 0.0001;
  e = Math.round(e * 10000) * 0.0001;
  return { s, e };
}

interface MeasuredShape {
  paths: ShapePaths;
  data: { lengths: number[]; total: number }[];
  total: number;
}

function measure(paths: ShapePaths): MeasuredShape {
  const data = paths.map(contourLengths);
  return { paths, data, total: data.reduce((sum, d) => sum + d.total, 0) };
}

/** Which part of one shape the window covers, when shapes are trimmed one after another. */
function shapeEdges(s: number, e: number, shapeLength: number, before: number, total: number): [number, number][] {
  const windows = e <= 1 ? [[s, e]] : s >= 1 ? [[s - 1, e - 1]] : [[s, 1], [0, e - 1]];
  const out: [number, number][] = [];
  for (const [ws, we] of windows) {
    if (we * total < before || ws * total > before + shapeLength) continue;
    const a = ws * total <= before ? 0 : (ws * total - before) / shapeLength;
    const b = we * total >= before + shapeLength ? 1 : (we * total - before) / shapeLength;
    out.push([a, b]);
  }
  return out.length ? out : [[0, 0]];
}

/**
 * Cut the contours of one shape to the length window [from, to] (absolute lengths along the
 * shape, contours in order). Pieces from different contours stay separate contours. If
 * `continueFrom` is given, the first piece is appended to it (a window wrapping past the end
 * of a closed shape continues seamlessly into its start).
 */
function cutShape(m: MeasuredShape, from: number, to: number, continueFrom?: SubPath): SubPath[] {
  const out: SubPath[] = [];
  let cur: SubPath | null = continueFrom ?? null;
  if (cur) out.push(cur);
  let added = 0;
  for (let pi = 0; pi < m.paths.length; pi++) {
    const p = m.paths[pi];
    const { lengths, total } = m.data[pi];
    if (added > to) break;
    if (added + total < from || total === 0) {
      added += total;
      continue;
    }
    let piece: SubPath | null = pi === 0 && cur ? cur : null;
    let whole = true;
    for (let k = 0; k < lengths.length; k++) {
      const len = lengths[k];
      const segStart = added;
      const segEnd = added + len;
      added = segEnd;
      if (segEnd < from) {
        whole = false;
        continue;
      }
      if (segStart > to) {
        whole = false;
        break;
      }
      const seg = segmentOf(p, k);
      let cubic = seg;
      if (from > segStart || to < segEnd) {
        whole = false;
        const t0 = from > segStart ? cubicTAtLength(seg, from - segStart, len) : 0;
        const t1 = to < segEnd ? cubicTAtLength(seg, to - segStart, len) : 1;
        cubic = cubicSub(seg, t0, t1);
      }
      if (!piece) {
        piece = path(false);
        piece.v.push([cubic[0], cubic[1]]);
        piece.i.push([cubic[0], cubic[1]]);
        piece.o.push([cubic[2], cubic[3]]);
        out.push(piece);
      } else {
        piece.o[piece.o.length - 1] = [cubic[2], cubic[3]];
      }
      piece.v.push([cubic[6], cubic[7]]);
      piece.i.push([cubic[4], cubic[5]]);
      piece.o.push([cubic[6], cubic[7]]);
    }
    if (piece && whole && p.closed && piece !== continueFrom) {
      // The whole contour survived: keep it closed, with its own vertices and tangents.
      const idx = out.indexOf(piece);
      out[idx] = clonePath(p);
    }
    if (added > to) break;
  }
  // Drop zero-length pieces (a window ending exactly at a contour boundary would otherwise
  // leave a degenerate piece of the next contour, which round caps draw as a dot).
  return out.filter((q) => q === continueFrom || (q.v.length > 1 && uncachedTotal(q) > 1e-9));
}

/**
 * Trim a group of shapes (lottie-web TrimModifier semantics). `shapes` must be in lottie-web's
 * order (the order a bottom-up traversal meets them); in "individually" mode the window runs
 * through them from the last entry to the first.
 */
export function trimShapes(
  shapes: ShapePaths[],
  startPct: number,
  endPct: number,
  offsetDeg: number,
  individually: boolean,
): ShapePaths[] {
  const { s, e } = trimWindow(startPct, endPct, offsetDeg);
  if (e === s) return shapes.map(() => []);
  if ((s === 0 && e === 1) || (s === 1 && e === 0)) return shapes;
  const measured = shapes.map(measure);
  const total = measured.reduce((sum, m) => sum + m.total, 0);
  const result: ShapePaths[] = shapes.map(() => []);
  let before = 0;
  for (let idx = measured.length - 1; idx >= 0; idx--) {
    const m = measured[idx];
    let edges: [number, number][];
    if (individually && measured.length > 1) {
      edges = shapeEdges(s, e, m.total, before, total);
      before += m.total;
    } else {
      edges = [[s, e]];
    }
    const out: SubPath[] = [];
    for (const [a, b] of edges) {
      const windows: { s: number; e: number }[] =
        b <= 1 ? [{ s: m.total * a, e: m.total * b }]
        : a >= 1 ? [{ s: m.total * (a - 1), e: m.total * (b - 1) }]
        : [{ s: m.total * a, e: m.total }, { s: 0, e: m.total * (b - 1) }];
      let pieces = cutShape(m, windows[0].s, windows[0].e);
      if (windows[0].s === windows[0].e) continue;
      if (windows.length > 1) {
        const lastContour = m.paths[m.paths.length - 1];
        if (lastContour?.closed && pieces.length) {
          const tail = pieces.pop()!;
          out.push(...pieces);
          pieces = cutShape(m, windows[1].s, windows[1].e, tail);
        } else {
          out.push(...pieces);
          pieces = cutShape(m, windows[1].s, windows[1].e);
        }
      }
      out.push(...pieces);
    }
    result[idx] = out;
  }
  return result;
}

// ─── Round corners ───────────────────────────────────────────────────────

/** lottie-web RoundCornersModifier.processPath: rounds every sharp vertex by `radius`. */
export function roundCorners(p: SubPath, radius: number): SubPath {
  const out = path(p.closed);
  const n = p.v.length;
  for (let k = 0; k < n; k++) {
    const v = p.v[k];
    const o = p.o[k];
    const ii = p.i[k];
    const sharp = v[0] === o[0] && v[1] === o[1] && v[0] === ii[0] && v[1] === ii[1];
    if (!sharp) {
      triple(out, v[0], v[1], o[0], o[1], ii[0], ii[1]);
      continue;
    }
    if ((k === 0 || k === n - 1) && !p.closed) {
      triple(out, v[0], v[1], o[0], o[1], ii[0], ii[1]);
      continue;
    }
    let closer = k === 0 ? p.v[n - 1] : p.v[k - 1];
    let dist = Math.hypot(v[0] - closer[0], v[1] - closer[1]);
    let perc = dist ? Math.min(dist / 2, radius) / dist : 0;
    let vx = v[0] + (closer[0] - v[0]) * perc;
    let vy = v[1] - (v[1] - closer[1]) * perc;
    triple(out, vx, vy, vx - (vx - v[0]) * KAPPA, vy - (vy - v[1]) * KAPPA, vx, vy);
    closer = k === n - 1 ? p.v[0] : p.v[k + 1];
    dist = Math.hypot(v[0] - closer[0], v[1] - closer[1]);
    perc = dist ? Math.min(dist / 2, radius) / dist : 0;
    vx = v[0] + (closer[0] - v[0]) * perc;
    vy = v[1] + (closer[1] - v[1]) * perc;
    triple(out, vx, vy, vx, vy, vx - (vx - v[0]) * KAPPA, vy - (vy - v[1]) * KAPPA);
  }
  return out;
}
