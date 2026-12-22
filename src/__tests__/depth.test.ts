import { describe, expect, it } from 'vitest';
import { checkYgga, parseYgga, writeYgga } from '../ygga/index.js';
import { convertLottie, packAnimation } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { cameraOf } from '../layers.js';
import { affineOf, cameraAt, defaultCamera, localMatrix, planeMatrix, projectRect, visiblePart, type Mat3 } from '../player/space.js';
import { Mat2D } from '../player/matrix.js';
import { Feature, ScalarValue, VectorValue } from '../schema/ygg-animation.js';

const camera = { type: 'camera', name: 'cam', zoom: 500, position: [200, 150], positionZ: -500, lookAt: [200, 150] };
const plane = { type: 'solid', name: 'p', width: 100, height: 80, color: '#ff0000', position: [200, 150], threeD: true };
const doc = (layers: object[], precomps?: object[]) => ({ width: 400, height: 300, outPoint: 30, layers, ...(precomps ? { precomps } : {}) });
const errors = (d: object) => checkYgga(d).filter((i) => i.severity !== 'warning').map((i) => i.message);
const warnings = (d: object) => checkYgga(d).filter((i) => i.severity === 'warning').map((i) => i.message);

describe('3D layers and cameras', () => {
  it('survive the binary and the text form, and are listed as a feature', () => {
    const anim = parseYgga(doc([camera, { ...plane, positionZ: 40, rotationY: 30, orientationX: 5 }]));
    expect(anim.requiredFeatures).toEqual([Feature.ThreeD]);
    const back = deserialize(packAnimation(anim));
    expect(cameraOf(back.layers[0])).toBeTruthy();
    expect(back.layers[1].threeD).toBe(true);
    const text = writeYgga(back);
    expect(text.layers[0]).toMatchObject({ type: 'camera', zoom: 500, positionZ: -500, lookAt: [200, 150] });
    expect(text.layers[1]).toMatchObject({ threeD: true, positionZ: 40, rotationY: 30, orientationX: 5 });
    expect(parseYgga(doc([{ ...plane, threeD: false }])).requiredFeatures).toEqual([]);
  });

  const at = (cameraLayer: object, layer: object) => {
    const anim = parseYgga(doc([cameraLayer, layer]));
    const cam = anim.layers[0];
    const view = cameraAt(cameraOf(cam)!, cam.transform, [], 0, 400, 300);
    return planeMatrix(new Mat2D(), view, localMatrix(anim.layers[1].transform, 0));
  };
  const flat = (h: Mat3) => affineOf(h, 1000)!;

  it('leaves a layer at z 0 where it was, with the camera zoom away or with no camera', () => {
    const through = flat(at(camera, plane));
    expect([through.a, through.b, through.c, through.d, through.e, through.f].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0, 1, 200, 150]);
    const anim = parseYgga(doc([plane]));
    const alone = flat(planeMatrix(new Mat2D(), defaultCamera(400, 300), localMatrix(anim.layers[0].transform, 0)));
    expect([alone.a, alone.e, alone.f]).toEqual([1, 200, 150]);
  });

  it('shrinks what is farther and warps what is tilted', () => {
    const far = flat(at(camera, { ...plane, positionZ: 500 }));
    expect(far.a).toBeCloseTo(0.5, 6);
    expect(affineOf(at(camera, { ...plane, rotationY: 45 }), 400)).toBeNull();
    expect(projectRect(at(camera, { ...plane, positionZ: -600 }), 0, 0, 100, 80)).toEqual([]); // behind the viewer
  });

  it('come from Lottie, with z split out of the vectors', () => {
    const k = (v: unknown) => ({ k: v });
    const anim = convertLottie({
      v: '5.7', fr: 30, ip: 0, op: 30, w: 400, h: 300, assets: [],
      layers: [
        { ty: 13, ddd: 1, ind: 1, pe: k(600), ks: { p: k([10, 20, -600]), a: k([30, 40, 50]), or: k([1, 2, 3]), rx: k(4), ry: k(5), rz: k(6) }, ip: 0, op: 30 },
        { ty: 1, ddd: 1, ind: 2, sw: 10, sh: 10, sc: '#fff000', ks: { p: { a: 1, k: [{ t: 0, s: [0, 0, 7], o: { x: [0.1, 0.1, 0.5], y: [0, 0, 0] }, i: { x: [0.9, 0.9, 0.6], y: [1, 1, 1] } }, { t: 20, s: [5, 6, 90] }] }, rz: k(9), rx: k(0), ry: k(12) }, ip: 0, op: 30 },
      ],
    });
    expect(anim.requiredFeatures).toEqual([Feature.ThreeD]);
    const [cam, solid] = writeYgga(anim).layers;
    expect(cam).toMatchObject({ type: 'camera', zoom: 600, positionZ: -600, lookAt: [30, 40], lookAtZ: 50, rotationX: 4, rotationY: 5, rotation: 6, orientationX: 1, orientationY: 2, orientationZ: 3 });
    expect(cameraOf(anim.layers[0])!.lookAtType).toBe(VectorValue.StaticVector);
    expect(anim.layers[0].transform!.anchorType).toBe(VectorValue.NONE);
    expect(solid).toMatchObject({ threeD: true, rotation: 9, rotationY: 12 });
    expect(solid.positionZ.keys.map((key: { t: number; v: number }) => [key.t, key.v])).toEqual([[0, 7], [20, 90]]);
    expect(anim.layers[1].transform!.rotationXType).toBe(ScalarValue.NONE); // 0 costs nothing
  });

  it('are checked', () => {
    expect(errors(doc([camera, plane]))).toEqual([]);
    expect(warnings(doc([camera, plane]))).toEqual([]);
    expect(warnings(doc([{ ...camera, positionZ: 0 }, plane])).join()).toMatch(/negative positionZ/);
    expect(warnings(doc([camera, { ...plane, threeD: false }])).join()).toMatch(/changes nothing/);
    expect(warnings(doc([{ ...plane, threeD: false, rotationY: 20 }])).join()).toMatch(/not "threeD"/);
    const slot = { type: 'slot', name: 'card', width: 10, height: 10, threeD: true };
    expect(errors(doc([camera, slot]))).toEqual([]);
    expect(errors(doc([{ type: 'precomp', refId: 'c' }], [{ id: 'c', layers: [camera, slot] }])).join()).toMatch(/precomp with a camera cannot have a slot/);
  });
});

describe('visiblePart', () => {
  it('is the whole rectangle when all of it is in the picture', () => {
    expect(visiblePart([1, 0, 10, 0, 1, 10, 0, 0, 1], 0, 0, 50, 40, 200, 100)).toEqual({ x: 0, y: 0, w: 50, h: 40 });
  });
  it('stops at the edges of the picture, in the rectangle\'s own units', () => {
    // Twice the size, shifted left: only 20..120 of it lands in 0..200.
    expect(visiblePart([2, 0, -40, 0, 2, 0, 0, 0, 1], 0, 0, 400, 40, 200, 100, 0)).toEqual({ x: 20, y: 0, w: 100, h: 40 });
  });
  it('leaves out what is behind the viewer, and everything when nothing shows', () => {
    const part = visiblePart([1, 0, 0, 0, 1, 0, 0, -0.01, 1], 0, 0, 100, 400, 100, 400, 0)!;
    expect(part.y + part.h).toBeLessThan(100);
    expect(visiblePart([1, 0, 900, 0, 1, 0, 0, 0, 1], 0, 0, 50, 50, 200, 100)).toBeNull();
  });
});
