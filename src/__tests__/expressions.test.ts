import { describe, it, expect } from 'vitest';
import { convertLottie, packAnimation, type LottieAnimation } from '../convert/lottie-converter.js';
import { Bindings } from '../player/bindings.js';
import { installExpressions } from '../player/expressions.js';
import { deserialize } from '../player/player.js';
import { bakeExpressions } from '../player/bake.js';
import { resolvePath, resolveScalar, resolveVector } from '../player/properties.js';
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
  it('see a position with separate x and y as one, with its keys', () => {
    const split = { p: { s: true, x: { a: 1, k: [kf(0, [0], [40]), { t: 10, s: [40] }] }, y: { a: 0, k: 20 } } };
    const { b, get } = build([
      layer('A', 1, { p: pos([0, 0, 0], "var $bm_rt;\nvar l = thisComp.layer('N'); $bm_rt = add(l.transform.position, l.toComp([1, 0]));") }),
      layer('N', 2, split),
      layer('K', 3, { o: { a: 0, k: 0, x: "var $bm_rt;\n$bm_rt = thisComp.layer('N').transform.position.valueAtTime(1)[0];" } }),
    ]);
    expect(b.read(get('A'), 'transform.position', 10)).toEqual([81, 40]);
    expect(b.read(get('K'), 'transform.opacity', 0)).toBe(40);
  });
  it('toComp takes skew into account', () => {
    const { b, get } = build([
      layer('A', 1, { p: pos([0, 0, 0], "var $bm_rt;\n$bm_rt = thisComp.layer('N').toComp([0, 10]);") }),
      layer('N', 2, { sk: { a: 0, k: 45 } }),
    ]);
    const [x, y] = b.read(get('A'), 'transform.position', 0) as number[];
    expect(Math.abs(x)).toBeCloseTo(10);
    expect(y).toBeCloseTo(10);
  });
  it('drive modifiers, dashes, gradient highlights and the repeater, and bake there too', () => {
    const x = (v: string) => ({ a: 0, k: 1, x: `var $bm_rt;\n$bm_rt = ${v};` });
    const n = { a: 0, k: 0 };
    const shapes = [
      { ty: 'zz', s: x('7'), r: x('3'), pt: { a: 0, k: 1, x: '$bm_rt = 2;' } },
      { ty: 'op', a: x('4'), ml: n, lj: 1 },
      { ty: 'pb', a: x('40') },
      { ty: 'tw', a: x('90'), c: { a: 0, k: [0, 0], x: 'var $bm_rt;\n$bm_rt = [3, 4];' } },
      { ty: 'st', c: { a: 0, k: [0, 0, 0, 1] }, o: n, w: n, d: [{ n: 'd', v: x('11') }, { n: 'o', v: x('12') }] },
      { ty: 'gf', t: 2, s: { a: 0, k: [0, 0] }, e: { a: 0, k: [9, 0] }, o: n, h: x('30'), a: x('45'), g: { p: 1, k: { a: 0, k: [0, 1, 0, 0], x: '$bm_rt = 1;' } } },
      { ty: 'rp', c: n, o: n, m: 1, tr: { p: { a: 0, k: [0, 0], x: 'var $bm_rt;\n$bm_rt = [5, 6];' }, r: x('15'), so: x('80'), eo: x('20') } },
    ];
    const json = { v: '5.7.0', w: 10, h: 10, fr: 30, ip: 0, op: 10, layers: [layer('A', 1, {}, { ty: 4, shapes })] } as unknown as LottieAnimation;
    const dropped: string[] = [];
    const anim = convertLottie(json, { onUnsupported: (f) => dropped.push(f) });
    expect(dropped).toEqual(['expression on "zz" (zz.pt)', 'expression on "gf" (gradient colors)']);
    const want: Record<string, number | number[]> = {
      '#0.size': 7, '#0.ridges': 3, '#1.amount': 4, '#2.amount': 40, '#3.angle': 90, '#3.center': [3, 4],
      '#4.dashes/#0.value': 11, '#4.dashes/#1.value': 12, '#5.highlightLength': 30, '#5.highlightAngle': 45,
      '#6.transform.position': [5, 6], '#6.transform.rotation': 15, '#6.startOpacity': 80, '#6.endOpacity': 20,
    };
    expect(anim.layers[0].expressions.map((e) => String(e.path).slice(7)).sort()).toEqual(Object.keys(want).sort());
    bakeExpressions(anim);
    const b = new Bindings(() => anim.layers, 30);
    for (const [path, v] of Object.entries(want)) expect(b.read(anim.layers[0], `shapes/${path}`, 5), path).toEqual(v);
  });
  it('know the size of their own composition, and other compositions by name', () => {
    const op = (source: string) => ({ o: { a: 0, k: 0, x: `var $bm_rt;\n${source}` } });
    const json = { v: '5.7.0', nm: 'Main', w: 200, h: 100, fr: 30, ip: 0, op: 10,
      assets: [{ id: 'in', layers: [layer('W', 1, op('$bm_rt = thisComp.width + thisComp.height;')), layer('C', 2, op("$bm_rt = comp('Main').layer('Top').transform.opacity;")), layer('Q', 3, op("$bm_rt = comp('Gone').width;"))] }],
      layers: [{ ...layer('Pre', 1, {}), ty: 0, refId: 'in', w: 40, h: 20 }, layer('Top', 2, { o: { a: 0, k: 33 } }), layer('T', 3, op("$bm_rt = transform('Position')[0] + transform('ADBE Scale')[0];"))] } as unknown as LottieAnimation;
    const anim = convertLottie(json);
    const all = [...anim.layers, ...anim.precomps[0].layers];
    const b = new Bindings(() => all, 30);
    const said: string[] = [];
    installExpressions(b, anim, { onError: (e) => said.push((e as Error).message) });
    const read = (name: string) => +(b.read(all.find((l) => l.name === name)!, 'transform.opacity', 0) as number);
    expect([read('W'), read('C'), read('Q'), read('T')]).toEqual([60, 33, 40, 100]);
    b.read(all.find((l) => l.name === 'Q')!, 'transform.opacity', 1);
    expect(said).toEqual(['No composition "Gone"; using the one the layer is in']);
  });
  it('random numbers are the same every run, differ by frame, and obey seedRandom', () => {
    const at = (source: string, frame: number) => {
      const { b, get } = build([layer('A', 1, { o: { a: 0, k: 0, x: `var $bm_rt;\n${source}` } })]);
      return b.read(get('A'), 'transform.opacity', frame) as number;
    };
    const plainly = '$bm_rt = random(10, 20);';
    expect(at(plainly, 3)).toBe(at(plainly, 3));
    expect(at(plainly, 3)).toBe(at(plainly, 3.5));
    expect(at(plainly, 3)).not.toBe(at(plainly, 4));
    expect(at('seedRandom(1, true); $bm_rt = random(100);', 3)).toBe(at('seedRandom(1, true); $bm_rt = random(100);', 40));
    expect(at('seedRandom(1, true); $bm_rt = random(100);', 3)).not.toBe(at('seedRandom(2, true); $bm_rt = random(100);', 3));
    expect(at('$bm_rt = random() - random();', 3)).not.toBe(0);
    expect(at('$bm_rt = Math.floor(Math.random() * 1e6);', 3)).toBe(at('$bm_rt = Math.floor(Math.random() * 1e6);', 3));
    const many = Array.from({ length: 400 }, (_, f) => at(plainly, f));
    expect(Math.min(...many)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...many)).toBeLessThan(20);
    expect(many.reduce((a, v) => a + v, 0) / many.length).toBeCloseTo(15, 0);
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
  it('bakes an expression that reads a property another expression drives', () => {
    const json = { v: '5.7.0', w: 100, h: 100, fr: 30, ip: 0, op: 31, layers: [
      layer('Control', 1, { p: pos([0, 0, 0], 'var $bm_rt;\n$bm_rt = [time * 30 + 1000, 0];') }),
      layer('Follower', 2, { p: pos([0, 0, 0], "var $bm_rt;\n$bm_rt = thisComp.layer('Control').transform.position;") }),
    ] } as unknown as LottieAnimation;
    for (const order of [0, 1]) {
      const anim = convertLottie(order ? { ...json, layers: [...json.layers].reverse() } : json);
      expect(bakeExpressions(anim)).toBe(2);
      const t = anim.layers.find((l) => l.name === 'Follower')!.transform!;
      expect(resolveVector(t.positionType, t.position, 30)).toEqual([1030, 0]);
    }
  });
  it('bakes what the player would draw, whatever shape the result has', () => {
    for (const result of ['50', '[7]', '[0 / 0, 4]', 'null', '"x"']) {
      const json = { v: '5.7.0', w: 9, h: 9, fr: 30, ip: 0, op: 9, layers: [layer('A', 1, { s: pos([30, 40, 0], `var $bm_rt;\n$bm_rt = ${result};`) }, { op: 9 })] } as unknown as LottieAnimation;
      const live = convertLottie(json);
      const b = new Bindings(() => live.layers, 30);
      installExpressions(b, live);
      b.prepare(live.layers[0], 3);
      const baked = convertLottie(json);
      bakeExpressions(baked);
      const scale = (a: AnimationT) => resolveVector(a.layers[0].transform!.scaleType, a.layers[0].transform!.scale, 3);
      expect(scale(baked), result).toEqual(scale(live));
    }
  });
  it("bakes a mask that takes another mask's path", () => {
    const mask = (nm: string, x: number, more: object = {}) => ({ nm, mode: 'a', inv: false, o: { a: 0, k: 100 }, x: { a: 0, k: 0 }, pt: { a: 0, k: { c: true, v: [[x, 0], [x + 10, 0], [x, 10]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]] }, ...more } });
    const json = { v: '5.7.0', w: 100, h: 100, fr: 30, ip: 0, op: 5, layers: [
      layer('Source', 1, {}, { op: 5, hasMask: true, masksProperties: [mask('M', 40)] }),
      layer('Follower', 2, {}, { op: 5, hasMask: true, masksProperties: [mask('M', 0, { x: "var $bm_rt;\n$bm_rt = thisComp.layer('Source').mask('M').maskPath;" })] }),
    ] } as unknown as LottieAnimation;
    const anim = convertLottie(json);
    expect(bakeExpressions(anim)).toBe(1);
    const [source, follower] = ['Source', 'Follower'].map((n) => anim.layers.find((l) => l.name === n)!.masks[0]);
    expect(resolvePath(follower.pathType, follower.path, 3)).toEqual(resolvePath(source.pathType, source.path, 3));
  });
  it('leaves the keyframes of a failing expression alone, and does not count it', () => {
    for (const source of ['$bm_rt = nope.x;', '$bm_rt = ((;']) {
      const json = { v: '5.7.0', w: 9, h: 9, fr: 30, ip: 0, op: 9, layers: [layer('A', 1, { p: { a: 1, k: [kf(0, [0, 0, 0], [90, 0, 0]), { t: 8, s: [90, 0, 0] }], x: source } }, { op: 9 })] } as unknown as LottieAnimation;
      const anim = convertLottie(json);
      expect(bakeExpressions(anim, { onError: () => {} })).toBe(0);
      expect(anim.layers[0].expressions).toHaveLength(0);
      expect((anim.layers[0].transform!.position as unknown as { keyframes: unknown[] }).keyframes).toHaveLength(2);
    }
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
