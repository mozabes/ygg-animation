import { describe, it, expect } from 'vitest';
import { convertLottie, type LottieAnimation } from '../convert/lottie-converter.js';
import { analyzeLayer } from '../player/analysis.js';
import { optimizeAnimation, COST } from '../ygga/optimize.js';
import { Bindings } from '../player/bindings.js';
import type { PrecompT } from '../schema/ygg-animation.js';

const tr = { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } };
const rect = { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } };
const fill = { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } };
const moving = { a: 1, k: [{ t: 0, s: [0, 0, 0], e: [10, 0, 0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }, { t: 30, s: [10, 0, 0] }] };
const layer = (ind: number, shapes: unknown[], p: unknown = { a: 0, k: [0, 0, 0] }) => ({
  ty: 4, ind, nm: `L${ind}`, ip: 0, op: 30, st: 0, ks: { o: { a: 0, k: 100 }, p }, shapes: [{ ty: 'gr', it: [...shapes, tr] }],
});
const blur = (k: unknown) => ({ ty: 29, nm: 'Gaussian Blur', ef: [{ ty: 0, nm: 'Blurriness', v: k }, { ty: 7, nm: 'Blur Dimensions', v: { a: 0, k: 1 } }] });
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
  it('an animated filter makes a layer dynamic, a constant one does not', () => {
    const still = build([{ ...layer(1, [rect, fill]), ef: [blur({ a: 0, k: 10 })] }]);
    expect(still.layers[0].filters.length).toBe(1);
    expect(analyzeLayer(env(still), still.layers[0]).isStatic).toBe(true);
    const anim = build([{ ...layer(1, [rect, fill]), ef: [blur({ a: 1, k: [{ t: 0, s: [0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }, { t: 30, s: [10] }] })] }]);
    expect(analyzeLayer(env(anim), anim.layers[0]).isStatic).toBe(false);
  });
  it('a function override makes a layer dynamic, a constant does not', () => {
    const anim = build([layer(1, [{ ...rect, nm: 'R' }, { ...fill, nm: 'F' }])]);
    const b = new Bindings(() => anim.layers, 30);
    b.setOverrides({ L1: { 'shapes/#0/R.size': () => [5, 5] } });
    expect(analyzeLayer(env(anim, b), anim.layers[0]).isStatic).toBe(false);
  });
});

describe('ygga optimize', () => {
  it('counts a filter as a pass over the picture, and still marks a costly blurred layer', () => {
    const repeated = { ty: 'rp', c: { a: 0, k: 2000 }, o: { a: 0, k: 0 }, m: 1, tr: { ...tr, so: { a: 0, k: 100 }, eo: { a: 0, k: 100 } } };
    const anim = build([layer(1, [rect, fill]), { ...layer(2, [rect, fill]), ef: [blur({ a: 0, k: 20 })] }, { ...layer(3, [rect, fill, repeated]), ef: [blur({ a: 0, k: 20 })] }]);
    const [plain, blurred] = optimizeAnimation(anim);
    expect(blurred.cost - plain.cost).toBeGreaterThanOrEqual(COST.filter);
    expect(anim.layers.map((l) => l.cache)).toEqual([false, false, true]);
  });
  const repeater = { ty: 'rp', c: { a: 0, k: 2000 }, o: { a: 0, k: 0 }, m: 1, tr: { ...tr, so: { a: 0, k: 100 }, eo: { a: 0, k: 100 } } };
  it('marks a static layer only when drawing it clearly costs more than a blit', () => {
    const anim = build([layer(1, [rect, fill]), layer(2, [rect, fill, repeater])]);
    const choices = optimizeAnimation(anim);
    expect(anim.layers.map((l) => l.cache)).toEqual([false, true]);
    expect(choices[1].cost).toBeGreaterThan(choices[0].cost * 50);
    expect(COST.blitPerPixel).toBeGreaterThan(0);
  });
  it('never marks content that changes, and clears an old mark', () => {
    const anim = build([layer(1, [{ ...rect, s: moving }, fill, repeater])]);
    anim.layers[0].cache = true;
    const [choice] = optimizeAnimation(anim);
    expect(anim.layers[0].cache).toBe(false);
    expect(choice.reason).toMatch(/changes/);
  });
  it('does not mark a layer that moves: the player would redraw it every frame', () => {
    const anim = build([layer(1, [rect, fill, repeater], moving)]);
    const [choice] = optimizeAnimation(anim);
    expect(anim.layers[0].cache).toBe(false);
    expect(choice.reason).toMatch(/moves/);
  });
});
