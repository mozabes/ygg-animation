import { describe, expect, it } from 'vitest';
import { checkYgga, parseYgga, writeYgga } from '../ygga/index.js';
import { packAnimation } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { slotKey, slotOf } from '../layers.js';
import { unhostedSlots } from '../player/stage.js';
import { Feature } from '../schema/ygg-animation.js';

const slot = { type: 'slot', name: 'card', width: 80, height: 40, position: [10, 20] };
const doc = (...layers: object[]) => ({ width: 200, height: 100, outPoint: 30, layers });
const errors = (d: object) => checkYgga(d).filter((i) => i.severity !== 'warning').map((i) => i.message);
const warnings = (d: object) => checkYgga(d).filter((i) => i.severity === 'warning').map((i) => i.message);

describe('slot layers', () => {
  it('survive the binary and the text form, and are listed as a feature', () => {
    const anim = parseYgga(doc(slot));
    expect(anim.requiredFeatures).toEqual([Feature.Slots]);
    const back = deserialize(packAnimation(anim));
    expect(slotOf(back.layers[0])).toMatchObject({ width: 80, height: 40 });
    expect(unhostedSlots(back)).toEqual([{ kind: 'element', name: 'card', path: 'card', width: 80, height: 40, element: null }]);
    expect(writeYgga(back)).toMatchObject({ layers: [{ type: 'slot', width: 80, height: 40 }] });
  });

  it('say when they are for WebGPU', () => {
    const anim = deserialize(packAnimation(parseYgga(doc({ ...slot, kind: 'gpu' }))));
    expect(anim.requiredFeatures).toEqual([Feature.Slots]);
    expect(unhostedSlots(anim)[0].kind).toBe('gpu');
    expect(writeYgga(anim)).toMatchObject({ layers: [{ type: 'slot', kind: 'gpu' }] });
  });

  it('are addressed by id, else name', () => {
    expect(slotKey(parseYgga(doc({ ...slot, id: 'chart' })).layers[0])).toBe('chart');
    expect(slotKey(parseYgga(doc(slot)).layers[0])).toBe('card');
  });

  it('report what a slot cannot be or do', () => {
    expect(errors(doc(slot))).toEqual([]);
    expect(errors(doc({ type: 'slot', width: 80, height: 40 }))[0]).toMatch(/needs an "id" or "name"/);
    expect(errors(doc(slot, slot)).join()).toMatch(/two slots are called "card"/);
    expect(errors(doc({ ...slot, width: 0 }))[0]).toMatch(/width and a height/);
    expect(errors(doc({ ...slot, blendMode: 'multiply' }))[0]).toMatch(/blend mode/);
    expect(errors(doc({ ...slot, masks: [{ path: { closed: true, points: [[0, 0], [1, 0], [1, 1]] } }] }))[0]).toMatch(/masks/);
    expect(errors(doc(slot, { type: 'solid', width: 5, height: 5, color: '#fff', matteType: 'alpha' })).join()).toMatch(/slot cannot be a matte source/);
  });

  it('may be in precomps at any depth, listed once for each use', () => {
    const nested = {
      ...doc({ type: 'precomp', name: 'left', refId: 'outer' }, { type: 'precomp', id: 'right', refId: 'outer' }),
      precomps: [
        { id: 'outer', layers: [{ type: 'precomp', name: 'mid', refId: 'inner' }] },
        { id: 'inner', layers: [slot] },
      ],
    };
    expect(errors(nested)).toEqual([]);
    const anim = deserialize(packAnimation(parseYgga(nested)));
    expect(anim.requiredFeatures).toEqual([Feature.Slots]);
    expect(unhostedSlots(anim).map((s) => s.path)).toEqual(['right/mid/card', 'left/mid/card']);
  });

  it('keep masks and mattes off a precomp that has one inside', () => {
    const with_ = (layer: object) => ({ ...doc({ type: 'precomp', refId: 'p', ...layer }), precomps: [{ id: 'p', layers: [slot] }] });
    expect(errors(with_({ masks: [{ path: { closed: true, points: [[0, 0], [1, 0], [1, 1]] } }] }))[0]).toMatch(/precomp with a slot inside cannot have masks/);
    expect(errors(with_({ isMatteSource: true }))[0]).toMatch(/cannot be a matte source/);
    expect(errors(with_({ blendMode: 'multiply' }))).toEqual([]);
  });

  it('warn that a blended layer above a slot cannot blend through it', () => {
    const blended = { type: 'solid', width: 5, height: 5, color: '#fff', blendMode: 'screen' };
    expect(warnings(doc(blended, slot))[0]).toMatch(/above a slot/);
    expect(warnings(doc(slot, blended))).toEqual([]);
  });
});
