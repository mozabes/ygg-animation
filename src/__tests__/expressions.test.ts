import { describe, it, expect } from 'vitest';
import { convertLottie, packAnimation, type LottieAnimation } from '../convert/lottie-converter.js';
import { Bindings } from '../player/bindings.js';
import { installExpressions } from '../player/expressions.js';
import { deserialize } from '../player/player.js';
import { bakeExpressions } from '../player/bake.js';
import { resolveScalar, resolveVector } from '../player/properties.js';
import type { AnimationT, LayerT } from '../schema/ygg-animation.js';

const kf = (t: number, s: number[], e?: number[]) => ({ t, s, ...(e ? { e } : {}), i: { x: [1], y: [1] }, o: { x: [0], y: [0] } });

function layer(nm: string, ind: number, ks: object, extra: object = {}) {
  return { ty: 3, ind, nm, ip: 0, op: 100, st: 0, ks, ...extra };
}
const pos = (v: number[], x?: string) => ({ a: 0, k: v, ...(x ? { x } : {}) });

function build(layers: object[]): { anim: AnimationT; b: Bindings; get: (name: string) => LayerT } {
  const json = { v: '5.7.0', w: 200, h: 100, fr: 30, ip: 0, op: 100, layers } as unknown as LottieAnimation;
  const anim = deserialize(packAnimation(convertLottie(json)));
  const b = new Bindings(() => anim.layers, 30);
  const errors: unknown[] = [];
  installExpressions(b, anim, { onError: (e) => errors.push(e) });
  expect(errors).toEqual([]);
  return { anim, b, get: (n) => anim.layers.find((l) => l.name === n)! };
}

describe('expressions', () => {
  it('survive packing and run against the keyframed value', () => {
    const { b, get } = build([layer('A', 1, { p: pos([10, 20, 0], 'var $bm_rt;\n$bm_rt = add(value, [5, 1]);') })]);
    expect(b.read(get('A'), 'transform.position', 0)).toEqual([15, 21]);
  });
  it('read another layer through thisComp', () => {
    const { b, get } = build([
      layer('B', 1, { p: pos([0, 0, 0], "var $bm_rt;\n$bm_rt = mul(thisComp.layer('A').transform.position, 2);") }),
      layer('A', 2, { p: pos([7, 9, 0]) }),
    ]);
    expect(b.read(get('B'), 'transform.position', 0)).toEqual([14, 18]);
  });
  it('find a mask by its name (the converter keeps mask names)', () => {
    const square = (d: number) => ({ a: 0, k: { i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], v: [[0, 0], [d, 0], [d, d], [0, d]], c: true } });
    const mask = (nm: string, pt: object) => ({ mode: 'a', nm, inv: false, pt, o: { a: 0, k: 100 }, x: { a: 0, k: 0 } });
    const { get } = build([
      layer('B', 1, { p: pos([0, 0, 0]) }, { ty: 4, shapes: [], hasMask: true, masksProperties: [mask('Mask 1', { ...square(5), x: "var $bm_rt;\n$bm_rt = thisComp.layer('A').mask('Mask 2').maskPath;" })] }),
      layer('A', 2, { p: pos([0, 0, 0]) }, { ty: 4, shapes: [], hasMask: true, masksProperties: [mask('Mask 1', square(10)), mask('Mask 2', square(20))] }),
    ]);
    expect(get('A').masks.map((m) => m.name)).toEqual(['Mask 1', 'Mask 2']);
  });
  it('read effect controls by name and by match name', () => {
    const slider = { ty: 5, nm: 'Amount', mn: 'ADBE Slider Control', ef: [{ ty: 0, nm: 'Slider', mn: 'ADBE Slider Control-0001', v: { a: 0, k: 40 } }] };
    const { b, get } = build([
      layer('A', 1, { o: { a: 0, k: 100, x: "var $bm_rt;\n$bm_rt = div(effect('Amount')('ADBE Slider Control-0001'), 2);" } }, { ef: [slider] }),
    ]);
    expect(b.read(get('A'), 'transform.opacity', 0)).toBe(20);
  });
  it('expose time, keys and loopOut', () => {
    const ks = { p: { a: 1, k: [kf(0, [0, 0, 0], [100, 0, 0]), { t: 30, s: [100, 0, 0] }], x: "var $bm_rt;\n$bm_rt = loopOut('cycle');" } };
    const { b, get } = build([layer('A', 1, ks)]);
    expect(b.read(get('A'), 'transform.position', 15)).toEqual([50, 0]);
    expect(b.read(get('A'), 'transform.position', 45)).toEqual([50, 0]); // wrapped
    const t = build([layer('A', 1, { r: { a: 0, k: 0, x: 'var $bm_rt;\n$bm_rt = time * 90;' } })]);
    expect(t.b.read(t.get('A'), 'transform.rotation', 30)).toBeCloseTo(90);
  });
  it('map points between layer and comp space', () => {
    const { b, get } = build([
      layer('A', 1, { p: pos([0, 0, 0], "var $bm_rt;\n$bm_rt = thisComp.layer('N').toComp([0, 0]);") }),
      layer('N', 2, { p: pos([30, 40, 0]) }),
    ]);
    expect(b.read(get('A'), 'transform.position', 0)).toEqual([30, 40]);
  });
  it('an error falls back to the keyframed value and is reported once', () => {
    const json = { v: '5.7.0', w: 10, h: 10, fr: 30, ip: 0, op: 10, layers: [layer('A', 1, { o: { a: 0, k: 60, x: 'var $bm_rt;\n$bm_rt = nothingDefined.value;' } })] } as unknown as LottieAnimation;
    const anim = convertLottie(json);
    const b = new Bindings(() => anim.layers, 30);
    const errors: unknown[] = [];
    installExpressions(b, anim, { onError: (e) => errors.push(e) });
    expect(b.read(anim.layers[0], 'transform.opacity', 0)).toBe(60);
    b.read(anim.layers[0], 'transform.opacity', 1);
    expect(errors).toHaveLength(1);
  });
  it('overrides sit on top of expressions', () => {
    const { b, get } = build([layer('A', 1, { o: { a: 0, k: 50, x: 'var $bm_rt;\n$bm_rt = value + 10;' } })]);
    b.setOverrides({ A: { 'transform.opacity': (base: number) => base * 2 } });
    expect(b.read(get('A'), 'transform.opacity', 0)).toBe(120);
  });
});

describe('baking', () => {
  it('turns an expression into keyframes that give the same values, and drops it', () => {
    const json = { v: '5.7.0', w: 100, h: 100, fr: 30, ip: 0, op: 31, layers: [layer('A', 1, { p: pos([0, 0, 0], 'var $bm_rt;\n$bm_rt = [time * 30, 5];'), o: { a: 0, k: 70 } }, { op: 31 })] } as unknown as LottieAnimation;
    const anim = deserialize(packAnimation(convertLottie(json)));
    expect(anim.layers[0].expressions).toHaveLength(1);
    expect(bakeExpressions(anim)).toBe(1);
    const l = anim.layers[0];
    expect(l.expressions).toHaveLength(0);
    const t = l.transform!;
    expect(resolveVector(t.positionType, t.position, 15)).toEqual([15, 5]);
    expect(resolveVector(t.positionType, t.position, 30)).toEqual([30, 5]);
    // and the baked animation survives packing
    const back = deserialize(packAnimation(anim));
    expect(resolveVector(back.layers[0].transform!.positionType, back.layers[0].transform!.position, 7.5)).toEqual([7.5, 5]);
  });
  it('a constant expression becomes a single keyframe', () => {
    const json = { v: '5.7.0', w: 100, h: 100, fr: 30, ip: 0, op: 20, layers: [layer('A', 1, { o: { a: 0, k: 50, x: 'var $bm_rt;\n$bm_rt = 33;' } }, { op: 20 })] } as unknown as LottieAnimation;
    const anim = convertLottie(json);
    bakeExpressions(anim);
    const t = anim.layers[0].transform!;
    expect(resolveScalar(t.opacityType, t.opacity, 5)).toBe(33);
  });

  it('still sees its own keyframes after the layer has been drawn (the tree holds a static value then)', () => {
    const k = { a: 1, k: [kf(0, [0, 0, 0], [100, 0, 0]), kf(10, [100, 0, 0])] };
    const { b, get } = build([layer('A', 1, { p: { ...k, x: 'var $bm_rt;\n$bm_rt = [numKeys, nearestKey(time).index, key(2).time * 30, loopOut("cycle")[0]];' } })]);
    const A = get('A');
    const first = b.read(A, 'transform.position', 5) as number[];
    expect(first.slice(0, 3)).toEqual([2, 1, 10]); // halfway between the keys: lottie-web picks the earlier
    b.prepare(A, 5); // writes the evaluated value over the keyframes
    b.prepare(A, 6);
    const later = b.read(A, 'transform.position', 15) as number[];
    expect(later.slice(0, 3)).toEqual([2, 2, 10]);
    expect(later[3]).toBeCloseTo(50, 3); // frame 15 loops back to frame 5
  });

  it('does not read a name that only appears as a property (no self-recursion)', () => {
    const { b, get } = build([
      layer('A', 1, { p: pos([10, 20, 0]) }),
      layer('B', 2, { p: pos([1, 1, 0], 'var $bm_rt;\n$bm_rt = thisComp.layer("A").transform.position;') }),
    ]);
    expect(b.read(get('B'), 'transform.position', 3)).toEqual([10, 20]);
  });
});
