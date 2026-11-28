import type {
  AnimatedScalarT,
  AnimatedVectorT,
  AnimatedColorT,
  StaticScalarT,
  StaticVectorT,
  StaticColorT,
  ScalarKeyframeT,
  VectorKeyframeT,
  ColorKeyframeT,
  BezierHandleT,
} from '../schema/ygg-animation.js';
import { ScalarValue, VectorValue, ColorValue } from '../schema/ygg-animation.js';

// ─── Cubic bezier easing ────────────────────────────────────────────────

const EPSILON = 1e-6;
const MAX_ITERATIONS = 8;

/**
 * Attempt to solve t for a given x on a cubic bezier curve (x1,y1,x2,y2).
 * Uses Newton-Raphson with bisection fallback.
 */
export function solveCubicBezier(
  x: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  // Newton-Raphson
  let t = x;
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const cx = bezierSample(t, x1, x2);
    const dx = cx - x;
    if (Math.abs(dx) < EPSILON) return bezierSample(t, y1, y2);
    const slope = bezierSlope(t, x1, x2);
    if (Math.abs(slope) < EPSILON) break;
    t -= dx / slope;
  }

  // Bisection fallback
  let lo = 0;
  let hi = 1;
  t = x;
  for (let i = 0; i < 20; i++) {
    const cx = bezierSample(t, x1, x2);
    if (Math.abs(cx - x) < EPSILON) return bezierSample(t, y1, y2);
    if (cx < x) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return bezierSample(t, y1, y2);
}

function bezierSample(t: number, p1: number, p2: number): number {
  // B(t) = 3(1-t)^2*t*p1 + 3(1-t)*t^2*p2 + t^3
  return ((1 - 3 * p2 + 3 * p1) * t + (3 * p2 - 6 * p1)) * t * t + 3 * p1 * t;
}

function bezierSlope(t: number, p1: number, p2: number): number {
  return 3 * (1 - 3 * p2 + 3 * p1) * t * t + 2 * (3 * p2 - 6 * p1) * t + 3 * p1;
}

// ─── Keyframe search ─────────────────────────────────────────────────────

function findKeyframePair<T extends { time: number }>(
  keyframes: T[],
  frame: number,
): [T, T, number] | null {
  const len = keyframes.length;
  if (len === 0) return null;
  if (frame <= keyframes[0].time) return null;
  if (frame >= keyframes[len - 1].time) return null;

  // Binary search for the pair
  let lo = 0;
  let hi = len - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (keyframes[mid].time <= frame) lo = mid;
    else hi = mid;
  }

  return [keyframes[lo], keyframes[hi], 0];
}

function getEasedProgress(
  frame: number,
  fromTime: number,
  toTime: number,
  easing: BezierHandleT | null,
): number {
  const duration = toTime - fromTime;
  if (duration <= 0) return 0;
  const t = (frame - fromTime) / duration;
  if (!easing) return t;
  return solveCubicBezier(t, easing.outX, easing.outY, easing.inX, easing.inY);
}

// ─── Scalar interpolation ────────────────────────────────────────────────

export function interpolateScalarKeyframes(
  keyframes: ScalarKeyframeT[],
  frame: number,
): number {
  if (keyframes.length === 0) return 0;
  if (frame <= keyframes[0].time) return keyframes[0].value;
  if (frame >= keyframes[keyframes.length - 1].time) return keyframes[keyframes.length - 1].value;

  const pair = findKeyframePair(keyframes, frame);
  if (!pair) return keyframes[0].value;
  const [from, to] = pair;
  const t = getEasedProgress(frame, from.time, to.time, from.easing);
  return from.value + (to.value - from.value) * t;
}

export function resolveScalar(
  type: ScalarValue,
  value: AnimatedScalarT | StaticScalarT | null,
  frame: number,
): number {
  if (!value) return 0;
  if (type === ScalarValue.StaticScalar) {
    return (value as StaticScalarT).value;
  }
  if (type === ScalarValue.AnimatedScalar) {
    return interpolateScalarKeyframes((value as AnimatedScalarT).keyframes, frame);
  }
  return 0;
}

// ─── Vector interpolation ────────────────────────────────────────────────

export function interpolateVectorKeyframes(
  keyframes: VectorKeyframeT[],
  frame: number,
): [number, number] {
  if (keyframes.length === 0) return [0, 0];
  if (frame <= keyframes[0].time) return [keyframes[0].x, keyframes[0].y];
  const last = keyframes[keyframes.length - 1];
  if (frame >= last.time) return [last.x, last.y];

  const pair = findKeyframePair(keyframes, frame);
  if (!pair) return [keyframes[0].x, keyframes[0].y];
  const [from, to] = pair;
  const t = getEasedProgress(frame, from.time, to.time, from.easing);
  return [
    from.x + (to.x - from.x) * t,
    from.y + (to.y - from.y) * t,
  ];
}

export function resolveVector(
  type: VectorValue,
  value: AnimatedVectorT | StaticVectorT | null,
  frame: number,
): [number, number] {
  if (!value) return [0, 0];
  if (type === VectorValue.StaticVector) {
    const v = value as StaticVectorT;
    return [v.x, v.y];
  }
  if (type === VectorValue.AnimatedVector) {
    return interpolateVectorKeyframes((value as AnimatedVectorT).keyframes, frame);
  }
  return [0, 0];
}

// ─── Color interpolation ─────────────────────────────────────────────────

export function interpolateColorKeyframes(
  keyframes: ColorKeyframeT[],
  frame: number,
): [number, number, number, number] {
  if (keyframes.length === 0) return [0, 0, 0, 1];
  if (frame <= keyframes[0].time) {
    const k = keyframes[0];
    return [k.r, k.g, k.b, k.a];
  }
  const last = keyframes[keyframes.length - 1];
  if (frame >= last.time) return [last.r, last.g, last.b, last.a];

  const pair = findKeyframePair(keyframes, frame);
  if (!pair) {
    const k = keyframes[0];
    return [k.r, k.g, k.b, k.a];
  }
  const [from, to] = pair;
  const t = getEasedProgress(frame, from.time, to.time, from.easing);
  return [
    from.r + (to.r - from.r) * t,
    from.g + (to.g - from.g) * t,
    from.b + (to.b - from.b) * t,
    from.a + (to.a - from.a) * t,
  ];
}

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
  if (type === ColorValue.AnimatedColor) {
    return interpolateColorKeyframes((value as AnimatedColorT).keyframes, frame);
  }
  return [0, 0, 0, 1];
}
