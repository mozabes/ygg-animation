/**
 * Layer filters (After Effects' Gaussian Blur and Drop Shadow), applied to a layer's flattened pixels
 * after its masks and before its matte. Values are in the layer's own space and scaled to device pixels
 * by the layer's matrix, as lottie-web's SVG renderer does (its canvas renderer draws no filters).
 *
 * - Blur: sigma = 0.3 x blurriness. The canvas `blur()` filter where the browser has it; otherwise, and
 *   for one-way blurs, three box passes over premultiplied pixels (a close Gaussian).
 * - Shadow: the canvas shadow (blur = 2 x sigma, sigma = softness / 4), offset by `distance` towards
 *   `direction` (degrees clockwise from up), drawn under the layer. Every browser has it.
 */
import { BlurDimensions, FilterItem, type DropShadowFilterT, type FilterT, type GaussianBlurFilterT, type LayerT } from '../schema/ygg-animation.js';
import { resolveColor, resolveScalar } from './properties.js';
import type { Mat2D } from './matrix.js';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** What a filter does at a frame, in device pixels. */
export type DeviceFilter =
  | { kind: 'blur'; sx: number; sy: number }
  | { kind: 'shadow'; color: string; sigma: number; dx: number; dy: number };

const drawn = (layer: LayerT) => layer.filters.filter((f) => !f.hidden && f.item);

export const hasFilters = (layer: LayerT) => layer.filters.length > 0 && drawn(layer).length > 0;

/** The layer's filters at `frame`, scaled by its world matrix; ones that change nothing are left out. */
export function deviceFilters(layer: LayerT, world: Mat2D, frame: number): DeviceFilter[] {
  const kx = Math.hypot(world.a, world.b);
  const ky = Math.hypot(world.c, world.d);
  const k = Math.sqrt(Math.abs(world.a * world.d - world.b * world.c));
  const out: DeviceFilter[] = [];
  for (const f of drawn(layer)) {
    if (f.itemType === FilterItem.GaussianBlurFilter) {
      const b = f.item as GaussianBlurFilterT;
      const sigma = 0.3 * Math.max(0, resolveScalar(b.blurrinessType, b.blurriness, frame, 0));
      const sx = b.dimensions === BlurDimensions.Vertical ? 0 : sigma * kx;
      const sy = b.dimensions === BlurDimensions.Horizontal ? 0 : sigma * ky;
      if (sx > 0.05 || sy > 0.05) out.push({ kind: 'blur', sx, sy });
    } else if (f.itemType === FilterItem.DropShadowFilter) {
      const s = f.item as DropShadowFilterT;
      const opacity = Math.max(0, Math.min(100, resolveScalar(s.opacityType, s.opacity, frame, 50))) / 100;
      const [r, g, bl, a] = s.color ? resolveColor(s.colorType, s.color, frame) : [0, 0, 0, 1];
      if (opacity * a <= 0) continue;
      const angle = ((resolveScalar(s.directionType, s.direction, frame, 135) - 90) * Math.PI) / 180;
      const distance = resolveScalar(s.distanceType, s.distance, frame, 5);
      const lx = distance * Math.cos(angle);
      const ly = distance * Math.sin(angle);
      const sigma = (Math.max(0, resolveScalar(s.softnessType, s.softness, frame, 0)) / 4) * k;
      const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
      out.push({
        kind: 'shadow',
        color: `rgba(${byte(r)},${byte(g)},${byte(bl)},${opacity * a})`,
        sigma,
        dx: world.a * lx + world.c * ly,
        dy: world.b * lx + world.d * ly,
      });
    }
  }
  return out;
}

/** How far the filters can spread pixels, in device pixels, so the layer's surface can hold the spread. */
export function filterReach(filters: DeviceFilter[]): number {
  let reach = 0;
  for (const f of filters) reach += f.kind === 'blur' ? 3 * Math.max(f.sx, f.sy) : 3 * f.sigma + Math.hypot(f.dx, f.dy);
  return Math.ceil(reach);
}

let canvasBlur: boolean | null = null;

/** Whether `ctx.filter = 'blur()'` really blurs (some browsers have the property and ignore it). */
function hasCanvasBlur(): boolean {
  if (canvasBlur !== null) return canvasBlur;
  try {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(9, 9) : Object.assign(document.createElement('canvas'), { width: 9, height: 9 });
    const ctx = c.getContext('2d') as Ctx2D | null;
    if (!ctx || !('filter' in ctx)) return (canvasBlur = false);
    ctx.filter = 'blur(2px)';
    ctx.fillRect(4, 4, 1, 1);
    canvasBlur = ctx.getImageData(1, 4, 1, 1).data[3] > 0;
  } catch {
    canvasBlur = false;
  }
  return canvasBlur;
}

/**
 * Draw `src` (a w x h picture at the origin) into `dst`, which is clear and the same size, with one filter.
 * Both contexts must have an identity transform.
 */
export function drawFiltered(dst: Ctx2D, src: CanvasImageSource, w: number, h: number, f: DeviceFilter) {
  if (f.kind === 'shadow') {
    dst.shadowColor = f.color;
    dst.shadowBlur = 2 * f.sigma;
    dst.shadowOffsetX = f.dx;
    dst.shadowOffsetY = f.dy;
    dst.drawImage(src, 0, 0, w, h, 0, 0, w, h);
    dst.shadowColor = 'transparent';
    dst.shadowBlur = 0;
    dst.shadowOffsetX = 0;
    dst.shadowOffsetY = 0;
    return;
  }
  if (Math.abs(f.sx - f.sy) < 0.01 && hasCanvasBlur()) {
    dst.filter = `blur(${f.sx}px)`;
    dst.drawImage(src, 0, 0, w, h, 0, 0, w, h);
    dst.filter = 'none';
    return;
  }
  dst.drawImage(src, 0, 0, w, h, 0, 0, w, h);
  const img = dst.getImageData(0, 0, w, h);
  blurPixels(img.data, w, h, f.sx, f.sy);
  dst.putImageData(img, 0, 0);
}

/** Box widths whose three passes approximate a Gaussian of `sigma` (Kovesi's method). */
export function boxesFor(sigma: number): [number, number, number] {
  const ideal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let wl = Math.floor(ideal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
  return [0, 1, 2].map((i) => (i < m ? wl : wu)) as [number, number, number];
}

/** Blur straight-alpha RGBA pixels in place (premultiplied while blurring, so edges don't darken). */
export function blurPixels(px: Uint8ClampedArray, w: number, h: number, sx: number, sy: number) {
  const n = w * h;
  const ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const a = px[i * 4 + 3] / 255;
    ch[0][i] = px[i * 4] * a;
    ch[1][i] = px[i * 4 + 1] * a;
    ch[2][i] = px[i * 4 + 2] * a;
    ch[3][i] = px[i * 4 + 3];
  }
  const tmp = new Float32Array(n);
  for (const c of ch) {
    if (sx > 0.05) for (const b of boxesFor(sx)) boxPass(c, tmp, w, h, (b - 1) / 2, 1, w);
    if (sy > 0.05) for (const b of boxesFor(sy)) boxPass(c, tmp, h, w, (b - 1) / 2, w, 1);
  }
  for (let i = 0; i < n; i++) {
    const a = ch[3][i];
    px[i * 4 + 3] = a;
    const k = a > 0 ? 255 / a : 0;
    px[i * 4] = ch[0][i] * k;
    px[i * 4 + 1] = ch[1][i] * k;
    px[i * 4 + 2] = ch[2][i] * k;
  }
}

/** One box pass of radius `r` along lines of `len` samples `step` apart; `lines` lines start `stride` apart. */
function boxPass(c: Float32Array, tmp: Float32Array, len: number, lines: number, r: number, step: number, stride: number) {
  if (r <= 0) return;
  const norm = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const base = l * stride;
    // Outside the picture counts as transparent.
    let sum = 0;
    for (let i = 0; i <= Math.min(r, len - 1); i++) sum += c[base + i * step];
    for (let i = 0; i < len; i++) {
      tmp[i] = sum * norm;
      const add = i + r + 1;
      const drop = i - r;
      if (add < len) sum += c[base + add * step];
      if (drop >= 0) sum -= c[base + drop * step];
    }
    for (let i = 0; i < len; i++) c[base + i * step] = tmp[i];
  }
}
