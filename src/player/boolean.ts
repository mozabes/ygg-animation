/**
 * Boolean operations on polygons, for merge paths.
 *
 * Instead of tracking entry and exit points, which breaks on shared or touching edges, this cuts
 * every edge wherever anything meets it, then asks of each piece what the winding number is on
 * either side. Pieces with "inside" on exactly one side are the outline of the result. Coordinates
 * are snapped to a fine grid so that points that should coincide do.
 *
 * Curves are flattened first, so results are polygons. Cost grows with the square of the number of
 * edges, which is fine for the handful of shapes a merge usually combines.
 */
import type { Pt, SubPath } from './geometry.js';

export type BooleanOp = 'add' | 'subtract' | 'intersect' | 'exclude';

const GRID = 1024;
const snap = (v: number) => Math.round(v * GRID) / GRID;
const NEAR = 2 / GRID;
/** How far, in units, a flattened curve may stray from the real one. */
const FLATNESS = 0.05;

// ─── Flattening ──────────────────────────────────────────────────────────

function flattenCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, out: Pt[], depth: number) {
  const dx = p3[0] - p0[0];
  const dy = p3[1] - p0[1];
  const length = Math.hypot(dx, dy);
  const away = (q: Pt) => (length > 1e-9 ? Math.abs((q[0] - p0[0]) * dy - (q[1] - p0[1]) * dx) / length : Math.hypot(q[0] - p0[0], q[1] - p0[1]));
  if (depth >= 10 || Math.max(away(p1), away(p2)) <= FLATNESS) {
    out.push(p3);
    return;
  }
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const a = mid(p0, p1);
  const b = mid(p1, p2);
  const c = mid(p2, p3);
  const d = mid(a, b);
  const e = mid(b, c);
  const m = mid(d, e);
  flattenCubic(p0, a, d, m, out, depth + 1);
  flattenCubic(m, e, c, p3, out, depth + 1);
}

/** A path as a ring of snapped points (an open path counts as closed: it encloses an area). */
export function flatten(p: SubPath): Pt[] {
  const n = p.v.length;
  if (n < 2) return [];
  const points: Pt[] = [p.v[0]];
  const count = p.closed ? n : n - 1;
  for (let k = 0; k < count; k++) flattenCubic(p.v[k], p.o[k], p.i[(k + 1) % n], p.v[(k + 1) % n], points, 0);
  const ring: Pt[] = [];
  for (const [x, y] of points) {
    const q: Pt = [snap(x), snap(y)];
    const last = ring[ring.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) ring.push(q);
  }
  while (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
  return ring.length >= 3 ? ring : [];
}

// ─── Arrangement ─────────────────────────────────────────────────────────

interface Edge {
  a: Pt;
  b: Pt;
  /** Which operand's ring it came from. */
  operand: number;
}

const same = (p: Pt, q: Pt) => p[0] === q[0] && p[1] === q[1];
const key = (p: Pt) => `${p[0]},${p[1]}`;

/** Where `p` falls strictly inside segment a-b (0..1), if it lies on it. */
function onSegment(p: Pt, a: Pt, b: Pt): number | null {
  if (same(p, a) || same(p, b)) return null;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  if (t <= 0 || t >= 1) return null;
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) <= NEAR ? t : null;
}

/** Cut edges wherever another crosses or touches them, until nothing is left to cut. */
function splitAll(input: Edge[]): Edge[] {
  let edges = input;
  for (let pass = 0; pass < 8; pass++) {
    const cuts = edges.map(() => [] as { t: number; p: Pt }[]);
    const low = edges.map((e) => Math.min(e.a[0], e.b[0]));
    const order = edges.map((_, i) => i).sort((i, j) => low[i] - low[j]);
    for (let x = 0; x < order.length; x++) {
      const i = order[x];
      const e = edges[i];
      const right = Math.max(e.a[0], e.b[0]) + NEAR;
      for (let y = x + 1; y < order.length && low[order[y]] <= right; y++) {
        const j = order[y];
        const f = edges[j];
        if (Math.min(e.a[1], e.b[1]) > Math.max(f.a[1], f.b[1]) + NEAR || Math.min(f.a[1], f.b[1]) > Math.max(e.a[1], e.b[1]) + NEAR) continue;
        // An end of one lying on the other (this also covers edges that run along each other).
        let touched = false;
        for (const [p, target, k] of [[f.a, e, i], [f.b, e, i], [e.a, f, j], [e.b, f, j]] as [Pt, Edge, number][]) {
          const t = onSegment(p, target.a, target.b);
          if (t !== null) {
            cuts[k].push({ t, p });
            touched = true;
          }
        }
        if (touched) continue;
        const rx = e.b[0] - e.a[0];
        const ry = e.b[1] - e.a[1];
        const sx = f.b[0] - f.a[0];
        const sy = f.b[1] - f.a[1];
        const denom = rx * sy - ry * sx;
        if (denom === 0) continue;
        const t = ((f.a[0] - e.a[0]) * sy - (f.a[1] - e.a[1]) * sx) / denom;
        const u = ((f.a[0] - e.a[0]) * ry - (f.a[1] - e.a[1]) * rx) / denom;
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
        const p: Pt = [snap(e.a[0] + rx * t), snap(e.a[1] + ry * t)];
        if (!same(p, e.a) && !same(p, e.b)) cuts[i].push({ t, p });
        if (!same(p, f.a) && !same(p, f.b)) cuts[j].push({ t: u, p });
      }
    }
    if (cuts.every((c) => !c.length)) break;
    const next: Edge[] = [];
    edges.forEach((e, i) => {
      let from = e.a;
      for (const { p } of cuts[i].sort((a, b) => a.t - b.t)) {
        if (same(p, from)) continue;
        next.push({ a: from, b: p, operand: e.operand });
        from = p;
      }
      if (!same(from, e.b)) next.push({ a: from, b: e.b, operand: e.operand });
    });
    edges = next;
  }
  return edges;
}

interface Piece {
  a: Pt;
  b: Pt;
  /** Net times each operand runs along it from a to b. */
  count: number[];
}

/** One piece per distinct segment, however many rings run along it. */
function mergePieces(edges: Edge[], operands: number): Piece[] {
  const pieces = new Map<string, Piece>();
  for (const e of edges) {
    const forward = e.a[0] < e.b[0] || (e.a[0] === e.b[0] && e.a[1] < e.b[1]);
    const a = forward ? e.a : e.b;
    const b = forward ? e.b : e.a;
    const id = `${key(a)} ${key(b)}`;
    let piece = pieces.get(id);
    if (!piece) pieces.set(id, (piece = { a, b, count: new Array(operands).fill(0) }));
    piece.count[e.operand] += forward ? 1 : -1;
  }
  return [...pieces.values()].filter((p) => p.count.some((c) => c !== 0));
}

// ─── Result ──────────────────────────────────────────────────────────────

function isInside(winding: number[], op: BooleanOp): boolean {
  const inside = winding.map((w) => w !== 0);
  switch (op) {
    case 'add': return inside.some(Boolean);
    case 'subtract': return inside[0] && !inside.slice(1).some(Boolean);
    case 'intersect': return inside.every(Boolean);
    case 'exclude': return inside.filter(Boolean).length % 2 === 1;
  }
}

/** The outline pieces of the result, each directed with the inside on the same hand. */
function outline(pieces: Piece[], op: BooleanOp): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  for (const piece of pieces) {
    const mx = (piece.a[0] + piece.b[0]) / 2;
    const my = (piece.a[1] + piece.b[1]) / 2;
    const dx = piece.b[0] - piece.a[0];
    const dy = piece.b[1] - piece.a[1];
    // Cast a ray from the middle of the piece along the axis it is least parallel to.
    const alongX = Math.abs(dy) >= Math.abs(dx);
    const winding: number[] = new Array(piece.count.length).fill(0);
    for (const other of pieces) {
      if (other === piece) continue;
      const [u1, v1] = alongX ? [other.a[0], other.a[1]] : [other.a[1], other.a[0]];
      const [u2, v2] = alongX ? [other.b[0], other.b[1]] : [other.b[1], other.b[0]];
      const [mu, mv] = alongX ? [mx, my] : [my, mx];
      if (v1 <= mv === v2 <= mv) continue;
      if (u1 + ((mv - v1) / (v2 - v1)) * (u2 - u1) <= mu) continue;
      // Swapping the axes mirrors the plane, which flips the sense of a crossing.
      const sense = (v2 > v1 ? 1 : -1) * (alongX ? 1 : -1);
      for (let k = 0; k < winding.length; k++) winding[k] += other.count[k] * sense;
    }
    const own = (alongX ? Math.sign(dy) : -Math.sign(dx));
    const beyond = isInside(winding, op); // the side the ray went
    const behind = isInside(winding.map((w, k) => w + piece.count[k] * own), op);
    if (beyond === behind) continue;
    // Direct the piece so that cross(direction, toward inside) is positive.
    const nx = (alongX ? 1 : 0) * (beyond ? 1 : -1);
    const ny = (alongX ? 0 : 1) * (beyond ? 1 : -1);
    out.push(dx * ny - dy * nx > 0 ? [piece.a, piece.b] : [piece.b, piece.a]);
  }
  return out;
}

/** Join directed pieces into rings, turning as tightly as possible where several meet. */
function rings(edges: [Pt, Pt][]): Pt[][] {
  const from = new Map<string, number[]>();
  edges.forEach(([a], i) => {
    const list = from.get(key(a));
    if (list) list.push(i);
    else from.set(key(a), [i]);
  });
  const used = new Array(edges.length).fill(false);
  const out: Pt[][] = [];
  for (let start = 0; start < edges.length; start++) {
    if (used[start]) continue;
    const ring: Pt[] = [];
    let at = start;
    while (at >= 0 && !used[at]) {
      used[at] = true;
      const [a, b] = edges[at];
      ring.push(a);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      let best = -1;
      let bestTurn = -Infinity;
      for (const i of from.get(key(b)) ?? []) {
        if (used[i] && i !== start) continue;
        const ex = edges[i][1][0] - b[0];
        const ey = edges[i][1][1] - b[1];
        const turn = Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
        if (turn > bestTurn) {
          bestTurn = turn;
          best = i;
        }
      }
      at = best;
    }
    // Drop points in the middle of straight runs (left over from the cutting).
    const clean = ring.filter((p, i) => {
      const a = ring[(i + ring.length - 1) % ring.length];
      const b = ring[(i + 1) % ring.length];
      return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-9;
    });
    if (clean.length >= 3) out.push(clean);
  }
  return out;
}

/** Combine operands (each a set of rings, filled nonzero) into the rings of the result. */
export function combineRings(operands: Pt[][][], op: BooleanOp): Pt[][] {
  const edges: Edge[] = [];
  operands.forEach((list, operand) => {
    for (const ring of list) for (let i = 0; i < ring.length; i++) edges.push({ a: ring[i], b: ring[(i + 1) % ring.length], operand });
  });
  if (!edges.length) return [];
  return rings(outline(mergePieces(splitAll(edges), operands.length), op));
}

/** Merge paths on bezier paths: `operands[0]` is the one subtracted from. */
export function combinePaths(operands: SubPath[][], op: BooleanOp): SubPath[] {
  const flat = operands.map((paths) => paths.map(flatten).filter((r) => r.length));
  return combineRings(flat, op).map((ring) => ({ closed: true, v: ring, o: ring.slice(), i: ring.slice() }));
}
