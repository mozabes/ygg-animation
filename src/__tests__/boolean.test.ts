import { describe, expect, it } from 'vitest';
import { combinePaths, combineRings, type BooleanOp } from '../player/boolean.js';
import { ellipsePath, rectPath, type Pt } from '../player/geometry.js';

const OPS: BooleanOp[] = ['add', 'subtract', 'intersect', 'exclude'];
const square = (x: number, y: number, w: number, h = w): Pt[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** Nonzero winding of a point in a set of rings. */
function winding(rings: Pt[][], x: number, y: number): number {
  let w = 0;
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      if (a[1] <= y === b[1] <= y) continue;
      if (a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) > x) w += b[1] > a[1] ? 1 : -1;
    }
  }
  return w;
}

const expected = (operands: Pt[][][], op: BooleanOp, x: number, y: number) => {
  const inside = operands.map((o) => winding(o, x, y) !== 0);
  if (op === 'add') return inside.some(Boolean);
  if (op === 'subtract') return inside[0] && !inside.slice(1).some(Boolean);
  if (op === 'intersect') return inside.every(Boolean);
  return inside.filter(Boolean).length % 2 === 1;
};

/** Distance from a point to the nearest input edge. */
const clearance = (operands: Pt[][][], x: number, y: number) =>
  Math.min(...operands.flat().flatMap((r) => r.map((a, i) => {
    const b = r[(i + 1) % r.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
  })));

/** Sample all over: the result must agree with the rule, except within rounding of an edge. */
function mismatches(operands: Pt[][][], op: BooleanOp, size: number): number {
  const result = combineRings(operands, op);
  let bad = 0;
  for (let x = 0.2371; x < size; x += 0.5) {
    for (let y = 0.1093; y < size; y += 0.5) {
      if ((winding(result, x, y) !== 0) !== expected(operands, op, x, y) && clearance(operands, x, y) > 0.005) bad++;
    }
  }
  return bad;
}

const area = (rings: Pt[][]) =>
  Math.abs(rings.reduce((sum, r) => sum + r.reduce((s, a, i) => s + a[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * a[1], 0) / 2, 0));

describe('merge paths booleans', () => {
  it('combines two overlapping squares', () => {
    const operands = [[square(0, 0, 10)], [square(5, 5, 10)]];
    expect(area(combineRings(operands, 'add'))).toBeCloseTo(175);
    expect(area(combineRings(operands, 'subtract'))).toBeCloseTo(75);
    expect(area(combineRings(operands, 'intersect'))).toBeCloseTo(25);
    expect(area(combineRings(operands, 'exclude'))).toBeCloseTo(150);
  });

  it.each([
    ['identical', square(0, 0, 8), square(0, 0, 8)],
    ['sharing a whole edge', square(0, 0, 4), square(4, 0, 4)],
    ['sharing part of an edge', square(0, 0, 4, 8), square(4, 2, 4, 3)],
    ['touching at a corner', square(0, 0, 4), square(4, 4, 4)],
    ['nested', square(0, 0, 10), square(3, 3, 3)],
    ['nested against an edge', square(0, 0, 10), square(0, 3, 3)],
    ['opposite directions', square(0, 0, 8), square(2, 2, 8).reverse()],
    ['apart', square(0, 0, 3), square(6, 6, 3)],
  ])('handles squares %s', (_, a, b) => {
    for (const op of OPS) expect(mismatches([[a], [b]], op, 14), op).toBe(0);
  });

  it('agrees with the rule on random rectangles on a coarse grid, where edges often coincide', () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let round = 0; round < 300; round++) {
      const operands = Array.from({ length: 2 + random(3) }, () => [square(random(7), random(7), 1 + random(5), 1 + random(5))]);
      for (const op of OPS) expect(mismatches(operands, op, 12), `round ${round} ${op} ${JSON.stringify(operands)}`).toBe(0);
    }
  });

  it('agrees with the rule on random triangles', () => {
    let seed = 11;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let round = 0; round < 1500; round++) {
      const triangle = (): Pt[] => [[random(11), random(11)], [random(11), random(11)], [random(11), random(11)]];
      const operands = [[triangle()], [triangle()], [triangle()]];
      for (const op of OPS) expect(mismatches(operands, op, 11), `round ${round} ${op} ${JSON.stringify(operands)}`).toBe(0);
    }
  });

  it('works on curves: a ring is one circle subtracted from another', () => {
    const result = combinePaths([[ellipsePath(0, 0, 100, 100, 1)], [ellipsePath(0, 0, 50, 50, 1)]], 'subtract');
    expect(result).toHaveLength(2);
    expect(Math.abs(area(result.map((p) => p.v)) - Math.PI * (2500 - 625))).toBeLessThan(15);
  });

  it('cuts a corner out of a rectangle as one outline', () => {
    const result = combinePaths([[rectPath(0, 0, 20, 20, 0, 1)], [rectPath(10, 10, 20, 20, 0, 1)]], 'subtract');
    expect(result).toHaveLength(1);
    expect(result[0].v).toHaveLength(6);
  });
});
