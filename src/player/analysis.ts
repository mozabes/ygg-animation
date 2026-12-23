/**
 * Static analysis: which layers draw the same picture every frame.
 *
 * A layer is *static* when nothing inside it changes over time: no animated property in its shapes,
 * masks or text, no expression or function override, and (for a precomp) the same for everything
 * inside. Its transform and opacity are not part of that: they are applied when the layer is drawn,
 * so a static layer can move and fade and still be drawn from one picture.
 *
 * The player uses this to check that a layer marked `cache` by `ygga optimize` really is static under
 * the current overrides, and to build shapes that hold still only once. It never decides by cost which
 * pictures to cache. The cost model lives in the tool (`src/ygga/optimize.ts`).
 */
import type { AnimationT, LayerT, PrecompT } from '../schema/ygg-animation.js';
import { precompOf, shapesOf, textOf } from '../layers.js';
import { AnimatedColorT, AnimatedPathT, AnimatedScalarT, AnimatedVectorT, GradientFillShapeT, GradientStrokeShapeT } from '../schema/ygg-animation.js';
import { LayerContent } from '../schema/ygg-animation.js';
import type { Bindings } from './bindings.js';


export interface LayerAnalysis {
  /** Draws the same picture every frame (transform and opacity aside). */
  isStatic: boolean;
}

function animated(v: unknown): boolean {
  return v instanceof AnimatedScalarT || v instanceof AnimatedVectorT || v instanceof AnimatedColorT || v instanceof AnimatedPathT;
}

/** True if anything reachable from `node` is animated. The schema objects are trees, so no cycle check. */
function containsAnimation(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) {
    // A list of numbers (a path's coordinates, thousands of them) holds nothing to find.
    if (typeof node[0] === 'number') return false;
    for (let i = 0; i < node.length; i++) if (containsAnimation(node[i])) return true;
    return false;
  }
  if (ArrayBuffer.isView(node)) return false;
  if (animated(node)) return true;
  if ((node instanceof GradientFillShapeT || node instanceof GradientStrokeShapeT) && node.stopsKeyframes.length > 0) return true;
  // for-in rather than Object.values: this visits every node of every layer before the first frame,
  // and an array per node is garbage to collect.
  for (const key in node) {
    const v = (node as Record<string, unknown>)[key];
    if (v !== null && typeof v === 'object' && containsAnimation(v)) return true;
  }
  return false;
}

export interface AnalysisEnv {
  anim: AnimationT;
  precomps: Map<string, PrecompT>;
  bindings?: Bindings;
}

const cache = new WeakMap<LayerT, { version: number; result: LayerAnalysis }>();

export function analyzeLayer(env: AnalysisEnv, layer: LayerT, depth = 0): LayerAnalysis {
  const version = env.bindings?.version ?? 0;
  const hit = cache.get(layer);
  if (hit && hit.version === version) return hit.result;
  const result = compute(env, layer, depth);
  cache.set(layer, { version, result });
  return result;
}

const NEVER: LayerAnalysis = { isStatic: false };
const STATIC: LayerAnalysis = { isStatic: true };

function compute(env: AnalysisEnv, layer: LayerT, depth: number, own = false): LayerAnalysis {
  if (depth > 16 || layer.hidden) return NEVER;
  if (!own && (layer.isMatteSource || layer.matteType !== 0)) return NEVER;
  if (env.bindings?.isDynamic(layer)) return NEVER;
  if (containsAnimation(layer.masks)) return NEVER;
  if (containsAnimation(layer.filters)) return NEVER;
  switch (layer.contentType) {
    case LayerContent.ShapeLayer: {
      return containsAnimation(shapesOf(layer)) ? NEVER : STATIC;
    }
    case LayerContent.TextLayer: {
      const tl = textOf(layer)!;
      return tl.documents.length > 1 || tl.animators.length > 0 || (tl.path && containsAnimation(tl.path)) ? NEVER : STATIC;
    }
    case LayerContent.PrecompLayer: {
      // A time remap makes the inside depend on time even if nothing inside is animated.
      const pl = precompOf(layer)!;
      if (pl.timeRemap) return NEVER;
      const comp = env.anim.precomps[pl.precomp];
      if (!comp) return NEVER;
      for (const child of comp.layers) {
        // A transform that moves (a null parent's too) changes the inside.
        if (containsAnimation(child.transform) || env.bindings?.isDynamic(child)) return NEVER;
        if (child.contentType === LayerContent.NullLayer || child.contentType === LayerContent.SlotLayer) continue;
        const a = own ? compute(env, child, depth + 1, true) : analyzeLayer(env, child, depth + 1);
        // A child that isn't static, or that appears or disappears, makes the inside change.
        if (!a.isStatic) return NEVER;
        if (child.inPoint > 0 || child.outPoint < Math.max(env.anim.outPoint, layer.outPoint - layer.startTime)) return NEVER;
      }
      return STATIC;
    }
    case LayerContent.SolidLayer:
    case LayerContent.ImageLayer:
      // Not worth a surface of their own: they cost about what a blit does.
      return own ? STATIC : NEVER;
    default:
      return NEVER;
  }
}

const still = new WeakMap<LayerT, { version: number; result: boolean }>();

/**
 * Is a layer's own picture (content and masks) the same every frame? For tilted layers, whose picture is kept
 * whatever it costs to draw: sending it to the GPU again is the expense. A matte does not matter there, being
 * applied after the warp.
 */
export function holdsStill(env: AnalysisEnv, layer: LayerT): boolean {
  const version = env.bindings?.version ?? 0;
  const hit = still.get(layer);
  if (hit && hit.version === version) return hit.result;
  const result = compute(env, layer, 0, true).isStatic;
  still.set(layer, { version, result });
  return result;
}

/** Does a layer's transform (opacity included) change from frame to frame? */
export function transformMoves(env: AnalysisEnv, layer: LayerT): boolean {
  return containsAnimation(layer.transform) || !!env.bindings?.isDynamic(layer);
}

/** Are a shape layer's shapes the same in every frame? Its transform, masks and filters may change. */
export function shapesHoldStill(env: AnalysisEnv, layer: LayerT): boolean {
  return !env.bindings?.isDynamic(layer, 'shapes/') && !containsAnimation(shapesOf(layer));
}
