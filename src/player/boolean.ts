/**
 * Boolean operations on polygons, for merge paths.
 *
 * Instead of tracking entry and exit points, which breaks on shared or touching edges, this cuts
 * every edge wherever anything meets it, then asks of each piece what the winding number is on
 * either side. Pieces with "inside" on exactly one side are the outline of the result. Coordinates
 * are snapped to a fine grid so that points that should coincide do.
 *
 * Curves are flattened first, so results are polygons. A merge of moving shapes runs again in every
 * frame, so points are told apart by number, and an edge is only held against those near it.
 */
import type { Pt, SubPath } from './geometry.js';

export type BooleanOp = 'add' | 'subtract' | 'intersect' | 'exclude';

const GRID = 1024;
const snap = (v: number) => Math.round(v * GRID) / GRID;
const NEAR = 2 / GRID;
/** How far, in units, a flattened curve may stray from the real one. */
const FLATNESS = 0.05;

// ─── Flattening ──────────────────────────────────────────────────────────

function flattenCubic(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, out: Pt[], depth: number) {
  const dx = x3 - x0;
  const dy = y3 - y0;
  const length = Math.sqrt(dx * dx + dy * dy);
  // How far the handles are from the chord, or from the start if it has no length.
  const away = length > 1e-9
    ? Math.max(Math.abs((x1 - x0) * dy - (y1 - y0) * dx), Math.abs((x2 - x0) * dy - (y2 - y0) * dx)) / length
    : Math.sqrt(Math.max((x1 - x0) ** 2 + (y1 - y0) ** 2, (x2 - x0) ** 2 + (y2 - y0) ** 2));
  if (depth >= 10 || away <= FLATNESS) {
    out.push([x3, y3]);
    return;
  }
  const ax = (x0 + x1) / 2, ay = (y0 + y1) / 2;
  const bx = (x1 + x2) / 2, by = (y1 + y2) / 2;
  const cx = (x2 + x3) / 2, cy = (y2 + y3) / 2;
  const ex = (ax + bx) / 2, ey = (ay + by) / 2;
  const fx = (bx + cx) / 2, fy = (by + cy) / 2;
  const mx = (ex + fx) / 2, my = (ey + fy) / 2;
  flattenCubic(x0, y0, ax, ay, ex, ey, mx, my, out, depth + 1);
  flattenCubic(mx, my, fx, fy, cx, cy, x3, y3, out, depth + 1);
}

/** A path as a ring of snapped points (an open path counts as closed: it encloses an area). */
export function flatten(p: SubPath): Pt[] {
  const n = p.v.length;
  if (n < 2) return [];
  const points: Pt[] = [p.v[0]];
  const count = p.closed ? n : n - 1;
  for (let k = 0; k < count; k++) {
    const next = (k + 1) % n;
    flattenCubic(p.v[k][0], p.v[k][1], p.o[k][0], p.o[k][1], p.i[next][0], p.i[next][1], p.v[next][0], p.v[next][1], points, 0);
  }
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

/** Gives equal points the same number, counting up from 0. */
class PointIds {
  count = 0;
  private readonly slots: Int32Array;
  private readonly points: Pt[] = [];

  constructor(most: number) {
    this.slots = new Int32Array(2 ** Math.ceil(Math.log2(most * 2 + 1)));
  }

  of(p: Pt): number {
    const mask = this.slots.length - 1;
    let hash = Math.imul(p[0] * GRID, 0x9e3779b1) ^ Math.imul(p[1] * GRID, 0x85ebca6b);
    hash ^= hash >>> 15;
    // A slot holds the point's number plus one, so that 0 is an empty slot.
    for (let at = hash & mask; ; at = (at + 1) & mask) {
      const id = this.slots[at] - 1;
      if (id < 0) {
        this.points.push(p);
        this.slots[at] = ++this.count;
        return this.count - 1;
      }
      if (same(this.points[id], p)) return id;
    }
  }
}

/** Where `p` falls strictly inside segment a-b (0..1), or -1 if it doesn't lie on it. */
function onSegment(p: Pt, a: Pt, b: Pt): number {
  if (same(p, a) || same(p, b)) return -1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  if (!(t > 0 && t < 1)) return -1;
  const x = a[0] + dx * t - p[0];
  const y = a[1] + dy * t - p[1];
  return x * x + y * y <= NEAR * NEAR ? t : -1;
}

type Cut = { t: number; p: Pt };

/** Cut edges wherever another crosses or touches them, until nothing is left to cut. */
function splitAll(input: Edge[]): Edge[] {
  let edges = input;
  // Two edges that didn't cut each other in one pass won't in the next, so one of them must be new.
  let isNew: boolean[] = edges.map(() => true);
  for (let pass = 0; pass < 8; pass++) {
    const cuts: (Cut[] | undefined)[] = new Array(edges.length).fill(undefined);
    let isCut = false;
    const cut = (i: number, t: number, p: Pt) => {
      isCut = true;
      (cuts[i] ??= []).push({ t, p });
    };
    const touch = (p: Pt, i: number): boolean => {
      const t = onSegment(p, edges[i].a, edges[i].b);
      if (t >= 0) cut(i, t, p);
      return t >= 0;
    };
    const low = edges.map((e) => Math.min(e.a[0], e.b[0]));
    const order = edges.map((_, i) => i).sort((i, j) => low[i] - low[j]);
    for (let x = 0; x < order.length; x++) {
      const i = order[x];
      const e = edges[i];
      const right = Math.max(e.a[0], e.b[0]) + NEAR;
      const top = Math.min(e.a[1], e.b[1]) - NEAR;
      const bottom = Math.max(e.a[1], e.b[1]) + NEAR;
      for (let y = x + 1; y < order.length && low[order[y]] <= right; y++) {
        const j = order[y];
        if (!isNew[i] && !isNew[j]) continue;
        const f = edges[j];
        if ((f.a[1] < top && f.b[1] < top) || (f.a[1] > bottom && f.b[1] > bottom)) continue;
        // An end of one lying on the other (this also covers edges that run along each other).
        let touched = touch(f.a, i);
        touched = touch(f.b, i) || touched;
        touched = touch(e.a, j) || touched;
        touched = touch(e.b, j) || touched;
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
        if (!same(p, e.a) && !same(p, e.b)) cut(i, t, p);
        if (!same(p, f.a) && !same(p, f.b)) cut(j, u, p);
      }
    }
    if (!isCut) break;
    const next: Edge[] = [];
    const nextIsNew: boolean[] = [];
    const add = (edge: Edge, fresh: boolean) => {
      next.push(edge);
      nextIsNew.push(fresh);
    };
    edges.forEach((e, i) => {
      const own = cuts[i];
      if (!own) return add(e, false);
      let from = e.a;
      for (const { p } of own.sort((a, b) => a.t - b.t)) {
        if (same(p, from)) continue;
        add({ a: from, b: p, operand: e.operand }, true);
        from = p;
      }
      if (!same(from, e.b)) add({ a: from, b: e.b, operand: e.operand }, true);
    });
    edges = next;
    isNew = nextIsNew;
  }
  return edges;
}

interface Piece {
  a: Pt;
  b: Pt;
  /** The numbers of a and b. */
  from: number;
  to: number;
  /** Net times each operand runs along it from a to b. */
  count: number[];
}

/** One piece per distinct segment, however many rings run along it. */
function mergePieces(edges: Edge[], operands: number): Piece[] {
  const most = edges.length * 2;
  const ids = new PointIds(most);
  const pieces = new Map<number, Piece>();
  for (const e of edges) {
    const forward = e.a[0] < e.b[0] || (e.a[0] === e.b[0] && e.a[1] < e.b[1]);
    const a = forward ? e.a : e.b;
    const b = forward ? e.b : e.a;
    const from = ids.of(a);
    const to = ids.of(b);
    const id = from * most + to;
    let piece = pieces.get(id);
    if (!piece) pieces.set(id, (piece = { a, b, from, to, count: new Array(operands).fill(0) }));
    piece.count[e.operand] += forward ? 1 : -1;
  }
  return [...pieces.values()].filter((p) => p.count.some((c) => c !== 0));
}

/** A piece with a direction, and the numbers of its ends. */
type Directed = Omit<Piece, 'count'>;

// ─── Result ──────────────────────────────────────────────────────────────

function isInside(winding: number[], op: BooleanOp): boolean {
  let inside = 0;
  for (const w of winding) if (w !== 0) inside++;
  switch (op) {
    case 'add': return inside > 0;
    case 'subtract': return inside === 1 && winding[0] !== 0;
    case 'intersect': return inside === winding.length;
    case 'exclude': return inside % 2 === 1;
  }
}

/** The pieces by where they are along one axis (0 or 1), so that a line across it only meets a few. */
class Bands {
  private readonly low: number;
  private readonly scale: number;
  private readonly bands: Piece[][];

  constructor(pieces: Piece[], axis: 0 | 1) {
    let low = Infinity;
    let high = -Infinity;
    for (const { a, b } of pieces) {
      low = Math.min(low, a[axis], b[axis]);
      high = Math.max(high, a[axis], b[axis]);
    }
    const count = Math.min(1024, Math.max(1, pieces.length >> 2));
    this.low = low;
    this.scale = high > low ? count / (high - low) : 0;
    this.bands = Array.from({ length: count }, () => []);
    for (const piece of pieces) {
      const a = this.band(piece.a[axis]);
      const b = this.band(piece.b[axis]);
      for (let k = Math.min(a, b); k <= Math.max(a, b); k++) this.bands[k].push(piece);
    }
  }

  private band(at: number): number {
    return Math.min(this.bands.length - 1, Math.floor((at - this.low) * this.scale));
  }

  at(at: number): Piece[] {
    return this.bands[this.band(at)];
  }
}

/** The outline pieces of the result, each directed with the inside on the same hand. */
function outline(pieces: Piece[], op: BooleanOp, operands: number): Directed[] {
  const out: Directed[] = [];
  const bands = [new Bands(pieces, 0), new Bands(pieces, 1)];
  const winding: number[] = new Array(operands).fill(0);
  for (const piece of pieces) {
    const { a, b, from, to, count } = piece;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    // Cast a ray from the middle of the piece along the axis it is least parallel to.
    const alongX = Math.abs(dy) >= Math.abs(dx);
    const u = alongX ? 0 : 1;
    const v = alongX ? 1 : 0;
    const mu = (a[u] + b[u]) / 2;
    const mv = (a[v] + b[v]) / 2;
    winding.fill(0);
    for (const other of bands[v].at(mv)) {
      const v1 = other.a[v];
      const v2 = other.b[v];
      if (v1 <= mv === v2 <= mv || other === piece) continue;
      const u1 = other.a[u];
      if (u1 + ((mv - v1) / (v2 - v1)) * (other.b[u] - u1) <= mu) continue;
      // Swapping the axes mirrors the plane, which flips the sense of a crossing.
      const sense = v2 > v1 === alongX ? 1 : -1;
      for (let k = 0; k < operands; k++) winding[k] += other.count[k] * sense;
    }
    const own = alongX ? Math.sign(dy) : -Math.sign(dx);
    const beyond = isInside(winding, op); // the side the ray went
    for (let k = 0; k < operands; k++) winding[k] += count[k] * own;
    const behind = isInside(winding, op);
    if (beyond === behind) continue;
    // Direct the piece so that cross(direction, toward inside) is positive.
    const toward = beyond ? 1 : -1;
    const turn = alongX ? -dy * toward : dx * toward;
    out.push(turn > 0 ? { a, b, from, to } : { a: b, b: a, from: to, to: from });
  }
  return out;
}

/** Join directed pieces into rings, turning as tightly as possible where several meet. */
function rings(edges: Directed[]): Pt[][] {
  const starting = new Map<number, number[]>();
  edges.forEach(({ from }, i) => {
    const list = starting.get(from);
    if (list) list.push(i);
    else starting.set(from, [i]);
  });
  const used = new Array(edges.length).fill(false);
  const out: Pt[][] = [];
  for (let start = 0; start < edges.length; start++) {
    if (used[start]) continue;
    const ring: Pt[] = [];
    let at = start;
    while (at >= 0 && !used[at]) {
      used[at] = true;
      const { a, b, to } = edges[at];
      ring.push(a);
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      let best = -1;
      let bestTurn = -Infinity;
      for (const i of starting.get(to) ?? []) {
        if (used[i] && i !== start) continue;
        const ex = edges[i].b[0] - b[0];
        const ey = edges[i].b[1] - b[1];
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
  return rings(outline(mergePieces(splitAll(edges), operands.length), op, operands.length));
}

/** Merge paths on bezier paths: `operands[0]` is the one subtracted from. */
export function combinePaths(operands: SubPath[][], op: BooleanOp): SubPath[] {
  const flat = operands.map((paths) => paths.map(flatten).filter((r) => r.length));
  return combineRings(flat, op).map((ring) => ({ closed: true, v: ring, o: ring.slice(), i: ring.slice() }));
}
