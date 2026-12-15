import { describe, it, expect } from 'vitest';
import { shapesOf, textOf } from '../layers.js';
import { convertLottie, type LottieAnimation } from '../convert/lottie-converter.js';
import { Bindings, type Overrides } from '../player/bindings.js';
import { transformMatrix } from '../player/render.js';
import { resolveColor, resolveScalar, resolveVector } from '../player/properties.js';
import { parseYgga } from '../ygga/index.js';
import type { FillShapeT, GroupShapeT, LayerT } from '../schema/ygg-animation.js';

const json = (): LottieAnimation =>
  ({
    v: '5.7.0', w: 100, h: 100, fr: 30, ip: 0, op: 30,
    layers: [{
      ty: 4, ind: 1, nm: 'Box', ip: 0, op: 30, st: 0,
      ks: { o: { a: 0, k: 100 }, p: { a: 1, k: [{ t: 0, s: [0, 0, 0], e: [100, 0, 0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }, { t: 30, s: [100, 0, 0] }] } },
      shapes: [{ ty: 'gr', nm: 'Group 1', it: [
        { ty: 'rc', nm: 'Rect 1', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } },
        { ty: 'fl', nm: 'Fill 1', c: { a: 0, k: [0, 0, 1, 1] }, o: { a: 0, k: 100 } },
        { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
      ] }],
    }],
  }) as unknown as LottieAnimation;

function setup() {
  const anim = convertLottie(json());
  const layer = anim.layers[0];
  return { anim, layer, b: new Bindings(() => anim.layers, 30) };
}

const fill = (l: LayerT) => ((shapesOf(l)[0].item as GroupShapeT).shapes[1].item as FillShapeT);

describe('overrides', () => {
  it('a constant replaces the property and clearing puts the keyframes back', () => {
    const { layer, b } = setup();
    b.setOverrides({ Box: { 'transform.opacity': 40 } });
    expect(resolveScalar(layer.transform!.opacityType, layer.transform!.opacity, 0)).toBe(40);
    b.setOverrides(null);
    expect(resolveScalar(layer.transform!.opacityType, layer.transform!.opacity, 0, 100)).toBe(100);
  });
  it('addresses a shape item by name, with a color string', () => {
    const { layer, b } = setup();
    b.setOverrides({ Box: { 'shapes/Group 1/Fill 1.color': '#ff0000' } });
    const f = fill(layer);
    expect(resolveColor(f.colorType, f.color, 0)).toEqual([1, 0, 0, 1]);
  });
  it('by index too', () => {
    const { layer, b } = setup();
    b.setOverrides({ Box: { 'shapes/#0/#1.color': [0, 1, 0] } });
    const f = fill(layer);
    expect(resolveColor(f.colorType, f.color, 0)).toEqual([0, 1, 0, 1]);
  });
  it('a function gets the keyframed value and the frame', () => {
    const { layer, b } = setup();
    b.setOverrides({ Box: { 'transform.position': (base: number[], { frame }) => [base[0] + 5, frame] } });
    expect(b.isDynamic(layer)).toBe(true);
    b.prepare(layer, 15);
    const t = layer.transform!;
    expect(resolveVector(t.positionType, t.position, 15)).toEqual([55, 15]);
    b.prepare(layer, 30);
    expect(resolveVector(t.positionType, t.position, 30)).toEqual([105, 30]);
  });
  it('matches by layer id before name and ignores unknown paths', () => {
    const { layer, b } = setup();
    layer.id = 'hero';
    b.setOverrides({ hero: { 'transform.opacity': 10, 'nope.nothing': 1 }, Box: { 'transform.opacity': 90 } });
    expect(resolveScalar(layer.transform!.opacityType, layer.transform!.opacity, 0)).toBe(10);
  });
  it('replaces the whole set each time', () => {
    const { layer, b } = setup();
    b.setOverrides({ Box: { 'transform.opacity': 40 } });
    b.setOverrides({ Box: { 'shapes/#0/#1.opacity': 20 } });
    expect(resolveScalar(layer.transform!.opacityType, layer.transform!.opacity, 0, 100)).toBe(100);
    expect(resolveScalar(fill(layer).opacityType, fill(layer).opacity, 0)).toBe(20);
  });
  it('text colors take a color string or [r, g, b]', () => {
    const anim = parseYgga({ width: 10, height: 10, outPoint: 10, fonts: [{ name: 'F', family: 'F', style: 'Regular' }], layers: [{ type: 'text', name: 'T', documents: [{ text: 'a', font: 'F', size: 10, fill: '#00ff00' }] }] });
    const own = new Bindings(() => anim.layers, 30);
    const fillOf = () => { const f = textOf(anim.layers[0])!.documents[0].fill!; return [f.r, f.g, f.b]; };
    own.setOverrides({ T: { 'text.fill': '#ff0000' } });
    expect(fillOf()).toEqual([1, 0, 0]);
    own.setOverrides({ T: { 'text.fill': [0, 0, 1] } });
    expect(fillOf()).toEqual([0, 0, 1]);
    own.setOverrides(null);
    expect(fillOf()).toEqual([0, 1, 0]);
  });
  it('once released, values are in the tree only during use()', () => {
    const { layer, b } = setup();
    const opacity = () => resolveScalar(layer.transform!.opacityType, layer.transform!.opacity, 0, 100);
    b.setOverrides({ Box: { 'transform.opacity': 40 } });
    b.release();
    expect(opacity()).toBe(100);
    expect(b.use(opacity)).toBe(40);
    expect(opacity()).toBe(100);
    b.use(() => b.setOverrides({ Box: { 'transform.opacity': 10 } }));
    expect([opacity(), b.use(opacity)]).toEqual([100, 10]);
  });
  it('a property is the same one by name and by index: an override sits on top of its expression', () => {
    const { layer, b } = setup();
    b.setExpression(layer, 'shapes/#0/#1.opacity', () => 50);
    b.setOverrides({ Box: { 'shapes/Group 1/Fill 1.opacity': (v: number) => v / 2 } });
    b.prepare(layer, 0);
    expect(resolveScalar(fill(layer).opacityType, fill(layer).opacity, 0)).toBe(25);
    b.setOverrides(null);
    b.prepare(layer, 0);
    expect(resolveScalar(fill(layer).opacityType, fill(layer).opacity, 0)).toBe(50);
    b.dispose();
    expect(resolveScalar(fill(layer).opacityType, fill(layer).opacity, 0)).toBe(100);
  });
  it('position is one [x, y] or two numbers, whichever the file has', () => {
    const at = (extra: object, overrides: Overrides) => {
      const anim = parseYgga({ width: 10, height: 10, outPoint: 10, layers: [{ type: 'null', name: 'A', ...extra }] });
      const b = new Bindings(() => anim.layers, 30);
      expect(b.setOverrides(overrides)).toEqual([]);
      b.prepare(anim.layers[0], 5);
      const m = transformMatrix(anim.layers[0].transform, 5);
      expect(b.read(anim.layers[0], 'transform.position', 5)).toEqual([m.e, m.f]);
      expect(b.read(anim.layers[0], 'transform.positionY', 5)).toBe(m.f);
      return [m.e, m.f];
    };
    const split = { positionX: 1, positionY: 2 };
    expect(at(split, { A: { 'transform.position': [50, 60] } })).toEqual([50, 60]);
    expect(at(split, { A: { 'transform.position': ([x, y]: number[]) => [y, x] } })).toEqual([2, 1]);
    const joined = { position: { keys: [{ t: 0, v: [0, 0] }, { t: 10, v: [10, 20] }] } };
    expect(at(joined, { A: { 'transform.positionX': 50 } })).toEqual([50, 10]);
    expect(at(joined, { A: { 'transform.positionX': 50, 'transform.positionY': (y: number) => y + 1 } })).toEqual([50, 11]);
  });
});
