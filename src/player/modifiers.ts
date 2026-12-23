/**
 * Path modifiers. Zig zag, offset path and pucker & bloat follow lottie-web (ZigZagModifier,
 * OffsetPathModifier, PuckerAndBloatModifier), quirks included, so pictures match. Twist has no
 * lottie-web counterpart: it follows After Effects' description and is not checked against it.
 */
import type { Pt, SubPath } from './geometry.js';

const ROUND = 0.5519;

const empty = (closed: boolean): SubPath => ({ closed, v: [], o: [], i: [] });
const push = (p: SubPath, v: Pt, o: Pt, i: Pt) => {
  p.v.push(v);
  p.o.push(o);
  p.i.push(i);
};

// ─── Cubic helpers (lottie-web's PolynomialBezier) ───────────────────────

type Seg = [Pt, Pt, Pt, Pt];

const floatEqual = (a: number, b: number) => Math.abs(a - b) * 100000 <= Math.min(Math.abs(a), Math.abs(b));
const floatZero = (f: number) => Math.abs(f) <= 0.00001;
const pointEqual = (a: Pt, b: Pt) => floatEqual(a[0], b[0]) && floatEqual(a[1], b[1]);
const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t];
const polar = (p: Pt, angle: number, length: number): Pt => [p[0] + Math.cos(angle) * length, p[1] - Math.sin(angle) * length];

/** A segment whose collapsed handles are replaced by points on the chord, so it has a direction. */
function linearized(p0: Pt, p1: Pt, p2: Pt, p3: Pt): Seg {
  return [p0, pointEqual(p0, p1) ? lerp(p0, p3, 1 / 3) : p1, pointEqual(p2, p3) ? lerp(p0, p3, 2 / 3) : p2, p3];
}

/** Segment `index` of a path; `inverted` walks it backwards. */
function segment(p: SubPath, index: number, inverted = false): Seg {
  const next = (index + 1) % p.v.length;
  return inverted ? linearized(p.v[next], p.i[next], p.o[index], p.v[index]) : linearized(p.v[index], p.o[index], p.i[next], p.v[next]);
}

/** Polynomial coefficients [a, b, c, d] of one axis. */
const coefficients = (s: Seg, k: 0 | 1) => [
  -s[0][k] + 3 * s[1][k] - 3 * s[2][k] + s[3][k],
  3 * s[0][k] - 6 * s[1][k] + 3 * s[2][k],
  -3 * s[0][k] + 3 * s[1][k],
  s[0][k],
];

function at(s: Seg, t: number): Pt {
  const x = coefficients(s, 0);
  const y = coefficients(s, 1);
  return [((x[0] * t + x[1]) * t + x[2]) * t + x[3], ((y[0] * t + y[1]) * t + y[2]) * t + y[3]];
}

function derivative(s: Seg, t: number): Pt {
  const x = coefficients(s, 0);
  const y = coefficients(s, 1);
  return [(3 * t * x[0] + 2 * x[1]) * t + x[2], (3 * t * y[0] + 2 * y[1]) * t + y[2]];
}

function split(s: Seg, t: number): [Seg, Seg] {
  if (t <= 0) return [[s[0], s[0], s[0], s[0]], s];
  if (t >= 1) return [s, [s[3], s[3], s[3], s[3]]];
  const a = lerp(s[0], s[1], t);
  const b = lerp(s[1], s[2], t);
  const c = lerp(s[2], s[3], t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const m = lerp(d, e, t);
  return [linearized(s[0], a, d, m), linearized(m, e, c, s[3])];
}

function inflections(s: Seg): number[] {
  const [ax, bx, cx] = coefficients(s, 0);
  const [ay, by, cy] = coefficients(s, 1);
  const denom = ay * bx - ax * by;
  if (floatZero(denom)) return [];
  const cusp = (-0.5 * (ay * cx - ax * cy)) / denom;
  const square = cusp * cusp - ((1 / 3) * (by * cx - bx * cy)) / denom;
  if (square < 0) return [];
  const root = Math.sqrt(square);
  if (floatZero(root)) return root > 0 && root < 1 ? [cusp] : [];
  return [cusp - root, cusp + root].filter((r) => r > 0 && r < 1);
}

function extent(s: Seg, k: 0 | 1): [number, number] {
  let min = Math.min(s[0][k], s[3][k]);
  let max = Math.max(s[0][k], s[3][k]);
  const [a, b, c] = coefficients(s, k);
  const qa = 3 * a;
  const qb = 2 * b;
  const disc = qb * qb - 4 * qa * c;
  if (qa !== 0 && disc >= 0) {
    const mid = -qb / (2 * qa);
    const delta = Math.sqrt(disc) / (2 * qa);
    for (const t of disc === 0 ? [mid] : [mid - delta, mid + delta]) {
      if (t <= 0 || t >= 1) continue;
      const v = at(s, t)[k];
      if (v < min) min = v;
      else if (v > max) max = v;
    }
  }
  return [min, max];
}

interface Box { s: Seg; t1: number; t: number; t2: number; cx: number; cy: number; w: number; h: number }

function box(s: Seg, t1: number, t2: number): Box {
  const [x0, x1] = extent(s, 0);
  const [y0, y1] = extent(s, 1);
  return { s, t1, t2, t: (t1 + t2) / 2, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

function halves(b: Box): [Box, Box] {
  const [l, r] = split(b.s, 0.5);
  return [box(l, b.t1, b.t), box(r, b.t, b.t2)];
}

function crossings(a: Box, b: Box, depth: number, out: [number, number][]) {
  if (!(Math.abs(a.cx - b.cx) * 2 < a.w + b.w && Math.abs(a.cy - b.cy) * 2 < a.h + b.h)) return;
  if (depth >= 7 || (a.w <= 2 && a.h <= 2 && b.w <= 2 && b.h <= 2)) {
    out.push([a.t, b.t]);
    return;
  }
  const as = halves(a);
  const bs = halves(b);
  for (const x of as) for (const y of bs) crossings(x, y, depth + 1, out);
}

/** The first place two segments cross that is not simply the end of the first. */
function intersection(a: Seg, b: Seg): [number, number] | null {
  const found: [number, number][] = [];
  crossings(box(a, 0, 1), box(b, 0, 1), 0, found);
  if (found.length && floatEqual(found[0][0], 1)) found.shift();
  return found[0] ?? null;
}

function lineIntersection(a1: Pt, a2: Pt, b1: Pt, b2: Pt): Pt | null {
  type V = [number, number, number];
  const cross = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const r = cross(cross([a1[0], a1[1], 1], [a2[0], a2[1], 1]), cross([b1[0], b1[1], 1], [b2[0], b2[1], 1]));
  return floatZero(r[2]) ? null : [r[0] / r[2], r[1] / r[2]];
}

// ─── Pucker & bloat ──────────────────────────────────────────────────────

export function puckerBloat(p: SubPath, amount: number): SubPath {
  const k = amount / 100;
  const n = p.v.length;
  let cx = 0;
  let cy = 0;
  for (const v of p.v) {
    cx += v[0] / n;
    cy += v[1] / n;
  }
  // Vertices move toward the centre by k; handles move away by k.
  const move = (q: Pt, t: number): Pt => [q[0] + (cx - q[0]) * t, q[1] + (cy - q[1]) * t];
  return { closed: p.closed, v: p.v.map((q) => move(q, k)), o: p.o.map((q) => move(q, -k)), i: p.i.map((q) => move(q, -k)) };
}

// ─── Zig zag ─────────────────────────────────────────────────────────────

export function zigZag(p: SubPath, size: number, ridges: number, smooth: boolean): SubPath {
  const n = p.v.length;
  const out = empty(p.closed);
  const count = p.closed ? n : n - 1;
  if (count <= 0) return out;
  const frequency = Math.max(0, Math.round(ridges));
  const point = (v: Pt, angle: number, direction: number, outLength: number, inLength: number) => {
    const at: Pt = polar(v, angle, direction * size);
    push(out, at, polar(at, angle - Math.PI / 2, outLength), polar(at, angle + Math.PI / 2, inLength));
  };
  const corner = (index: number, direction: number) => {
    const v = p.v[index % n];
    const prev = p.v[index === 0 ? n - 1 : index - 1];
    const next = p.v[(index + 1) % n];
    // Perpendicular to the line joining the neighbours.
    const dx = next[0] - prev[0];
    const dy = next[1] - prev[1];
    const rot = -Math.PI * 0.5;
    const angle = -Math.atan2(Math.sin(rot) * dx + Math.cos(rot) * dy, Math.cos(rot) * dx - Math.sin(rot) * dy);
    const handle = (q: Pt) => (smooth ? distance(v, q) / ((frequency + 1) * 2) : 0);
    point(v, angle, direction, handle(next), handle(prev));
  };
  let direction = -1;
  corner(0, direction);
  for (let k = 0; k < count; k++) {
    const s = segment(p, k);
    direction = -direction;
    const handle = smooth ? distance(s[0], s[3]) / ((frequency + 1) * 2) : 0;
    for (let r = 0; r < frequency; r++) {
      const t = (r + 1) / (frequency + 1);
      const d = derivative(s, t);
      point(at(s, t), Math.atan2(d[0], d[1]), direction, handle, handle);
      direction = -direction;
    }
    corner(k + 1, direction);
  }
  return out;
}

// ─── Offset path ─────────────────────────────────────────────────────────

function offsetLine(a: Pt, b: Pt, amount: number): [Pt, Pt] {
  const angle = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return [polar(a, angle, amount), polar(b, angle, amount)];
}

function offsetSegment(s: Seg, amount: number): Seg {
  const [p0, a] = offsetLine(s[0], s[1], amount);
  const [b0, b1] = offsetLine(s[1], s[2], amount);
  const [c, p3] = offsetLine(s[2], s[3], amount);
  return [p0, lineIntersection(p0, a, b0, b1) ?? a, lineIntersection(c, p3, b0, b1) ?? c, p3];
}

/** Split at inflections first, so each piece's control polygon is convex, then offset each. */
function offsetPieces(s: Seg, amount: number): Seg[] {
  const flex = inflections(s);
  if (!flex.length) return [offsetSegment(s, amount)];
  const [left, rest] = split(s, flex[0]);
  if (flex.length === 1 || floatEqual(flex[1], 1)) return [offsetSegment(left, amount), offsetSegment(rest, amount)];
  const [mid, right] = split(rest, (flex[1] - flex[0]) / (1 - flex[0]));
  return [offsetSegment(left, amount), offsetSegment(mid, amount), offsetSegment(right, amount)];
}

/** Cut off the parts of neighbouring runs that cross each other. */
function prunePair(a: Seg[], b: Seg[]): [Seg[], Seg[]] {
  const outA = a.slice();
  const outB = b.slice();
  let hit = intersection(a[a.length - 1], b[0]);
  if (hit) {
    outA[a.length - 1] = split(a[a.length - 1], hit[0])[0];
    outB[0] = split(b[0], hit[1])[1];
  }
  if (a.length > 1 && b.length > 1) {
    hit = intersection(a[0], b[b.length - 1]);
    if (hit) return [[split(a[0], hit[0])[0]], [split(b[b.length - 1], hit[1])[1]]];
  }
  return [outA, outB];
}

export type Join = 'miter' | 'round' | 'bevel';

/** Join the end of one offset piece to the start of the next; returns where the outline now is. */
function joinPieces(out: SubPath, a: Seg, b: Seg, join: Join, miterLimit: number): Pt {
  const p0 = a[3];
  const p1 = b[0];
  if (join === 'bevel' || pointEqual(p0, p1)) return p0;
  if (join === 'round') {
    const da = derivative(a, 1);
    const db = derivative(b, 0);
    const angleOut = -Math.atan2(da[1], da[0]);
    const angleIn = -Math.atan2(db[1], db[0]) + Math.PI;
    const centre = lineIntersection(p0, polar(p0, angleOut + Math.PI / 2, 100), p1, polar(p1, angleOut + Math.PI / 2, 100));
    const radius = centre ? distance(centre, p0) : distance(p0, p1) / 2;
    out.o[out.o.length - 1] = polar(p0, angleOut, 2 * radius * ROUND);
    push(out, p1, p1, polar(p1, angleIn, 2 * radius * ROUND));
    return p1;
  }
  const t0 = pointEqual(p0, a[2]) ? a[0] : a[2];
  const t1 = pointEqual(p1, b[1]) ? b[3] : b[1];
  const hit = lineIntersection(t0, p0, p1, t1);
  if (hit && distance(hit, p0) < miterLimit) {
    push(out, hit, hit, hit);
    return hit;
  }
  return p0;
}

export function offsetPath(p: SubPath, amount: number, join: Join, miterLimit: number): SubPath {
  const out = empty(p.closed);
  const n = p.v.length;
  const count = p.closed ? n : n - 1;
  let runs: Seg[][] = [];
  for (let k = 0; k < count; k++) runs.push(offsetPieces(segment(p, k), amount));
  // An open path is outlined on both sides: out along it and back.
  if (!p.closed) for (let k = count - 1; k >= 0; k--) runs.push(offsetPieces(segment(p, k, true), amount));
  for (let k = 1; k < runs.length; k++) [runs[k - 1], runs[k]] = prunePair(runs[k - 1], runs[k]);
  if (runs.length > 1) {
    const [last, first] = prunePair(runs[runs.length - 1], runs[0]);
    runs[runs.length - 1] = last;
    runs[0] = first;
  }
  let lastPoint: Pt | null = null;
  let lastSeg: Seg | null = null;
  for (const run of runs) {
    if (lastSeg) lastPoint = joinPieces(out, lastSeg, run[0], join, miterLimit);
    lastSeg = run[run.length - 1];
    for (const s of run) {
      if (lastPoint && pointEqual(s[0], lastPoint)) out.o[out.o.length - 1] = s[1];
      else push(out, s[0], s[1], s[0]);
      push(out, s[3], s[3], s[2]);
      lastPoint = s[3];
    }
  }
  if (lastSeg) joinPieces(out, lastSeg, runs[0][0], join, miterLimit);
  return out;
}

// ─── Twist ───────────────────────────────────────────────────────────────

const TWIST_STEPS = 8;

/**
 * Turn points around `centre` by `degrees` at the centre, falling off to nothing at the farthest
 * vertex of the shape. Segments are cut into pieces first so straight edges can curl.
 */
export function twist(paths: SubPath[], degrees: number, centre: Pt): SubPath[] {
  let radius = 0;
  for (const p of paths) for (const v of p.v) radius = Math.max(radius, distance(v, centre));
  if (!radius) return paths;
  const turn = (qx: number, qy: number): Pt => {
    const x = qx - centre[0];
    const y = qy - centre[1];
    // Not Math.hypot, which is several times slower.
    const a = (degrees * Math.PI) / 180 * Math.max(0, 1 - Math.sqrt(x * x + y * y) / radius);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    return [centre[0] + x * cos - y * sin, centre[1] + x * sin + y * cos];
  };
  return paths.map((p) => {
    const n = p.v.length;
    const count = p.closed ? n : n - 1;
    if (count <= 0) return p;
    const out = empty(p.closed);
    const first = turn(p.v[0][0], p.v[0][1]);
    push(out, first, first, first);
    for (let k = 0; k < count; k++) {
      const next = (k + 1) % n;
      let [x0, y0] = p.v[k];
      let [x1, y1] = p.o[k];
      let [x2, y2] = p.i[next];
      const [x3, y3] = p.v[next];
      // The same as `split`, a step at a time, in plain numbers: this runs for every piece of every frame.
      for (let step = 0; step < TWIST_STEPS - 1; step++) {
        const t = 1 / (TWIST_STEPS - step);
        const s = 1 - t;
        let ax = x0 * s + x1 * t, ay = y0 * s + y1 * t;
        const bx = x1 * s + x2 * t, by = y1 * s + y2 * t;
        let cx = x2 * s + x3 * t, cy = y2 * s + y3 * t;
        let dx = ax * s + bx * t, dy = ay * s + by * t;
        let ex = bx * s + cx * t, ey = by * s + cy * t;
        const mx = dx * s + ex * t, my = dy * s + ey * t;
        // Handles that sit on their point go onto the chord, as in `linearized`.
        if (floatEqual(x0, ax) && floatEqual(y0, ay)) [ax, ay] = [x0 * (1 - 1 / 3) + mx * (1 / 3), y0 * (1 - 1 / 3) + my * (1 / 3)];
        if (floatEqual(dx, mx) && floatEqual(dy, my)) [dx, dy] = [x0 * (1 - 2 / 3) + mx * (2 / 3), y0 * (1 - 2 / 3) + my * (2 / 3)];
        if (floatEqual(mx, ex) && floatEqual(my, ey)) [ex, ey] = [mx * (1 - 1 / 3) + x3 * (1 / 3), my * (1 - 1 / 3) + y3 * (1 / 3)];
        if (floatEqual(cx, x3) && floatEqual(cy, y3)) [cx, cy] = [mx * (1 - 2 / 3) + x3 * (2 / 3), my * (1 - 2 / 3) + y3 * (2 / 3)];
        out.o[out.o.length - 1] = turn(ax, ay);
        const end = turn(mx, my);
        push(out, end, end, turn(dx, dy));
        [x0, y0, x1, y1, x2, y2] = [mx, my, ex, ey, cx, cy];
      }
      out.o[out.o.length - 1] = turn(x1, y1);
      const end = turn(x3, y3);
      push(out, end, end, turn(x2, y2));
    }
    if (p.closed) {
      // The last point repeats the first: fold it into it.
      out.i[0] = out.i[out.i.length - 1];
      out.v.pop();
      out.o.pop();
      out.i.pop();
    }
    return out;
  });
}
