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
 * - 3D: `three_d` layers are seen by their composition's camera (lottie-web's HTML renderer's maths, see
 *   `space.ts`), and neighbouring ones paint farthest first. A tilted one is drawn flat, then warped.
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
  ZigZagShapeT,
  OffsetPathShapeT,
  PuckerBloatShapeT,
  TwistShapeT,
  MergePathsShapeT,
  MaskT,
  PrecompT,
  DashT,
} from '../schema/ygg-animation.js';
import { ShapeItem, GradientType, LineCap, LineJoin, LayerContent, FillRule, BlendMode, MatteType, MaskMode, TrimMode, PolystarType, RepeaterComposite, DashKind, ScalarValue, ZigZagPoint, MergeMode } from '../schema/ygg-animation.js';
import { Mat2D } from './matrix.js';
import { cameraOf, drawnMasks, ignoredByDepth, imageOf, joinsDepthRun, precompOf, shapesOf, solidOf, isUnseen } from '../layers.js';
import {
  affineOf, anchorOf, cameraAt, defaultCamera, depthOf, from2D, localMatrix, magnification, mat3From2D, mul3, mul4, planeMatrix, projectRect, visiblePart,
  type Camera, type Mat3, type Mat4,
} from './space.js';
import { drawWarped, keepPicture, keptBytes, type Kept } from './warp.js';
import { analyzeLayer, holdsStill, shapesHoldStill, transformMoves } from './analysis.js';
import type { LoadedImage } from './images.js';
import type { Bindings } from './bindings.js';
import { drawSystemText, systemTextBounds, textShapes, usesSystemFont } from './text.js';
import {
  ellipsePath,
  polystarPath,
  rectPath,
  roundCorners,
  tracePaths,
  trimShapes,
  type ShapePaths,
  transformPath, type SubPath } from './geometry.js';
import { zigZag, offsetPath, puckerBloat, twist } from './modifiers.js';
import { combinePaths } from './boolean.js';
import { deviceFilters, drawFiltered, filterReach, hasFilters } from './filters.js';
import {
  resolveGradient,
  motionAngle,
  resolveColor,
  resolvePath,
  resolveScalar,
  resolveVector,
} from './properties.js';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

const DEG = Math.PI / 180;

// ─── Offscreen surfaces ──────────────────────────────────────────────────

/** An integer device-pixel rectangle. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Offscreen surfaces for layers that need isolating (masks, mattes, partial opacity). A surface is
 * only as big as the part of the frame it serves, because Chromium copies a whole canvas whenever
 * one is written to after being drawn from, so the cost follows the surface's size, not the area
 * actually touched (measured: compositing a 100x100 box from a 1920x1080 surface 6.9 ms, from a
 * 100x100 surface 0.5 ms).
 *
 * Each surface covers a box of the frame and carries an origin: all drawing code keeps working
 * in device coordinates and `setDev` / `setWorld` subtract the origin. A pooled surface is always
 * fully transparent: `release` clears the box it served.
 */
interface Surface {
  canvas: AnyCanvas;
  ctx: Ctx2D;
  /** The part of the frame this surface currently serves. */
  box: Box;
}

const origins = new WeakMap<object, Box>();

/** setTransform in device coordinates (frame pixels), whatever surface `ctx` draws to. */
function setDev(ctx: Ctx2D, a: number, b: number, c: number, d: number, e: number, f: number) {
  const o = origins.get(ctx);
  if (o) ctx.setTransform(a, b, c, d, e - o.x, f - o.y);
  else ctx.setTransform(a, b, c, d, e, f);
}

const toDevice = (ctx: Ctx2D) => setDev(ctx, 1, 0, 0, 1, 0, 0);
const setWorld = (ctx: Ctx2D, m: Mat2D) => setDev(ctx, m.a, m.b, m.c, m.d, m.e, m.f);

const roundUp16 = (n: number) => (n + 15) & ~15;
const MAX_FREE = 48;

export class SurfacePool {
  private free: Surface[] = [];

  /** A transparent surface that covers `box` (drawing at device coordinates lands in it). */
  acquire(box: Box): Surface {
    // The smallest idle surface that holds the box without being much bigger.
    let best = -1;
    let bestArea = Infinity;
    for (let i = 0; i < this.free.length; i++) {
      const c = this.free[i].canvas;
      const area = c.width * c.height;
      if (c.width >= box.w && c.height >= box.h && area < bestArea && area <= box.w * box.h * 2 + 4096) {
        best = i;
        bestArea = area;
      }
    }
    let s: Surface;
    if (best >= 0) {
      s = this.free.splice(best, 1)[0];
    } else {
      const w = roundUp16(box.w);
      const h = roundUp16(box.h);
      const canvas: AnyCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
      s = { canvas, ctx: canvas.getContext('2d') as Ctx2D, box };
    }
    s.box = box;
    origins.set(s.ctx, box);
    toDevice(s.ctx);
    s.ctx.globalAlpha = 1;
    s.ctx.globalCompositeOperation = 'source-over';
    return s;
  }

  release(s: Surface) {
    const { ctx } = s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // The whole canvas: a box can be fractional (leaving a column half cleared), and a filter reads past it.
    ctx.clearRect(0, 0, s.canvas.width, s.canvas.height);
    this.free.push(s);
    if (this.free.length > MAX_FREE) this.free.shift();
  }
}

/** Draw the part of a surface that covers its box onto `ctx`, in place, at the current alpha / operation. */
function drawSurface(ctx: Ctx2D, s: Surface) {
  const { box } = s;
  toDevice(ctx);
  ctx.drawImage(s.canvas, 0, 0, box.w, box.h, box.x, box.y, box.w, box.h);
}

export interface RenderEnv {
  anim: AnimationT;
  /** Target size in device pixels. */
  width: number;
  height: number;
  precomps: Map<string, PrecompT>;
  images: Map<string, LoadedImage>;
  pool: SurfacePool;
  /** Expressions and overrides; absent when nothing drives a property. */
  bindings?: Bindings;
  /** Drawn-once layers; absent when caching is off. */
  cache?: LayerCache;
  /** Shapes that hold still, built once; absent to build them for every frame. */
  kept?: KeptShapes;
}

/**
 * Static layers drawn once into a surface and blitted afterwards. 'exact' reuses a surface only
 * while the layer's matrix is unchanged, which reproduces a direct draw pixel for pixel. 'fast' also
 * reuses it while the layer only translates, resampling the surface at the new position.
 */
export interface LayerCache {
  mode: 'exact' | 'fast';
  entries: Map<LayerT, CacheEntry>;
  /** Tilted layers' pictures, on the GPU, least recently drawn first. */
  planes: Map<LayerT, PlaneEntry>;
  /** Counts frames, to tell which pictures are still being drawn. */
  tick: number;
  bytes: number;
  maxBytes: number;
}

export interface PlaneEntry {
  version: number;
  scale: number;
  bounds: Bounds;
  picture: Kept;
  /** The tick it was last drawn on. */
  drawn: number;
  /** For a run of layers drawn together: which part it is and what was showing. */
  shows?: string;
}

export interface CacheEntry {
  version: number;
  key: string;
  /** Frames in a row the layer has had this key. */
  stable: number;
  /** Too big for the memory allowance at this key. */
  rejected: boolean;
  /** Times the surface was built, and times it was reused: a layer that keeps being rebuilt is given up on. */
  builds: number;
  hits: number;
  /** Never cache this layer (until the bindings change). */
  gaveUp: boolean;
  surface?: Surface;
  e: number;
  f: number;
  w: number;
  h: number;
}

export function createLayerCache(mode: 'exact' | 'fast', maxBytes = 96 * 1024 * 1024): LayerCache {
  return { mode, entries: new Map(), planes: new Map(), tick: 0, bytes: 0, maxBytes };
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;

function dropSurface(env: RenderEnv, entry: CacheEntry) {
  if (!entry.surface || !env.cache) return;
  env.cache.bytes -= entry.surface.canvas.width * entry.surface.canvas.height * 4;
  env.pool.release(entry.surface);
  entry.surface = undefined;
}

/** Release every cached surface (when the animation changes under it). */
export function clearLayerCache(env: RenderEnv) {
  if (!env.cache) return;
  for (const entry of env.cache.entries.values()) dropSurface(env, entry);
  env.cache.entries.clear();
  clearPlanes(env);
}

/**
 * Release the pictures kept for tilted layers only: the 2D cache holds nothing that an image arriving changes.
 * (A font arriving does change it: cached text. Use `clearLayerCache` then.)
 */
export function clearPlanes(env: RenderEnv) {
  for (const layer of [...(env.cache?.planes.keys() ?? [])]) dropPlane(env.cache!, layer);
}

function dropPlane(cache: LayerCache, layer: LayerT) {
  const entry = cache.planes.get(layer);
  if (!entry) return;
  cache.bytes -= entry.picture.bytes;
  entry.picture.free();
  cache.planes.delete(layer);
}

const MAX_PLANE_BYTES = 384 * 1024 * 1024;

/**
 * Make room for a picture of `bytes`. Pictures not drawn lately go first; one still on screen is never dropped for
 * another, or layers that don't all fit would evict each other every frame. A larger display gets a larger allowance.
 */
function roomFor(env: RenderEnv, bytes: number): boolean {
  const cache = env.cache!;
  const room = Math.max(cache.maxBytes, Math.min(MAX_PLANE_BYTES, env.width * env.height * 96));
  for (const [other, entry] of cache.planes) {
    if (cache.bytes + bytes <= room || entry.drawn >= cache.tick - 1) break;
    dropPlane(cache, other);
  }
  return cache.bytes + bytes <= room;
}

/**
 * Draw a layer marked `cache` (by `ygga optimize`) from its cached surface, built once the layer has held still.
 * Returns false when the layer should be drawn the usual way: its content isn't static under the current overrides
 * (the mark is dropped at run time, not obeyed blindly), or it keeps being rebuilt without being reused.
 */
function drawCached(ctx: Ctx2D, env: RenderEnv, comp: Comp, layer: LayerT, world: Mat2D, opacity: number, op: GlobalCompositeOperation): boolean {
  const cache = env.cache!;
  const analysis = analyzeLayer(env, layer);
  if (!analysis.isStatic) return false;
  const version = env.bindings?.version ?? 0;
  let entry = cache.entries.get(layer);
  if (entry && entry.version !== version) {
    dropSurface(env, entry);
    entry = undefined;
  }
  const exactKey = `${round(world.a)},${round(world.b)},${round(world.c)},${round(world.d)},${round(world.e)},${round(world.f)},${env.width}x${env.height}`;
  const shapeKey = `${round(world.a)},${round(world.b)},${round(world.c)},${round(world.d)},${env.width}x${env.height}`;
  if (!entry) {
    entry = { version, key: exactKey, stable: 0, rejected: false, builds: 0, hits: 0, gaveUp: false, e: world.e, f: world.f, w: 0, h: 0 };
    cache.entries.set(layer, entry);
  }
  if (entry.gaveUp) return false;
  const s = entry.surface;
  let hit = false;
  let dx = 0;
  let dy = 0;
  if (s) {
    if (entry.key === exactKey) hit = true;
    else if (cache.mode === 'fast' && entry.key.startsWith(shapeKey)) {
      dx = world.e - entry.e;
      dy = world.f - entry.f;
      const b = s.box;
      // Only if the moved box is still wholly on the canvas: pixels past the edge were never drawn.
      hit = b.x + dx >= 0 && b.y + dy >= 0 && b.x + dx + b.w <= env.width && b.y + dy + b.h <= env.height && b.x > 0 && b.y > 0 && b.x + b.w < env.width && b.y + b.h < env.height;
    }
  }
  if (!hit) {
    if (entry.key !== exactKey) {
      // A layer that has been rebuilt several times without being reused is moving too much to cache.
      if (entry.builds >= 3 && entry.hits < entry.builds * 8) {
        dropSurface(env, entry);
        entry.gaveUp = true;
        return false;
      }
      dropSurface(env, entry);
      entry.key = exactKey;
      entry.stable = 0;
      entry.rejected = false;
      entry.e = world.e;
      entry.f = world.f;
    } else entry.stable++;
    if (entry.stable < 2 || entry.rejected) return false;
    // Held still for a while: build it.
    const buf = flatten(env, comp, layer, world, comp.frame, undefined);
    if (!buf) return true; // nothing on screen
    const bytes = buf.canvas.width * buf.canvas.height * 4;
    if (cache.bytes + bytes > cache.maxBytes) {
      entry.rejected = true;
      ctx.globalAlpha = opacity;
      ctx.globalCompositeOperation = op;
      drawSurface(ctx, buf);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      env.pool.release(buf);
      return true;
    }
    entry.surface = buf;
    entry.builds++;
    entry.w = buf.box.w;
    entry.h = buf.box.h;
    cache.bytes += bytes;
  }
  const surface = entry.surface!;
  entry.hits++;
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = op;
  if (dx === 0 && dy === 0) drawSurface(ctx, surface);
  else {
    const b = surface.box;
    toDevice(ctx);
    ctx.drawImage(surface.canvas, 0, 0, b.w, b.h, b.x + dx, b.y + dy, b.w, b.h);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return true;
}

/** Draw `anim` at `frame` with `base` mapping composition space to device pixels. */
export function renderFrame(ctx: Ctx2D, env: RenderEnv, base: Mat2D, frame: number) {
  if (env.cache) env.cache.tick++;
  clearSurface(ctx, env);
  renderComp(ctx, env, base, env.anim.layers, frame, 1, env.anim);
}

function clearSurface(ctx: Ctx2D, env: RenderEnv) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, env.width, env.height);
}

/** Where a layer's box goes this frame, for content the renderer does not draw itself (slots). */
export interface Placement {
  visible: boolean;
  /** Layer space -> device pixels, as a 3x3 perspective matrix. */
  matrix: Mat3;
  opacity: number;
  /** Layer space -> the root composition's space. */
  model: Mat4;
  /** The root camera, when it is looking at this layer. */
  camera: Camera | null;
}

/**
 * A composition at one frame, for a player that spreads it over several surfaces: draw some of its layers
 * (`layers[from]` up to, not including, `layers[to]`) on one, ask where a layer is, or open the composition
 * inside a precomp layer. Parents and mattes are found in the whole composition whichever run is drawn.
 */
export interface OpenFrame {
  /** This composition's own time, in frames. */
  readonly frame: number;
  /** Clear `ctx` and paint these layers of the composition, in the order given. */
  draw(ctx: Ctx2D, layers: LayerT[]): void;
  /** The layers that paint, the first to paint first. */
  order(): LayerT[];
  place(layer: LayerT): Placement;
  /** The inside of a precomp layer, at its own time and in its place. null if it has no composition. */
  enter(layer: LayerT): OpenFrame | null;
}

/** A composition that is drawn flat and then warped into the picture: a tilted precomp, or anything in one. */
interface Flat {
  env: RenderEnv;
  toDevice: Mat3;
  /** Its content holds still, so pictures of it can be kept. */
  keep: boolean;
}

interface Opened {
  comp: Comp;
  flat: Flat | null;
  /** The precomp layers this composition is inside, as one model matrix. null for the root. */
  outer: Mat4 | null;
  camera: Camera | null;
}

export function openFrame(env: RenderEnv, base: Mat2D, frame: number): OpenFrame {
  if (env.cache) env.cache.tick++;
  const comp = makeComp(env, base, env.anim.layers, frame, env.anim);
  return opened(env, { comp, flat: null, outer: null, camera: null });
}

/** Is everything a composition draws the same every frame, where it is put as well as what it is? */
function stillInside(env: RenderEnv, comp: Comp): boolean {
  return comp.layers.every((layer) => {
    if (layer.hidden || !draws(layer)) return true;
    if (!holdsStill(env, layer)) return false;
    for (let at: LayerT | undefined = layer, n = 0; at && n < 64; at = parentOf(comp, at), n++) if (transformMoves(env, at)) return false;
    return true;
  });
}

/** Zero everything that makes depth: what is inside a precomp lies on its plane. */
const onPlane = (m: Mat4): Mat4 => [m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], 0, 0, 1, 0, 0, 0, 0, 1];

function opened(env: RenderEnv, state: Opened): OpenFrame {
  const { comp, flat, outer } = state;
  const { frame } = comp;
  const self: OpenFrame = {
    frame,
    order: () => paintOrder(comp, 0, comp.layers.length),
    draw(ctx, layers) {
      clearSurface(ctx, env);
      if (!flat) {
        for (const layer of layers) renderLayer(ctx, env, comp, layer, 1, false);
        return;
      }
      const { width: w, height: h } = flat.env;
      const screen = polygonBox(projectRect(flat.toDevice, 0, 0, w, h), env);
      if (!screen) return;
      toDevice(ctx);
      if (!layers.length) return;
      // Content that holds still changes only as layers come and go: keep the picture of it.
      const key = layers[0];
      const shows = flat.keep ? `${layers.map((l) => l.index).join()} ${w}x${h} ${comp.layers.map((l) => (frame >= l.inPoint && frame < l.outPoint ? 1 : 0)).join('')}` : '';
      const version = env.bindings?.version ?? 0;
      const entry = flat.keep ? env.cache!.planes.get(key) : undefined;
      if (entry && entry.shows === shows && entry.version === version && entry.picture.valid()) {
        entry.drawn = env.cache!.tick;
        env.cache!.planes.delete(key); // to the back of the queue
        env.cache!.planes.set(key, entry);
        entry.picture.draw(ctx, flat.toDevice, screen);
        return;
      }
      const buf = env.pool.acquire({ x: 0, y: 0, w, h });
      for (const layer of layers) renderLayer(buf.ctx, flat.env, comp, layer, 1, false);
      if (flat.keep) dropPlane(env.cache!, key);
      const picture = flat.keep && roomFor(env, keptBytes(buf.box)) ? keepPicture(buf.canvas, buf.box) : null;
      if (picture) {
        env.cache!.planes.set(key, { version, scale: 0, bounds: buf.box, picture, drawn: env.cache!.tick, shows });
        env.cache!.bytes += picture.bytes;
        picture.draw(ctx, flat.toDevice, screen);
      } else drawWarped(ctx, buf.canvas, buf.box, flat.toDevice, screen);
      env.pool.release(buf);
    },
    place(layer) {
      comp.bindings?.prepare(layer, frame);
      const inComp = layer.threeD ? planeOf(comp, layer) : mat3From2D(layerWorld(comp, layer));
      const matrix = flat ? mul3(flat.toDevice, inComp) : inComp;
      const unbase = comp.base.invert();
      const own = layer.threeD ? modelOf(comp, layer) : from2D(unbase ? Mat2D.mul(unbase, layerWorld(comp, layer)) : new Mat2D());
      const model = outer ? mul4(outer, onPlane(own)) : own;
      const camera = outer ? state.camera : layer.threeD ? compCamera(comp) : null;
      const opacity = Math.max(0, Math.min(1, opacityOf(layer.transform, frame)));
      const visible = !layer.hidden && frame >= layer.inPoint && frame < layer.outPoint && opacity > 0;
      return { visible, matrix, opacity, model, camera };
    },
    enter(layer) {
      const pl = precompOf(layer);
      const pc = pl && env.anim.precomps[pl.precomp];
      if (!pc) return null;
      const { matrix, model, camera } = self.place(layer);
      const size = compSize(env, layer);
      const time = innerFrame(env, layer, frame);
      // A precomp that is only moved, turned and scaled is drawn straight into the picture.
      const direct = flat ? null : layer.threeD ? affineOf(matrix, reachOf(comp)) : layerWorld(comp, layer);
      if (direct) return opened(env, { comp: makeComp(env, direct, pc.layers, time, size), flat: null, outer: model, camera });
      const keep = !!env.cache && stillInside(env, makeComp(env, new Mat2D(), pc.layers, time, size));
      const scale = rasterScale(matrix, { x: 0, y: 0, w: size.width, h: size.height }, env, keep);
      const flatEnv = { ...env, width: Math.ceil(size.width * scale), height: Math.ceil(size.height * scale), cache: undefined };
      return opened(env, {
        comp: makeComp(env, new Mat2D(scale, 0, 0, scale, 0, 0), pc.layers, time, size),
        flat: { env: flatEnv, toDevice: mul3(matrix, [1 / scale, 0, 0, 0, 1 / scale, 0, 0, 0, 1]), keep },
        outer: model,
        camera,
      });
    },
  };
  return self;
}

/** The time inside a precomp layer's composition when the outer one is at `frame`. */
function innerFrame(env: RenderEnv, layer: LayerT, frame: number): number {
  const pl = precompOf(layer)!;
  if (pl.timeRemapType === ScalarValue.NONE || !pl.timeRemap) return (frame - layer.startTime) / (layer.timeStretch || 1);
  const inner = resolveScalar(pl.timeRemapType, pl.timeRemap, frame, 0) * env.anim.frameRate;
  return inner === layer.outPoint ? layer.outPoint - 1 : inner;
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

/** An opacity as a canvas alpha. Easing can overshoot, and a canvas ignores an alpha outside 0..1, keeping the last one. */
const alphaOf = (opacity: number) => Math.max(0, Math.min(1, opacity));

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
  bindings?: Bindings;
  /** The composition's own size, which its camera is centred on. */
  width: number;
  height: number;
  /** 3D layers' model matrices, and the camera once it has been looked for. */
  models: Map<LayerT, Mat4>;
  camera?: Camera;
}

interface Size {
  width: number;
  height: number;
}

/** The layers of a composition by their index, looked up once. */
const indexes = new WeakMap<LayerT[], Map<number, LayerT>>();

function makeComp(env: RenderEnv, base: Mat2D, layers: LayerT[], frame: number, { width, height }: Size): Comp {
  let byIndex = indexes.get(layers);
  if (!byIndex) indexes.set(layers, (byIndex = new Map(layers.map((l) => [l.index, l]))));
  return { layers, byIndex, base, frame, worlds: new Map(), bindings: env.bindings, width, height, models: new Map() };
}

/** The size of the composition inside a precomp layer. */
function compSize(env: RenderEnv, layer: LayerT): Size {
  const pl = precompOf(layer)!;
  return { width: pl.clipWidth > 0 ? pl.clipWidth : env.anim.width, height: pl.clipHeight > 0 ? pl.clipHeight : env.anim.height };
}

function renderComp(ctx: Ctx2D, env: RenderEnv, base: Mat2D, layers: LayerT[], frame: number, alpha: number, size: Size) {
  const comp = makeComp(env, base, layers, frame, size);
  if (!hasDepth(layers)) {
    for (let i = layers.length - 1; i >= 0; i--) renderLayer(ctx, env, comp, layers[i], alpha, false);
    return;
  }
  for (const layer of paintOrder(comp, 0, layers.length)) renderLayer(ctx, env, comp, layer, alpha, false);
}

// ─── Depth ───────────────────────────────────────────────────────────────

const parentOf = (comp: Comp, layer: LayerT) => {
  const parent = layer.parentIndex >= 0 ? comp.byIndex.get(layer.parentIndex) : undefined;
  return parent !== layer ? parent : undefined;
};

/** Layer space -> composition space in three dimensions, including the parent chain. */
function modelOf(comp: Comp, layer: LayerT, depth = 0): Mat4 {
  const cached = comp.models.get(layer);
  if (cached) return cached;
  comp.bindings?.prepare(layer, comp.frame);
  const own = localMatrix(layer.transform, comp.frame, orientAngle(layer, comp.frame));
  const parent = depth < 64 ? parentOf(comp, layer) : undefined;
  const model = parent ? mul4(modelOf(comp, parent, depth + 1), own) : own;
  comp.models.set(layer, model);
  return model;
}

/** What sees the composition at this frame: the first camera layer that is showing, else the default view. */
function compCamera(comp: Comp): Camera {
  if (comp.camera) return comp.camera;
  const { frame } = comp;
  const layer = comp.layers.find((l) => cameraOf(l) && !l.hidden && frame >= l.inPoint && frame < l.outPoint);
  if (!layer) return (comp.camera = defaultCamera(comp.width, comp.height));
  comp.bindings?.prepare(layer, frame);
  const parents: (TransformT | null)[] = [];
  for (let p = parentOf(comp, layer); p && parents.length < 64; p = parentOf(comp, p)) {
    comp.bindings?.prepare(p, frame);
    parents.push(p.transform);
  }
  return (comp.camera = cameraAt(cameraOf(layer)!, layer.transform, parents, frame, comp.width, comp.height));
}

/** A 3D layer's space -> `comp.base`'s target. */
const planeOf = (comp: Comp, layer: LayerT): Mat3 => planeMatrix(comp.base, compCamera(comp), modelOf(comp, layer));

/** How far from a layer's origin its content might sit, for judging whether perspective shows. */
const reachOf = (comp: Comp) => 4 * Math.max(comp.width, comp.height);

/**
 * The layers from `from` to `to` in the order they paint: bottom of the list first, except that a run of
 * neighbouring 3D layers paints farthest first (ties keep list order), as After Effects does.
 */
/** Whether a composition has any 3D layer, looked up once: without one there is nothing to sort. */
const deep = new WeakMap<LayerT[], boolean>();
const hasDepth = (layers: LayerT[]) => {
  let known = deep.get(layers);
  if (known === undefined) deep.set(layers, (known = layers.some((l) => l.threeD)));
  return known;
};

function paintOrder(comp: Comp, from: number, to: number): LayerT[] {
  const out: LayerT[] = [];
  let run: { layer: LayerT; depth: number }[] = [];
  const flush = () => {
    if (run.length > 1) run.sort((a, b) => a.depth - b.depth);
    for (const r of run) out.push(r.layer);
    run = [];
  };
  for (let i = to - 1; i >= from; i--) {
    const layer = comp.layers[i];
    if (joinsDepthRun(layer)) {
      run.push({ layer, depth: depthOf(compCamera(comp), modelOf(comp, layer), anchorOf(layer.transform, comp.frame)) });
    } else if (!ignoredByDepth(layer)) {
      flush();
      out.push(layer);
    }
  }
  flush();
  return out;
}

/** The turn "auto orient" adds along the motion path. */
function orientAngle(layer: LayerT, frame: number): number {
  if (!layer.autoOrient || !layer.transform || layer.transform.splitPosition) return 0;
  return motionAngle(layer.transform.positionType, layer.transform.position, frame) ?? 0;
}

function layerLocal(layer: LayerT, frame: number): Mat2D {
  return transformMatrix(layer.transform, frame, orientAngle(layer, frame));
}

/** Composition-space -> device matrix of a layer, including its parent chain. */
function layerWorld(comp: Comp, layer: LayerT, depth = 0): Mat2D {
  const cached = comp.worlds.get(layer);
  if (cached) return cached;
  comp.bindings?.prepare(layer, comp.frame);
  const parent = layer.parentIndex >= 0 && depth < 64 ? comp.byIndex.get(layer.parentIndex) : undefined;
  const outer = parent && parent !== layer ? layerWorld(comp, parent, depth + 1) : comp.base;
  const world = Mat2D.mul(outer, layerLocal(layer, comp.frame));
  comp.worlds.set(layer, world);
  return world;
}

const COMPOSITE_OPS: Record<number, GlobalCompositeOperation> = {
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

const compositeOp = (bm: BlendMode): GlobalCompositeOperation => COMPOSITE_OPS[bm] ?? 'source-over';

/** The picture an image layer shows, if its asset exists and has loaded. */
const imageAsset = (env: RenderEnv, layer: LayerT) => {
  const il = imageOf(layer);
  const asset = il && env.anim.images[il.image];
  return asset ? env.images.get(String(asset.id)) : undefined;
};

const isShapeLike = (layer: LayerT) => layer.contentType === LayerContent.ShapeLayer || layer.contentType === LayerContent.TextLayer;
/** Text in a font the file has no outlines for is drawn by the browser, not as shapes. */
const isSystemText = (env: RenderEnv, layer: LayerT, frame: number) =>
  layer.contentType === LayerContent.TextLayer && usesSystemFont(env.anim, layer, frame);
const shapeList = (env: RenderEnv, layer: LayerT, frame: number) =>
  layer.contentType === LayerContent.TextLayer ? textShapes(env.anim, layer, frame, env.bindings?.version) : shapesOf(layer);

function renderLayer(ctx: Ctx2D, env: RenderEnv, comp: Comp, layer: LayerT, alpha: number, forced: boolean) {
  const frame = comp.frame;
  if (layer.hidden) return;
  if (frame < layer.inPoint || frame >= layer.outPoint) return;
  if (layer.isMatteSource && !forced) return;
  if (!draws(layer)) return;
  comp.bindings?.prepare(layer, frame);

  const opacity = alpha * opacityOf(layer.transform, frame);
  if (opacity <= 0) return;

  let world: Mat2D;
  if (layer.threeD) {
    const plane = planeOf(comp, layer);
    const flat = affineOf(plane, reachOf(comp));
    if (!flat) return renderPlane(ctx, env, comp, layer, plane, Math.min(1, opacity));
    world = flat;
  } else world = layerWorld(comp, layer);

  const hasMasks = drawnMasks(layer).length > 0;
  const hasMatte = layer.matteType !== MatteType.None;
  const filtered = hasFilters(layer);
  const op = compositeOp(layer.blendMode);
  if (env.cache && layer.cache && !hasMatte && !forced && !layer.threeD && drawCached(ctx, env, comp, layer, world, opacity, op)) return;
  const shapes = isShapeLike(layer) && !isSystemText(env, layer, frame) ? shapesAt(env, layer, frame) : undefined;

  // Partial opacity only needs the layer flattened first when two paints can overlap; a single
  // paint (a solid, an image, one fill) at that alpha looks the same drawn directly.
  if (!hasMasks && !hasMatte && !filtered && (opacity >= 1 || paintCount(layer, shapes) <= 1)) {
    ctx.globalCompositeOperation = op;
    drawContent(ctx, env, comp, layer, world, Math.min(1, opacity), shapes);
    ctx.globalCompositeOperation = 'source-over';
    return;
  }

  // One plain mask on a layer that makes a single paint: clip to the outline and draw. This gives
  // the same pixels as masking a flattened copy (one paint has nothing for edge coverage to
  // compound against) without any surface.
  if (hasMasks && !hasMatte && !filtered && drawnMasks(layer).length === 1 && paintCount(layer, shapes) <= 1) {
    const clip = maskOutline(drawnMasks(layer)[0], frame);
    if (clip === null) return; // an open or empty outline covers nothing
    if (clip) {
      ctx.save();
      setWorld(ctx, world);
      ctx.beginPath();
      tracePaths(ctx, [clip]);
      ctx.clip();
      ctx.globalCompositeOperation = op;
      drawContent(ctx, env, comp, layer, world, Math.min(1, opacity), shapes);
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      return;
    }
  }

  // A solid is one opaque color, so its mask stack can be painted in that color: no content to
  // draw first and no coverage to combine with it afterwards.
  if (hasMasks && !hasMatte && !filtered && layer.contentType === LayerContent.SolidLayer && solidThroughMasks(ctx, env, layer, world, frame, opacity, op)) return;

  // Composite the layer on its own: content at full opacity, then masks, matte, opacity. Only the
  // part of the frame the layer can touch is cleared, masked, matted and composited.
  const buf = flatten(env, comp, layer, world, frame, shapes);
  if (!buf) return; // nothing of this layer is on screen
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = op;
  drawSurface(ctx, buf);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  env.pool.release(buf);
}

/** Nulls, cameras and sounds show nothing; a slot is the host's to fill. */
const draws = (layer: LayerT) => layer.contentType !== LayerContent.SlotLayer && !isUnseen(layer);

/** A rectangle in layer space. */
interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Room around the layer's own origin, in layer units, for working out its bounds. */
const FAR = 1 << 20;

/** Where a layer's content is, in its own space; null when it draws nothing. */
function localBounds(env: RenderEnv, comp: Comp, layer: LayerT, frame: number, shapes?: ShapeState): Bounds | null {
  // Where the browser can't measure its own font, allow a composition's worth.
  if (isShapeLike(layer) && !shapes) return systemTextBounds(env.anim, layer, frame) ?? { x: -comp.width, y: -comp.height, w: 2 * comp.width, h: 2 * comp.height };
  if (precompOf(layer)) {
    const size = compSize(env, layer);
    return { x: -1, y: -1, w: size.width + 2, h: size.height + 2 };
  }
  const box = layerBox({ ...env, width: 2 * FAR, height: 2 * FAR }, layer, new Mat2D(1, 0, 0, 1, FAR, FAR), frame, shapes);
  return box && { x: box.x - FAR, y: box.y - FAR, w: box.w, h: box.h };
}

const MAX_RASTER = 4096;

/**
 * The scale to draw a layer flat at, so it stays sharp where the warp enlarges it most, but never a picture of
 * more than twice the frame's pixels: it is redrawn and uploaded every frame (a floor running past the camera
 * would otherwise ask for 4096 x 4096). A picture to be kept is drawn once, so it may have three times that.
 */
function rasterScale(h: Mat3, b: Bounds, env: RenderEnv, stepped = false): number {
  let wanted = Math.min(8, Math.max(1 / 16, magnification(h, b.x, b.y, b.w, b.h)));
  // A picture to be kept is drawn at the next step up, so a moving camera does not ask for a new one every frame.
  if (stepped) wanted = 2 ** (Math.ceil(Math.log2(wanted) * 2) / 2);
  const area = Math.sqrt(((stepped ? 6 : 2) * env.width * env.height) / Math.max(1, b.w * b.h));
  return Math.min(wanted, area, MAX_RASTER / Math.max(b.w, b.h, 1));
}

/** The part of a tilted layer that is on screen. The margin covers the warp's filtering and the edges' smoothing. */
function visibleBounds(h: Mat3, b: Bounds, env: RenderEnv): Bounds | null {
  const part = visiblePart(h, b.x, b.y, b.w, b.h, env.width, env.height, 4);
  if (!part) return null;
  // Whole units, so content does not crawl against its own pixels as the view moves.
  const x = Math.max(b.x, Math.floor(part.x) - 1);
  const y = Math.max(b.y, Math.floor(part.y) - 1);
  return { x, y, w: Math.min(b.x + b.w, Math.ceil(part.x + part.w) + 1) - x, h: Math.min(b.y + b.h, Math.ceil(part.y + part.h) + 1) - y };
}

function polygonBox(points: [number, number][], env: RenderEnv): Box | null {
  const e = emptyExtent();
  for (const [x, y] of points) addPoint(e, new Mat2D(), x, y, 0);
  return points.length ? toBox(e, env) : null;
}

/**
 * A tilted 3D layer: drawn flat with its masks, warped into place, then matted and composited. A layer whose
 * content holds still keeps its flat picture on the GPU and is only warped again.
 */
function renderPlane(ctx: Ctx2D, env: RenderEnv, comp: Comp, layer: LayerT, h: Mat3, opacity: number) {
  const { frame } = comp;
  const keep = !!env.cache && holdsStill(env, layer);
  const version = env.bindings?.version ?? 0;
  const entry = keep ? env.cache!.planes.get(layer) : undefined;
  const usable = entry && entry.version === version && entry.picture.valid() ? entry : undefined;
  const build = () => (isShapeLike(layer) && !isSystemText(env, layer, frame) ? shapesAt(env, layer, frame) : undefined);
  let shapes = usable ? undefined : build();
  let bounds = usable ? usable.bounds : localBounds(env, comp, layer, frame, shapes);
  // A picture for this frame alone needs only what this frame shows, at whatever sharpness that asks for.
  if (bounds && !keep) bounds = visibleBounds(h, bounds, env);
  if (!bounds) return;
  const screen = polygonBox(projectRect(h, bounds.x, bounds.y, bounds.w, bounds.h), env);
  if (!screen) return;
  const s = rasterScale(h, bounds, env, keep);
  // From pixels of the flat picture to the screen.
  const warp = mul3(h, [1 / s, 0, bounds.x, 0, 1 / s, bounds.y, 0, 0, 1]);
  let kept = usable?.scale === s ? usable.picture : undefined;
  let flat: Surface | null = null;
  if (kept) {
    usable!.drawn = env.cache!.tick;
    env.cache!.planes.delete(layer); // to the back of the queue
    env.cache!.planes.set(layer, usable!);
  } else {
    if (keep) dropPlane(env.cache!, layer);
    if (usable) shapes = build();
    const flatEnv = { ...env, width: Math.ceil(bounds.w * s), height: Math.ceil(bounds.h * s), cache: undefined };
    flat = flatten(flatEnv, comp, layer, new Mat2D(s, 0, 0, s, -bounds.x * s, -bounds.y * s), frame, shapes, false);
    if (!flat) return;
    const picture = keep && roomFor(env, keptBytes(flat.box)) ? keepPicture(flat.canvas, flat.box) : null;
    if (picture) {
      env.cache!.planes.set(layer, { version, scale: s, bounds, picture, drawn: env.cache!.tick });
      env.cache!.bytes += picture.bytes;
      kept = picture;
    }
  }
  const out = env.pool.acquire(screen);
  out.ctx.save();
  clipTo(out.ctx, screen);
  if (kept) kept.draw(out.ctx, warp, screen);
  else drawWarped(out.ctx, flat!.canvas, flat!.box, warp, screen);
  out.ctx.restore();
  if (flat) env.pool.release(flat);
  if (layer.matteType !== MatteType.None) applyMatte(out, env, comp, layer, screen);
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = compositeOp(layer.blendMode);
  drawSurface(ctx, out);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  env.pool.release(out);
}

/** The layer on its own: content at full opacity with its masks and matte applied, in a box-sized surface. */
function flatten(env: RenderEnv, comp: Comp, layer: LayerT, world: Mat2D, frame: number, given: ShapeState | undefined, matted = true): Surface | null {
  const hasMasks = drawnMasks(layer).length > 0;
  const hasMatte = matted && layer.matteType !== MatteType.None;
  const shapes = given ?? (isShapeLike(layer) && !isSystemText(env, layer, frame) ? shapesAt(env, layer, frame) : undefined);
  let box = layerBox(env, layer, world, frame, shapes);
  if (box && hasMasks) box = maskBox(env, layer, world, frame, box);
  // Filters spread pixels: the surface reaches past the layer (and past the frame's edge, so a blur there
  // still sees what lies just outside it).
  const filters = hasFilters(layer) ? deviceFilters(layer, world, frame) : [];
  const reach = filterReach(filters);
  if (box && reach > 0) box = { x: box.x - reach, y: box.y - reach, w: box.w + 2 * reach, h: box.h + 2 * reach };
  if (box && hasMatte) box = matteBox(env, comp, layer, frame, box);
  if (!box) return null;
  let buf = env.pool.acquire(box);
  buf.ctx.save();
  clipTo(buf.ctx, box);
  drawContent(buf.ctx, env, comp, layer, world, 1, shapes);
  buf.ctx.restore();
  if (hasMasks) applyMasks(buf, env, layer, world, frame, box);
  for (const f of filters) {
    const out = env.pool.acquire(box);
    out.ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawFiltered(out.ctx, buf.canvas, box.w, box.h, f);
    toDevice(out.ctx);
    env.pool.release(buf);
    buf = out;
  }
  if (hasMatte) applyMatte(buf, env, comp, layer, box);
  return buf;
}

/** How many separate paint operations a layer makes: more than one means they can overlap. */
function paintCount(layer: LayerT, shapes?: ShapeState): number {
  switch (layer.contentType) {
    case LayerContent.SolidLayer:
    case LayerContent.ImageLayer:
      return 1;
    case LayerContent.TextLayer:
    case LayerContent.ShapeLayer: {
      if (!shapes) return 2;
      let n = 0;
      for (const style of shapes.styles) {
        if (!style.elements.length) continue;
        const t = style.shape.itemType;
        // A fill is one operation however many contours it has; each contour is stroked on its own.
        n += t === ShapeItem.StrokeShape || t === ShapeItem.GradientStrokeShape ? style.elements.length : 1;
      }
      return n;
    }
    default:
      return 2; // precomps: their layers can overlap
  }
}

function clipTo(ctx: Ctx2D, b: Box) {
  toDevice(ctx);
  ctx.beginPath();
  ctx.rect(b.x, b.y, b.w, b.h);
  ctx.clip();
}

// ─── Bounds ──────────────────────────────────────────────────────────────

/** Running device-space extent. */
interface Extent {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const emptyExtent = (): Extent => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

function addPoint(e: Extent, m: Mat2D, x: number, y: number, pad: number) {
  const [px, py] = m.apply(x, y);
  if (px - pad < e.x0) e.x0 = px - pad;
  if (py - pad < e.y0) e.y0 = py - pad;
  if (px + pad > e.x1) e.x1 = px + pad;
  if (py + pad > e.y1) e.y1 = py + pad;
}

/** The extent as integer pixels (1px of anti-aliasing slack), clipped to the frame; null if empty. */
function toBox(e: Extent, env: RenderEnv): Box | null {
  const x0 = Math.max(0, Math.floor(e.x0 - 1));
  const y0 = Math.max(0, Math.floor(e.y0 - 1));
  const x1 = Math.min(env.width, Math.ceil(e.x1 + 1));
  const y1 = Math.min(env.height, Math.ceil(e.y1 + 1));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

const fullBox = (env: RenderEnv): Box => ({ x: 0, y: 0, w: env.width, h: env.height });

function addRect(e: Extent, m: Mat2D, w: number, h: number) {
  addPoint(e, m, 0, 0, 0);
  addPoint(e, m, w, 0, 0);
  addPoint(e, m, w, h, 0);
  addPoint(e, m, 0, h, 0);
}

/** Every vertex and tangent handle of the contours: a bezier stays inside its control hull. */
function addPaths(e: Extent, m: Mat2D, paths: ShapePaths, pad: number) {
  for (const p of paths) {
    for (let k = 0; k < p.v.length; k++) {
      addPoint(e, m, p.v[k][0], p.v[k][1], pad);
      addPoint(e, m, p.i[k][0], p.i[k][1], pad);
      addPoint(e, m, p.o[k][0], p.o[k][1], pad);
    }
  }
}

/**
 * Where a layer can draw, in device pixels (never smaller than what it draws; null when it draws
 * nothing in the frame). Unknown content falls back to the whole frame.
 */
function layerBox(env: RenderEnv, layer: LayerT, world: Mat2D, frame: number, shapes?: ShapeState): Box | null {
  const e = emptyExtent();
  switch (layer.contentType) {
    case LayerContent.TextLayer:
    case LayerContent.ShapeLayer:
      if (!shapes) return fullBox(env);
      for (const style of shapes.styles) {
        let pad = 0;
        const s = style.shape;
        if (s.itemType === ShapeItem.StrokeShape || s.itemType === ShapeItem.GradientStrokeShape) {
          const st = s.item as StrokeShapeT | GradientStrokeShapeT;
          const width = resolveScalar(st.widthType, st.width, frame, 1);
          if (width <= 0) continue;
          // Half the width, times the farthest a miter or square cap can reach.
          const reach = st.lineJoin === LineJoin.Miter ? Math.max(1.4143, st.miterLimit > 0 ? st.miterLimit : 10) : 1.4143;
          pad = (width / 2) * reach;
        }
        for (const el of style.elements) {
          const m = Mat2D.mul(world, el.matrix);
          addPaths(e, m, el.paths, pad * Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)));
        }
      }
      break;
    case LayerContent.SolidLayer:
      addRect(e, world, solidOf(layer)!.width, solidOf(layer)!.height);
      break;
    case LayerContent.ImageLayer: {
      const img = imageAsset(env, layer);
      if (!img) return null;
      addRect(e, world, img.width, img.height);
      break;
    }
    case LayerContent.PrecompLayer: {
      const pl = precompOf(layer)!;
      if (!(pl.clipWidth > 0 && pl.clipHeight > 0)) return fullBox(env);
      addRect(e, world, pl.clipWidth, pl.clipHeight);
      break;
    }
    default:
      return fullBox(env);
  }
  return toBox(e, env);
}

/**
 * Masks only ever cut a layer down when the stack starts empty and every added mask is a plain
 * (not inverted) outline: then nothing outside those outlines survives. Anything else keeps `box`.
 */
function maskBox(env: RenderEnv, layer: LayerT, world: Mat2D, frame: number, box: Box): Box | null {
  const first = drawnMasks(layer)[0].mode;
  if (first !== MaskMode.Add && first !== MaskMode.Difference) return box;
  const e = emptyExtent();
  for (const mask of drawnMasks(layer)) {
    if (mask.mode !== MaskMode.Add && mask.mode !== MaskMode.Difference) continue;
    if (mask.inverted) return box;
    const p = resolvePath(mask.pathType, mask.path, frame);
    if (!p || !p.closed || p.v.length < 2) continue; // contributes nothing
    // A feather reaches past the outline by about three quarters of its width.
    const grow = Math.max(0, resolveScalar(mask.expansionType, mask.expansion, frame, 0)) + featherOf(mask, frame);
    addPaths(e, world, [p], grow * Math.max(Math.hypot(world.a, world.b), Math.hypot(world.c, world.d)));
  }
  const m = toBox(e, env);
  return m && intersect(box, m);
}

function intersect(a: Box, b: Box): Box | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

function drawContent(ctx: Ctx2D, env: RenderEnv, comp: Comp, layer: LayerT, world: Mat2D, alpha: number, shapes?: ShapeState) {
  const frame = comp.frame;
  switch (layer.contentType) {
    case LayerContent.TextLayer:
    case LayerContent.ShapeLayer:
      if (!shapes && isSystemText(env, layer, frame)) {
        ctx.save();
        setWorld(ctx, world);
        drawSystemText(ctx, env.anim, layer, frame, alpha);
        ctx.restore();
        break;
      }
      drawShapes(ctx, shapes ?? shapesAt(env, layer, frame), world, frame, alpha);
      break;
    case LayerContent.SolidLayer: {
      const solid = solidOf(layer)!;
      const color = solidColor(layer);
      ctx.save();
      setWorld(ctx, world);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, solid.width, solid.height);
      ctx.restore();
      break;
    }
    case LayerContent.ImageLayer: {
      const img = imageAsset(env, layer);
      if (!img) break;
      ctx.save();
      setWorld(ctx, world);
      ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = true;
      // Shown at less than half the picture's own size: draw from a copy shrunk to about that size
      // (made once, in the background) rather than resampling every pixel each frame.
      const shown = Math.sqrt(Math.abs(world.a * world.d - world.b * world.c)) * img.width;
      const ratio = shown > 0 && img.naturalWidth ? img.naturalWidth / shown : 1;
      const level = ratio >= 2 ? Math.floor(Math.log2(ratio)) : 0;
      const small = level >= 1 ? img.mip?.(level) : null;
      // Under 2x of downscale (or none, or a copy already shrunk to that) plain bilinear is accurate;
      // only a big reduction from the full picture needs the slower filter to avoid aliasing.
      if (small) {
        ctx.imageSmoothingQuality = 'low';
        ctx.drawImage(small.image, 0, 0, small.width, small.height, 0, 0, img.width, img.height);
      } else {
        ctx.imageSmoothingQuality = ratio >= 2 ? 'high' : 'low';
        ctx.drawImage(img.image, 0, 0, img.width, img.height);
      }
      ctx.restore();
      break;
    }
    case LayerContent.PrecompLayer: {
      const pl = precompOf(layer)!;
      const pc = env.anim.precomps[pl.precomp];
      if (!pc) break;
      const inner = innerFrame(env, layer, frame);
      ctx.save();
      if (pl.clipWidth > 0 && pl.clipHeight > 0) {
        setWorld(ctx, world);
        ctx.beginPath();
        ctx.rect(0, 0, pl.clipWidth, pl.clipHeight);
        ctx.clip();
      }
      renderComp(ctx, env, world, pc.layers, inner, alpha, compSize(env, layer));
      ctx.restore();
      break;
    }
  }
}

function solidColor(layer: LayerT): string {
  const sc = solidOf(layer)!.color;
  return sc ? `rgb(${Math.round(sc.r * 255)},${Math.round(sc.g * 255)},${Math.round(sc.b * 255)})` : '#000000';
}

// ─── Masks ───────────────────────────────────────────────────────────────

const MASK_OPS: Record<number, GlobalCompositeOperation> = {
  [MaskMode.Add]: 'source-over',
  [MaskMode.Subtract]: 'destination-out',
  [MaskMode.Intersect]: 'destination-in',
  [MaskMode.Difference]: 'xor',
};

/**
 * A masked solid, drawn as its masks filled with its color. The compositing is the same as for the
 * coverage the general path builds (alpha follows the same formula, and the color is uniform), with
 * the layer's color in place of white.
 *
 * With only add masks that stay inside the solid, full layer opacity and normal blending there is not
 * even a surface: the outlines go straight onto the frame. Otherwise one surface holds the stack, cut
 * to the solid's rectangle once at the end. (Not by clipping while it is built: on the partly covered
 * pixels of a clip's edge, subtract and intersect leave some of what was there, drawing hairlines.)
 *
 * Returns false, drawing nothing, when a mask needs coverage of its own: inverted, feathered, shrunk,
 * or expanded where drawing fill and stroke one after the other would not equal drawing their union.
 */
function solidThroughMasks(ctx: Ctx2D, env: RenderEnv, layer: LayerT, world: Mat2D, frame: number, opacity: number, op: GlobalCompositeOperation): boolean {
  const masks = drawnMasks(layer);
  const parts: { path: SubPath | null; mode: MaskMode; alpha: number; grow: number }[] = [];
  let addOnly = true;
  for (const mask of masks) {
    if (mask.inverted || featherOf(mask, frame) > 0) return false;
    const alpha = alphaOf(resolveScalar(mask.opacityType, mask.opacity, frame, 100) / 100);
    const grow = resolveScalar(mask.expansionType, mask.expansion, frame, 0);
    if (grow < 0 || (grow > 0 && (alpha < 1 || (mask.mode !== MaskMode.Add && mask.mode !== MaskMode.Subtract)))) return false;
    if (mask.mode !== MaskMode.Add) addOnly = false;
    const p = resolvePath(mask.pathType, mask.path, frame);
    parts.push({ path: p && p.closed && p.v.length > 1 ? p : null, mode: mask.mode, alpha, grow });
  }
  const solid = solidOf(layer)!;
  const color = solidColor(layer);
  // Whether any outline reaches past the solid itself, which then has to cut them.
  const outside = parts.some(({ path, grow }) =>
    path !== null && [path.v, path.i, path.o].some((points) => points.some(([x, y]) => x - grow < 0 || y - grow < 0 || x + grow > solid.width || y + grow > solid.height)),
  );
  const paint = (target: Ctx2D, part: (typeof parts)[number]) => {
    if (!part.path) {
      // No outline covers nothing: only an intersect changes anything, by leaving nothing.
      if (part.mode === MaskMode.Intersect) {
        toDevice(target);
        target.clearRect(0, 0, env.width, env.height);
      }
      return;
    }
    setWorld(target, world);
    target.globalAlpha = part.alpha;
    target.globalCompositeOperation = MASK_OPS[part.mode] ?? 'source-over';
    target.fillStyle = color;
    target.beginPath();
    tracePaths(target, [part.path]);
    target.fill();
    if (part.grow > 0) {
      target.strokeStyle = color;
      target.lineJoin = 'round';
      target.lineWidth = part.grow * 2;
      target.stroke();
    }
  };

  if (addOnly && !outside && opacity >= 1 && op === 'source-over') {
    ctx.save();
    for (const part of parts) paint(ctx, part);
    ctx.restore();
    return true;
  }

  let box = layerBox(env, layer, world, frame);
  if (box) box = maskBox(env, layer, world, frame, box);
  if (!box) return true;
  const buf = env.pool.acquire(box);
  buf.ctx.save();
  clipTo(buf.ctx, box);
  // A stack that starts by taking away starts from everything.
  const full = parts[0].mode === MaskMode.Subtract || parts[0].mode === MaskMode.Intersect;
  if (full) {
    toDevice(buf.ctx);
    buf.ctx.fillStyle = color;
    buf.ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  for (const part of parts) paint(buf.ctx, part);
  if (full || outside) {
    setWorld(buf.ctx, world);
    buf.ctx.globalAlpha = 1;
    buf.ctx.globalCompositeOperation = 'destination-in';
    buf.ctx.fillStyle = color;
    buf.ctx.fillRect(0, 0, solid.width, solid.height);
  }
  buf.ctx.restore();
  ctx.globalAlpha = Math.min(1, opacity);
  ctx.globalCompositeOperation = op;
  drawSurface(ctx, buf);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  env.pool.release(buf);
  return true;
}

/**
 * The outline to clip to when a lone mask only keeps what is inside it, fully: add / intersect /
 * difference, not inverted, no expansion, 100% opacity. Undefined if the mask is anything else;
 * null if it keeps nothing (an open outline covers nothing, as in lottie-web).
 */
function maskOutline(mask: MaskT, frame: number) {
  if (mask.inverted || mask.mode === MaskMode.Subtract || featherOf(mask, frame) > 0) return undefined;
  if (resolveScalar(mask.expansionType, mask.expansion, frame, 0) !== 0) return undefined;
  if (resolveScalar(mask.opacityType, mask.opacity, frame, 100) < 100) return undefined;
  const p = resolvePath(mask.pathType, mask.path, frame);
  return p && p.closed && p.v.length > 1 ? p : null;
}

/**
 * One mask, no expansion: its outline can cut the layer directly, without coverage / accumulator
 * surfaces. The mask stack gives, per pixel, layer * (opacity * coverage) for add / intersect /
 * difference and layer * (1 - opacity * coverage) for subtract, and inverting swaps coverage for
 * (1 - coverage): that is destination-in or destination-out with the outline at the mask's
 * alpha. An inverted mask below full opacity has no such form, so it takes the general path.
 */
function maskDirect(buf: Surface, mask: MaskT, world: Mat2D, frame: number, box: Box): boolean {
  if (resolveScalar(mask.expansionType, mask.expansion, frame, 0) !== 0 || featherOf(mask, frame) > 0) return false;
  const opacity = alphaOf(resolveScalar(mask.opacityType, mask.opacity, frame, 100) / 100);
  const keepsInside = mask.mode !== MaskMode.Subtract;
  if (mask.inverted && opacity < 1) return false;
  const op: GlobalCompositeOperation = keepsInside !== mask.inverted ? 'destination-in' : 'destination-out';
  const ctx = buf.ctx;
  const p = resolvePath(mask.pathType, mask.path, frame);
  if (!p || !p.closed || p.v.length < 2) {
    // Open outlines cover nothing (as in lottie-web).
    if (op === 'destination-in') {
      toDevice(ctx);
      ctx.clearRect(box.x, box.y, box.w, box.h);
    }
    return true;
  }
  ctx.save();
  setWorld(ctx, world);
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = op;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  tracePaths(ctx, [p]);
  ctx.fill();
  ctx.restore();
  return true;
}

/**
 * After Effects mask stack: start empty (or full when the first mask subtracts / intersects),
 * then add / subtract / intersect / difference each mask's coverage at its opacity.
 */
function applyMasks(buf: Surface, env: RenderEnv, layer: LayerT, world: Mat2D, frame: number, box: Box) {
  if (drawnMasks(layer).length === 1 && maskDirect(buf, drawnMasks(layer)[0], world, frame, box)) return;
  const { pool } = env;
  const acc = pool.acquire(box);
  const first = drawnMasks(layer)[0].mode;
  if (first === MaskMode.Subtract || first === MaskMode.Intersect) {
    toDevice(acc.ctx);
    acc.ctx.fillStyle = '#fff';
    acc.ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  for (const mask of drawnMasks(layer)) {
    const opacity = alphaOf(resolveScalar(mask.opacityType, mask.opacity, frame, 100) / 100);
    const op: GlobalCompositeOperation =
      mask.mode === MaskMode.Subtract ? 'destination-out'
      : mask.mode === MaskMode.Intersect ? 'destination-in'
      : mask.mode === MaskMode.Difference ? 'xor'
      : 'source-over';
    if (!mask.inverted && resolveScalar(mask.expansionType, mask.expansion, frame, 0) === 0 && featherOf(mask, frame) === 0) {
      // A plain outline composites straight into the accumulator at the mask's alpha: the same
      // pixels as drawing its coverage from a surface of its own.
      const p = resolvePath(mask.pathType, mask.path, frame);
      if (p && p.closed && p.v.length > 1) {
        acc.ctx.save();
        setWorld(acc.ctx, world);
        acc.ctx.globalAlpha = opacity;
        acc.ctx.globalCompositeOperation = op;
        acc.ctx.fillStyle = '#fff';
        acc.ctx.beginPath();
        tracePaths(acc.ctx, [p]);
        acc.ctx.fill();
        acc.ctx.restore();
      } else if (op === 'destination-in') {
        // No coverage at all: an intersect leaves nothing.
        toDevice(acc.ctx);
        acc.ctx.clearRect(box.x, box.y, box.w, box.h);
      }
      continue;
    }
    const cov = pool.acquire(box);
    drawMaskCoverage(cov.ctx, mask, world, frame, box, pool);
    acc.ctx.globalAlpha = opacity;
    acc.ctx.globalCompositeOperation = op;
    drawSurface(acc.ctx, cov);
    acc.ctx.globalAlpha = 1;
    acc.ctx.globalCompositeOperation = 'source-over';
    pool.release(cov);
  }
  buf.ctx.globalCompositeOperation = 'destination-in';
  drawSurface(buf.ctx, acc);
  buf.ctx.globalCompositeOperation = 'source-over';
  pool.release(acc);
}

/** A mask's feather width in layer pixels. x and y are averaged: the canvas blur has one radius. */
function featherOf(mask: MaskT, frame: number): number {
  if (!mask.feather) return 0;
  const [x, y] = resolveVector(mask.featherType, mask.feather, frame);
  return Math.max(0, (x + y) / 2);
}

/**
 * Coverage of one mask. A feathered outline is drawn sharp on a surface with room around it, then
 * blurred, so the feather width is centred on the outline. Not checked against After Effects, and
 * where a canvas has no `filter` (older Safari) the edge stays hard.
 */
function drawMaskCoverage(ctx: Ctx2D, mask: MaskT, world: Mat2D, frame: number, box: Box, pool: SurfacePool) {
  const sigma = (featherOf(mask, frame) * Math.sqrt(Math.abs(world.a * world.d - world.b * world.c))) / 4;
  ctx.save();
  clipTo(ctx, box);
  if (sigma > 0) {
    const margin = Math.ceil(sigma * 3);
    const sharp = pool.acquire({ x: box.x - margin, y: box.y - margin, w: box.w + margin * 2, h: box.h + margin * 2 });
    sharp.ctx.save();
    drawMaskShape(sharp.ctx, mask, world, frame);
    sharp.ctx.restore();
    ctx.filter = `blur(${sigma}px)`;
    drawSurface(ctx, sharp);
    ctx.filter = 'none';
    pool.release(sharp);
  } else drawMaskShape(ctx, mask, world, frame);
  if (mask.inverted) {
    toDevice(ctx);
    ctx.globalCompositeOperation = 'xor';
    ctx.fillStyle = '#fff';
    ctx.fillRect(box.x, box.y, box.w, box.h);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
}

/** The mask's outline, grown or shrunk by its expansion, in white. */
function drawMaskShape(ctx: Ctx2D, mask: MaskT, world: Mat2D, frame: number) {
  const p = resolvePath(mask.pathType, mask.path, frame);
  // Open mask paths contribute nothing (as in lottie-web).
  if (p && p.closed && p.v.length > 1) {
    setWorld(ctx, world);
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
}

// ─── Mattes ──────────────────────────────────────────────────────────────

function matteSource(comp: Comp, layer: LayerT): LayerT | undefined {
  return layer.matteParent >= 0
    ? comp.byIndex.get(layer.matteParent)
    : (comp.byIndex.get(layer.index - 1) ?? comp.layers[comp.layers.indexOf(layer) - 1]);
}

/**
 * With a plain (not inverted) matte nothing survives outside the matte layer's own pixels, so the
 * surfaces only need to cover where the two overlap.
 */
function matteBox(env: RenderEnv, comp: Comp, layer: LayerT, frame: number, box: Box): Box | null {
  if (layer.matteType === MatteType.InvertedAlpha || layer.matteType === MatteType.InvertedLuma) return box;
  const source = matteSource(comp, layer);
  if (!source || source.hidden || frame < source.inPoint || frame >= source.outPoint) return null;
  if (!draws(source)) return null;
  if (source.threeD) return box;
  const world = layerWorld(comp, source);
  const shapes = isShapeLike(source) && !isSystemText(env, source, frame) ? shapesAt(env, source, frame) : undefined;
  let sb = layerBox(env, source, world, frame, shapes);
  if (hasFilters(source)) {
    // Its filters spread its pixels past its own box.
    const reach = filterReach(deviceFilters(source, world, frame));
    if (reach > 0) sb = sb && { x: sb.x - reach, y: sb.y - reach, w: sb.w + 2 * reach, h: sb.h + 2 * reach };
  }
  return sb && intersect(box, sb);
}

function applyMatte(buf: Surface, env: RenderEnv, comp: Comp, layer: LayerT, box: Box) {
  const source = matteSource(comp, layer);
  const { pool } = env;
  const m = pool.acquire(box);
  if (source) {
    m.ctx.save();
    clipTo(m.ctx, box);
    renderLayer(m.ctx, env, comp, source, 1, true);
    m.ctx.restore();
  }
  const type = layer.matteType;
  if (type === MatteType.Luma || type === MatteType.InvertedLuma) {
    // Luminance (BT.709, as SVG luminance masks) premultiplied by the matte's alpha. The surface
    // starts at the box, so its pixels are read and written from (0, 0).
    m.ctx.setTransform(1, 0, 0, 1, 0, 0);
    const img = m.ctx.getImageData(0, 0, box.w, box.h);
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
  buf.ctx.globalCompositeOperation = type === MatteType.InvertedAlpha ? 'destination-out' : 'destination-in';
  drawSurface(buf.ctx, m);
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
  /** What drawing it once worked out, when it is the same in every frame. */
  kept?: KeptStyle;
}

interface KeptStyle {
  inverse?: Mat2D | null;
  paint?: string | CanvasGradient;
  /** One path for a fill, one for each element for a stroke. */
  paths?: Path2D[];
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

interface KeptLayer {
  from: ShapeT[];
  bindings: Bindings | undefined;
  version: number;
  /** Whether nothing in the shapes moves; not looked at until the layer is drawn a second time. */
  still?: boolean;
  state?: ShapeState;
}

export type KeptShapes = WeakMap<LayerT, KeptLayer>;

/**
 * A layer's shapes at `frame`: the ones built before if nothing in them changes. The layer itself may move and
 * fade. They are kept from the second time on, so a picture drawn once, or an override replaced in every frame,
 * doesn't pay for it.
 */
function shapesAt(env: RenderEnv, layer: LayerT, frame: number): ShapeState {
  const from = shapeList(env, layer, frame);
  const { kept, bindings } = env;
  if (!kept) return buildShapes(from, frame);
  const version = bindings?.versionOf(layer) ?? 0;
  const known = kept.get(layer);
  if (!known || known.from !== from || known.bindings !== bindings || known.version !== version) {
    kept.set(layer, { from, bindings, version });
    return buildShapes(from, frame);
  }
  // Text that changes is laid out into a new list, so the same list is the same picture.
  known.still ??= layer.contentType === LayerContent.TextLayer || shapesHoldStill(env, layer);
  if (!known.still) return buildShapes(from, frame);
  if (!known.state) {
    known.state = buildShapes(from, frame);
    for (const style of known.state.styles) style.kept = {};
  }
  return known.state;
}

/** Collect a shape layer's styles and their contours (modifiers applied) for one frame. */
function buildShapes(shapes: ShapeT[], frame: number): ShapeState {
  const st: ShapeState = { styles: [], modifiers: [], frame };
  walk(shapes, new Mat2D(), 1, st);
  // Modifiers act on the paths of the shapes above them, nearest the shapes first.
  for (let i = st.modifiers.length - 1; i >= 0; i--) applyModifier(st.modifiers[i], frame);
  return st;
}

function drawShapes(ctx: Ctx2D, st: ShapeState, world: Mat2D, frame: number, alpha: number) {
  for (const style of st.styles) drawStyle(ctx, style, world, frame, alpha);
}

function walk(source: Item[], matrix: Mat2D, opacity: number, st: ShapeState) {
  const items = expandRepeaters(source.some((x) => (x as ShapeT).hidden) ? source.filter((x) => !(x as ShapeT).hidden) : source, st.frame);
  const ownStyles: Style[] = [];
  const ownModifiers: Modifier[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (isCopy(it)) {
      walk(it.items, Mat2D.mul(matrix, it.matrix), opacity * it.opacity, st);
      continue;
    }
    switch (it.itemType) {
      case ShapeItem.GroupShape: {
        const g = it.item as GroupShapeT;
        const gm = g.transform ? Mat2D.mul(matrix, transformMatrix(g.transform, st.frame)) : matrix;
        walk(g.shapes, gm, opacity * opacityOf(g.transform, st.frame), st);
        break;
      }
      case ShapeItem.FillShape:
      case ShapeItem.StrokeShape:
      case ShapeItem.GradientFillShape:
      case ShapeItem.GradientStrokeShape: {
        const style: Style = { shape: it, matrix, opacity, elements: [], closed: false };
        st.styles.push(style);
        ownStyles.push(style);
        break;
      }
      case ShapeItem.RectShape:
      case ShapeItem.EllipseShape:
      case ShapeItem.PathShape:
      case ShapeItem.PolystarShape: {
        const elem: Elem = { paths: geometry(it, st.frame), matrix };
        for (const s of st.styles) if (!s.closed) s.elements.push(elem);
        for (const m of st.modifiers) if (!m.closed) m.shapes.push(elem);
        break;
      }
      case ShapeItem.TrimShape:
      case ShapeItem.RoundedCornersShape:
      case ShapeItem.ZigZagShape:
      case ShapeItem.OffsetPathShape:
      case ShapeItem.PuckerBloatShape:
      case ShapeItem.TwistShape:
      case ShapeItem.MergePathsShape: {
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

const outlines = new WeakMap<object, { of: number[]; paths: ShapePaths }>();

/** The outline made from the numbers `of`: the last one, if they are what they were (paths are not edited once built). */
function outline(item: object, of: number[], make: () => SubPath): ShapePaths {
  const last = outlines.get(item);
  if (last && last.of.every((it, i) => it === of[i])) return last.paths;
  const paths = [make()];
  outlines.set(item, { of, paths });
  return paths;
}

function geometry(s: ShapeT, frame: number): ShapePaths {
  switch (s.itemType) {
    case ShapeItem.RectShape: {
      const r = s.item as RectShapeT;
      const [px, py] = resolveVector(r.positionType, r.position, frame);
      const [w, h] = resolveVector(r.sizeType, r.size, frame);
      const round = resolveScalar(r.roundnessType, r.roundness, frame, 0);
      return outline(r, [px, py, w, h, round], () => rectPath(px, py, w, h, round, r.direction));
    }
    case ShapeItem.EllipseShape: {
      const e = s.item as EllipseShapeT;
      const [px, py] = resolveVector(e.positionType, e.position, frame);
      const [w, h] = resolveVector(e.sizeType, e.size, frame);
      return outline(e, [px, py, w, h], () => ellipsePath(px, py, w, h, e.direction));
    }
    case ShapeItem.PathShape: {
      const p = s.item as PathShapeT;
      const sub = resolvePath(p.pathType, p.path, frame);
      return sub ? [sub] : [];
    }
    case ShapeItem.PolystarShape: {
      const p = s.item as PolystarShapeT;
      const [px, py] = resolveVector(p.positionType, p.position, frame);
      const points = resolveScalar(p.pointsType, p.points, frame, 5);
      const turn = resolveScalar(p.rotationType, p.rotation, frame, 0) * DEG;
      const outer = resolveScalar(p.outerRadiusType, p.outerRadius, frame, 0);
      const outerRound = resolveScalar(p.outerRoundnessType, p.outerRoundness, frame, 0) / 100;
      const inner = resolveScalar(p.innerRadiusType, p.innerRadius, frame, 0);
      const innerRound = resolveScalar(p.innerRoundnessType, p.innerRoundness, frame, 0) / 100;
      return outline(p, [px, py, points, turn, outer, outerRound, inner, innerRound], () =>
        polystarPath(p.starType !== PolystarType.Polygon, px, py, points, turn, outer, outerRound, inner, innerRound, p.direction));
    }
    default:
      return [];
  }
}

function applyModifier(mod: Modifier, frame: number) {
  if (mod.shape.itemType === ShapeItem.TrimShape) {
    const t = mod.shape.item as TrimShapeT;
    const trimmed = trimShapes(
      mod.shapes.map((e) => e.paths),
      resolveScalar(t.startType, t.start, frame, 0),
      resolveScalar(t.endType, t.end, frame, 100),
      resolveScalar(t.offsetType, t.offset, frame, 0),
      t.mode === TrimMode.Individually,
    );
    mod.shapes.forEach((e, i) => (e.paths = trimmed[i]));
  } else if (mod.shape.itemType === ShapeItem.RoundedCornersShape) {
    const r = resolveScalar((mod.shape.item as RoundedCornersShapeT).radiusType, (mod.shape.item as RoundedCornersShapeT).radius, frame, 0);
    if (r !== 0) for (const e of mod.shapes) e.paths = e.paths.map((p) => roundCorners(p, r));
  } else if (mod.shape.itemType === ShapeItem.ZigZagShape) {
    const z = mod.shape.item as ZigZagShapeT;
    const size = resolveScalar(z.sizeType, z.size, frame, 0);
    const ridges = resolveScalar(z.ridgesType, z.ridges, frame, 0);
    if (size !== 0) for (const e of mod.shapes) e.paths = e.paths.map((p) => zigZag(p, size, ridges, z.point === ZigZagPoint.Smooth));
  } else if (mod.shape.itemType === ShapeItem.OffsetPathShape) {
    const o = mod.shape.item as OffsetPathShapeT;
    const amount = resolveScalar(o.amountType, o.amount, frame, 0);
    const limit = resolveScalar(o.miterLimitType, o.miterLimit, frame, 4);
    const join = o.join === LineJoin.Round ? 'round' : o.join === LineJoin.Bevel ? 'bevel' : 'miter';
    if (amount !== 0) for (const e of mod.shapes) e.paths = e.paths.map((p) => offsetPath(p, amount, join, limit));
  } else if (mod.shape.itemType === ShapeItem.PuckerBloatShape) {
    const b = mod.shape.item as PuckerBloatShapeT;
    const amount = resolveScalar(b.amountType, b.amount, frame, 0);
    if (amount !== 0) for (const e of mod.shapes) e.paths = e.paths.map((p) => puckerBloat(p, amount));
  } else if (mod.shape.itemType === ShapeItem.MergePathsShape) {
    mergePaths(mod.shapes, mod.shape.item as MergePathsShapeT);
  } else if (mod.shape.itemType === ShapeItem.TwistShape) {
    const t = mod.shape.item as TwistShapeT;
    const angle = resolveScalar(t.angleType, t.angle, frame, 0);
    const centre = resolveVector(t.centerType, t.center, frame);
    if (angle !== 0) for (const e of mod.shapes) e.paths = twist(e.paths, angle, [centre[0], centre[1]]);
  }
}

/**
 * Merge paths: the paths above become one set, held by the first of them in the list (`shapes` is
 * collected bottom up, so that is the last entry), in that shape's space. It is the one the others
 * are subtracted from. lottie-web does not draw merge paths, so this is not checked against it.
 */
function mergePaths(shapes: Elem[], item: MergePathsShapeT) {
  // With one shape there is nothing to combine it with: it stays as it is, curves and all. Files
  // from After Effects often have a merge over a single path.
  if (shapes.length < 2) return;
  const { mode } = item;
  const base = shapes[shapes.length - 1];
  const m = base.matrix;
  const det = m.a * m.d - m.b * m.c;
  if (!det) return;
  const inverse = new Mat2D(m.d / det, -m.b / det, -m.c / det, m.a / det, (m.c * m.f - m.d * m.e) / det, (m.b * m.e - m.a * m.f) / det);
  const operands = [...shapes].reverse().map((e) => (e === base ? e.paths : e.paths.map((p) => transformPath(p, Mat2D.mul(inverse, e.matrix)))));
  const merged = mode === MergeMode.Merge ? operands.flat() : combineOnce(item, operands);
  for (const e of shapes) e.paths = [];
  base.paths = merged;
}

/** The last result of each merge, with what it was made from. */
const merges = new WeakMap<MergePathsShapeT, { from: number[]; paths: ShapePaths }>();

/**
 * Combine, unless the inputs are what they were last time: a boolean costs the square of the edge
 * count, comparing the coordinates costs their number. The inputs are in the first shape's space,
 * so a merged group that only moves is combined once.
 */
function combineOnce(item: MergePathsShapeT, operands: ShapePaths[]): ShapePaths {
  const from: number[] = [item.mode];
  for (const paths of operands) {
    from.push(paths.length);
    for (const p of paths) {
      from.push(p.v.length, p.closed ? 1 : 0);
      for (const list of [p.v, p.i, p.o]) for (const q of list) from.push(q[0], q[1]);
    }
  }
  const last = merges.get(item);
  if (last && last.from.length === from.length && last.from.every((it, i) => it === from[i])) return last.paths;
  const { mode } = item;
  const paths = combinePaths(operands, mode === MergeMode.Subtract ? 'subtract' : mode === MergeMode.Intersect ? 'intersect' : mode === MergeMode.Exclude ? 'exclude' : 'add');
  merges.set(item, { from, paths });
  return paths;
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
    if (!isCopy(it) && it.itemType === ShapeItem.RepeaterShape) {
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

/** The outlines of a style's elements, in its own space. */
function traceElements(sink: Ctx2D | Path2D, elements: Elem[], inverse: Mat2D) {
  for (const e of elements) {
    const rel = Mat2D.mul(inverse, e.matrix);
    tracePaths(sink, e.paths, rel.isIdentity() ? undefined : rel);
  }
}

function fillStyleOf(ctx: Ctx2D, s: ShapeT, frame: number): string | CanvasGradient {
  if (s.itemType === ShapeItem.GradientFillShape || s.itemType === ShapeItem.GradientStrokeShape) return gradient(ctx, s.item as GradientFillShapeT | GradientStrokeShapeT, frame);
  const f = s.item as FillShapeT | StrokeShapeT;
  const [r, g, b] = resolveColor(f.colorType, f.color, frame);
  return rgb(r, g, b);
}

function drawStyle(ctx: Ctx2D, style: Style, world: Mat2D, frame: number, alpha: number) {
  const { elements, kept, shape: s } = style;
  if (!elements.length) return;
  const inv = kept?.inverse ?? style.matrix.invert();
  if (!inv) return;
  if (kept) kept.inverse = inv;
  const item = s.item as FillShapeT | GradientFillShapeT | StrokeShapeT | GradientStrokeShapeT;
  const opacity = alphaOf(alpha * style.opacity * (resolveScalar(item.opacityType, item.opacity, frame, 100) / 100));
  const paint = () => {
    if (!kept) return fillStyleOf(ctx, s, frame);
    return (kept.paint ??= fillStyleOf(ctx, s, frame));
  };
  if (s.itemType === ShapeItem.FillShape || s.itemType === ShapeItem.GradientFillShape) {
    const rule = (item as FillShapeT | GradientFillShapeT).rule === FillRule.EvenOdd ? 'evenodd' : 'nonzero';
    // No save and restore, which cost more than a small fill: whatever draws next sets its own transform and paint.
    setWorld(ctx, Mat2D.mul(world, style.matrix));
    ctx.globalAlpha = opacity;
    ctx.fillStyle = paint();
    if (kept) {
      if (!kept.paths) {
        const path = new Path2D();
        traceElements(path, elements, inv);
        kept.paths = [path];
      }
      ctx.fill(kept.paths[0], rule);
    } else {
      ctx.beginPath();
      traceElements(ctx, elements, inv);
      ctx.fill(rule);
    }
    ctx.globalAlpha = 1;
    return;
  }
  const st = item as StrokeShapeT | GradientStrokeShapeT;
  const width = resolveScalar(st.widthType, st.width, frame, 1);
  if (width <= 0) return;
  ctx.save();
  setWorld(ctx, Mat2D.mul(world, style.matrix));
  ctx.globalAlpha = opacity;
  ctx.strokeStyle = paint();
  ctx.lineWidth = width;
  ctx.lineCap = CAPS[st.lineCap] ?? 'round';
  ctx.lineJoin = JOINS[st.lineJoin] ?? 'round';
  if (st.lineJoin === LineJoin.Miter && st.miterLimit > 0) ctx.miterLimit = st.miterLimit;
  const dash = dashPattern(st.dashes, frame);
  if (dash) {
    ctx.setLineDash(dash.array);
    ctx.lineDashOffset = dash.offset;
  }
  // Each shape is stroked separately, so overlapping strokes build up like the reference.
  if (kept) {
    kept.paths ??= elements.map((e) => {
      const path = new Path2D();
      traceElements(path, [e], inv);
      return path;
    });
    for (const path of kept.paths) ctx.stroke(path);
  } else {
    for (const e of elements) {
      ctx.beginPath();
      traceElements(ctx, [e], inv);
      ctx.stroke();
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

const gradientStops = (g: GradientFillShapeT | GradientStrokeShapeT, frame: number) => resolveGradient(g.stops, g.stopsKeyframes, frame);
