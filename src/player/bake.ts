/**
 * Bake expressions into keyframes: sample each expression-driven property over its layer's life
 * and replace the expression with the result. The animation then plays the same without running
 * any code (load it with `expressions: false`, or just leave the expressions out). What baking
 * cannot capture is anything that reads live input, which is what overrides are for.
 */
import type { AnimationT, LayerT } from '../schema/ygg-animation.js';
import {
  AnimatedColorT,
  AnimatedPathT,
  AnimatedScalarT,
  AnimatedVectorT,
  ColorKeyframeT,
  PathKeyframeT,
  ScalarKeyframeT,
  VectorKeyframeT,
} from '../schema/ygg-animation.js';
import { ColorValue, PathValue, ScalarValue, VectorValue } from '../schema/ygg-animation.js';
import { Bindings, componentsOf, kindOf, locate, type PropKind } from './bindings.js';
import { installExpressions, type ExpressionOptions } from './expressions.js';
import type { SubPath } from './geometry.js';
import { finalizeAnimation, quantizePaths } from '../format.js';

export interface BakeOptions extends ExpressionOptions {
  /** Frames between samples. Default 1 (every frame). */
  step?: number;
  /**
   * Keyframes that linear interpolation between their neighbours reproduces to within this much
   * (in the property's own units, per component; colors are 0..1) are dropped. Default 0.01; 0 keeps every sample.
   */
  tolerance?: number;
}

function flat(p: SubPath): number[] {
  const out: number[] = [];
  p.v.forEach((pt, i) => out.push(pt[0], pt[1], p.i[i][0] - pt[0], p.i[i][1] - pt[1], p.o[i][0] - pt[0], p.o[i][1] - pt[1]));
  return out;
}

/** Indices to keep so that lerping between them stays within `eps` of every sample (Douglas-Peucker on time + components). */
function simplify(times: number[], comps: number[][], eps: number): number[] {
  const n = times.length;
  if (eps <= 0 || n <= 2 || comps.some((c) => c.length !== comps[0].length)) return times.map((_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let err = 0;
    for (let i = a + 1; i < b; i++) {
      const u = (times[i] - times[a]) / (times[b] - times[a]);
      let e = 0;
      for (let k = 0; k < comps[i].length; k++) e = Math.max(e, Math.abs(comps[i][k] - (comps[a][k] + (comps[b][k] - comps[a][k]) * u)));
      if (e > err) {
        err = e;
        worst = i;
      }
    }
    if (worst >= 0 && err > eps) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return times.map((_, i) => i).filter((i) => keep[i]);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What the player would take from an expression's result, as plain data. The result can be the expression runtime's
 * own object, which leads to the whole composition. Where a path expression gave no path, the property keeps its own.
 */
function taken(kind: PropKind, v: unknown, own: unknown): unknown {
  if (kind !== 'path') return componentsOf(kind, v);
  const p = (Array.isArray((v as SubPath | null)?.v) ? v : own) as SubPath | null;
  return p && { v: p.v, i: p.i, o: p.o, closed: p.closed };
}

/** The sample times: every `step` frames from in to out, always ending on the last frame. */
function frames(layer: LayerT, step: number): number[] {
  const out: number[] = [];
  const end = Math.max(layer.inPoint, layer.outPoint - 1);
  for (let f = layer.inPoint; f < end; f += step) out.push(f);
  out.push(end);
  return out;
}

/**
 * Replace every expression in `anim` with sampled keyframes (in place). Returns how many were baked.
 * Expressions that fail to compile or throw are left out, and the property's own keyframes stay.
 */
export function bakeExpressions(anim: AnimationT, options: BakeOptions = {}): number {
  const all: LayerT[] = [...anim.layers, ...anim.precomps.flatMap((p) => p.layers)];
  const bindings = new Bindings(() => all, anim.frameRate || 30);
  const failed = new Set<string>();
  installExpressions(bindings, anim, {
    onError: (e, layer, path) => {
      failed.add(`${all.indexOf(layer)} ${path}`);
      options.onError?.(e, layer, path);
    },
  });
  let kept = 0;
  const had = all.some((l) => l.expressions.length > 0);
  const step = Math.max(0.01, options.step ?? 1);
  // Sample everything before replacing anything: an expression may read a property another one drives.
  const sampled: { target: NonNullable<ReturnType<typeof locate>>; times: number[]; values: unknown[] }[] = [];
  for (const layer of all) {
    for (const e of layer.expressions) {
      const path = String(e.path);
      const target = locate(layer, path);
      if (!target) continue;
      const times = frames(layer, step);
      const kind = kindOf(target.key, target.owner);
      const base = times.map((f) => bindings.readBase(layer, path, f));
      const own = base.map((v) => taken(kind, v, v));
      const values = times.map((f, i) => taken(kind, bindings.read(layer, path, f), base[i]));
      // It changed nothing (or failed): the keyframes it has are better than samples of them.
      if (same(values, own)) {
        if (!failed.has(`${all.indexOf(layer)} ${path}`)) kept++;
        continue;
      }
      sampled.push({ target, times, values });
    }
  }
  bindings.dispose(); // restores the original properties
  for (const { target, times, values } of sampled) {
    const kind = kindOf(target.key, target.owner);
    const owner = target.owner;
    const constant = values.every((v) => same(v, values[0]));
    const comps = values.map((v): number[] => (kind === 'path' ? flat(v as SubPath) : componentsOf(kind, v)));
    const eps = options.tolerance ?? 0.01;
    const keep = constant ? [0] : simplify(times, comps, eps);
    const typeKey = `${target.key}Type`;
    if (kind === 'scalar') {
      owner[typeKey] = ScalarValue.AnimatedScalar;
      owner[target.key] = new AnimatedScalarT(keep.map((i) => new ScalarKeyframeT(times[i], comps[i][0])));
    } else if (kind === 'vector') {
      owner[typeKey] = VectorValue.AnimatedVector;
      owner[target.key] = new AnimatedVectorT(keep.map((i) => new VectorKeyframeT(times[i], comps[i][0], comps[i][1])));
    } else if (kind === 'color') {
      owner[typeKey] = ColorValue.AnimatedColor;
      owner[target.key] = new AnimatedColorT(keep.map((i) => new ColorKeyframeT(times[i], comps[i][0], comps[i][1], comps[i][2], comps[i][3])));
    } else {
      owner[typeKey] = PathValue.AnimatedPath;
      owner[target.key] = new AnimatedPathT(keep.map((i) => new PathKeyframeT(times[i], comps[i], (values[i] as SubPath).closed)));
    }
  }
  for (const layer of all) layer.expressions = [];
  const baked = sampled.length + kept;
  if (had) {
    anim.expressionsBaked = true;
    quantizePaths(anim); // sampled paths carry float noise
  }
  finalizeAnimation(anim);
  return baked;
}
