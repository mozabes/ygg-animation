import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { convertLottie, type LottieAnimation } from '../convert/lottie-converter.js';
import { Bindings } from '../player/bindings.js';
import { Mat2D } from '../player/matrix.js';
import { renderFrame, SurfacePool, type Ctx2D, type RenderEnv } from '../player/render.js';

/** Collects the points of the outlines drawn into it. */
class Sink {
  points: number[] = [];
  moveTo(...at: number[]) { this.points.push(...at); }
  bezierCurveTo(...at: number[]) { this.points.push(...at); }
  closePath() {}
}
let made = 0;

/** A canvas context that notes each fill: its colour, its place and its outline. */
class Canvas extends Sink {
  fillStyle = '';
  globalAlpha = 1;
  at: number[] = [];
  fills: { color: string; x: number; points: number[] }[] = [];
  setTransform(...m: number[]) { this.at = m; }
  clearRect() {}
  save() {}
  restore() {}
  beginPath() { this.points = []; }
  fill(path: Sink | string) {
    this.fills.push({ color: this.fillStyle, x: this.at[4], points: [...(typeof path === 'string' ? this.points : path.points)] });
  }
}

const moving = { a: 1, k: [{ t: 0, s: [0, 0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }, { t: 10, s: [100, 0] }] };
const dot = (ind: number, size: object) => ({
  ty: 4, ind, nm: `L${ind}`, ip: 0, op: 10, st: 0, ks: { p: moving },
  shapes: [{ ty: 'gr', it: [{ ty: 'el', d: 1, p: { a: 0, k: [0, 0] }, s: size }, { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 }, { ty: 'tr' }] }],
});

function scene(...sizes: object[]) {
  const anim = convertLottie({ v: '5.7.0', w: 100, h: 100, fr: 10, ip: 0, op: 10, layers: sizes.map((s, i) => dot(i + 1, s)) } as unknown as LottieAnimation);
  const bindings = new Bindings(() => anim.layers, 10);
  const env = (kept: boolean): RenderEnv => ({ anim, width: 100, height: 100, precomps: new Map(), images: new Map(), pool: new SurfacePool(), bindings, kept: kept ? new WeakMap() : undefined });
  const [keeping, plain] = [env(true), env(false)];
  const fills = (e: RenderEnv, frame: number) => {
    const c = new Canvas();
    renderFrame(c as unknown as Ctx2D, e, new Mat2D(), frame);
    return c.fills;
  };
  /** What is drawn at `frame`, having checked that keeping shapes changes nothing. */
  const draw = (frame: number) => {
    const drawn = fills(keeping, frame);
    expect(drawn).toEqual(fills(plain, frame));
    return drawn;
  };
  return { bindings, draw };
}
const still = { a: 0, k: [20, 20] };

describe('shapes that hold still', () => {
  beforeEach(() => {
    made = 0;
    vi.stubGlobal('Path2D', class extends Sink { constructor() { super(); made++; } });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('are built once while their layer moves', () => {
    const { draw } = scene(still);
    expect([0, 2, 4, 6, 8].map((f) => draw(f)[0].x)).toEqual([0, 20, 40, 60, 80]);
    expect(made).toBe(1);
  });
  it('are not kept when something in them moves', () => {
    const { draw } = scene({ ...moving, k: [{ ...moving.k[0], s: [10, 10] }, { t: 10, s: [50, 50] }] });
    const drawn = [0, 3, 6].map((f) => JSON.stringify(draw(f)[0].points));
    expect(new Set(drawn).size).toBe(3);
    expect(made).toBe(0);
  });
  it('follow an override and its removal, without other layers being built again', () => {
    const { bindings, draw } = scene(still, still);
    for (const f of [0, 1, 2]) draw(f);
    expect(made).toBe(2);
    bindings.setOverrides({ L1: { 'shapes/#0/#1.color': '#00ff00', 'shapes/#0/#0.size': [40, 40] } });
    for (const f of [3, 4, 5]) expect(draw(f).map((d) => d.color)).toEqual(['rgb(255,0,0)', 'rgb(0,255,0)']);
    expect(made).toBe(3);
    bindings.setOverrides(null);
    for (const f of [6, 7]) expect(draw(f).map((d) => d.color)).toEqual(['rgb(255,0,0)', 'rgb(255,0,0)']);
    expect(made).toBe(4);
  });
  it('are built every frame when a function drives them, but not when it drives the layer', () => {
    const { bindings, draw } = scene(still);
    bindings.setOverrides({ L1: { 'shapes/#0/#0.size': (_: unknown, { frame }: { frame: number }) => [frame + 1, 5] } });
    const drawn = [1, 2, 3].map((f) => JSON.stringify(draw(f)[0].points));
    expect(new Set(drawn).size).toBe(3);
    expect(made).toBe(0);
    bindings.setOverrides({ L1: { 'transform.rotation': (_: unknown, { frame }: { frame: number }) => frame } });
    for (const f of [1, 2, 3]) draw(f);
    expect(made).toBe(1);
  });
});
