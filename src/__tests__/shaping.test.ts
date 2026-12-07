import { describe, expect, it } from 'vitest';
import { checkYgga, parseYgga, stringifyYgga } from '../ygga/index.js';
import { Feature, ShapeItem } from '../schema/ygg-animation.js';
import { packAnimation } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { shapesOf, textOf } from '../layers.js';

const file = (layer: object) => JSON.stringify({ width: 100, height: 100, outPoint: 10, layers: [layer] });
const shapes = (...items: object[]) => file({ type: 'shape', shapes: [{ type: 'rect', size: [10, 10] }, ...items, { type: 'fill', color: '#fff' }] });

describe('shaping features', () => {
  it('reads every new modifier from text and keeps it through the binary and back', () => {
    const source = shapes(
      { type: 'zigZag', size: 6, ridges: 4, point: 'smooth' },
      { type: 'offsetPath', amount: 8, join: 'round' },
      { type: 'puckerBloat', amount: 40 },
      { type: 'twist', angle: 90, center: [1, 2] },
      { type: 'mergePaths', mode: 'subtract' },
    );
    const anim = deserialize(packAnimation(parseYgga(source)));
    const kinds = [ShapeItem.ZigZagShape, ShapeItem.OffsetPathShape, ShapeItem.PuckerBloatShape, ShapeItem.TwistShape, ShapeItem.MergePathsShape];
    expect(shapesOf(anim.layers[0]).map((s) => s.itemType).slice(1, -1)).toEqual(kinds);
    expect(parseYgga(stringifyYgga(anim))).toEqual(parseYgga(source));
  });

  it('marks files that need them, and only those', () => {
    expect(parseYgga(shapes()).requiredFeatures).toEqual([]);
    expect(parseYgga(shapes({ type: 'twist', angle: 1 })).requiredFeatures).toEqual([Feature.Shaping]);
    const feathered = file({ type: 'solid', color: '#fff', width: 10, height: 10, masks: [{ path: { closed: true, points: [[0, 0], [5, 0], [5, 5]] }, feather: [4, 4] }] });
    expect(checkYgga(feathered)).toEqual([]);
    expect(parseYgga(feathered).requiredFeatures).toEqual([Feature.Shaping]);
  });

  it('keeps box text and a text path, and names a mask that is not there', () => {
    const text = (extra: object, doc: object = {}) => file({ type: 'text', documents: [{ text: 'hi', size: 10, ...doc }], ...extra });
    const boxed = parseYgga(text({}, { boxSize: [50, 20], boxPosition: [1, 2] }));
    expect(textOf(deserialize(packAnimation(boxed)).layers[0])!.documents[0].boxSize).toEqual([50, 20]);
    expect(boxed.requiredFeatures).toContain(Feature.Shaping);
    expect(checkYgga(text({ path: { mask: 0 } })).map((i) => i.message).join()).toContain('no masks');
    expect(checkYgga(text({}, { boxSize: [50] })).map((i) => i.message).join()).toContain('two numbers');
  });
});
