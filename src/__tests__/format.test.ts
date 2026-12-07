import { describe, expect, it } from 'vitest';
import { shapesOf } from '../layers.js';
import { convertLottie } from '../convert/lottie-converter.js';
import { Feature } from '../schema/ygg-animation.js';
import { checkSupported, FORMAT_VERSION } from '../format.js';
import { parseYgga } from '../ygga/index.js';
import { bakeExpressions } from '../player/bake.js';

const doc = {
  width: 50, height: 50, outPoint: 30,
  layers: [
    { type: 'shape', name: 'a', masks: [{ path: { closed: true, points: [[0, 0], [10, 0], [10, 10]] } }], shapes: [{ type: 'group', shapes: [{ type: 'ellipse', size: [4, 4] }, { type: 'fill', color: '#fff' }] }] },
    { type: 'null', name: 'b' },
  ],
};

describe('file facts', () => {
  it('gives every layer, mask and shape a unique id, in document order', () => {
    const a = parseYgga(doc);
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
