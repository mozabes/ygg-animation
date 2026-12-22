/**
 * Path coordinates in the binary file. A path's vertices are float32s whose low bits are noise to a
 * compressor; as fixed point steps of 1/64 (a position as the step from the previous vertex's) the
 * same path compresses 25-45% smaller. The object tree keeps plain `vertices`: this wraps the
 * generated `pack` and `unpack` of the two tables that hold a path (src/schema is generated, so the
 * hooks live here, as for images in player.ts).
 *
 * Packing is lossless and optional. A path is packed only if every coordinate already sits on the
 * 1/64 grid (`quantizePaths` puts them there) and every step fits in 16 bits (the first vertex is
 * given separately, in `origin`); any other path is stored as float32 as before.
 */
import { PathKeyframe, PathKeyframeT, StaticPath, StaticPathT } from './schema/ygg-animation.js';

const STEPS = 64;

interface Packed {
  packed: number[];
  originX: number;
  originY: number;
}

export function packVertices(v: ArrayLike<number>): Packed | null {
  if (v.length === 0 || v.length % 6) return null;
  const packed = new Array<number>(v.length);
  const originX = Math.round(v[0] * STEPS);
  const originY = Math.round(v[1] * STEPS);
  let px = originX;
  let py = originY;
  for (let i = 0; i < v.length; i += 6) {
    for (let j = 0; j < 6; j++) {
      const scaled = v[i + j] * STEPS;
      const q = Math.round(scaled);
      if (Math.abs(scaled - q) > 1e-4) return null; // not on the grid: keep the float form
      let step = q;
      if (j === 0) {
        step = q - px;
        px = q;
      } else if (j === 1) {
        step = q - py;
        py = q;
      }
      if (step < -32768 || step > 32767) return null;
      packed[i + j] = step;
    }
  }
  return { packed, originX, originY };
}

export function unpackVertices(packed: ArrayLike<number>, originX: number, originY: number): number[] {
  const out = new Array<number>(packed.length);
  let px = originX;
  let py = originY;
  for (let i = 0; i < packed.length; i += 6) {
    px += packed[i];
    py += packed[i + 1];
    out[i] = px / STEPS;
    out[i + 1] = py / STEPS;
    for (let j = 2; j < 6; j++) out[i + j] = packed[i + j] / STEPS;
  }
  return out;
}

type Holder = { vertices: number[]; packed: number[]; originX: number; originY: number };

function wrapPack<T extends Holder>(proto: { pack: (b: never) => number }) {
  const original = proto.pack as (this: T, b: never) => number;
  proto.pack = function (this: T, builder: never): number {
    const enc = packVertices(this.vertices);
    if (!enc) return original.call(this, builder);
    const saved = [this.vertices, this.packed, this.originX, this.originY] as const;
    this.vertices = [];
    this.packed = enc.packed;
    this.originX = enc.originX;
    this.originY = enc.originY;
    try {
      return original.call(this, builder);
    } finally {
      [this.vertices, this.packed, this.originX, this.originY] = saved;
    }
  } as never;
}

function wrapUnpack<T extends Holder>(proto: { unpack: () => T }) {
  const original = proto.unpack;
  proto.unpack = function (this: unknown): T {
    const t = original.call(this);
    if (t.packed.length) {
      t.vertices = unpackVertices(t.packed, t.originX, t.originY);
      t.packed = [];
      t.originX = 0;
      t.originY = 0;
    }
    return t;
  };
}

let installed = false;

/**
 * Hook the codec into the generated classes. Idempotent, and called by `deserialize` and
 * `packAnimation` themselves: a bare `import './pathcodec.js'` is not enough, because the package
 * declares `sideEffects: false` and a bundler is then free to drop an import that is only there for
 * its side effects (the production site lost every path that way).
 */
export function installPathCodec(): void {
  if (installed) return;
  installed = true;
  wrapPack(StaticPathT.prototype);
  wrapPack(PathKeyframeT.prototype);
  wrapUnpack(StaticPath.prototype as never);
  wrapUnpack(PathKeyframe.prototype as never);
}
