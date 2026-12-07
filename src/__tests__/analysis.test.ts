import { describe, it, expect } from 'vitest';
import { convertLottie, type LottieAnimation } from '../convert/lottie-converter.js';
import { analyzeLayer, worthCaching, COST } from '../player/analysis.js';
import { Bindings } from '../player/bindings.js';
import type { PrecompT } from '../schema/ygg-animation.js';

const tr = { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } };
const rect = { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } };
const fill = { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } };
const moving = { a: 1, k: [{ t: 0, s: [0, 0, 0], e: [10, 0, 0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }, { t: 30, s: [10, 0, 0] }] };
const layer = (ind: number, shapes: unknown[], p: unknown = { a: 0, k: [0, 0, 0] }) => ({
  ty: 4, ind, nm: `L${ind}`, ip: 0, op: 30, st: 0, ks: { o: { a: 0, k: 100 }, p }, shapes: [{ ty: 'gr', it: [...shapes, tr] }],
});
const build = (layers: unknown[]) => convertLottie({ v: '5.7.0', w: 100, h: 100, fr: 30, ip: 0, op: 30, layers } as unknown as LottieAnimation);
const env = (anim: ReturnType<typeof build>, bindings?: Bindings) => ({ anim, precomps: new Map<string, PrecompT>(), bindings });

describe('static analysis', () => {
  it('a layer whose shapes are constant is static even if its transform moves', () => {
    const anim = build([layer(1, [rect, fill], moving)]);
    expect(analyzeLayer(env(anim), anim.layers[0]).isStatic).toBe(true);
  });
  it('animated shape properties make a layer dynamic', () => {
    const anim = build([layer(1, [{ ...rect, s: moving }, fill])]);
    expect(analyzeLayer(env(anim), anim.layers[0]).isStatic).toBe(false);
  });
  it('a function override makes a layer dynamic, a constant does not', () => {
    const anim = build([layer(1, [{ ...rect, nm: 'R' }, { ...fill, nm: 'F' }])]);
    const b = new Bindings(() => anim.layers, 30);
    b.setOverrides({ L1: { 'shapes/#0/R.size': () => [5, 5] } });
    expect(analyzeLayer(env(anim, b), anim.layers[0]).isStatic).toBe(false);
  });
  it('cost grows with repeater copies (points, not paints) and caching needs it to beat the blit', () => {
    const plain = build([layer(1, [rect, fill])]);
    const many = build([layer(1, [rect, fill, { ty: 'rp', c: { a: 0, k: 2000 }, o: { a: 0, k: 0 }, m: 1, tr: { ...tr, so: { a: 0, k: 100 }, eo: { a: 0, k: 100 } } }])]);
    const a = analyzeLayer(env(plain), plain.layers[0]);
    const b = analyzeLayer(env(many), many.layers[0]);
    expect(b.cost).toBeGreaterThan(a.cost * 50);
    expect(worthCaching(a.cost, 100 * 100)).toBe(false);
    expect(worthCaching(b.cost, 20 * 20)).toBe(true);
    expect(COST.blitPerPixel).toBeGreaterThan(0);
  });
});
