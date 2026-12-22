/**
 * 3D layers and cameras, following lottie-web's `TransformProperty` and `HCameraElement`.
 *
 * Everything here works as lottie-web (and CSS) does: x right, y down, z toward the viewer. The file's z runs
 * away from the viewer, so z values are negated on the way in. Matrices take column vectors and are stored
 * row by row. A layer is flat, so where it lands in a picture is always one 3x3 perspective matrix.
 */
import { VectorValue, ScalarValue, type CameraLayerT, type TransformT } from '../schema/ygg-animation.js';
import { Mat2D } from './matrix.js';
import { resolveScalar, resolveVector } from './properties.js';

/** 4x4, row by row. */
export type Mat4 = readonly number[];
/** 3x3, row by row: (x, y, 1) -> (X, Y, W), the point being (X / W, Y / W). */
export type Mat3 = readonly number[];

const DEG = Math.PI / 180;

export const IDENTITY4: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function mul4(a: Mat4, b: Mat4): number[] {
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c];
  return out;
}

const chain = (...m: Mat4[]) => m.reduce((a, b) => mul4(a, b));
const translate = (x: number, y: number, z: number): Mat4 => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
const scale = (x: number, y: number, z: number): Mat4 => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
// lottie-web's rotateX / rotateY / rotateZ, for column vectors.
const rx = (a: number): Mat4 => [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1];
const ry = (a: number): Mat4 => [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1];
const rz = (a: number): Mat4 => [Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A 2D affine matrix as a 4x4 that leaves z alone. */
export const from2D = (m: Mat2D): Mat4 => [m.a, m.c, 0, m.e, m.b, m.d, 0, m.f, 0, 0, 1, 0, 0, 0, 0, 1];

/** What a transform says, in the file's own terms (+z away, degrees, percent). */
function read(t: TransformT | null, frame: number) {
  const scalar = (type: ScalarValue | undefined, value: Parameters<typeof resolveScalar>[1] | undefined, dflt = 0) =>
    type === undefined ? dflt : resolveScalar(type, value ?? null, frame, dflt);
  const [ax, ay] = t ? resolveVector(t.anchorType, t.anchor, frame, [0, 0]) : [0, 0];
  const [px, py] = !t ? [0, 0] : t.splitPosition
    ? [scalar(t.positionXType, t.positionX), scalar(t.positionYType, t.positionY)]
    : resolveVector(t.positionType, t.position, frame, [0, 0]);
  const [sx, sy] = t ? resolveVector(t.scaleType, t.scale, frame, [100, 100]) : [100, 100];
  return {
    ax, ay, az: scalar(t?.anchorZType, t?.anchorZ),
    px, py, pz: scalar(t?.positionZType, t?.positionZ),
    sx: sx / 100, sy: sy / 100, sz: scalar(t?.scaleZType, t?.scaleZ, 100) / 100,
    rx: scalar(t?.rotationXType, t?.rotationX) * DEG,
    ry: scalar(t?.rotationYType, t?.rotationY) * DEG,
    rz: scalar(t?.rotationType, t?.rotation) * DEG,
    ox: scalar(t?.orientationXType, t?.orientationX) * DEG,
    oy: scalar(t?.orientationYType, t?.orientationY) * DEG,
    oz: scalar(t?.orientationZType, t?.orientationZ) * DEG,
    skew: scalar(t?.skewType, t?.skew) * DEG,
    skewAxis: scalar(t?.skewAxisType, t?.skewAxis) * DEG,
  };
}

/** A 3D layer's own transform: layer space to its parent's. */
export function localMatrix(t: TransformT | null, frame: number, extraRotation = 0): Mat4 {
  const v = read(t, frame);
  return chain(
    translate(v.px, v.py, -v.pz),
    rx(v.ox), ry(v.oy), rz(-v.oz),
    rx(v.rx), ry(v.ry), rz(-(v.rz + extraRotation)),
    from2D(new Mat2D().skewFromAxis(v.skew, v.skewAxis)),
    scale(v.sx, v.sy, v.sz),
    translate(-v.ax, -v.ay, v.az),
  );
}

/** The anchor point in layer space: what a 3D layer's depth is measured at. */
export function anchorOf(t: TransformT | null, frame: number): [number, number, number] {
  const v = read(t, frame);
  return [v.ax, v.ay, -v.az];
}

/** A camera at one frame, in a composition `width` x `height`. */
export interface Camera {
  /** Composition space to the camera's. */
  view: Mat4;
  zoom: number;
  /** The centre of the composition, which the camera projects around. */
  cx: number;
  cy: number;
}

export function cameraAt(camera: CameraLayerT, transform: TransformT | null, parents: (TransformT | null)[], frame: number, width: number, height: number): Camera {
  const c = read(transform, frame);
  const zoom = Math.max(1e-3, resolveScalar(camera.zoomType, camera.zoom, frame, (width * 50) / 36));
  let look: Mat4 = IDENTITY4;
  if (camera.lookAtType !== VectorValue.NONE) {
    const [x, y] = resolveVector(camera.lookAtType, camera.lookAt, frame, [0, 0]);
    const d = [c.px - x, c.py - y, c.pz - resolveScalar(camera.lookAtZType, camera.lookAtZ, frame, 0)];
    const mag = Math.hypot(d[0], d[1], d[2]) || 1;
    const [dx, dy, dz] = [d[0] / mag, d[1] / mag, d[2] / mag];
    const tilt = Math.atan2(dy, Math.hypot(dx, dz));
    const turn = Math.atan2(dx, -dz);
    look = chain(rx(-tilt), ry(turn));
  }
  // lottie-web undoes each parent in turn, the outermost first (`parents` lists the nearest first).
  const undo = parents.map((parent) => {
    const p = read(parent, frame);
    return chain(
      translate(p.ax, p.ay, p.az), scale(1 / (p.sx || 1), 1 / (p.sy || 1), 1 / (p.sz || 1)),
      rz(p.rz), ry(-p.ry), rx(-p.rx), rz(p.oz), ry(-p.oy), rx(-p.ox),
      translate(-p.px, -p.py, p.pz),
    );
  });
  const view = chain(
    translate(width / 2, height / 2, zoom),
    rz(c.oz), ry(-c.oy), rx(-c.ox),
    rz(c.rz), ry(-c.ry), rx(-c.rx),
    look,
    translate(-c.px, -c.py, c.pz),
    ...undo,
  );
  return { view, zoom, cx: width / 2, cy: height / 2 };
}

/** What looks at a composition with no camera layer, as lottie-web does: straight on, its diagonal away. */
export const defaultCamera = (width: number, height: number): Camera => ({ view: IDENTITY4, zoom: Math.hypot(width, height), cx: width / 2, cy: height / 2 });

/** The perspective CSS's `perspective: zoom` gives, about the composition's centre. */
const perspective = ({ zoom, cx, cy }: Camera): Mat4 => [1, 0, -cx / zoom, 0, 0, 1, -cy / zoom, 0, 0, 0, 1, 0, 0, 0, -1 / zoom, 1];

/**
 * Where a layer placed by `model` (layer space to composition space) lands: its points through the camera, then
 * through `base`.
 */
export function planeMatrix(base: Mat2D, camera: Camera, model: Mat4): Mat3 {
  const m = chain(perspective(camera), camera.view, model);
  // The layer's z is 0, so its column drops out; so does the resulting depth.
  const w = [m[12], m[13], m[15]];
  const x = [m[0], m[1], m[3]];
  const y = [m[4], m[5], m[7]];
  return [
    base.a * x[0] + base.c * y[0] + base.e * w[0], base.a * x[1] + base.c * y[1] + base.e * w[1], base.a * x[2] + base.c * y[2] + base.e * w[2],
    base.b * x[0] + base.d * y[0] + base.f * w[0], base.b * x[1] + base.d * y[1] + base.f * w[1], base.b * x[2] + base.d * y[2] + base.f * w[2],
    w[0], w[1], w[2],
  ];
}

/** How near the viewer a point of a layer is (greater is nearer). */
export function depthOf(camera: Camera, model: Mat4, [x, y, z]: [number, number, number]): number {
  const m = mul4(camera.view, model);
  return m[8] * x + m[9] * y + m[10] * z + m[11];
}

export const mat3From2D = (m: Mat2D): Mat3 => [m.a, m.c, m.e, m.b, m.d, m.f, 0, 0, 1];

export function mul3(a: Mat3, b: Mat3): number[] {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return out;
}

/**
 * The matrix as a 2D affine one, if it has no perspective worth drawing (`reach` is how far from the layer's
 * origin its content might be). null when it does, or when the whole layer is behind the viewer.
 */
export function affineOf(h: Mat3, reach: number): Mat2D | null {
  if (!(h[8] > 1e-6) || (Math.abs(h[6]) + Math.abs(h[7])) * reach > 1e-6 * h[8]) return null;
  const w = h[8];
  return new Mat2D(h[0] / w, h[3] / w, h[1] / w, h[4] / w, h[2] / w, h[5] / w);
}

/** Points with W below this are behind the viewer, or so close that they would be enormous. */
const NEAR = 0.02;

/** A rectangle through `h`, as the polygon left after cutting off what is behind the viewer. */
export function projectRect(h: Mat3, x: number, y: number, width: number, height: number): [number, number][] {
  const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]].map(([u, v]) => [
    h[0] * u + h[1] * v + h[2], h[3] * u + h[4] * v + h[5], h[6] * u + h[7] * v + h[8],
  ]);
  const out: [number, number][] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    if (a[2] >= NEAR) out.push([a[0] / a[2], a[1] / a[2]]);
    if (a[2] >= NEAR !== b[2] >= NEAR) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      out.push([(a[0] + (b[0] - a[0]) * t) / NEAR, (a[1] + (b[1] - a[1]) * t) / NEAR]);
    }
  }
  return out;
}

/**
 * The part of a rectangle that lands inside a `width` x `height` picture, as its bounds in the rectangle's own space;
 * null when none of it does. `pad` is how far past the picture's edges to look, in pixels.
 */
export function visiblePart(h: Mat3, x: number, y: number, w: number, hgt: number, width: number, height: number, pad = 2): { x: number; y: number; w: number; h: number } | null {
  let points: [number, number][] = [[x, y], [x + w, y], [x + w, y + hgt], [x, y + hgt]];
  // Each edge of the picture, and the viewer's own plane, is a straight line in the rectangle's space.
  const [X, Y, W] = [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], h[8]]];
  const edges = [
    [W[0], W[1], W[2] - NEAR],
    X.map((v, i) => v + pad * W[i]), X.map((v, i) => (width + pad) * W[i] - v),
    Y.map((v, i) => v + pad * W[i]), Y.map((v, i) => (height + pad) * W[i] - v),
  ];
  for (const [a, b, c] of edges) {
    const side = points.map(([u, v]) => a * u + b * v + c);
    const kept: [number, number][] = [];
    points.forEach((p, i) => {
      const j = (i + 1) % points.length;
      if (side[i] >= 0) kept.push(p);
      if (side[i] >= 0 !== side[j] >= 0) {
        const t = side[i] / (side[i] - side[j]);
        kept.push([p[0] + (points[j][0] - p[0]) * t, p[1] + (points[j][1] - p[1]) * t]);
      }
    });
    if (!kept.length) return null;
    points = kept;
  }
  const us = points.map((p) => p[0]);
  const vs = points.map((p) => p[1]);
  const [x0, y0] = [Math.min(...us), Math.min(...vs)];
  return { x: x0, y: y0, w: Math.max(...us) - x0, h: Math.max(...vs) - y0 };
}

/** The most device pixels one layer unit covers anywhere in the rectangle: the resolution to draw it flat at. */
export function magnification(h: Mat3, x: number, y: number, width: number, height: number): number {
  let most = 0;
  for (const [fx, fy] of [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]) {
    const u = x + width * fx;
    const v = y + height * fy;
    const w = h[6] * u + h[7] * v + h[8];
    if (w < NEAR) continue;
    const px = (h[0] * u + h[1] * v + h[2]) / w;
    const py = (h[3] * u + h[4] * v + h[5]) / w;
    // The Jacobian of the projection at this point.
    const a = (h[0] - px * h[6]) / w;
    const c = (h[1] - px * h[7]) / w;
    const b = (h[3] - py * h[6]) / w;
    const d = (h[4] - py * h[7]) / w;
    most = Math.max(most, Math.hypot(a, b), Math.hypot(c, d));
  }
  return most;
}

/** Column-major, with z running away from the viewer: what a GPU slot is given. */
export function toGpu(m: Mat4): Float32Array {
  const out = new Float32Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = m[r * 4 + c] * (r === 2 ? -1 : 1) * (c === 2 ? -1 : 1);
  return out;
}

/**
 * Camera space (+z away) to WebGPU clip space. With a camera, depth runs from `zoom / 100` to `zoom * 100` in
 * front of it; without one, 10000 either side of the composition plane.
 */
export function gpuProjection(base: Mat2D, width: number, height: number, camera: Camera | null): Float32Array {
  let rows: number[];
  if (!camera) {
    rows = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1 / 20000, 0.5, 0, 0, 0, 1];
  } else {
    const { zoom, cx, cy } = camera;
    const near = zoom / 100;
    const far = zoom * 100;
    const k = far / (far - near) / zoom;
    // w = 1 + z / zoom, with z measured from the composition plane (which is `zoom` from the camera).
    rows = [1, 0, cx / zoom, 0, 0, 1, cy / zoom, 0, 0, 0, k, k * (zoom - near), 0, 0, 1 / zoom, 1];
  }
  const m = mul4([(2 * base.a) / width, (2 * base.c) / width, 0, (2 * base.e) / width - 1, (-2 * base.b) / height, (-2 * base.d) / height, 0, 1 - (2 * base.f) / height, 0, 0, 1, 0, 0, 0, 0, 1], rows);
  const out = new Float32Array(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = m[r * 4 + c];
  return out;
}
