/**
 * Draw a flat picture through a 3x3 perspective matrix. A 2D canvas can only draw affine transforms, so this
 * uses one shared WebGL2 canvas and copies the result back.
 */
import type { Mat3 } from './space.js';

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface Warper {
  canvas: AnyCanvas;
  gl: WebGL2RenderingContext;
  /** The texture for pictures drawn once; kept pictures have their own. */
  scratch: WebGLTexture;
  u: Record<string, WebGLUniformLocation | null>;
}

type Rect = { x: number; y: number; w: number; h: number };

/** A flat picture held on the GPU, to be drawn again from other angles. */
export interface Kept {
  /** False once the context that held it is lost. */
  valid(): boolean;
  draw(ctx: Ctx2D, h: Mat3, into: Rect): void;
  free(): void;
  bytes: number;
}

let warper: Warper | null | undefined;
let warned = false;

const VERTEX = `#version 300 es
in vec2 corner;
uniform vec4 box;     // the part of the texture to draw: x, y, width, height in picture pixels
uniform vec2 texSize; // the texture's own size
uniform vec2 origin;  // where that part's top left is in the texture
uniform vec2 target;
uniform mat3 matrix;
out vec2 uv;
void main() {
  vec2 p = box.xy + corner * box.zw;
  vec3 q = matrix * vec3(p, 1.0);
  uv = (p - origin) / texSize;
  gl_Position = vec4(2.0 * q.x / target.x - q.z, q.z - 2.0 * q.y / target.y, 0.0, q.z);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D picture;
in vec2 uv;
out vec4 color;
// Four samples across the pixel, each from a level twice as sharp as one sample would use: edges stay crisp
// where the picture is near its own size, without shimmering where perspective shrinks it.
void main() {
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  color = 0.25 * (
    texture(picture, uv - 0.375 * dx - 0.125 * dy, -1.0) + texture(picture, uv + 0.125 * dx - 0.375 * dy, -1.0) +
    texture(picture, uv - 0.125 * dx + 0.375 * dy, -1.0) + texture(picture, uv + 0.375 * dx + 0.125 * dy, -1.0));
}`;

function create(): Warper | null {
  const canvas: AnyCanvas | null =
    typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(64, 64) : typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const gl = canvas?.getContext('webgl2', { premultipliedAlpha: true, antialias: false }) as WebGL2RenderingContext | null | undefined;
  if (!canvas || !gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const scratch = texture(gl);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of ['box', 'texSize', 'origin', 'target', 'matrix']) uniforms[name] = gl.getUniformLocation(program, name);
  return { canvas, gl, scratch, u: uniforms };
}

function current(): Warper | null {
  if (warper === undefined || warper?.gl.isContextLost()) warper = create();
  return warper;
}

/** A new texture, left bound. */
function texture(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return t;
}

/**
 * Put the used part of `picture` (its top left) in the bound texture. A pooled canvas can be much larger than what was
 * drawn on it, by a size that depends on earlier frames, and its smaller copies would then differ from run to run.
 */
function upload(gl: WebGL2RenderingContext, picture: AnyCanvas, part: { w: number; h: number }) {
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, part.w, part.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  gl.generateMipmap(gl.TEXTURE_2D);
}

/** Warp the bound texture, `size` pixels across, onto `ctx`. */
function paint(w: Warper, ctx: Ctx2D, size: { width: number; height: number }, part: Rect, h: Mat3, into: Rect) {
  const { canvas, gl, u } = w;
  // The canvas only grows, so it isn't reallocated for every layer.
  if (canvas.width < into.w) canvas.width = into.w;
  if (canvas.height < into.h) canvas.height = into.h;
  gl.viewport(0, canvas.height - into.h, into.w, into.h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform4f(u.box, part.x, part.y, part.w, part.h);
  gl.uniform2f(u.texSize, size.width, size.height);
  gl.uniform2f(u.origin, part.x, part.y);
  gl.uniform2f(u.target, into.w, into.h);
  // To pixels of `into`, column by column.
  gl.uniformMatrix3fv(u.matrix, false, [
    h[0] - into.x * h[6], h[3] - into.y * h[6], h[6],
    h[1] - into.x * h[7], h[4] - into.y * h[7], h[7],
    h[2] - into.x * h[8], h[5] - into.y * h[8], h[8],
  ]);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  ctx.drawImage(canvas, 0, 0, into.w, into.h, into.x, into.y, into.w, into.h);
}

/** What keeping a picture of this size costs in GPU memory, mipmaps included. */
export const keptBytes = (part: { w: number; h: number }) => Math.ceil((part.w * part.h * 16) / 3);

/** Upload the used part of `picture` (its top left) to be drawn many times. Null without WebGL2. */
export function keepPicture(picture: AnyCanvas, part: Rect): Kept | null {
  const w = current();
  if (!w) return null;
  const { gl } = w;
  const own = texture(gl);
  upload(gl, picture, part);
  const size = { width: part.w, height: part.h };
  const at = { x: part.x, y: part.y, w: part.w, h: part.h };
  const valid = () => warper === w && !gl.isContextLost();
  return {
    valid,
    draw(ctx, h, into) {
      if (!valid()) return;
      gl.bindTexture(gl.TEXTURE_2D, own);
      paint(w, ctx, size, at, h, into);
    },
    free: () => gl.deleteTexture(own),
    bytes: keptBytes(at),
  };
}

/**
 * Draw `picture` (whose own pixels begin at (`part.x`, `part.y`) of the flat space) onto `ctx`: `h` maps the flat
 * space to device pixels, and `into` is the device rectangle to fill. `ctx`'s transform must already map device
 * pixels to its own.
 */
export function drawWarped(ctx: Ctx2D, picture: AnyCanvas, part: { x: number; y: number; w: number; h: number }, h: Mat3, into: { x: number; y: number; w: number; h: number }) {
  const gpu = current();
  if (!gpu) {
    // No WebGL: the affine matrix that agrees at the middle of the picture.
    if (!warned) console.warn('ygg-animation: no WebGL2, so tilted 3D layers are drawn without perspective');
    warned = true;
    const u = part.x + part.w / 2;
    const v = part.y + part.h / 2;
    const w = h[6] * u + h[7] * v + h[8];
    if (!(w > 0)) return;
    const px = (h[0] * u + h[1] * v + h[2]) / w;
    const py = (h[3] * u + h[4] * v + h[5]) / w;
    const a = (h[0] - px * h[6]) / w;
    const c = (h[1] - px * h[7]) / w;
    const b = (h[3] - py * h[6]) / w;
    const d = (h[4] - py * h[7]) / w;
    ctx.save();
    ctx.transform(a, b, c, d, px - a * u - c * v, py - b * u - d * v);
    ctx.drawImage(picture, 0, 0, part.w, part.h, part.x, part.y, part.w, part.h);
    ctx.restore();
    return;
  }
  gpu.gl.bindTexture(gpu.gl.TEXTURE_2D, gpu.scratch);
  upload(gpu.gl, picture, part);
  paint(gpu, ctx, { width: part.w, height: part.h }, part, h, into);
}
