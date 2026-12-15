import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as S from '../schema/ygg-animation.js';
import { convertLottie, packAnimation } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { parseYgga, stringifyYgga } from '../ygga/index.js';
import { blurPixels, boxesFor, deviceFilters, filterReach } from '../player/filters.js';
import { Mat2D } from '../player/matrix.js';
import { Bindings } from '../player/bindings.js';
import { installExpressions } from '../player/expressions.js';
import { bakeExpressions } from '../player/bake.js';

const sample = () => JSON.parse(readFileSync(new URL('../../samples/f-filters.json', import.meta.url), 'utf8'));

describe('filters', () => {
  it('converts After Effects blur and drop shadow, and marks the file as needing filters', () => {
    const anim = convertLottie(sample());
    const [blurred, shadowed, both] = anim.layers;
    expect(blurred.filters.map((f) => f.itemType)).toEqual([S.FilterItem.GaussianBlurFilter]);
    expect(shadowed.filters.map((f) => f.itemType)).toEqual([S.FilterItem.DropShadowFilter]);
    expect(both.filters.map((f) => f.itemType)).toEqual([S.FilterItem.GaussianBlurFilter, S.FilterItem.DropShadowFilter]);
    expect((both.filters[0].item as S.GaussianBlurFilterT).dimensions).toBe(S.BlurDimensions.Horizontal);
    // Opacity 0-255 in Lottie becomes 0-100.
    const shadow = both.filters[1].item as S.DropShadowFilterT;
    expect((shadow.opacity as S.StaticScalarT).value).toBeCloseTo(100);
    const back = deserialize(packAnimation(anim));
    expect(back.requiredFeatures).toContain(S.Feature.Filters);
  });

  it('a filter follows the expression on its effect control, and bakes', () => {
    const json = sample();
    const [blurred, shadowed] = json.layers;
    blurred.ef[0].ef[0].v = { a: 0, k: 5, x: 'var $bm_rt;\n$bm_rt = value * 10;' };
    shadowed.ef[0].ef[1].v = { a: 0, k: 0, x: 'var $bm_rt;\n$bm_rt = 255;' };
    const anim = convertLottie(json);
    const b = new Bindings(() => anim.layers, 30);
    installExpressions(b, anim);
    expect(+(b.read(anim.layers[0], 'filters/#0.blurriness', 0) as number)).toBe(50);
    expect(+(b.read(anim.layers[1], 'filters/#0.opacity', 0) as number)).toBeCloseTo(100);
    b.prepare(anim.layers[0], 0);
    expect(deviceFilters(anim.layers[0], new Mat2D(), 0)).toEqual([expect.objectContaining({ kind: 'blur', sx: 15 })]);
    b.dispose();
    bakeExpressions(anim);
    expect(deviceFilters(anim.layers[0], new Mat2D(), 0)).toEqual([expect.objectContaining({ kind: 'blur', sx: 15 })]);
  });

  it('round-trips through .ygga text', () => {
    const anim = convertLottie(sample());
    const text = stringifyYgga(anim);
    expect(text).toContain('"gaussianBlur"');
    expect(text).toContain('"dropShadow"');
    const again = stringifyYgga(parseYgga(text));
    expect(again).toBe(text);
  });

  it('reads filters an agent wrote, and names unknown types', () => {
    const doc = (filters: unknown) => JSON.stringify({ width: 10, height: 10, frameRate: 30, outPoint: 10, layers: [{ type: 'solid', color: '#ff0000', width: 10, height: 10, filters }] });
    const anim = parseYgga(doc([{ type: 'gaussianBlur', blurriness: 8 }, { type: 'dropShadow', color: '#000000', distance: 4, softness: 6 }]));
    expect(anim.layers[0].filters).toHaveLength(2);
    expect(() => parseYgga(doc([{ type: 'gausianBlur' }]))).toThrow(/did you mean "gaussianBlur"/);
  });

  it('scales to device pixels and says how far the pixels spread', () => {
    const anim = convertLottie(sample());
    const [, shadowed] = anim.layers;
    const at2x = deviceFilters(shadowed, new Mat2D(2, 0, 0, 2, 0, 0), 0);
    const shadow = at2x[0] as Extract<(typeof at2x)[0], { kind: 'shadow' }>;
    expect(shadow.kind).toBe('shadow');
    expect(shadow.sigma).toBeCloseTo((16 / 4) * 2);
    expect(filterReach(at2x)).toBeGreaterThan(3 * shadow.sigma);
  });

  it('blurs like a Gaussian: keeps the total, spreads it, and keeps colour at soft edges', () => {
    expect(boxesFor(5).every((b) => b % 2 === 1)).toBe(true);
    const w = 41;
    const px = new Uint8ClampedArray(w * w * 4);
    const mid = (20 * w + 20) * 4;
    px.set([255, 0, 0, 255], mid);
    blurPixels(px, w, w, 4, 4);
    let total = 0;
    for (let i = 3; i < px.length; i += 4) total += px[i];
    expect(total).toBeGreaterThan(200);
    expect(total).toBeLessThan(310);
    expect(px[mid + 3]).toBeLessThan(255);
    expect(px[mid + 4 * 6 + 3]).toBeGreaterThan(0);
    // Premultiplied blur: a soft red edge is still red, not darkened towards black.
    expect(px[mid + 4 * 3]).toBeGreaterThan(240);
  });
});
