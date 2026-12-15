import { describe, expect, it } from 'vitest';
import { shapesOf } from '../layers.js';
import { convertLottie } from '../convert/lottie-converter.js';
import { Feature } from '../schema/ygg-animation.js';
import { assignUids, checkSupported, FORMAT_VERSION, quantizePaths } from '../format.js';
import { parseYgga } from '../ygga/index.js';
import { bakeExpressions } from '../player/bake.js';

const doc = {
  width: 50, height: 50, outPoint: 30,
  layers: [
    { type: 'shape', name: 'a', masks: [{ path: { closed: true, points: [[0, 0], [10, 0], [10, 10]] } }], shapes: [{ type: 'group', shapes: [{ type: 'ellipse', size: [4, 4] }, { type: 'fill', color: '#fff' }] }] },
    { type: 'null', name: 'b' },
  ],
};

describe('path precision', () => {
  it('rounds coordinates to 1/64 and leaves everything else alone', () => {
    const a = parseYgga({ width: 9, height: 9, outPoint: 9, layers: [{ type: 'null', masks: [{ path: { closed: true, points: [[0.1, 1.3333], [2, 3], [4, 5]] } }] }] });
    quantizePaths(a);
    const v = (a.layers[0].masks[0].path as any).vertices as number[];
    expect(v[0]).toBe(Math.round(0.1 * 64) / 64);
    expect(v[1]).toBe(Math.round(1.3333 * 64) / 64);
    expect(v[6]).toBe(2);
  });
});

describe('file facts', () => {
  it('leaves ids unset until a tool asks for them', () => {
    expect(parseYgga(doc).layers[0].uid).toBe(0);
  });

  it('gives every layer, mask and shape a unique id, in document order', () => {
    const a = assignUids(parseYgga(doc));
    const g = shapesOf(a.layers[0])[0];
    const inner = (g.item as unknown as { shapes: { uid: number }[] }).shapes;
    const ids = [a.layers[0].uid, a.layers[0].masks[0].uid, g.uid, inner[0].uid, inner[1].uid, a.layers[1].uid];
    expect(ids.every((n) => n > 0)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort((x, y) => x - y));
  });

  it('keeps ids that are already set and unique', () => {
    const a = parseYgga(doc);
    a.layers[1].uid = 99;
    assignUids(a);
    const again = convertLottie({ w: 1, h: 1, fr: 30, ip: 0, op: 1, layers: [] });
    expect(again.formatVersion).toBe(FORMAT_VERSION);
    expect(a.layers[1].uid).toBe(99);
  });

  it('lists the features a file needs, and bakes them away', () => {
    const withExpr = parseYgga({ ...doc, layers: [{ type: 'null', name: 'x', expressions: [{ path: 'transform.rotation', source: 'time * 10' }] }] });
    expect(withExpr.requiredFeatures).toEqual([Feature.Expressions]);
    bakeExpressions(withExpr);
    expect(withExpr.requiredFeatures).toEqual([]);
    expect(withExpr.expressionsBaked).toBe(true);
  });

  it('refuses a file that needs a feature this build lacks', () => {
    const a = parseYgga(doc);
    a.requiredFeatures = [99 as Feature];
    expect(() => checkSupported(a)).toThrow(/feature this player does not have/);
    a.requiredFeatures = [];
    a.formatVersion = FORMAT_VERSION + 1;
    expect(() => checkSupported(a)).toThrow(/format version/);
  });
});

describe('a precomp that contains itself', () => {
  it('is refused with a message, not drawn for ever', () => {
    const solid = { type: 'solid', width: 5, height: 5, color: '#ff0000' };
    const anim = parseYgga({ width: 10, height: 10, outPoint: 10, precomps: [{ id: 'a', layers: [solid] }, { id: 'b', layers: [solid] }], layers: [{ type: 'precomp', refId: 'a' }, { type: 'precomp', refId: 'b' }] });
    expect(() => checkSupported(anim)).not.toThrow();
    anim.precomps[0].layers.push(anim.layers[1]);
    expect(() => checkSupported(anim)).not.toThrow(); // a holds b, which the main composition shows too
    anim.precomps[1].layers.push(anim.layers[0]);
    expect(() => checkSupported(anim)).toThrow('Precomp "a" contains itself');
  });
});
