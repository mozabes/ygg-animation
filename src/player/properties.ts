/**
 * Property evaluation at a frame, following lottie-web's interpolateValue / interpolateShape:
 * before the first keyframe the first value holds, after the last the last value holds, a hold
 * keyframe keeps its value until the next one, easing is a cubic bezier per segment (per axis
 * when the source has per-axis easing), and spatial keyframes travel along their motion path
 * at constant speed.
 */
import type {
  AnimatedScalarT,
  AnimatedVectorT,
  AnimatedColorT,
  AnimatedPathT,
  StaticScalarT,
  StaticVectorT,
  StaticColorT,
  StaticPathT,
  VectorKeyframeT,
  BezierHandleT,
  GradientKeyframeT,
  GradientStopsT,
} from '../schema/ygg-animation.js';
import { ScalarValue, VectorValue, ColorValue, PathValue } from '../schema/ygg-animation.js';
import { cubicLength, cubicPoint, cubicTAtLength, type Cubic, type SubPath, fromFlat } from './geometry.js';

// ─── Cubic bezier easing ────────────────────────────────────────────────

const EPSILON = 1e-7;

function bezierSample(t: number, p1: number, p2: number): number {
  return ((1 - 3 * p2 + 3 * p1) * t + (3 * p2 - 6 * p1)) * t * t + 3 * p1 * t;
}

function bezierSlope(t: number, p1: number, p2: number): number {
  return 3 * (1 - 3 * p2 + 3 * p1) * t * t + 2 * (3 * p2 - 6 * p1) * t + 3 * p1;
}

/** CSS-style cubic-bezier easing: the y for a given x on (0,0)-(x1,y1)-(x2,y2)-(1,1). */
export function solveCubicBezier(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x1 === y1 && x2 === y2) return x; // linear
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = bezierSample(t, x1, x2) - x;
    if (Math.abs(err) < EPSILON) return bezierSample(t, y1, y2);
    const slope = bezierSlope(t, x1, x2);
    if (Math.abs(slope) < 1e-6) break;
    t -= err / slope;
  }
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 40; i++) {
    const cx = bezierSample(t, x1, x2);
    if (Math.abs(cx - x) < EPSILON) break;
    if (cx < x) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return bezierSample(t, y1, y2);
}

function ease(p: number, e: BezierHandleT | null | undefined): number {
  return e ? solveCubicBezier(p, e.outX, e.outY, e.inX, e.inY) : p;
}

// ─── Keyframe search ─────────────────────────────────────────────────────

interface Keyed {
  time: number;
  hold: boolean;
}

/**
 * Where `frame` falls: the segment index and linear progress, or a clamp to the first / last
 * keyframe. A hold keyframe reports progress 0 for its whole segment.
 */
function locate<T extends Keyed>(kfs: T[], frame: number): { i: number; p: number } {
  const n = kfs.length;
  if (n === 1 || frame < kfs[0].time) return { i: 0, p: 0 };
  if (frame >= kfs[n - 1].time) return { i: n - 1, p: 0 };
  let lo = 0;
  let hi = n - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (kfs[mid].time <= frame) lo = mid;
    else hi = mid;
  }
  const a = kfs[lo];
  if (a.hold) return { i: lo, p: 0 };
  const span = kfs[hi].time - a.time;
  return { i: lo, p: span > 0 ? (frame - a.time) / span : 0 };
}

// ─── Scalars ─────────────────────────────────────────────────────────────

export function resolveScalar(
  type: ScalarValue,
  value: AnimatedScalarT | StaticScalarT | null,
  frame: number,
  fallback = 0,
): number {
  if (!value) return fallback;
  if (type === ScalarValue.StaticScalar) return (value as StaticScalarT).value;
  if (type !== ScalarValue.AnimatedScalar) return fallback;
  const kfs = (value as AnimatedScalarT).keyframes;
  if (kfs.length === 0) return fallback;
  const { i, p } = locate(kfs, frame);
  const a = kfs[i];
  if (p === 0 || i === kfs.length - 1) return a.value;
  const b = kfs[i + 1];
  return a.value + (b.value - a.value) * ease(p, a.easing);
}

// ─── Vectors ─────────────────────────────────────────────────────────────

/** Arc-length data for a motion-path segment, computed once per keyframe pair. */
const motionCache = new WeakMap<VectorKeyframeT, { cubic: Cubic; length: number }>();

function motionPath(a: VectorKeyframeT, b: VectorKeyframeT) {
  let m = motionCache.get(a);
  if (!m) {
    // Both tangents live on the segment's first keyframe (Lottie `to` / `ti`):
    // control points are start + to and end + ti.
    const cubic: Cubic = [a.x, a.y, a.x + a.outTangentX, a.y + a.outTangentY, b.x + a.inTangentX, b.y + a.inTangentY, b.x, b.y];
    m = { cubic, length: cubicLength(cubic) };
    motionCache.set(a, m);
  }
  return m;
}

export function resolveVector(
  type: VectorValue,
  value: AnimatedVectorT | StaticVectorT | null,
  frame: number,
  fallback: [number, number] = [0, 0],
): [number, number] {
  if (!value) return fallback;
  if (type === VectorValue.StaticVector) {
    const v = value as StaticVectorT;
    return [v.x, v.y];
  }
  if (type !== VectorValue.AnimatedVector) return fallback;
  const kfs = (value as AnimatedVectorT).keyframes;
  if (kfs.length === 0) return fallback;
  const { i, p } = locate(kfs, frame);
  const a = kfs[i];
  if (p === 0 || i === kfs.length - 1) return [a.x, a.y];
  const b = kfs[i + 1];
  if (a.spatial && (a.outTangentX || a.outTangentY || a.inTangentX || a.inTangentY)) {
    // Constant speed along the motion path, eased by the keyframe's (x) easing.
    const m = motionPath(a, b);
    const d = ease(p, a.easing) * m.length;
    return cubicPoint(m.cubic, cubicTAtLength(m.cubic, d, m.length));
  }
  const px = ease(p, a.easing);
  const py = a.easingY ? ease(p, a.easingY) : px;
  return [a.x + (b.x - a.x) * px, a.y + (b.y - a.y) * py];
}

/** Value just before / after `frame`, for auto-orient (lottie-web samples 0.01 frames apart). */
export function motionAngle(type: VectorValue, value: AnimatedVectorT | StaticVectorT | null, frame: number): number | null {
  if (type !== VectorValue.AnimatedVector || !value) return null;
  const kfs = (value as AnimatedVectorT).keyframes;
  if (kfs.length < 2) return null;
  let f1: number;
  let f2: number;
  if (frame <= kfs[0].time) {
    f1 = kfs[0].time + 0.01;
    f2 = kfs[0].time;
  } else if (frame >= kfs[kfs.length - 1].time) {
    f1 = kfs[kfs.length - 1].time;
    f2 = kfs[kfs.length - 1].time - 0.05;
  } else {
    f1 = frame;
    f2 = frame - 0.01;
  }
  const v1 = resolveVector(type, value, f1);
  const v2 = resolveVector(type, value, f2);
  if (v1[0] === v2[0] && v1[1] === v2[1]) return null;
  return Math.atan2(v1[1] - v2[1], v1[0] - v2[0]);
}

// ─── Colors ──────────────────────────────────────────────────────────────

export function resolveColor(
  type: ColorValue,
  value: AnimatedColorT | StaticColorT | null,
  frame: number,
): [number, number, number, number] {
  if (!value) return [0, 0, 0, 1];
  if (type === ColorValue.StaticColor) {
    const c = value as StaticColorT;
    return [c.r, c.g, c.b, c.a];
  }
  if (type !== ColorValue.AnimatedColor) return [0, 0, 0, 1];
  const kfs = (value as AnimatedColorT).keyframes;
  if (kfs.length === 0) return [0, 0, 0, 1];
  const { i, p } = locate(kfs, frame);
  const a = kfs[i];
  if (p === 0 || i === kfs.length - 1) return [a.r, a.g, a.b, a.a];
  const b = kfs[i + 1];
  const t = ease(p, a.easing);
  return [a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, a.a + (b.a - a.a) * t];
}

// ─── Paths ───────────────────────────────────────────────────────────────

const staticPathCache = new WeakMap<StaticPathT, SubPath>();

export function resolvePath(type: PathValue, value: StaticPathT | AnimatedPathT | null, frame: number): SubPath | null {
  if (!value) return null;
  if (type === PathValue.StaticPath) {
    const sp = value as StaticPathT;
    let p = staticPathCache.get(sp);
    if (!p) {
      p = fromFlat(sp.vertices, sp.closed);
      staticPathCache.set(sp, p);
    }
    return p;
  }
  if (type !== PathValue.AnimatedPath) return null;
  const kfs = (value as AnimatedPathT).keyframes;
  if (kfs.length === 0) return null;
  const { i, p } = locate(kfs, frame);
  const a = kfs[i];
  if (p === 0 || i === kfs.length - 1) return fromFlat(a.vertices, a.closed);
  const b = kfs[i + 1];
  const t = ease(p, a.easing);
  const n = Math.min(a.vertices.length, b.vertices.length);
  const out = new Array<number>(n);
  for (let k = 0; k < n; k++) out[k] = a.vertices[k] + (b.vertices[k] - a.vertices[k]) * t;
  return fromFlat(out, a.closed);
}

// ─── Gradients ───────────────────────────────────────────────────────────

/** A gradient stop as the player draws it: [position, r, g, b, a], with colors and opacities merged. */
export type MergedStop = [number, number, number, number, number];

interface ColorLike { position: number; r: number; g: number; b: number }
interface AlphaLike { position: number; alpha: number }

const mergedStops = new WeakMap<GradientStopsT, MergedStop[]>();

/**
 * The stops a gradient has at `frame`, colors and (independently positioned) opacities merged into
 * canvas stops. A static gradient is merged once per file; an animated one is interpolated pairwise
 * between its keyframes and merged each frame.
 */
export function resolveGradient(stops: GradientStopsT | null, keyframes: GradientKeyframeT[], frame: number): MergedStop[] {
  if (!keyframes.length) return stops ? merged(stops) : [];
  const { i, p } = locate(keyframes, frame);
  const a = keyframes[i];
  if (p === 0 || i === keyframes.length - 1) return a.stops ? merged(a.stops) : [];
  const b = keyframes[i + 1];
  if (!a.stops || !b.stops) return [];
  const t = ease(p, a.easing);
  const mix = (x: number, y: number) => x + (y - x) * t;
  const colors: ColorLike[] = [];
  for (let k = 0, n = Math.min(a.stops.colors.length, b.stops.colors.length); k < n; k++) {
    const u = a.stops.colors[k];
    const v = b.stops.colors[k];
    colors.push({ position: mix(u.position, v.position), r: mix(u.r, v.r), g: mix(u.g, v.g), b: mix(u.b, v.b) });
  }
  const alphas: AlphaLike[] = [];
  for (let k = 0, n = Math.min(a.stops.alphas.length, b.stops.alphas.length); k < n; k++) {
    const u = a.stops.alphas[k];
    const v = b.stops.alphas[k];
    alphas.push({ position: mix(u.position, v.position), alpha: mix(u.alpha, v.alpha) });
  }
  return mergeStops(colors, alphas);
}

function merged(stops: GradientStopsT): MergedStop[] {
  let hit = mergedStops.get(stops);
  if (!hit) mergedStops.set(stops, (hit = mergeStops(stops.colors, stops.alphas)));
  return hit;
}

/** Every position from either list, with the other channel interpolated there. */
function mergeStops(colors: ColorLike[], alphas: AlphaLike[]): MergedStop[] {
  if (!colors.length) return [];
  const colorAt = (pos: number): [number, number, number] => {
    const first = colors[0];
    if (pos <= first.position) return [first.r, first.g, first.b];
    for (let k = 1; k < colors.length; k++) {
      if (pos <= colors[k].position) {
        const u = colors[k - 1];
        const v = colors[k];
        const t = v.position > u.position ? (pos - u.position) / (v.position - u.position) : 0;
        return [u.r + (v.r - u.r) * t, u.g + (v.g - u.g) * t, u.b + (v.b - u.b) * t];
      }
    }
    const l = colors[colors.length - 1];
    return [l.r, l.g, l.b];
  };
  const alphaAt = (pos: number): number => {
    if (!alphas.length) return 1;
    if (pos <= alphas[0].position) return alphas[0].alpha;
    for (let k = 1; k < alphas.length; k++) {
      if (pos <= alphas[k].position) {
        const u = alphas[k - 1];
        const v = alphas[k];
        const t = v.position > u.position ? (pos - u.position) / (v.position - u.position) : 0;
        return u.alpha + (v.alpha - u.alpha) * t;
      }
    }
    return alphas[alphas.length - 1].alpha;
  };
  const positions = [...new Set([...colors.map((c) => c.position), ...alphas.map((x) => x.position)])].sort((x, y) => x - y);
  return positions.map((pos) => [pos, ...colorAt(pos), alphaAt(pos)]);
}
