import * as flatbuffers from 'flatbuffers';
import { Animation } from '../schema/ygg-animation/animation.js';
import type {
  AnimationT,
  LayerT,
  ShapeT,
  TransformT,
  GroupShapeT,
  RectShapeT,
  EllipseShapeT,
  PathShapeT,
  FillShapeT,
  StrokeShapeT,
  GradientFillShapeT,
  GradientStrokeShapeT,
  TrimShapeT,
  PrecompT,
  StaticPathT,
  AnimatedPathT,
} from '../schema/ygg-animation.js';
import {
  ShapeType,
  GradientType,
  LineCap,
  LineJoin,
  PathValue,
  LayerType,
  FillRule,
  BlendMode,
  MatteType,
} from '../schema/ygg-animation.js';
import { resolveScalar, resolveVector, resolveColor } from './interpolate.js';

// ─── Types ───────────────────────────────────────────────────────────────

export interface YggPlayer {
  canvas: HTMLCanvasElement;
  play(): void;
  pause(): void;
  stop(): void;
  seek(frame: number): void;
  speed: number;
  currentFrame: number;
  totalFrames: number;
  frameRate: number;
  playing: boolean;
  onFrame?: (frame: number) => void;
  destroy(): void;
}

// ─── Deserialization ─────────────────────────────────────────────────────

function deserialize(data: Uint8Array): AnimationT {
  const buf = new flatbuffers.ByteBuffer(data);
  const anim = Animation.getRootAsAnimation(buf);
  return anim.unpack();
}

// ─── Path helpers ────────────────────────────────────────────────────────

function resolvePath(
  pathType: number,
  path: StaticPathT | AnimatedPathT | null,
  frame: number,
): { vertices: number[]; closed: boolean } | null {
  if (!path) return null;
  if (pathType === PathValue.StaticPath) {
    const p = path as StaticPathT;
    return { vertices: p.vertices, closed: p.closed };
  }
  if (pathType === PathValue.AnimatedPath) {
    const anim = path as AnimatedPathT;
    const kfs = anim.keyframes;
    if (kfs.length === 0) return null;
    if (frame <= kfs[0].time) return { vertices: kfs[0].vertices, closed: kfs[0].closed };
    const last = kfs[kfs.length - 1];
    if (frame >= last.time) return { vertices: last.vertices, closed: last.closed };

    // Find pair and interpolate vertices
    let lo = 0;
    let hi = kfs.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (kfs[mid].time <= frame) lo = mid;
      else hi = mid;
    }
    const from = kfs[lo];
    const to = kfs[hi];
    const duration = to.time - from.time;
    const t = duration > 0 ? (frame - from.time) / duration : 0;
    const minLen = Math.min(from.vertices.length, to.vertices.length);
    const vertices: number[] = [];
    for (let i = 0; i < minLen; i++) {
      vertices.push(from.vertices[i] + (to.vertices[i] - from.vertices[i]) * t);
    }
    return { vertices, closed: from.closed };
  }
  return null;
}

function tracePath(ctx: Ctx2D, vertices: number[], closed: boolean) {
  // vertices: [x, y, inX, inY, outX, outY] per vertex (6 floats each)
  const count = Math.floor(vertices.length / 6);
  if (count === 0) return;

  ctx.beginPath();
  const x0 = vertices[0];
  const y0 = vertices[1];
  ctx.moveTo(x0, y0);

  for (let i = 1; i < count; i++) {
    const prevIdx = (i - 1) * 6;
    const currIdx = i * 6;
    const cpx1 = vertices[prevIdx + 0] + vertices[prevIdx + 4]; // x + outX
    const cpy1 = vertices[prevIdx + 1] + vertices[prevIdx + 5]; // y + outY
    const cpx2 = vertices[currIdx + 0] + vertices[currIdx + 2]; // x + inX
    const cpy2 = vertices[currIdx + 1] + vertices[currIdx + 3]; // y + inY
    const ex = vertices[currIdx + 0];
    const ey = vertices[currIdx + 1];
    ctx.bezierCurveTo(cpx1, cpy1, cpx2, cpy2, ex, ey);
  }

  if (closed && count > 1) {
    const lastIdx = (count - 1) * 6;
    const cpx1 = vertices[lastIdx + 0] + vertices[lastIdx + 4];
    const cpy1 = vertices[lastIdx + 1] + vertices[lastIdx + 5];
    const cpx2 = vertices[0] + vertices[2];
    const cpy2 = vertices[1] + vertices[3];
    ctx.bezierCurveTo(cpx1, cpy1, cpx2, cpy2, x0, y0);
    ctx.closePath();
  }
}

// ─── Color conversion ────────────────────────────────────────────────────

function toRGBA(r: number, g: number, b: number, a: number): string {
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
}

function lineCapToCanvas(cap: LineCap): CanvasLineCap {
  switch (cap) {
    case LineCap.Butt: return 'butt';
    case LineCap.Round: return 'round';
    case LineCap.Square: return 'square';
    default: return 'butt';
  }
}

function lineJoinToCanvas(join: LineJoin): CanvasLineJoin {
  switch (join) {
    case LineJoin.Miter: return 'miter';
    case LineJoin.Round: return 'round';
    case LineJoin.Bevel: return 'bevel';
    default: return 'miter';
  }
}

// ─── Blend modes ──────────────────────────────────────────────────────────

function blendModeToCompositeOp(bm: BlendMode): GlobalCompositeOperation {
  switch (bm) {
    case BlendMode.Normal: return 'source-over';
    case BlendMode.Multiply: return 'multiply';
    case BlendMode.Screen: return 'screen';
    case BlendMode.Overlay: return 'overlay';
    case BlendMode.Darken: return 'darken';
    case BlendMode.Lighten: return 'lighten';
    case BlendMode.ColorDodge: return 'color-dodge';
    case BlendMode.ColorBurn: return 'color-burn';
    case BlendMode.HardLight: return 'hard-light';
    case BlendMode.SoftLight: return 'soft-light';
    case BlendMode.Difference: return 'difference';
    case BlendMode.Exclusion: return 'exclusion';
    case BlendMode.Hue: return 'hue';
    case BlendMode.Saturation: return 'saturation';
    case BlendMode.Color: return 'color';
    case BlendMode.Luminosity: return 'luminosity';
    default: return 'source-over';
  }
}

// ─── Renderer ────────────────────────────────────────────────────────────

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface RenderContext {
  ctx: Ctx2D;
  frame: number;
  anim: AnimationT;
  width: number;
  height: number;
}

function applyTransform(rc: RenderContext, transform: TransformT | null) {
  if (!transform) return;
  const frame = rc.frame;
  const ctx = rc.ctx;

  const [ax, ay] = resolveVector(transform.anchorType, transform.anchor, frame);
  const [px, py] = resolveVector(transform.positionType, transform.position, frame);
  const [sx, sy] = resolveVector(transform.scaleType, transform.scale, frame);
  const rotation = resolveScalar(transform.rotationType, transform.rotation, frame);
  const opacity = resolveScalar(transform.opacityType, transform.opacity, frame);

  ctx.translate(px, py);
  if (rotation !== 0) ctx.rotate((rotation * Math.PI) / 180);
  ctx.scale(sx / 100, sy / 100);
  ctx.translate(-ax, -ay);

  if (opacity < 100) {
    ctx.globalAlpha *= opacity / 100;
  }
}

function renderLayer(rc: RenderContext, layer: LayerT) {
  const frame = rc.frame;

  // Check in/out points
  if (frame < layer.inPoint || frame >= layer.outPoint) return;

  const ctx = rc.ctx;
  ctx.save();
  const prevAlpha = ctx.globalAlpha;

  // Apply blend mode
  if (layer.blendMode !== BlendMode.Normal) {
    ctx.globalCompositeOperation = blendModeToCompositeOp(layer.blendMode);
  }

  applyTransform(rc, layer.transform);

  if (layer.type === LayerType.Precomp && layer.refId) {
    renderPrecomp(rc, layer);
  } else {
    // Render shapes using Lottie's painter model
    renderShapes(rc, layer.shapes);
  }

  ctx.globalAlpha = prevAlpha;
  ctx.restore();
}

// ─── Matte compositing ───────────────────────────────────────────────────

// Pool of OffscreenCanvases to support nested mattes (e.g. matte target is a
// precomp that itself contains matte pairs). Each renderWithMatte call checks
// out two canvases; nested calls get fresh ones from the pool. Canvases are
// returned after use so sequential pairs at the same level reuse them.
const _canvasPool: OffscreenCanvas[] = [];

function acquireCanvas(
  w: number,
  h: number,
): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } {
  let canvas = _canvasPool.pop();
  if (!canvas || canvas.width !== w || canvas.height !== h) {
    canvas = new OffscreenCanvas(w, h);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return { canvas, ctx };
}

function releaseCanvas(canvas: OffscreenCanvas) {
  _canvasPool.push(canvas);
}

function renderWithMatte(
  rc: RenderContext,
  targetLayer: LayerT,
  matteSourceLayer: LayerT,
) {
  const { width, height } = rc;

  // Render target to offscreen A
  const a = acquireCanvas(width, height);
  const targetRc: RenderContext = { ctx: a.ctx, frame: rc.frame, anim: rc.anim, width, height };
  renderLayer(targetRc, targetLayer);

  // Render matte source to offscreen B
  const b = acquireCanvas(width, height);
  const matteRc: RenderContext = { ctx: b.ctx, frame: rc.frame, anim: rc.anim, width, height };
  renderLayer(matteRc, matteSourceLayer);

  const matteType = targetLayer.matteType;

  if (matteType === MatteType.Alpha || matteType === MatteType.InvertedAlpha) {
    // Composite matte onto target using destination-in or destination-out
    const op = matteType === MatteType.Alpha ? 'destination-in' : 'destination-out';
    a.ctx.globalCompositeOperation = op;
    a.ctx.drawImage(b.canvas, 0, 0);
  } else if (matteType === MatteType.Luma || matteType === MatteType.InvertedLuma) {
    // Extract luminance from matte and apply to target alpha
    const matteData = b.ctx.getImageData(0, 0, width, height);
    const targetData = a.ctx.getImageData(0, 0, width, height);
    const md = matteData.data;
    const td = targetData.data;
    const invert = matteType === MatteType.InvertedLuma;

    for (let i = 0; i < md.length; i += 4) {
      // ITU-R BT.709 luminance
      let luma = (0.2126 * md[i] + 0.7152 * md[i + 1] + 0.0722 * md[i + 2]) / 255;
      // Factor in matte alpha
      luma *= md[i + 3] / 255;
      if (invert) luma = 1 - luma;
      td[i + 3] = Math.round(td[i + 3] * luma);
    }
    a.ctx.putImageData(targetData, 0, 0);
  }

  // Draw composited result onto main canvas
  rc.ctx.drawImage(a.canvas, 0, 0);

  // Return canvases to pool for reuse
  releaseCanvas(a.canvas);
  releaseCanvas(b.canvas);
}

function renderLayers(rc: RenderContext, layers: LayerT[]) {
  // Render layers in reverse (back-to-front), handling matte pairs
  let i = layers.length - 1;
  while (i >= 0) {
    const layer = layers[i];

    // Check if next layer (i-1) has a matte type referencing this layer as source
    if (i > 0 && layers[i - 1].matteType !== MatteType.None) {
      const targetLayer = layers[i - 1];
      const matteSourceLayer = layer;
      renderWithMatte(rc, targetLayer, matteSourceLayer);
      i -= 2; // Skip both layers
    } else {
      renderLayer(rc, layer);
      i--;
    }
  }
}

function renderPrecomp(rc: RenderContext, layer: LayerT) {
  const precomp = rc.anim.precomps.find(
    (p) => p.id === layer.refId || (p.id as unknown) === layer.refId,
  );
  if (!precomp) return;

  renderLayers(rc, precomp.layers);
}

function renderShapes(rc: RenderContext, shapes: ShapeT[]) {
  // Lottie shapes work in groups: geometry shapes define paths,
  // then fill/stroke shapes consume them
  // Process in order, collecting geometry, applying styles
  const geometries: ShapeT[] = [];
  const styles: ShapeT[] = [];
  let trim: TrimShapeT | null = null;

  for (const shape of shapes) {
    switch (shape.type) {
      case ShapeType.Group:
        renderGroupShape(rc, shape.item as GroupShapeT);
        break;
      case ShapeType.Rect:
      case ShapeType.Ellipse:
      case ShapeType.Path:
        geometries.push(shape);
        break;
      case ShapeType.Fill:
      case ShapeType.Stroke:
      case ShapeType.GradientFill:
      case ShapeType.GradientStroke:
        styles.push(shape);
        break;
      case ShapeType.Trim:
        trim = shape.item as TrimShapeT;
        break;
      case ShapeType.Transform:
        // Already handled at group level
        break;
    }
  }

  // For each style, draw all geometries
  for (const style of styles) {
    buildGeometryPaths(rc, geometries);
    applyTrim(rc, trim);
    applyStyle(rc, style);
  }
}

function renderGroupShape(rc: RenderContext, group: GroupShapeT) {
  const ctx = rc.ctx;
  ctx.save();
  const prevAlpha = ctx.globalAlpha;

  applyTransform(rc, group.transform);
  renderShapes(rc, group.shapes);

  ctx.globalAlpha = prevAlpha;
  ctx.restore();
}

function buildGeometryPaths(rc: RenderContext, geometries: ShapeT[]) {
  const ctx = rc.ctx;
  const frame = rc.frame;
  ctx.beginPath();

  for (const geo of geometries) {
    switch (geo.type) {
      case ShapeType.Rect: {
        const rect = geo.item as RectShapeT;
        const [px, py] = resolveVector(rect.positionType, rect.position, frame);
        const [sw, sh] = resolveVector(rect.sizeType, rect.size, frame);
        const r = resolveScalar(rect.roundnessType, rect.roundness, frame);
        const x = px - sw / 2;
        const y = py - sh / 2;
        if (r > 0 && ctx.roundRect) {
          ctx.roundRect(x, y, sw, sh, r);
        } else {
          ctx.rect(x, y, sw, sh);
        }
        break;
      }
      case ShapeType.Ellipse: {
        const ellipse = geo.item as EllipseShapeT;
        const [px, py] = resolveVector(ellipse.positionType, ellipse.position, frame);
        const [sw, sh] = resolveVector(ellipse.sizeType, ellipse.size, frame);
        ctx.ellipse(px, py, sw / 2, sh / 2, 0, 0, Math.PI * 2);
        break;
      }
      case ShapeType.Path: {
        const pathShape = geo.item as PathShapeT;
        const pathData = resolvePath(pathShape.pathType, pathShape.path, frame);
        if (pathData) {
          tracePath(ctx, pathData.vertices, pathData.closed);
        }
        break;
      }
    }
  }
}

function applyTrim(rc: RenderContext, trim: TrimShapeT | null) {
  if (!trim) return;
  const ctx = rc.ctx;
  const frame = rc.frame;
  const start = resolveScalar(trim.startType, trim.start, frame) / 100;
  const end = resolveScalar(trim.endType, trim.end, frame) / 100;
  const offset = resolveScalar(trim.offsetType, trim.offset, frame) / 360;

  // Approximate trim via setLineDash
  // This is an approximation - real trim needs path length measurement
  const trimStart = ((start + offset) % 1 + 1) % 1;
  const trimEnd = ((end + offset) % 1 + 1) % 1;
  const visible = trimEnd - trimStart;
  if (Math.abs(visible) < 0.001) return;

  // Use a large estimated path length for dash calculation
  const pathLen = 10000;
  const dashLen = Math.abs(visible) * pathLen;
  const gapLen = (1 - Math.abs(visible)) * pathLen;
  ctx.setLineDash([dashLen, gapLen]);
  ctx.lineDashOffset = -trimStart * pathLen;
}

function applyStyle(rc: RenderContext, style: ShapeT) {
  const ctx = rc.ctx;
  const frame = rc.frame;

  switch (style.type) {
    case ShapeType.Fill: {
      const fill = style.item as FillShapeT;
      const [r, g, b, a] = resolveColor(fill.colorType, fill.color, frame);
      const opacity = resolveScalar(fill.opacityType, fill.opacity, frame) / 100;
      ctx.fillStyle = toRGBA(r, g, b, a * opacity);
      if (fill.rule === FillRule.EvenOdd) {
        ctx.fill('evenodd');
      } else {
        ctx.fill();
      }
      break;
    }
    case ShapeType.Stroke: {
      const stroke = style.item as StrokeShapeT;
      const [r, g, b, a] = resolveColor(stroke.colorType, stroke.color, frame);
      const opacity = resolveScalar(stroke.opacityType, stroke.opacity, frame) / 100;
      const width = resolveScalar(stroke.widthType, stroke.width, frame);
      ctx.strokeStyle = toRGBA(r, g, b, a * opacity);
      ctx.lineWidth = width;
      ctx.lineCap = lineCapToCanvas(stroke.lineCap);
      ctx.lineJoin = lineJoinToCanvas(stroke.lineJoin);
      ctx.miterLimit = stroke.miterLimit;
      ctx.stroke();
      break;
    }
    case ShapeType.GradientFill: {
      const gf = style.item as GradientFillShapeT;
      const grad = createGradient(rc, gf.gradientType, gf.startPointType, gf.startPoint, gf.endPointType, gf.endPoint, gf.stops);
      if (grad) {
        const opacity = resolveScalar(gf.opacityType, gf.opacity, frame) / 100;
        ctx.save();
        ctx.globalAlpha *= opacity;
        ctx.fillStyle = grad;
        if (gf.rule === FillRule.EvenOdd) {
          ctx.fill('evenodd');
        } else {
          ctx.fill();
        }
        ctx.restore();
      }
      break;
    }
    case ShapeType.GradientStroke: {
      const gs = style.item as GradientStrokeShapeT;
      const grad = createGradient(rc, gs.gradientType, gs.startPointType, gs.startPoint, gs.endPointType, gs.endPoint, gs.stops);
      if (grad) {
        const opacity = resolveScalar(gs.opacityType, gs.opacity, frame) / 100;
        const width = resolveScalar(gs.widthType, gs.width, frame);
        ctx.save();
        ctx.globalAlpha *= opacity;
        ctx.strokeStyle = grad;
        ctx.lineWidth = width;
        ctx.lineCap = lineCapToCanvas(gs.lineCap);
        ctx.lineJoin = lineJoinToCanvas(gs.lineJoin);
        ctx.miterLimit = gs.miterLimit;
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
  }

  // Clear any trim dash
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

function createGradient(
  rc: RenderContext,
  gradientType: GradientType,
  startPointType: number,
  startPoint: unknown,
  endPointType: number,
  endPoint: unknown,
  stops: number[],
): CanvasGradient | null {
  const ctx = rc.ctx;
  const frame = rc.frame;
  const [sx, sy] = resolveVector(startPointType, startPoint as never, frame);
  const [ex, ey] = resolveVector(endPointType, endPoint as never, frame);

  let grad: CanvasGradient;
  if (gradientType === GradientType.Radial) {
    const r = Math.sqrt((ex - sx) ** 2 + (ey - sy) ** 2);
    grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
  } else {
    grad = ctx.createLinearGradient(sx, sy, ex, ey);
  }

  // stops: [stop, r, g, b, a, ...] — 5 floats per stop
  const stopCount = Math.floor(stops.length / 5);
  for (let i = 0; i < stopCount; i++) {
    const base = i * 5;
    const pos = stops[base];
    const r = stops[base + 1];
    const g = stops[base + 2];
    const b = stops[base + 3];
    const a = stops[base + 4];
    const clampedPos = Number.isFinite(pos) ? Math.max(0, Math.min(1, pos)) : 0;
    const safeR = Number.isFinite(r) ? r : 0;
    const safeG = Number.isFinite(g) ? g : 0;
    const safeB = Number.isFinite(b) ? b : 0;
    const safeA = Number.isFinite(a) ? a : 1;
    grad.addColorStop(clampedPos, toRGBA(safeR, safeG, safeB, safeA));
  }

  return grad;
}

// ─── Player factory ──────────────────────────────────────────────────────

export function createPlayer(canvas: HTMLCanvasElement, data: Uint8Array): YggPlayer {
  const anim = deserialize(data);
  return createPlayerFromAnimation(canvas, anim);
}

export function createPlayerFromAnimation(canvas: HTMLCanvasElement, anim: AnimationT): YggPlayer {
  const ctx = canvas.getContext('2d')!;
  const totalFrames = anim.outPoint - anim.inPoint;
  let rafId = 0;
  let lastTime = 0;
  let accumulator = 0;

  // Resolve parent hierarchy: build index→layer map
  const layersByIndex = new Map<number, LayerT>();
  for (const layer of anim.layers) {
    layersByIndex.set(layer.index, layer);
  }

  const player: YggPlayer = {
    canvas,
    currentFrame: anim.inPoint,
    totalFrames,
    frameRate: anim.frameRate,
    playing: false,
    speed: 1,
    onFrame: undefined,

    play() {
      if (player.playing) return;
      player.playing = true;
      lastTime = performance.now();
      accumulator = 0;
      tick(lastTime);
    },

    pause() {
      player.playing = false;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },

    stop() {
      player.pause();
      player.currentFrame = anim.inPoint;
      renderFrame(player.currentFrame);
    },

    seek(frame: number) {
      player.currentFrame = Math.max(anim.inPoint, Math.min(anim.outPoint, frame));
      renderFrame(player.currentFrame);
    },

    destroy() {
      player.pause();
    },
  };

  function tick(now: number) {
    if (!player.playing) return;
    rafId = requestAnimationFrame(tick);

    const dt = now - lastTime;
    lastTime = now;
    accumulator += (dt / 1000) * anim.frameRate * player.speed;

    if (accumulator >= 1) {
      const frameDelta = Math.floor(accumulator);
      accumulator -= frameDelta;
      player.currentFrame += frameDelta;

      // Loop
      if (player.currentFrame >= anim.outPoint) {
        player.currentFrame = anim.inPoint + ((player.currentFrame - anim.inPoint) % totalFrames);
      }

      renderFrame(player.currentFrame);
      player.onFrame?.(player.currentFrame);
    }
  }

  function renderFrame(frame: number) {
    canvas.width = anim.width;
    canvas.height = anim.height;
    ctx.clearRect(0, 0, anim.width, anim.height);

    const rc: RenderContext = { ctx, frame, anim, width: anim.width, height: anim.height };

    // Render layers back-to-front, handling matte pairs
    renderLayers(rc, anim.layers);
  }

  // Render initial frame
  renderFrame(player.currentFrame);

  return player;
}
