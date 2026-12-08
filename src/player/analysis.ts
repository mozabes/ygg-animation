/**
 * Static analysis: which layers draw the same picture every frame, and what drawing them costs.
 *
 * A layer is *static* when nothing inside it changes over time: no animated property in its shapes,
 * masks or text, no expression or function override, and (for a precomp) the same for everything
 * inside. Its transform and opacity are not part of that: they are applied when the layer is drawn,
 * so a static layer can move and fade and still be a cache candidate. The renderer draws such a
 * layer once into a surface and blits it (see render.ts).
 *
 * `cost` estimates what drawing the layer directly costs, in milliseconds, from the constants
 * below. They were measured in Chromium (headless, software-rendered canvas): a path fill costs
 * 0.02-0.07 ms and rises with its point count, a blit of any size up to 512x512 costs about
 * 0.01 ms, and a layer costs about 0.006 ms of bookkeeping before it paints anything. Caching only
 * pays when the layer costs clearly more than the blit that replaces it.
 */
import type { AnimationT, GroupShapeT, LayerT, PrecompT, ShapeT } from '../schema/ygg-animation.js';
import { precompOf, shapesOf, textOf } from '../layers.js';
import { AnimatedColorT, AnimatedPathT, AnimatedScalarT, AnimatedVectorT, GradientFillShapeT, GradientStrokeShapeT, PathShapeT, RepeaterShapeT, StaticPathT, StaticScalarT } from '../schema/ygg-animation.js';
import { LayerContent, ShapeItem } from '../schema/ygg-animation.js';
import type { Bindings } from './bindings.js';

/**
 * Milliseconds, measured offline and committed: nothing here is measured at run time. The drawing
 * costs come from profiling the renderer; `blit` and `blitPerPixel` from `node bench/calibrate.mjs`
 * (headless Chromium, software rendering: the least favourable case for caching, so layers are
 * cached only when drawing them directly is clearly more expensive). Rerun it on the hardware you
 * care about and paste the two numbers.
 */
export const COST = {
  layer: 0.006,
  paint: 0.012,
  point: 0.0004,
  mask: 0.02,
  /** One cached surface drawn among many different ones (switching source is what costs). */
  blit: 0.32,
  /** Per device pixel of the layer's box. */
  blitPerPixel: 3e-6,
};

export interface LayerAnalysis {
  /** Draws the same picture every frame (transform and opacity aside). */
  isStatic: boolean;
  /** Estimated cost of drawing it directly, in ms. */
  cost: number;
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

interface Tally {
  paints: number;
  points: number;
  masks: number;
  /** Product of enclosing repeaters' copy counts. */
  copies: number;
}

function pathPoints(s: PathShapeT): number {
  const v = s.path;
  return v instanceof StaticPathT ? Math.floor(v.vertices.length / 6) : 8;
}

function tally(shapes: ShapeT[], t: Tally, mult: number) {
  for (const s of shapes) {
    switch (s.itemType) {
      case ShapeItem.GroupShape:
        tally((s.item as GroupShapeT).shapes, t, mult);
        break;
      case ShapeItem.PathShape:
        t.points += pathPoints(s.item as PathShapeT) * mult;
        break;
      case ShapeItem.RectShape:
      case ShapeItem.EllipseShape:
        t.points += 4 * mult;
        break;
      case ShapeItem.PolystarShape:
        t.points += 10 * mult;
        break;
      case ShapeItem.FillShape:
      case ShapeItem.StrokeShape:
      case ShapeItem.GradientFillShape:
      case ShapeItem.GradientStrokeShape:
        t.paints += mult;
        break;
      case ShapeItem.RepeaterShape: {
        const c = (s.item as RepeaterShapeT).copies;
        t.copies *= c instanceof StaticScalarT ? Math.max(1, c.value) : 4;
        break;
      }
    }
  }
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

const NEVER: LayerAnalysis = { isStatic: false, cost: 0 };

function compute(env: AnalysisEnv, layer: LayerT, depth: number, own = false): LayerAnalysis {
  if (depth > 16 || layer.hidden) return NEVER;
  if (!own && (layer.isMatteSource || layer.matteType !== 0)) return NEVER;
  if (env.bindings?.isDynamic(layer)) return NEVER;
  if (containsAnimation(layer.masks)) return NEVER;
  const masks = layer.masks.length;
  switch (layer.contentType) {
    case LayerContent.ShapeLayer: {
      if (containsAnimation(shapesOf(layer))) return NEVER;
      const t: Tally = { paints: 0, points: 0, masks, copies: 1 };
      tally(shapesOf(layer), t, 1);
      // Copies from a repeater add points to trace; they share the paint, which is filled once.
      const work = t.points * t.copies * Math.max(1, t.paints) * COST.point + t.paints * COST.paint;
      return { isStatic: true, cost: COST.layer + work + masks * COST.mask };
    }
    case LayerContent.TextLayer: {
      const tl = textOf(layer)!;
      if (tl.documents.length > 1 || tl.animators.length > 0 || (tl.path && containsAnimation(tl.path))) return NEVER;
      // Glyph shapes are laid out at render time; a rough size from the characters.
      const chars = String(tl.documents[0]?.text ?? '').length;
      return { isStatic: true, cost: COST.layer + chars * (COST.paint + 12 * COST.point) + masks * COST.mask };
    }
    case LayerContent.PrecompLayer: {
      // A time remap makes the inside depend on time even if nothing inside is animated.
      const pl = precompOf(layer)!;
      if (pl.timeRemap) return NEVER;
      const comp = env.anim.precomps[pl.precomp];
      if (!comp) return NEVER;
      let cost = COST.layer + masks * COST.mask;
      for (const child of comp.layers) {
        // A transform that moves (a null parent's too) changes the inside.
        if (containsAnimation(child.transform) || env.bindings?.isDynamic(child)) return NEVER;
        if (child.contentType === LayerContent.NullLayer || child.contentType === LayerContent.SlotLayer) continue;
        const a = own ? compute(env, child, depth + 1, true) : analyzeLayer(env, child, depth + 1);
        // A child that isn't static, or that appears or disappears, makes the inside change.
        if (!a.isStatic) return NEVER;
        if (child.inPoint > 0 || child.outPoint < Math.max(env.anim.outPoint, layer.outPoint - layer.startTime)) return NEVER;
        cost += a.cost;
      }
      return { isStatic: true, cost };
    }
    case LayerContent.SolidLayer:
    case LayerContent.ImageLayer:
      // Not worth a surface of their own: they cost about what a blit does.
      return own ? { isStatic: true, cost: 0 } : NEVER;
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

/** Should a static layer with this direct cost and this box be cached? */
export function worthCaching(cost: number, boxPixels: number): boolean {
  return cost > (COST.blit + boxPixels * COST.blitPerPixel) * 1.5;
}
