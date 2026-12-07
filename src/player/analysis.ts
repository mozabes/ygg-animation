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

/** Milliseconds, measured (see the file comment). */
export const COST = {
  layer: 0.006,
  paint: 0.012,
  point: 0.0004,
  mask: 0.02,
  blit: 0.009,
  /**
   * Per device pixel of the layer's box. This varies by 400x between canvases (a blit onto a page
   * canvas in headless Chromium costs about 8.5e-6 ms per pixel; onto an offscreen one, 2e-8), so
   * `calibrate` measures it.
   */
  blitPerPixel: 8.5e-6,
};

let calibrated = false;

/** Measure what a blit costs on this machine, onto the kind of canvas the player draws to. */
export function calibrateBlit(): void {
  if (calibrated) return;
  calibrated = true;
  try {
    const size = 256;
    const make = (): HTMLCanvasElement | OffscreenCanvas =>
      typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: 512, height: 512 }) : new OffscreenCanvas(512, 512);
    const dst = make();
    const src = new OffscreenCanvas(size, size);
    const sctx = src.getContext('2d')!;
    sctx.fillStyle = '#888';
    sctx.fillRect(0, 0, size, size);
    const ctx = dst.getContext('2d') as CanvasRenderingContext2D;
    const run = (n: number) => {
      const t0 = performance.now();
      for (let i = 0; i < n; i++) ctx.drawImage(src, 0, 0, size, size, 10, 10, size, size);
      ctx.getImageData(0, 0, 1, 1); // wait for the drawing to finish
      return (performance.now() - t0) / n;
    };
    run(4);
    const perBlit = Math.min(run(24), run(24));
    COST.blitPerPixel = Math.max(1e-8, (perBlit - COST.blit) / (size * size));
  } catch {
    /* keep the defaults */
  }
}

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
  if (animated(node)) return true;
  if (Array.isArray(node)) return node.some(containsAnimation);
  if ((node instanceof GradientFillShapeT || node instanceof GradientStrokeShapeT) && node.stopsKeyframes.length > 0) return true;
  for (const v of Object.values(node)) if (v && typeof v === 'object' && containsAnimation(v)) return true;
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

function compute(env: AnalysisEnv, layer: LayerT, depth: number): LayerAnalysis {
  if (depth > 16 || layer.hidden || layer.isMatteSource || layer.matteType !== 0) return NEVER;
  if (env.bindings?.isDynamic(layer)) return NEVER;
  if (containsAnimation(layer.masks)) return NEVER;
  const masks = layer.masks.length;
  switch (layer.contentType) {
    case LayerContent.ShapeLayer: {
      if (containsAnimation(shapesOf(layer))) return NEVER;
      const t: Tally = { paints: 0, points: 0, masks, copies: 1 };
      tally(shapesOf(layer), t, 1);
      const work = t.points * Math.max(1, t.paints) * COST.point + t.paints * COST.paint;
      return { isStatic: true, cost: COST.layer + work * t.copies + masks * COST.mask };
    }
    case LayerContent.TextLayer: {
      const tl = textOf(layer)!;
      if (tl.documents.length > 1 || tl.animators.length > 0) return NEVER;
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
        if (child.contentType === LayerContent.NullLayer) continue;
        const a = analyzeLayer(env, child, depth + 1);
        // A child that isn't static, or that appears or disappears, makes the inside change.
        if (!a.isStatic) return NEVER;
        if (child.inPoint > 0 || child.outPoint < Math.max(env.anim.outPoint, layer.outPoint - layer.startTime)) return NEVER;
        cost += a.cost;
      }
      return { isStatic: true, cost };
    }
    default:
      return NEVER; // solids and images already cost about what a blit does
  }
}

/** Should a static layer with this direct cost and this box be cached? */
export function worthCaching(cost: number, boxPixels: number): boolean {
  calibrateBlit(); // the first time a layer is a candidate, not when a player is made
  return cost > (COST.blit + boxPixels * COST.blitPerPixel) * 1.5;
}
