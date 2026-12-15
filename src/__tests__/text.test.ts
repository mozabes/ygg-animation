import { parseYgga, stringifyYgga } from '../ygga/ygga.js';
import { describe, it, expect } from 'vitest';
import { textOf } from '../layers.js';
import { convertLottie, packAnimation, type LottieAnimation } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { textShapes } from '../player/text.js';
import { Bindings } from '../player/bindings.js';
import type { GroupShapeT, StaticVectorT, StaticScalarT } from '../schema/ygg-animation.js';

const square = (w: number) => ({
  shapes: [{ ty: 'gr', it: [{ ty: 'sh', ks: { a: 0, k: { i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], v: [[0, 0], [w, 0], [w, -70], [0, -70]], c: true } } }] }],
});

function lottie(text: string, extra: object = {}, animators: object[] = []): LottieAnimation {
  return {
    v: '5.7.0', w: 400, h: 200, fr: 30, ip: 0, op: 60,
    fonts: { list: [{ fName: 'Test-Bold', fFamily: 'Test', fStyle: 'Bold', ascent: 70 }] },
    chars: ['A', 'B'].map((ch) => ({ ch, size: 100, style: 'Bold', w: 50, fFamily: 'Test', data: square(40) })),
    layers: [{
      ty: 5, ind: 1, nm: 'T', ip: 0, op: 60, st: 0, ks: {},
      t: { d: { k: [{ s: { s: 100, f: 'Test-Bold', t: text, j: 0, tr: 0, lh: 120, ls: 0, fc: [1, 0, 0], ...extra }, t: 0 }] }, p: {}, m: { g: 1, a: { k: [0, 0] } }, a: animators },
    }],
  } as unknown as LottieAnimation;
}

const xs = (shapes: ReturnType<typeof textShapes>) =>
  shapes.map((s) => ((s.item as GroupShapeT).transform!.position as StaticVectorT).x);

describe('text layers', () => {
  it('lays glyphs out left to right by advance', () => {
    const a = convertLottie(lottie('AB'));
    const shapes = textShapes(a, a.layers[0], 0);
    expect(shapes).toHaveLength(2);
    // glyphs are placed by their center: advance 50 at size 100
    expect(xs(shapes)).toEqual([25, 75]);
  });
  it('right and center justification move the line by its width', () => {
    const right = convertLottie(lottie('AB', { j: 1 }));
    const center = convertLottie(lottie('AB', { j: 2 }));
    expect(xs(textShapes(right, right.layers[0], 0))).toEqual([-75, -25]);
    expect(xs(textShapes(center, center.layers[0], 0))).toEqual([-25, 25]);
  });
  it('tracking widens each gap; line breaks drop a line', () => {
    const a = convertLottie(lottie('A\rB', { tr: 100 }));
    const ys = textShapes(a, a.layers[0], 0).map((s) => ((s.item as GroupShapeT).transform!.position as StaticVectorT).y);
    expect(ys).toEqual([0, 120]);
    const t = convertLottie(lottie('AB', { tr: 100 }));
    expect(xs(textShapes(t, t.layers[0], 0))).toEqual([25, 85]);
  });
  it('skips characters whose glyph is not in the file', () => {
    const a = convertLottie(lottie('AZB'));
    expect(textShapes(a, a.layers[0], 0)).toHaveLength(2);
  });
  it('an animator selects characters by range and ramps their opacity', () => {
    const animator = {
      s: { t: 0, xe: { k: 0 }, ne: { k: 0 }, a: { k: 100 }, b: 1, rn: 0, sh: 1, r: 1, s: { k: 0 }, e: { k: 50 } },
      a: { o: { a: 0, k: 0 } },
    };
    const a = convertLottie(lottie('AB', {}, [animator]));
    expect(textOf(a.layers[0])!.animators).toHaveLength(1);
    // the first half (the 'A') goes fully transparent, so it isn't emitted; 'B' stays
    const shapes = textShapes(a, a.layers[0], 0);
    expect(shapes).toHaveLength(1);
    expect(xs(shapes)).toEqual([75]);
  });
  it('survives packing to .yggab', () => {
    const animator = { s: { b: 1, sh: 1, r: 1, a: { k: 100 } }, a: { s: { k: [50, 50, 100] } } };
    const a = convertLottie(lottie('AB', {}, [animator]));
    const back = deserialize(packAnimation(a));
    expect(back.glyphs).toHaveLength(2);
    expect(back.fonts[0].family).toBe('Test');
    expect(textOf(back.layers[0])!.documents[0].text).toBe('AB');
    const group = textShapes(back, back.layers[0], 0)[0].item as GroupShapeT;
    expect((group.transform!.scale as StaticVectorT).x).toBe(50);
    expect(((group.transform!.opacity) as StaticScalarT).value).toBe(100);
  });
});

describe('glyph outlines and embedded fonts', () => {
  it('round-trips glyph contours and font bytes through .ygga', () => {
    const a = parseYgga({
      width: 10, height: 10, outPoint: 5,
      fonts: [{ name: 'f', family: 'Test', style: 'Regular', data: 'AAEC', format: 'woff2' }],
      glyphs: [{ ch: 'A', family: 'Test', style: 'Regular', advance: 60, paths: [{ closed: true, points: [[0, 0], [50, 0], [25, -70]] }] }],
      layers: [{ type: 'null' }],
    });
    expect(a.glyphs[0].paths[0].vertices).toHaveLength(18);
    expect(Array.from(a.fonts[0].data)).toEqual([0, 1, 2]);
    const back = parseYgga(JSON.parse(stringifyYgga(a)));
    expect(back.fonts[0].format).toBe(a.fonts[0].format);
    expect(back.glyphs[0].paths[0].closed).toBe(true);
  });
  it('text on a path follows an override of the path at the same frame', () => {
    const j = lottie('A');
    const line = (y: number) => ({ i: [[0, 0], [0, 0]], o: [[0, 0], [0, 0]], v: [[0, y], [90, y]], c: false });
    Object.assign(j.layers[0], { hasMask: true, masksProperties: [{ mode: 'n', pt: { a: 0, k: line(0) }, o: { a: 0, k: 100 } }] });
    (j.layers[0] as unknown as { t: { p: object } }).t.p = { m: 0 };
    const a = convertLottie(j);
    const b = new Bindings(() => a.layers, 30);
    const y = () => ((textShapes(a, a.layers[0], 0, b.version)[0].item as GroupShapeT).transform!.position as StaticVectorT).y;
    const before = y();
    const at = [[0, 50], [90, 50]];
    b.setOverrides({ T: { 'masks/#0.path': () => ({ v: at, i: at, o: at, closed: false }) } });
    b.prepare(a.layers[0], 0);
    expect(y() - before).toBeCloseTo(50);
  });
});
