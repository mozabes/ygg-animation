/**
 * `ygga --optimize`: decide, before the file ships, which layers the player should draw once and reuse,
 * and write that down as each layer's `cache` mark. The player obeys the mark and decides nothing.
 *
 * The rule is static, not measured: a layer is marked when its content can't change (see
 * `player/analysis.ts`), it isn't matted, and its estimated drawing cost clearly beats drawing a cached
 * picture of its size. The costs below are milliseconds measured offline in headless Chromium with a
 * software canvas, which is the least favourable case for caching, so the rule errs towards drawing.
 * They describe one machine: check the result on the GPU canvas and on a phone before trusting it.
 */
import { precompOf, shapesOf, textOf } from '../layers.js';
import { analyzeLayer, transformMoves, type AnalysisEnv } from '../player/analysis.js';
import {
  EllipseShapeT,
  GroupShapeT,
  LayerContent,
  PathShapeT,
  PolystarShapeT,
  RectShapeT,
  RepeaterShapeT,
  ShapeItem,
  StaticPathT,
  StaticScalarT,
  StaticVectorT,
  type AnimationT,
  type LayerT,
  type PrecompT,
  type ShapeT,
  type TransformT,
} from '../schema/ygg-animation.js';

export const COST = {
  /** Bookkeeping per layer before it paints anything. */
  layer: 0.006,
  /** One fill or stroke. */
  paint: 0.012,
  /** One path point traced. */
  point: 0.0004,
  mask: 0.02,
  /** Drawing one cached picture among many different ones (switching source is what costs). */
  blit: 0.32,
  /** Per pixel of the picture. */
  blitPerPixel: 3e-6,
  /** One filter (blur, drop shadow): a pass over the layer's picture, about a blit (median of three calibrations;
   *  the runs are noisy). Caching a filtered layer pays only when its content is costly too. */
  filter: 0.25,
  filterPerPixel: 1.7e-6,
};

export interface OptimizeOptions {
  /** Require drawing to cost this many times the blit before marking. Default 1.5. */
  margin?: number;
}

export interface LayerChoice {
  layer: LayerT;
  /** Where it is: the layer's name, inside its precomp's id if any. */
  path: string;
  marked: boolean;
  reason: string;
  /** Estimated cost of drawing it directly, in ms. */
  cost: number;
  /** Estimated size of its picture, in composition pixels. */
  pixels: number;
}

/**
 * Sets `cache` on every layer worth drawing once and clears it on the rest, top level and inside precomps.
 * Returns every layer considered, with the reason for the choice.
 */
export function optimizeAnimation(anim: AnimationT, options: OptimizeOptions = {}): LayerChoice[] {
  const margin = options.margin ?? 1.5;
  const precomps = new Map<string, PrecompT>(anim.precomps.map((p) => [String(p.id), p]));
  const env: AnalysisEnv = { anim, precomps };
  const choices: LayerChoice[] = [];
  const area = Math.max(1, anim.width * anim.height);

  const visit = (layers: LayerT[], where: string) => {
    for (const layer of layers) {
      const path = `${where}${layer.name || `#${layer.index}`}`;
      const choose = (marked: boolean, reason: string, cost = 0, pixels = 0) => {
        layer.cache = marked;
        choices.push({ layer, path, marked, reason, cost, pixels });
      };
      if (layer.contentType === LayerContent.NullLayer || layer.contentType === LayerContent.SlotLayer || layer.contentType === LayerContent.CameraLayer) {
        layer.cache = false;
        continue;
      }
      if (layer.threeD) {
        choose(false, '3D layers keep their own pictures');
        continue;
      }
      if (layer.isMatteSource || layer.matteType !== 0) {
        choose(false, 'matted, or a matte');
        continue;
      }
      if (!analyzeLayer(env, layer).isStatic) {
        choose(false, 'content changes over time');
        continue;
      }
      // The player reuses a picture only while it lands on the same pixels, so a layer that moves, or whose
      // parent moves, would be drawn again every frame.
      let moves = false;
      for (let at: LayerT | undefined = layer, n = 0; at && n < 64; at = layers.find((l) => l.index === at!.parentIndex), n++) {
        if (transformMoves(env, at)) moves = true;
      }
      if (moves) {
        choose(false, 'it or a parent moves, so its picture would be redrawn every frame');
        continue;
      }
      const cost = costOf(anim, layer, 0);
      const pixels = Math.min(area, boxOf(anim, layer));
      const blit = COST.blit + pixels * COST.blitPerPixel;
      if (cost > blit * margin) choose(true, `drawing ~${cost.toFixed(2)} ms against a ~${blit.toFixed(2)} ms blit`, cost, pixels);
      else choose(false, `too cheap to draw: ~${cost.toFixed(2)} ms against a ~${blit.toFixed(2)} ms blit`, cost, pixels);
    }
  };
  // A precomp's own layers are decided only when the precomp layer itself isn't marked: a marked precomp's
  // picture already holds everything inside, and a second cache inside it would never be drawn from.
  const decide = (layers: LayerT[], where: string) => {
    visit(layers, where);
    for (const layer of layers) {
      if (layer.contentType !== LayerContent.PrecompLayer) continue;
      const pc = precompOf(layer);
      const comp = pc ? anim.precomps[pc.precomp] : undefined;
      if (!comp) continue;
      if (layer.cache) clear(comp.layers, 0);
      else decide(comp.layers, `${where}${layer.name || `#${layer.index}`}/`);
    }
  };
  const clear = (layers: LayerT[], depth: number) => {
    for (const layer of layers) {
      layer.cache = false;
      const pc = layer.contentType === LayerContent.PrecompLayer ? precompOf(layer) : null;
      const comp = pc ? anim.precomps[pc.precomp] : undefined;
      if (comp && depth < 16) clear(comp.layers, depth + 1);
    }
  };
  decide(anim.layers, '');
  return choices;
}

/* ---- cost ---- */

interface Tally {
  paints: number;
  points: number;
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

/** Estimated milliseconds to draw a static layer directly. */
export function costOf(anim: AnimationT, layer: LayerT, depth: number): number {
  if (depth > 16) return 0;
  const filters = layer.filters.filter((f) => !f.hidden).length;
  return (filters ? filters * (COST.filter + boxOf(anim, layer) * COST.filterPerPixel) : 0) + drawCost(anim, layer, depth);
}

function drawCost(anim: AnimationT, layer: LayerT, depth: number): number {
  const masks = layer.masks.length * COST.mask;
  switch (layer.contentType) {
    case LayerContent.ShapeLayer: {
      const t: Tally = { paints: 0, points: 0, copies: 1 };
      tally(shapesOf(layer), t, 1);
      // Copies from a repeater add points to trace; they share the paint, which is filled once.
      return COST.layer + masks + t.points * t.copies * Math.max(1, t.paints) * COST.point + t.paints * COST.paint;
    }
    case LayerContent.TextLayer: {
      // Glyph shapes are laid out at render time; a rough size from the characters.
      const chars = String(textOf(layer)?.documents[0]?.text ?? '').length;
      return COST.layer + masks + chars * (COST.paint + 12 * COST.point);
    }
    case LayerContent.PrecompLayer: {
      const pc = precompOf(layer);
      const comp = pc ? anim.precomps[pc.precomp] : undefined;
      let cost = COST.layer + masks;
      for (const child of comp?.layers ?? []) cost += costOf(anim, child, depth + 1);
      return cost;
    }
    default:
      return 0;
  }
}

/* ---- size of the picture ---- */

const vec = (v: unknown, fallback: [number, number]): [number, number] => (v instanceof StaticVectorT ? [v.x, v.y] : fallback);
const scalar = (v: unknown, fallback: number) => (v instanceof StaticScalarT ? v.value : fallback);

/** Scale a transform applies, from its static scale (percent); animated scale counts as 100%. */
function scaleOf(t: TransformT | null | undefined): [number, number] {
  const [x, y] = vec(t?.scale, [100, 100]);
  return [Math.abs(x) / 100, Math.abs(y) / 100];
}

/**
 * Rough area of a layer's picture in composition pixels: the bounds of its static outlines, scaled by its
 * own and its groups' static scale. Repeater copies and rotation are not followed, so it errs small, and the
 * caller clamps it to the composition. Precomps and anything unknown count as the whole composition.
 */
export function boxOf(anim: AnimationT, layer: LayerT): number {
  const whole = anim.width * anim.height;
  if (layer.contentType === LayerContent.TextLayer) {
    const doc = textOf(layer)?.documents[0];
    const size = doc?.size ?? 24;
    const lines = String(doc?.text ?? '').split(/[\r\n]/);
    const longest = Math.max(1, ...lines.map((l) => l.length));
    const [sx, sy] = scaleOf(layer.transform);
    return longest * size * 0.6 * sx * lines.length * size * 1.2 * sy;
  }
  if (layer.contentType !== LayerContent.ShapeLayer) return whole;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (x: number, y: number, sx: number, sy: number) => {
    box.x0 = Math.min(box.x0, x * sx);
    box.x1 = Math.max(box.x1, x * sx);
    box.y0 = Math.min(box.y0, y * sy);
    box.y1 = Math.max(box.y1, y * sy);
  };
  let unknown = false;
  const walk = (shapes: ShapeT[], sx: number, sy: number) => {
    for (const s of shapes) {
      switch (s.itemType) {
        case ShapeItem.GroupShape: {
          const g = s.item as GroupShapeT;
          const [gx, gy] = scaleOf(g.transform);
          walk(g.shapes, sx * gx, sy * gy);
          break;
        }
        case ShapeItem.RectShape:
        case ShapeItem.EllipseShape: {
          const r = s.item as RectShapeT | EllipseShapeT;
          const [px, py] = vec(r.position, [0, 0]);
          const size = r.size instanceof StaticVectorT ? [r.size.x, r.size.y] : null;
          if (!size) unknown = true;
          else {
            add(px - size[0] / 2, py - size[1] / 2, sx, sy);
            add(px + size[0] / 2, py + size[1] / 2, sx, sy);
          }
          break;
        }
        case ShapeItem.PolystarShape: {
          const p = s.item as PolystarShapeT;
          const [px, py] = vec(p.position, [0, 0]);
          const r = scalar(p.outerRadius, NaN);
          if (Number.isNaN(r)) unknown = true;
          else {
            add(px - r, py - r, sx, sy);
            add(px + r, py + r, sx, sy);
          }
          break;
        }
        case ShapeItem.PathShape: {
          const v = (s.item as PathShapeT).path;
          if (!(v instanceof StaticPathT)) {
            unknown = true;
            break;
          }
          // Vertices are [x, y, inX, inY, outX, outY] per point; the points bound the outline closely enough.
          for (let i = 0; i + 1 < v.vertices.length; i += 6) add(v.vertices[i], v.vertices[i + 1], sx, sy);
          break;
        }
      }
    }
  };
  const [lx, ly] = scaleOf(layer.transform);
  walk(shapesOf(layer), lx, ly);
  if (unknown || box.x0 > box.x1) return whole;
  return Math.max(1, (box.x1 - box.x0) * (box.y1 - box.y0));
}
