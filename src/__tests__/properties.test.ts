import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { convertLottie } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { mergeGradientStops, resolveScalar, resolveVector, resolveColor } from '../player/properties.js';
import { cubicLength, cubicPoint, cubicTAtLength, type Cubic } from '../player/geometry.js';
import type { GroupShapeT, GradientFillShapeT, FillShapeT, TransformT } from '../schema/ygg-animation.js';
import { ShapeType } from '../schema/ygg-animation.js';

const ease = { o: { x: [0.333], y: [0] }, i: { x: [0.667], y: [1] } };

/** Convert a one-layer animation whose layer transform is `ks`, and return that transform. */
function transformOf(ks: unknown): TransformT {
  const anim = convertLottie({ w: 100, h: 100, fr: 30, ip: 0, op: 60, layers: [{ ty: 3, ind: 1, ip: 0, op: 60, ks } as never] });
  return anim.layers[0].transform!;
}

describe('keyframes', () => {
  it('holds a value until the next keyframe', () => {
    const t = transformOf({ o: { a: 1, k: [{ t: 0, s: [100], h: 1 }, { t: 30, s: [0], ...ease }, { t: 60, s: [50] }] } });
    expect(resolveScalar(t.opacityType, t.opacity, 0)).toBe(100);
    expect(resolveScalar(t.opacityType, t.opacity, 29.99)).toBe(100);
    expect(resolveScalar(t.opacityType, t.opacity, 30)).toBe(0);
    expect(resolveScalar(t.opacityType, t.opacity, 45)).toBeCloseTo(25, 0);
  });

  it('clamps before the first and after the last keyframe', () => {
    const t = transformOf({ r: { a: 1, k: [{ t: 10, s: [20], ...ease }, { t: 20, s: [40] }] } });
    expect(resolveScalar(t.rotationType, t.rotation, 0)).toBe(20);
    expect(resolveScalar(t.rotationType, t.rotation, 99)).toBe(40);
  });

  it('reads the legacy s / e format, including a final keyframe without a value', () => {
    const t = transformOf({ p: { a: 1, k: [{ t: 0, s: [0, 0], e: [100, 50], ...ease }, { t: 30 }] } });
    expect(resolveVector(t.positionType, t.position, 30)).toEqual([100, 50]);
    expect(resolveVector(t.positionType, t.position, 60)).toEqual([100, 50]);
  });

  it('eases each axis separately when the source does', () => {
    const t = transformOf({ p: { a: 1, k: [{ t: 0, s: [0, 0], o: { x: [0, 0.9], y: [0, 0] }, i: { x: [1, 0.1], y: [1, 1] } }, { t: 10, s: [100, 100] }] } });
    const [x, y] = resolveVector(t.positionType, t.position, 2.5);
    expect(x).toBeCloseTo(25, 6); // linear
    expect(y).toBeLessThan(10); // strong ease-in: well behind x a quarter of the way in
  });

  it('follows a motion path at constant speed, with both tangents from the first keyframe', () => {
    const s = [0, 0];
    const e = [100, 0];
    const to = [0, -80];
    const ti = [0, -80];
    const t = transformOf({ p: { a: 1, k: [{ t: 0, s, to, ti, o: { x: [0], y: [0] }, i: { x: [1], y: [1] } }, { t: 10, s: e, to: [0, 0], ti: [0, 0] }] } });
    const curve: Cubic = [0, 0, 0, -80, 100, -80, 100, 0];
    const len = cubicLength(curve);
    for (const f of [2.5, 5, 7.5]) {
      const want = cubicPoint(curve, cubicTAtLength(curve, (f / 10) * len, len));
      const got = resolveVector(t.positionType, t.position, f);
      expect(got[0]).toBeCloseTo(want[0], 6);
      expect(got[1]).toBeCloseTo(want[1], 6);
    }
    // Halfway along this symmetric arch is its apex.
    expect(resolveVector(t.positionType, t.position, 5)[1]).toBeCloseTo(-60, 4);
  });

  it('holds colors and interpolates them', () => {
    const anim = convertLottie({
      w: 10, h: 10, fr: 30, ip: 0, op: 30,
      layers: [{ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes: [{ ty: 'fl', c: { a: 1, k: [{ t: 0, s: [1, 0, 0, 1], h: 1 }, { t: 10, s: [0, 0, 1, 1], ...ease }, { t: 20, s: [0, 1, 0, 1] }] }, o: { a: 0, k: 100 } }] } as never],
    });
    const f = anim.layers[0].shapes[0].item as FillShapeT;
    expect(resolveColor(f.colorType, f.color, 5)).toEqual([1, 0, 0, 1]);
    expect(resolveColor(f.colorType, f.color, 20)).toEqual([0, 1, 0, 1]);
  });
});

describe('gradients', () => {
  it('merges opacity stops at their own positions', () => {
    // Colors red -> blue at 0 / 1; opacity 1 at 0, 0 at 0.5, 1 at 1.
    const merged = mergeGradientStops([0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0.5, 0, 1, 1], 2);
    expect(merged.map((s) => s[0])).toEqual([0, 0.5, 1]);
    expect(merged[1]).toEqual([0.5, 0.5, 0, 0.5, 0]);
  });

  it('keeps animated gradient stops', () => {
    const anim = convertLottie({
      w: 10, h: 10, fr: 30, ip: 0, op: 30,
      layers: [{ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes: [{ ty: 'gr', it: [{ ty: 'gf', t: 1, s: { a: 0, k: [0, 0] }, e: { a: 0, k: [10, 0] }, o: { a: 0, k: 100 }, g: { p: 2, k: { a: 1, k: [{ t: 0, s: [0, 1, 0, 0, 1, 0, 0, 1], ...ease }, { t: 20, s: [0, 0, 1, 0, 1, 1, 0, 0] }] } } }, { ty: 'tr' }] }] } as never],
    });
    const gf = (anim.layers[0].shapes[0].item as GroupShapeT).shapes[0].item as GradientFillShapeT;
    expect(gf.rawStopsKeyframes).toHaveLength(2);
    expect(gf.colorStopCount).toBe(2);
  });
});

describe('old Lottie exports (lottie-web upgrades them before rendering)', () => {
  const layer = (shapes: unknown[], extra: object = {}) => ({ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes, ...extra }) as never;
  const rect = { ty: 'sh', closed: true, ks: { k: { i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]], v: [[0, 0], [10, 0], [10, 10]] } } };

  it('scales 0-255 colors before 4.1.9, and only then', () => {
    const fill = (v: string) => (convertLottie({ v, w: 10, h: 10, fr: 30, ip: 0, op: 30, layers: [layer([{ ty: 'fl', c: { k: [255, 0, 51, 255] }, o: { k: 100 } }])] }).layers[0].shapes[0].item as FillShapeT);
    const old = fill('4.0.0');
    expect(resolveColor(old.colorType, old.color, 0)).toEqual([1, 0, 0.2, 1]);
    const cur = fill('5.1.6');
    expect(resolveColor(cur.colorType, cur.color, 0)).toEqual([255, 0, 51, 255]);
  });

  it('scales animated 0-255 colors too', () => {
    const anim = convertLottie({ v: '3.1.6', w: 10, h: 10, fr: 30, ip: 0, op: 30, layers: [layer([{ ty: 'fl', c: { a: 1, k: [{ t: 0, s: [255, 0, 0, 255], h: 1 }, { t: 10, s: [0, 255, 0, 255] }] }, o: { k: 100 } }])] });
    const f = anim.layers[0].shapes[0].item as FillShapeT;
    expect(resolveColor(f.colorType, f.color, 5)).toEqual([1, 0, 0, 1]);
  });

  it('takes the closed flag from the shape before 4.4.18', () => {
    const closed = (v: string) => {
      const src = { v, w: 10, h: 10, fr: 30, ip: 0, op: 30, layers: [layer([rect])] };
      const before = JSON.stringify(src);
      const p = convertLottie(src).layers[0].shapes[0].item as { path?: { closed?: boolean } };
      expect(JSON.stringify(src)).toBe(before); // the caller's object is not modified
      return p;
    };
    expect(JSON.stringify(closed('4.0.0'))).toContain('true');
    expect(JSON.stringify(closed('5.1.6'))).not.toContain('"closed":true');
  });
});

describe('legacy files', () => {
  const fixtures = path.resolve(__dirname, 'fixtures');

  it('still decodes .yggab written before the format additions', () => {
    for (const name of ['legacy-shapes.yggab', 'legacy-gradients.yggab']) {
      const anim = deserialize(new Uint8Array(fs.readFileSync(path.join(fixtures, name))));
      expect(anim.layers.length).toBeGreaterThan(0);
      for (const layer of anim.layers) {
        // New fields read back as their defaults.
        expect(layer.timeStretch).toBe(1);
        expect(layer.matteParent).toBe(-1);
        expect(layer.hidden).toBe(false);
      }
    }
  });

  it('keeps old pre-merged gradient stops readable', () => {
    const anim = deserialize(new Uint8Array(fs.readFileSync(path.join(fixtures, 'legacy-gradients.yggab'))));
    const find = (shapes: { type: number; item: unknown }[]): GradientFillShapeT | null => {
      for (const s of shapes) {
        if (s.type === ShapeType.GradientFill) return s.item as GradientFillShapeT;
        if (s.type === ShapeType.Group) {
          const g = find((s.item as GroupShapeT).shapes);
          if (g) return g;
        }
      }
      return null;
    };
    const gf = anim.layers.map((l) => find(l.shapes)).find(Boolean)!;
    expect(gf.colorStopCount).toBe(0);
    expect(gf.stops.length % 5).toBe(0);
    expect(gf.stops.length).toBeGreaterThan(0);
  });
});
