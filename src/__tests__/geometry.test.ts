import { describe, it, expect } from 'vitest';
import {
  cubicLength,
  cubicPoint,
  cubicTAtLength,
  contourLengths,
  ellipsePath,
  polystarPath,
  rectPath,
  roundCorners,
  trimShapes,
  trimWindow,
  type Cubic,
  type SubPath,
} from '../player/geometry.js';
import { Mat2D } from '../player/matrix.js';

const square = (x: number, y: number, s: number): SubPath => ({
  v: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]],
  i: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]],
  o: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]],
  closed: true,
});

const totalLength = (paths: SubPath[]) => paths.reduce((sum, p) => sum + contourLengths(p).total, 0);

describe('bezier arc length', () => {
  it('measures a straight cubic exactly', () => {
    const c: Cubic = [0, 0, 10, 0, 20, 0, 30, 40];
    const line: Cubic = [0, 0, 10, 0, 20, 0, 30, 0];
    expect(cubicLength(line)).toBeCloseTo(30, 9);
    expect(cubicLength(c)).toBeGreaterThan(50);
  });

  it('measures a Lottie circle to within its kappa approximation', () => {
    const r = 100;
    const len = contourLengths(ellipsePath(0, 0, 2 * r, 2 * r, 1)).total;
    expect(Math.abs(len - 2 * Math.PI * r) / (2 * Math.PI * r)).toBeLessThan(0.001);
  });

  it('inverts arc length to a parameter', () => {
    const c: Cubic = [0, 0, 0, 100, 100, 100, 100, 0];
    const total = cubicLength(c);
    const t = cubicTAtLength(c, total / 2, total);
    expect(cubicLength(c, 0, t)).toBeCloseTo(total / 2, 6);
    expect(cubicPoint(c, t)[0]).toBeCloseTo(50, 6); // symmetric curve: halfway is the middle
  });
});

describe('trim paths', () => {
  it('normalizes the window like lottie-web (clamp, offset, swap)', () => {
    const near = (w: { s: number; e: number }, s: number, e: number) => {
      expect(w.s).toBeCloseTo(s, 9);
      expect(w.e).toBeCloseTo(e, 9);
    };
    near(trimWindow(0, 50, 0), 0, 0.5);
    near(trimWindow(80, 20, 0), 0.2, 0.8);
    near(trimWindow(10, 40, 360 + 90), 0.35, 0.65);
    near(trimWindow(-20, 150, 0), 0, 1);
  });

  it('cuts exactly at the requested length', () => {
    const [out] = trimShapes([[square(0, 0, 100)]], 0, 25, 0, false);
    expect(out).toHaveLength(1);
    expect(out[0].closed).toBe(false);
    expect(out[0].v[0]).toEqual([0, 0]);
    expect(out[0].v[out[0].v.length - 1][0]).toBeCloseTo(100, 9);
    expect(totalLength(out)).toBeCloseTo(100, 6);
  });

  it('cuts mid-curve without approximation', () => {
    const circle = ellipsePath(0, 0, 200, 200, 1);
    const full = contourLengths(circle).total;
    const [out] = trimShapes([[circle]], 10, 47, 0, false);
    expect(totalLength(out)).toBeCloseTo(full * 0.37, 6);
  });

  it('wraps past the start of a closed shape as one continuous piece', () => {
    const [out] = trimShapes([[square(0, 0, 100)]], 80, 100, 36, false); // 0.9..1.1
    expect(out).toHaveLength(1);
    expect(totalLength(out)).toBeCloseTo(80, 6);
    expect(out[0].v.some((p) => p[0] === 0 && p[1] === 0)).toBe(true); // passes through the start
  });

  it('keeps a fully covered closed contour closed', () => {
    const [out] = trimShapes([[square(0, 0, 100), square(200, 0, 100)]], 0, 50, 0, false);
    expect(out).toHaveLength(1);
    expect(out[0].closed).toBe(true);
  });

  it('trims shapes one after another in "individually" mode', () => {
    // lottie-web order: the window starts at the last entry.
    const shapes = [[square(0, 0, 100)], [square(200, 0, 100)]];
    const [a, b] = trimShapes(shapes, 0, 50, 0, true);
    expect(totalLength(b)).toBeCloseTo(400, 6);
    expect(a).toHaveLength(0);
    const [a2, b2] = trimShapes(shapes, 0, 50, 0, false);
    expect(totalLength(a2)).toBeCloseTo(200, 6);
    expect(totalLength(b2)).toBeCloseTo(200, 6);
  });

  it('returns nothing for an empty window and everything for a full one', () => {
    const shapes = [[square(0, 0, 100)]];
    expect(trimShapes(shapes, 30, 30, 0, false)).toEqual([[]]);
    expect(trimShapes(shapes, 0, 100, 0, false)).toBe(shapes);
  });
});

describe('shape outlines', () => {
  it('builds rectangles like lottie-web, direction deciding the start and winding', () => {
    const cw = rectPath(0, 0, 100, 50, 0, 1);
    const ccw = rectPath(0, 0, 100, 50, 0, 3);
    expect(cw.v[0]).toEqual([50, -25]);
    expect(cw.v[1]).toEqual([50, 25]); // clockwise: down the right side first
    expect(ccw.v[1]).toEqual([-50, -25]); // counter-clockwise: along the top first
    expect(rectPath(0, 0, 100, 50, 10, 1).v).toHaveLength(8);
  });

  it('clamps rectangle roundness to half the shorter side', () => {
    const p = rectPath(0, 0, 100, 40, 999, 1);
    expect(p.v[0]).toEqual([50, 0]);
  });

  it('builds stars and polygons', () => {
    expect(polystarPath(true, 0, 0, 5, 0, 40, 0, 20, 0, 1).v).toHaveLength(10);
    const hex = polystarPath(false, 0, 0, 6, 0, 40, 0, 0, 0, 1);
    expect(hex.v).toHaveLength(6);
    expect(hex.v[0][0]).toBeCloseTo(0, 9); // first point straight up
    expect(hex.v[0][1]).toBeCloseTo(-40, 9);
  });

  it('rounds only sharp corners', () => {
    const r = roundCorners(square(0, 0, 100), 10);
    expect(r.v).toHaveLength(8);
    expect(r.v[0]).toEqual([0, 10]);
    expect(r.v[1]).toEqual([10, 0]);
    const smooth = ellipsePath(0, 0, 100, 100, 1);
    expect(roundCorners(smooth, 10).v).toHaveLength(4);
  });
});

describe('matrix', () => {
  it('composes like the canvas API and inverts', () => {
    const m = new Mat2D().translate(10, 20).rotate(Math.PI / 2).scale(2, 3);
    const [x, y] = m.apply(1, 1);
    expect(x).toBeCloseTo(10 - 3, 9);
    expect(y).toBeCloseTo(20 + 2, 9);
    const inv = m.invert()!;
    const [bx, by] = inv.apply(x, y);
    expect(bx).toBeCloseTo(1, 9);
    expect(by).toBeCloseTo(1, 9);
  });
});
