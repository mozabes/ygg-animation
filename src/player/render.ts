/**
 * Frame renderer: draws an animation at a frame onto a 2D canvas context.
 *
 * Semantics follow lottie-web (the reference player), with After Effects behavior where the
 * reference's canvas renderer cuts corners:
 * - Shapes: items are walked bottom-up; a fill / stroke applies to every shape above it in its
 *   group and in nested groups above it; modifiers (trim, round corners) likewise, applied
 *   top-down; styles draw bottom-up. A style is drawn in its own group's space, so inner group
 *   transforms move shapes without scaling the stroke.
 * - Layers: parenting (parent transforms, not opacity), in / out points, time stretch and time
 *   remap for precomps, precomp clipping, alpha / luma mattes found by `matte_parent` or the
 *   layer above, masks with add / subtract / intersect / difference, opacity, inversion and
 *   expansion, blend modes, solids and images. A layer with masks, a matte or partial opacity
 *   is composited in isolation, as After Effects does.
 */
import type {
  AnimationT,
  LayerT,
  ShapeT,
  TransformT,
  GroupShapeT,
  RectShapeT,
  EllipseShapeT,
  PathShapeT,
  PolystarShapeT,
  FillShapeT,
  StrokeShapeT,
  GradientFillShapeT,
  GradientStrokeShapeT,
  TrimShapeT,
  RoundedCornersShapeT,
  RepeaterShapeT,
  MaskT,
  PrecompT,
  DashT,
} from '../schema/ygg-animation.js';
import {
  ShapeType,
  GradientType,
  LineCap,
  LineJoin,
  LayerType,
  FillRule,
  BlendMode,
  MatteType,
  MaskMode,
  TrimMode,
  PolystarType,
  RepeaterComposite,
  DashKind,
  ScalarValue,
} from '../schema/ygg-animation.js';
import { Mat2D } from './matrix.js';
import {
  ellipsePath,
  polystarPath,
  rectPath,
  roundCorners,
  tracePaths,
  trimShapes,
  type ShapePaths,
} from './geometry.js';
import {
  mergeGradientStops,
  motionAngle,
  resolveColor,
  resolveGradientRaw,
  resolvePath,
  resolveScalar,
  resolveVector,
} from './properties.js';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

const DEG = Math.PI / 180;

// ─── Offscreen surfaces ──────────────────────────────────────────────────

interface Surface {
  canvas: AnyCanvas;
  ctx: Ctx2D;
}

/** Reusable full-size offscreen canvases (nested masks / mattes / isolation each take one). */
export class SurfacePool {
  private free: Surface[] = [];

  acquire(w: number, h: number): Surface {
    let s = this.free.pop();
    if (!s || s.canvas.width !== w || s.canvas.height !== h) {
      const canvas: AnyCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
      s = { canvas, ctx: canvas.getContext('2d') as Ctx2D };
    }
    const { ctx } = s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    return s;
  }

  release(s: Surface) {
    this.free.push(s);
  }
}

export interface RenderEnv {
  anim: AnimationT;
  /** Target size in device pixels. */
  width: number;
  height: number;
  precomps: Map<string, PrecompT>;
  images: Map<string, { image: CanvasImageSource; width: number; height: number }>;
  pool: SurfacePool;
}

/** Draw `anim` at `frame` with `base` mapping composition space to device pixels. */
export function renderFrame(ctx: Ctx2D, env: RenderEnv, base: Mat2D, frame: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, env.width, env.height);
  renderComp(ctx, env, base, env.anim.layers, frame, 1);
}

// ─── Transforms ──────────────────────────────────────────────────────────

/** Transform matrix: translate(position) rotate skew scale translate(-anchor). */
export function transformMatrix(t: TransformT | null, frame: number, extraRotation = 0): Mat2D {
  const m = new Mat2D();
  if (!t) return m;
  const [ax, ay] = resolveVector(t.anchorType, t.anchor, frame, [0, 0]);
  let px: number;
  let py: number;
  if (t.splitPosition) {
    px = resolveScalar(t.positionXType, t.positionX, frame, 0);
    py = resolveScalar(t.positionYType, t.positionY, frame, 0);
  } else {
    [px, py] = resolveVector(t.positionType, t.position, frame, [0, 0]);
  }
  const [sx, sy] = resolveVector(t.scaleType, t.scale, frame, [100, 100]);
  const r = resolveScalar(t.rotationType, t.rotation, frame, 0) * DEG + extraRotation;
  const sk = resolveScalar(t.skewType, t.skew, frame, 0) * DEG;
  const sa = resolveScalar(t.skewAxisType, t.skewAxis, frame, 0) * DEG;
  return m.translate(px, py).rotate(r).skewFromAxis(sk, sa).scale(sx / 100, sy / 100).translate(-ax, -ay);
}

function opacityOf(t: TransformT | null, frame: number): number {
  if (!t) return 1;
  return resolveScalar(t.opacityType, t.opacity, frame, 100) / 100;
}

// ─── Compositions and layers ─────────────────────────────────────────────

interface Comp {
  layers: LayerT[];
  byIndex: Map<number, LayerT>;
  base: Mat2D;
  frame: number;
  worlds: Map<LayerT, Mat2D>;
}

function renderComp(ctx: Ctx2D, env: RenderEnv, base: Mat2D, layers: LayerT[], frame: number, alpha: number) {
  const comp: Comp = { layers, byIndex: new Map(layers.map((l) => [l.index, l])), base, frame, worlds: new Map() };
  for (let i = layers.length - 1; i >= 0; i--) renderLayer(ctx, env, comp, layers[i], alpha, false);
}

function layerLocal(layer: LayerT, frame: number): Mat2D {
  let extra = 0;
  if (layer.autoOrient && layer.transform && !layer.transform.splitPosition) {
    extra = motionAngle(layer.transform.positionType, layer.transform.position, frame) ?? 0;
  }
  return transformMatrix(layer.transform, frame, extra);
}

/** Composition-space -> device matrix of a layer, including its parent chain. */
function layerWorld(comp: Comp, layer: LayerT, depth = 0): Mat2D {
  const cached = comp.worlds.get(layer);
  if (cached) return cached;
  const parent = layer.parentIndex >= 0 && depth < 64 ? comp.byIndex.get(layer.parentIndex) : undefined;
  const outer = parent && parent !== layer ? layerWorld(comp, parent, depth + 1) : comp.base;
  const world = Mat2D.mul(outer, layerLocal(layer, comp.frame));
  comp.worlds.set(layer, world);
  return world;
}

function compositeOp(bm: BlendMode): GlobalCompositeOperation {
  const ops: Record<number, GlobalCompositeOperation> = {
    [BlendMode.Normal]: 'source-over',
    [BlendMode.Multiply]: 'multiply',
    [BlendMode.Screen]: 'screen',
    [BlendMode.Overlay]: 'overlay',
    [BlendMode.Darken]: 'darken',
    [BlendMode.Lighten]: 'lighten',
    [BlendMode.ColorDodge]: 'color-dodge',
    [BlendMode.ColorBurn]: 'color-burn',
    [BlendMode.HardLight]: 'hard-light',
    [BlendMode.SoftLight]: 'soft-light',
    [BlendMode.Difference]: 'difference',
    [BlendMode.Exclusion]: 'exclusion',
    [BlendMode.Hue]: 'hue',
    [BlendMode.Saturation]: 'saturation',
    [BlendMode.Color]: 'color',
    [BlendMode.Luminosity]: 'luminosity',
  };
  return ops[bm] ?? 'source-over';
}

function renderLayer(ctx: Ctx2D, env: RenderEnv, comp: Comp, layer: LayerT, alpha: number, forced: boolean) {
  const frame = comp.frame;
  if (layer.hidden) return;
  if (frame < layer.inPoint || frame >= layer.outPoint) return;
  if (layer.isMatteSource && !forced) return;
  if (layer.type === LayerType.Null || layer.type === LayerType.Text) return;

  const world = layerWorld(comp, layer);
  const opacity = alpha * opacityOf(layer.transform, frame);
  if (opacity <= 0) return;

  const hasMasks = layer.masks.length > 0;
  const hasMatte = layer.matteType !== MatteType.None;
  const op = compositeOp(layer.blendMode);

  if (!hasMasks && !hasMatte && opacity >= 1) {
    ctx.globalCompositeOperation = op;
    drawContent(ctx, env, comp, layer, world, 1);
    ctx.globalCompositeOperation = 'source-over';
    return;
  }

  // Composite the layer on its own: content at full opacity, then masks, matte, opacity.
  const buf = env.pool.acquire(env.width, env.height);
  drawContent(buf.ctx, env, comp, layer, world, 1);
  if (hasMasks) applyMasks(buf, env, layer, world, frame);
  if (hasMatte) applyMatte(buf, env, comp, layer);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = op;
  ctx.drawImage(buf.canvas, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  env.pool.release(buf);
}

function drawContent(ctx: Ctx2D, env: RenderEnv, comp: Comp, layer: LayerT, world: Mat2D, alpha: number) {
  const frame = comp.frame;
  switch (layer.type) {
    case LayerType.Shape:
      renderShapes(ctx, layer.shapes, world, frame, alpha);
      break;
    case LayerType.Solid: {
      const color = typeof layer.solidColor === 'string' ? layer.solidColor : '#000000';
      ctx.save();
      world.setOn(ctx);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, layer.solidWidth, layer.solidHeight);
      ctx.restore();
      break;
    }
    case LayerType.Image: {
      const img = layer.refId ? env.images.get(String(layer.refId)) : undefined;
      if (!img) break;
      ctx.save();
      world.setOn(ctx);
      ctx.globalAlpha = alpha;
      ctx.drawImage(img.image, 0, 0, img.width, img.height);
      ctx.restore();
      break;
    }
    case LayerType.Precomp: {
      const pc = layer.refId ? env.precomps.get(String(layer.refId)) : undefined;
      if (!pc) break;
      let inner: number;
      if (layer.timeRemapType !== ScalarValue.NONE && layer.timeRemap) {
        inner = resolveScalar(layer.timeRemapType, layer.timeRemap, frame, 0) * env.anim.frameRate;
        if (inner === layer.outPoint) inner = layer.outPoint - 1;
      } else {
        inner = (frame - layer.startTime) / (layer.timeStretch || 1);
      }
      ctx.save();
      if (layer.precompWidth > 0 && layer.precompHeight > 0) {
        world.setOn(ctx);
        ctx.beginPath();
        ctx.rect(0, 0, layer.precompWidth, layer.precompHeight);
        ctx.clip();
      }
      renderComp(ctx, env, world, pc.layers, inner, alpha);
      ctx.restore();
      break;
    }
  }
}

// ─── Masks ───────────────────────────────────────────────────────────────

/**
 * After Effects mask stack: start empty (or full when the first mask subtracts / intersects),
 * then add / subtract / intersect / difference each mask's coverage at its opacity.
 */
function applyMasks(buf: Surface, env: RenderEnv, layer: LayerT, world: Mat2D, frame: number) {
  const { width: w, height: h, pool } = env;
  const acc = pool.acquire(w, h);
  const first = layer.masks[0].mode;
  if (first === MaskMode.Subtract || first === MaskMode.Intersect) {
    acc.ctx.fillStyle = '#fff';
    acc.ctx.fillRect(0, 0, w, h);
  }
  for (const mask of layer.masks) {
    const cov = pool.acquire(w, h);
    drawMaskCoverage(cov.ctx, mask, world, frame, w, h);
    acc.ctx.globalAlpha = resolveScalar(mask.opacityType, mask.opacity, frame, 100) / 100;
    acc.ctx.globalCompositeOperation =
      mask.mode === MaskMode.Subtract ? 'destination-out'
      : mask.mode === MaskMode.Intersect ? 'destination-in'
      : mask.mode === MaskMode.Difference ? 'xor'
      : 'source-over';
    acc.ctx.drawImage(cov.canvas, 0, 0);
    acc.ctx.globalAlpha = 1;
    acc.ctx.globalCompositeOperation = 'source-over';
    pool.release(cov);
  }
  buf.ctx.setTransform(1, 0, 0, 1, 0, 0);
  buf.ctx.globalCompositeOperation = 'destination-in';
  buf.ctx.drawImage(acc.canvas, 0, 0);
  buf.ctx.globalCompositeOperation = 'source-over';
  pool.release(acc);
}

function drawMaskCoverage(ctx: Ctx2D, mask: MaskT, world: Mat2D, frame: number, w: number, h: number) {
  const p = resolvePath(mask.pathType, mask.path, frame);
  // Open mask paths contribute nothing (as in lottie-web).
  if (p && p.closed && p.v.length > 1) {
    world.setOn(ctx);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    tracePaths(ctx, [p]);
    ctx.fill();
    const x = resolveScalar(mask.expansionType, mask.expansion, frame, 0);
    if (x !== 0) {
      // Grow by stroking the outline 2x wide; shrink by erasing that stroke.
      ctx.lineWidth = Math.abs(x) * 2;
      if (x < 0) ctx.globalCompositeOperation = 'destination-out';
      ctx.stroke();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  if (mask.inverted) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'xor';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }
}

// ─── Mattes ──────────────────────────────────────────────────────────────

function applyMatte(buf: Surface, env: RenderEnv, comp: Comp, layer: LayerT) {
  const source =
    layer.matteParent >= 0
      ? comp.byIndex.get(layer.matteParent)
      : (comp.byIndex.get(layer.index - 1) ?? comp.layers[comp.layers.indexOf(layer) - 1]);
  const { width: w, height: h, pool } = env;
  const m = pool.acquire(w, h);
  if (source) renderLayer(m.ctx, env, comp, source, 1, true);
  const type = layer.matteType;
  if (type === MatteType.Luma || type === MatteType.InvertedLuma) {
    // Luminance (BT.709, as SVG luminance masks) premultiplied by the matte's alpha.
    const img = m.ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const invert = type === MatteType.InvertedLuma;
    for (let i = 0; i < d.length; i += 4) {
      let a = ((0.2125 * d[i] + 0.7154 * d[i + 1] + 0.0721 * d[i + 2]) / 255) * (d[i + 3] / 255);
      if (invert) a = 1 - a;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = Math.round(a * 255);
    }
    m.ctx.putImageData(img, 0, 0);
  }
  buf.ctx.setTransform(1, 0, 0, 1, 0, 0);
  buf.ctx.globalCompositeOperation = type === MatteType.InvertedAlpha ? 'destination-out' : 'destination-in';
  buf.ctx.drawImage(m.canvas, 0, 0);
  buf.ctx.globalCompositeOperation = 'source-over';
  pool.release(m);
}

// ─── Shapes ──────────────────────────────────────────────────────────────

interface Elem {
  paths: ShapePaths;
  /** Layer-space matrix of the shape's group. */
  matrix: Mat2D;
}

interface Style {
  shape: ShapeT;
  matrix: Mat2D;
  opacity: number;
  elements: Elem[];
  closed: boolean;
}

interface Modifier {
  shape: ShapeT;
  shapes: Elem[];
  closed: boolean;
}

interface ShapeState {
  styles: Style[];
  modifiers: Modifier[];
  frame: number;
}

/** A repeater copy: the items above the repeater, under one more transform and opacity. */
interface Copy {
  copy: true;
  items: Item[];
  matrix: Mat2D;
  opacity: number;
}

type Item = ShapeT | Copy;

const isCopy = (i: Item): i is Copy => (i as Copy).copy === true;

function renderShapes(ctx: Ctx2D, shapes: ShapeT[], world: Mat2D, frame: number, alpha: number) {
  const st: ShapeState = { styles: [], modifiers: [], frame };
  walk(shapes, new Mat2D(), 1, st);
  // Modifiers act on the paths of the shapes above them, nearest the shapes first.
  for (let i = st.modifiers.length - 1; i >= 0; i--) applyModifier(st.modifiers[i], frame);
  for (const style of st.styles) drawStyle(ctx, style, world, frame, alpha);
}

function walk(source: Item[], matrix: Mat2D, opacity: number, st: ShapeState) {
  const items = expandRepeaters(source, st.frame);
  const ownStyles: Style[] = [];
  const ownModifiers: Modifier[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (isCopy(it)) {
      walk(it.items, Mat2D.mul(matrix, it.matrix), opacity * it.opacity, st);
      continue;
    }
    switch (it.type) {
      case ShapeType.Group: {
        const g = it.item as GroupShapeT;
        const gm = g.transform ? Mat2D.mul(matrix, transformMatrix(g.transform, st.frame)) : matrix;
        walk(g.shapes, gm, opacity * opacityOf(g.transform, st.frame), st);
        break;
      }
      case ShapeType.Fill:
      case ShapeType.Stroke:
      case ShapeType.GradientFill:
      case ShapeType.GradientStroke: {
        const style: Style = { shape: it, matrix, opacity, elements: [], closed: false };
        st.styles.push(style);
        ownStyles.push(style);
        break;
      }
      case ShapeType.Rect:
      case ShapeType.Ellipse:
      case ShapeType.Path:
      case ShapeType.Polystar: {
        const elem: Elem = { paths: geometry(it, st.frame), matrix };
        for (const s of st.styles) if (!s.closed) s.elements.push(elem);
        for (const m of st.modifiers) if (!m.closed) m.shapes.push(elem);
        break;
      }
      case ShapeType.Trim:
      case ShapeType.RoundedCorners: {
        const mod: Modifier = { shape: it, shapes: [], closed: false };
        st.modifiers.push(mod);
        ownModifiers.push(mod);
        break;
      }
    }
  }
  for (const s of ownStyles) s.closed = true;
  for (const m of ownModifiers) m.closed = true;
}

function geometry(s: ShapeT, frame: number): ShapePaths {
  switch (s.type) {
    case ShapeType.Rect: {
      const r = s.item as RectShapeT;
      const [px, py] = resolveVector(r.positionType, r.position, frame);
      const [w, h] = resolveVector(r.sizeType, r.size, frame);
      return [rectPath(px, py, w, h, resolveScalar(r.roundnessType, r.roundness, frame, 0), r.direction)];
    }
    case ShapeType.Ellipse: {
      const e = s.item as EllipseShapeT;
      const [px, py] = resolveVector(e.positionType, e.position, frame);
      const [w, h] = resolveVector(e.sizeType, e.size, frame);
      return [ellipsePath(px, py, w, h, e.direction)];
    }
    case ShapeType.Path: {
      const p = s.item as PathShapeT;
      const sub = resolvePath(p.pathType, p.path, frame);
      return sub ? [sub] : [];
    }
    case ShapeType.Polystar: {
      const p = s.item as PolystarShapeT;
      const [px, py] = resolveVector(p.positionType, p.position, frame);
      return [
        polystarPath(
          p.starType !== PolystarType.Polygon,
          px,
          py,
          resolveScalar(p.pointsType, p.points, frame, 5),
          resolveScalar(p.rotationType, p.rotation, frame, 0) * DEG,
          resolveScalar(p.outerRadiusType, p.outerRadius, frame, 0),
          resolveScalar(p.outerRoundnessType, p.outerRoundness, frame, 0) / 100,
          resolveScalar(p.innerRadiusType, p.innerRadius, frame, 0),
          resolveScalar(p.innerRoundnessType, p.innerRoundness, frame, 0) / 100,
          p.direction,
        ),
      ];
    }
    default:
      return [];
  }
}

function applyModifier(mod: Modifier, frame: number) {
  if (mod.shape.type === ShapeType.Trim) {
    const t = mod.shape.item as TrimShapeT;
    const trimmed = trimShapes(
      mod.shapes.map((e) => e.paths),
      resolveScalar(t.startType, t.start, frame, 0),
      resolveScalar(t.endType, t.end, frame, 100),
      resolveScalar(t.offsetType, t.offset, frame, 0),
      t.mode === TrimMode.Individually,
    );
    mod.shapes.forEach((e, i) => (e.paths = trimmed[i]));
  } else if (mod.shape.type === ShapeType.RoundedCorners) {
    const r = resolveScalar((mod.shape.item as RoundedCornersShapeT).radiusType, (mod.shape.item as RoundedCornersShapeT).radius, frame, 0);
    if (r !== 0) for (const e of mod.shapes) e.paths = e.paths.map((p) => roundCorners(p, r));
  }
}

// ─── Repeaters ───────────────────────────────────────────────────────────

/**
 * Replace the last repeater in a list (and everything above it) with its copies, as lottie-web
 * does. Copies of items that themselves contain repeaters expand when they're walked.
 */
function expandRepeaters(items: Item[], frame: number): Item[] {
  let r = -1;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (!isCopy(it) && it.type === ShapeType.Repeater) {
      r = i;
      break;
    }
  }
  if (r < 0) return items;
  const rep = (items[r] as ShapeT).item as RepeaterShapeT;
  const above = items.slice(0, r);
  return [...repeaterCopies(rep, above, frame), ...items.slice(r + 1)];
}

/** lottie-web RepeaterModifier.processShapes, copy for copy. Index 0 is drawn on top. */
function repeaterCopies(rep: RepeaterShapeT, items: Item[], frame: number): Copy[] {
  const n = Math.ceil(resolveScalar(rep.copiesType, rep.copies, frame, 1));
  if (!(n > 0)) return [];
  const t = rep.transform;
  const [ax, ay] = t ? resolveVector(t.anchorType, t.anchor, frame, [0, 0]) : [0, 0];
  const [px, py] = t ? resolveVector(t.positionType, t.position, frame, [0, 0]) : [0, 0];
  const [sxp, syp] = t ? resolveVector(t.scaleType, t.scale, frame, [100, 100]) : [100, 100];
  const rot = t ? resolveScalar(t.rotationType, t.rotation, frame, 0) * DEG : 0;
  const sx = sxp / 100;
  const sy = syp / 100;
  const so = resolveScalar(rep.startOpacityType, rep.startOpacity, frame, 100) / 100;
  const eo = resolveScalar(rep.endOpacityType, rep.endOpacity, frame, 100) / 100;

  // Accumulated repeat transform: translation, rotation and scale about the anchor.
  let tx = 0;
  let ty = 0;
  let theta = 0;
  let ksx = 1;
  let ksy = 1;
  const apply = (perc: number, inv: boolean) => {
    const dir = inv ? -1 : 1;
    const scaleX = sx + (1 - sx) * (1 - perc);
    const scaleY = sy + (1 - sy) * (1 - perc);
    tx += px * dir * perc;
    ty += py * dir * perc;
    theta += rot * dir * perc;
    ksx *= inv ? 1 / scaleX : scaleX;
    ksy *= inv ? 1 / scaleY : scaleY;
  };

  const offset = resolveScalar(rep.offsetType, rep.offset, frame, 0);
  const frac = offset % 1;
  const whole = offset > 0 ? Math.floor(offset) : Math.ceil(offset);
  let iteration = 0;
  if (offset > 0) {
    while (iteration < whole) {
      apply(1, false);
      iteration += 1;
    }
    if (frac) {
      apply(frac, false);
      iteration += frac;
    }
  } else if (offset < 0) {
    while (iteration > whole) {
      apply(1, true);
      iteration -= 1;
    }
    if (frac) {
      apply(-frac, true);
      iteration -= frac;
    }
  }

  const above = rep.composite !== RepeaterComposite.Below;
  const copies = new Array<Copy>(n);
  let i = above ? 0 : n - 1;
  const step = above ? 1 : -1;
  for (let cont = n; cont > 0; cont--) {
    let matrix = new Mat2D();
    if (iteration !== 0) {
      if ((i !== 0 && step === 1) || (i !== n - 1 && step === -1)) apply(1, false);
      // Points: rotate about the anchor, then scale about it, then translate.
      matrix = new Mat2D()
        .translate(tx, ty)
        .translate(ax, ay).scale(ksx, ksy).translate(-ax, -ay)
        .translate(ax, ay).rotate(theta).translate(-ax, -ay);
    }
    copies[i] = { copy: true, items, matrix, opacity: n === 1 ? so : so + (eo - so) * (i / (n - 1)) };
    iteration += 1;
    i += step;
  }
  return copies;
}

// ─── Styles ──────────────────────────────────────────────────────────────

const rgb = (r: number, g: number, b: number) => `rgb(${Math.floor(r * 255)},${Math.floor(g * 255)},${Math.floor(b * 255)})`;

const CAPS: Record<number, CanvasLineCap> = { [LineCap.Butt]: 'butt', [LineCap.Round]: 'round', [LineCap.Square]: 'square' };
const JOINS: Record<number, CanvasLineJoin> = { [LineJoin.Miter]: 'miter', [LineJoin.Round]: 'round', [LineJoin.Bevel]: 'bevel' };

function drawStyle(ctx: Ctx2D, style: Style, world: Mat2D, frame: number, alpha: number) {
  if (!style.elements.length) return;
  const inv = style.matrix.invert();
  if (!inv) return;
  const s = style.shape;
  ctx.save();
  Mat2D.mul(world, style.matrix).setOn(ctx);
  const trace = () => {
    for (const e of style.elements) {
      const rel = Mat2D.mul(inv, e.matrix);
      tracePaths(ctx, e.paths, rel.isIdentity() ? undefined : rel);
    }
  };
  switch (s.type) {
    case ShapeType.Fill: {
      const f = s.item as FillShapeT;
      const [r, g, b] = resolveColor(f.colorType, f.color, frame);
      ctx.globalAlpha = alpha * style.opacity * (resolveScalar(f.opacityType, f.opacity, frame, 100) / 100);
      ctx.fillStyle = rgb(r, g, b);
      ctx.beginPath();
      trace();
      ctx.fill(f.rule === FillRule.EvenOdd ? 'evenodd' : 'nonzero');
      break;
    }
    case ShapeType.GradientFill: {
      const f = s.item as GradientFillShapeT;
      ctx.globalAlpha = alpha * style.opacity * (resolveScalar(f.opacityType, f.opacity, frame, 100) / 100);
      ctx.fillStyle = gradient(ctx, f, frame);
      ctx.beginPath();
      trace();
      ctx.fill(f.rule === FillRule.EvenOdd ? 'evenodd' : 'nonzero');
      break;
    }
    case ShapeType.Stroke:
    case ShapeType.GradientStroke: {
      const st = s.item as StrokeShapeT | GradientStrokeShapeT;
      const width = resolveScalar(st.widthType, st.width, frame, 1);
      if (width <= 0) break;
      ctx.globalAlpha = alpha * style.opacity * (resolveScalar(st.opacityType, st.opacity, frame, 100) / 100);
      if (s.type === ShapeType.Stroke) {
        const [r, g, b] = resolveColor((st as StrokeShapeT).colorType, (st as StrokeShapeT).color, frame);
        ctx.strokeStyle = rgb(r, g, b);
      } else {
        ctx.strokeStyle = gradient(ctx, st as GradientStrokeShapeT, frame);
      }
      ctx.lineWidth = width;
      ctx.lineCap = CAPS[st.lineCap] ?? 'round';
      ctx.lineJoin = JOINS[st.lineJoin] ?? 'round';
      if (st.lineJoin === LineJoin.Miter && st.miterLimit > 0) ctx.miterLimit = st.miterLimit;
      const dash = dashPattern(st.dashes, frame);
      // Each shape is stroked separately, so overlapping strokes build up like the reference.
      for (const e of style.elements) {
        ctx.beginPath();
        const rel = Mat2D.mul(inv, e.matrix);
        tracePaths(ctx, e.paths, rel.isIdentity() ? undefined : rel);
        if (dash) {
          ctx.setLineDash(dash.array);
          ctx.lineDashOffset = dash.offset;
        }
        ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}

function dashPattern(dashes: DashT[], frame: number): { array: number[]; offset: number } | null {
  if (!dashes.length) return null;
  const array: number[] = [];
  let offset = 0;
  for (const d of dashes) {
    const v = resolveScalar(d.valueType, d.value, frame, 0);
    if (d.kind === DashKind.Offset) offset = v;
    else array.push(Math.max(0, v));
  }
  if (!array.some((v) => v > 0)) return null;
  return { array, offset };
}

function gradient(ctx: Ctx2D, g: GradientFillShapeT | GradientStrokeShapeT, frame: number): CanvasGradient {
  const [sx, sy] = resolveVector(g.startPointType, g.startPoint, frame);
  const [ex, ey] = resolveVector(g.endPointType, g.endPoint, frame);
  let grad: CanvasGradient;
  if (g.gradientType === GradientType.Radial) {
    const rad = Math.hypot(ex - sx, ey - sy);
    const ang = Math.atan2(ey - sy, ex - sx);
    let h = resolveScalar(g.highlightLengthType, g.highlightLength, frame, 0) / 100;
    if (h >= 1) h = 0.99;
    else if (h <= -1) h = -0.99;
    const a = resolveScalar(g.highlightAngleType, g.highlightAngle, frame, 0) * DEG;
    const fx = Math.cos(ang + a) * rad * h + sx;
    const fy = Math.sin(ang + a) * rad * h + sy;
    grad = ctx.createRadialGradient(fx, fy, 0, sx, sy, rad);
  } else {
    grad = ctx.createLinearGradient(sx, sy, ex, ey);
  }
  for (const [pos, r, gg, b, a] of gradientStops(g, frame)) {
    const p = Number.isFinite(pos) ? Math.max(0, Math.min(1, pos)) : 0;
    grad.addColorStop(p, `rgba(${Math.round(r * 255)},${Math.round(gg * 255)},${Math.round(b * 255)},${Number.isFinite(a) ? a : 1})`);
  }
  return grad;
}

function gradientStops(g: GradientFillShapeT | GradientStrokeShapeT, frame: number): [number, number, number, number, number][] {
  if (g.colorStopCount > 0) return mergeGradientStops(resolveGradientRaw(g.rawStops, g.rawStopsKeyframes, frame), g.colorStopCount);
  // Files from before raw stops: already merged as [pos, r, g, b, a].
  const out: [number, number, number, number, number][] = [];
  for (let i = 0; i + 4 < g.stops.length + 1; i += 5) out.push([g.stops[i], g.stops[i + 1], g.stops[i + 2], g.stops[i + 3], g.stops[i + 4]]);
  return out;
}
