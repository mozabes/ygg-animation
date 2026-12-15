import { convertLottie } from '../convert/lottie-converter.js';
import { describe, it, expect } from 'vitest';
import { precompOf, shapesOf } from '../layers.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as flatbuffers from 'flatbuffers';
import { convertLottieToYgganim } from '../convert/lottie-converter.js';
import { Animation } from '../schema/ygg-animation/animation.js';
import type {
  AnimationT,
  LayerT,
  ShapeT,
  GroupShapeT,
  RectShapeT,
  EllipseShapeT,
  PathShapeT,
  FillShapeT,
  StrokeShapeT,
  GradientFillShapeT,
  TrimShapeT,
  TransformT,
  StaticScalarT,
  AnimatedScalarT,
  StaticVectorT,
  AnimatedVectorT,
  StaticColorT,
  MaskT,
  StaticPathT,
} from '../schema/ygg-animation.js';
import { ShapeItem, LayerContent, ScalarValue, VectorValue, ColorValue, PathValue, GradientType, MaskMode, FillRule, LineCap, LineJoin, BlendMode } from '../schema/ygg-animation.js';

// ─── Helpers ────────────────────────────────────────────────────────────

const samplesDir = path.resolve(__dirname, '../../samples');

function loadSample(name: string): unknown {
  const filePath = path.join(samplesDir, name);
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function roundTrip(json: unknown): AnimationT {
  const binary = convertLottieToYgganim(json as never);
  const buf = new flatbuffers.ByteBuffer(binary);
  expect(Animation.bufferHasIdentifier(buf)).toBe(true);
  return Animation.getRootAsAnimation(buf).unpack();
}

// ─── Sample file integration tests ──────────────────────────────────────

describe('convertLottieToYgganim — sample round-trip', () => {
  it('converts shapes.json and produces valid binary', () => {
    const anim = roundTrip(loadSample('shapes.json'));
    expect(anim.width).toBe(150);
    expect(anim.height).toBe(250);
    expect(anim.frameRate).toBeCloseTo(29.97, 1);
    expect(anim.inPoint).toBe(0);
    expect(anim.outPoint).toBeCloseTo(61, 0);
    expect(anim.layers.length).toBeGreaterThan(0);
  });

  it('converts gradients.json', () => {
    const anim = roundTrip(loadSample('gradients.json'));
    expect(anim.layers.length).toBeGreaterThan(0);
    // Find a gradient fill shape
    const shapes = flattenShapes(anim);
    const gradFill = shapes.find((s) => s.itemType === ShapeItem.GradientFillShape);
    expect(gradFill).toBeDefined();
    const gf = gradFill!.item as GradientFillShapeT;
    expect(gf.stops!.colors.length).toBeGreaterThan(0);
  });

  it('converts masks.json', () => {
    const anim = roundTrip(loadSample('masks.json'));
    // Find layers with masks
    const layersWithMasks = anim.layers.filter((l) => l.masks.length > 0);
    expect(layersWithMasks.length).toBeGreaterThan(0);
    const mask = layersWithMasks[0].masks[0];
    expect(mask.pathType).not.toBe(PathValue.NONE);
  });

  it('converts precomps.json', () => {
    const anim = roundTrip(loadSample('precomps.json'));
    // Should have precomp assets
    expect(anim.precomps.length).toBeGreaterThan(0);
    expect(anim.precomps[0].id).toBeTruthy();
    expect(anim.precomps[0].layers.length).toBeGreaterThan(0);
    // Should have a precomp layer referencing one
    const precompLayer = anim.layers.find((l) => l.contentType === LayerContent.PrecompLayer);
    expect(precompLayer).toBeDefined();
    expect(precompOf(precompLayer!)!.precomp).toBeGreaterThanOrEqual(0);
  });

  it('converts trim-path.json', () => {
    const anim = roundTrip(loadSample('trim-path.json'));
    const shapes = flattenShapes(anim);
    const trimShape = shapes.find((s) => s.itemType === ShapeItem.TrimShape);
    expect(trimShape).toBeDefined();
  });
});

// ─── Root metadata ──────────────────────────────────────────────────────

describe('root metadata', () => {
  it('preserves version string', () => {
    const anim = roundTrip({ v: '5.7.1', w: 100, h: 100, fr: 30, ip: 0, op: 60, layers: [] });
    expect(anim.version).toBe('5.7.1');
  });

  it('preserves name', () => {
    const anim = roundTrip({ v: '5.0', nm: 'My Animation', w: 200, h: 150, fr: 24, ip: 0, op: 48, layers: [] });
    expect(anim.name).toBe('My Animation');
  });

  it('preserves dimensions and timing', () => {
    const anim = roundTrip({ w: 1920, h: 1080, fr: 60, ip: 5, op: 120, layers: [] });
    expect(anim.width).toBe(1920);
    expect(anim.height).toBe(1080);
    expect(anim.frameRate).toBe(60);
    expect(anim.inPoint).toBe(5);
    expect(anim.outPoint).toBe(120);
  });

  it('handles missing optional fields', () => {
    const anim = roundTrip({ w: 100, h: 100, fr: 30, ip: 0, op: 30, layers: [] });
    expect(anim.version).toBe('0.0.0');
    expect(anim.name).toBeNull();
    expect(anim.layers).toEqual([]);
    expect(anim.precomps).toEqual([]);
  });
});

// ─── Layer types ────────────────────────────────────────────────────────

describe('layer types', () => {
  it('converts shape layer (ty=4)', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, nm: 'Shape Layer', ip: 0, op: 30,
        ks: { o: { a: 0, k: 100 }, p: { a: 0, k: [50, 50] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, a: { a: 0, k: [0, 0] } },
        shapes: [],
      }],
    });
    expect(anim.layers[0].contentType).toBe(LayerContent.ShapeLayer);
    expect(anim.layers[0].name).toBe('Shape Layer');
    expect(anim.layers[0].index).toBe(1);
  });

  it('converts precomp layer (ty=0) with refId', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 0, ind: 1, nm: 'Precomp', ip: 0, op: 30, refId: 'comp_1',
        ks: { o: { a: 0, k: 100 }, p: { a: 0, k: [50, 50] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, a: { a: 0, k: [0, 0] } },
      }],
      assets: [{ id: 'comp_1', layers: [] }],
    });
    expect(anim.layers[0].contentType).toBe(LayerContent.PrecompLayer);
    expect(anim.precomps[precompOf(anim.layers[0])!.precomp].id).toBe('comp_1');
  });

  it('converts null layer (ty=3)', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 3, ind: 1, nm: 'Null', ip: 0, op: 30,
        ks: { o: { a: 0, k: 100 }, p: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, a: { a: 0, k: [0, 0] } },
      }],
    });
    expect(anim.layers[0].contentType).toBe(LayerContent.NullLayer);
  });

  it('preserves layer parent index', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [
        { ty: 3, ind: 1, nm: 'Parent', ip: 0, op: 30, ks: {} },
        { ty: 4, ind: 2, nm: 'Child', parent: 1, ip: 0, op: 30, ks: {}, shapes: [] },
      ],
    });
    expect(anim.layers[1].parentIndex).toBe(1);
  });

  it('preserves blend mode', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, bm: 2,
        ks: {}, shapes: [],
      }],
    });
    expect(anim.layers[0].blendMode).toBe(BlendMode.Screen);
  });
});

// ─── Static properties ──────────────────────────────────────────────────

describe('static properties', () => {
  it('preserves static scalar values', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30,
        ks: { o: { a: 0, k: 75 }, r: { a: 0, k: 45 }, p: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, a: { a: 0, k: [0, 0] } },
        shapes: [],
      }],
    });
    const t = anim.layers[0].transform!;
    expect(t.opacityType).toBe(ScalarValue.StaticScalar);
    expect((t.opacity as StaticScalarT).value).toBe(75);
    expect(t.rotationType).toBe(ScalarValue.StaticScalar);
    expect((t.rotation as StaticScalarT).value).toBe(45);
  });

  it('preserves static vector values', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30,
        ks: { o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, p: { a: 0, k: [123.5, 456.7] }, s: { a: 0, k: [200, 300] }, a: { a: 0, k: [10, 20] } },
        shapes: [],
      }],
    });
    const t = anim.layers[0].transform!;
    expect(t.positionType).toBe(VectorValue.StaticVector);
    const pos = t.position as StaticVectorT;
    expect(pos.x).toBeCloseTo(123.5);
    expect(pos.y).toBeCloseTo(456.7);
  });

  it('preserves static color values', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, ks: {},
        shapes: [{
          ty: 'fl',
          c: { a: 0, k: [1, 0.5, 0.25, 1] },
          o: { a: 0, k: 100 },
          r: 1,
        }],
      }],
    });
    const fill = shapesOf(anim.layers[0])[0].item as FillShapeT;
    expect(fill.colorType).toBe(ColorValue.StaticColor);
    const c = fill.color as StaticColorT;
    expect(c.r).toBeCloseTo(1);
    expect(c.g).toBeCloseTo(0.5);
    expect(c.b).toBeCloseTo(0.25);
    expect(c.a).toBe(1);
  });
});

// ─── Animated properties ─────────────────────────────────────────────────

describe('animated properties', () => {
  it('preserves animated scalar keyframes', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30,
        ks: {
          o: { a: 1, k: [
            { t: 0, s: [100], o: { x: 0.333, y: 0 }, i: { x: 0.667, y: 1 } },
            { t: 15, s: [50], o: { x: 0.333, y: 0 }, i: { x: 0.667, y: 1 } },
            { t: 30, s: [0] },
          ]},
          r: { a: 0, k: 0 }, p: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, a: { a: 0, k: [0, 0] },
        },
        shapes: [],
      }],
    });
    const t = anim.layers[0].transform!;
    expect(t.opacityType).toBe(ScalarValue.AnimatedScalar);
    const animated = t.opacity as AnimatedScalarT;
    expect(animated.keyframes.length).toBe(3);
    expect(animated.keyframes[0].time).toBe(0);
    expect(animated.keyframes[0].value).toBe(100);
    expect(animated.keyframes[1].time).toBe(15);
    expect(animated.keyframes[1].value).toBe(50);
    expect(animated.keyframes[2].time).toBe(30);
    expect(animated.keyframes[2].value).toBe(0);
  });

  it('preserves easing handles', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30,
        ks: {
          r: { a: 1, k: [
            { t: 0, s: [0], o: { x: 0.42, y: 0 }, i: { x: 0.58, y: 1 } },
            { t: 30, s: [360] },
          ]},
          o: { a: 0, k: 100 }, p: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, a: { a: 0, k: [0, 0] },
        },
        shapes: [],
      }],
    });
    const t = anim.layers[0].transform!;
    const animated = t.rotation as AnimatedScalarT;
    const easing = animated.keyframes[0].easing!;
    expect(easing).not.toBeNull();
    expect(easing.outX).toBeCloseTo(0.42);
    expect(easing.outY).toBeCloseTo(0);
    expect(easing.inX).toBeCloseTo(0.58);
    expect(easing.inY).toBeCloseTo(1);
  });

  it('preserves animated vector keyframes', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30,
        ks: {
          p: { a: 1, k: [
            { t: 0, s: [10, 20], o: { x: 0.5, y: 0 }, i: { x: 0.5, y: 1 } },
            { t: 30, s: [100, 200] },
          ]},
          o: { a: 0, k: 100 }, r: { a: 0, k: 0 }, s: { a: 0, k: [100, 100] }, a: { a: 0, k: [0, 0] },
        },
        shapes: [],
      }],
    });
    const t = anim.layers[0].transform!;
    expect(t.positionType).toBe(VectorValue.AnimatedVector);
    const animated = t.position as AnimatedVectorT;
    expect(animated.keyframes.length).toBe(2);
    expect(animated.keyframes[0].x).toBe(10);
    expect(animated.keyframes[0].y).toBe(20);
    expect(animated.keyframes[1].x).toBe(100);
    expect(animated.keyframes[1].y).toBe(200);
  });
});

// ─── Shape types ────────────────────────────────────────────────────────

describe('shape types', () => {
  const makeLayer = (shapes: unknown[]) => ({
    w: 100, h: 100, fr: 30, ip: 0, op: 30,
    layers: [{ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes }],
  });

  it('converts rect shape', () => {
    const anim = roundTrip(makeLayer([{
      ty: 'rc',
      p: { a: 0, k: [50, 50] },
      s: { a: 0, k: [100, 80] },
      r: { a: 0, k: 10 },
    }]));
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.RectShape);
    const rect = shape.item as RectShapeT;
    expect(rect.positionType).toBe(VectorValue.StaticVector);
    expect((rect.position as StaticVectorT).x).toBe(50);
    expect(rect.roundnessType).toBe(ScalarValue.StaticScalar);
    expect((rect.roundness as StaticScalarT).value).toBe(10);
  });

  it('converts ellipse shape', () => {
    const anim = roundTrip(makeLayer([{
      ty: 'el',
      p: { a: 0, k: [25, 25] },
      s: { a: 0, k: [50, 50] },
    }]));
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.EllipseShape);
    const ellipse = shape.item as EllipseShapeT;
    expect(ellipse.positionType).toBe(VectorValue.StaticVector);
    expect((ellipse.size as StaticVectorT).x).toBe(50);
  });

  it('converts path shape', () => {
    const anim = roundTrip(makeLayer([{
      ty: 'sh',
      ks: {
        a: 0,
        k: {
          v: [[0, 0], [100, 0], [100, 100]],
          i: [[0, 0], [0, 0], [0, 0]],
          o: [[0, 0], [0, 0], [0, 0]],
          c: true,
        },
      },
    }]));
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.PathShape);
    const pathShape = shape.item as PathShapeT;
    expect(pathShape.pathType).toBe(PathValue.StaticPath);
    const staticPath = pathShape.path as StaticPathT;
    expect(staticPath.closed).toBe(true);
    // 3 vertices * 6 floats each = 18
    expect(staticPath.vertices.length).toBe(18);
    // First vertex: x=0, y=0
    expect(staticPath.vertices[0]).toBe(0);
    expect(staticPath.vertices[1]).toBe(0);
    // Second vertex: x=100, y=0
    expect(staticPath.vertices[6]).toBe(100);
    expect(staticPath.vertices[7]).toBe(0);
  });

  it('converts fill shape', () => {
    const anim = roundTrip(makeLayer([{
      ty: 'fl',
      c: { a: 0, k: [1, 0, 0, 1] },
      o: { a: 0, k: 80 },
      r: 2,
    }]));
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.FillShape);
    const fill = shape.item as FillShapeT;
    expect(fill.rule).toBe(FillRule.EvenOdd);
    expect(fill.opacityType).toBe(ScalarValue.StaticScalar);
    expect((fill.opacity as StaticScalarT).value).toBe(80);
  });

  it('converts stroke shape', () => {
    const anim = roundTrip(makeLayer([{
      ty: 'st',
      c: { a: 0, k: [0, 0, 1, 1] },
      o: { a: 0, k: 100 },
      w: { a: 0, k: 5 },
      lc: 2, // round
      lj: 2, // round
      ml: 10,
    }]));
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.StrokeShape);
    const stroke = shape.item as StrokeShapeT;
    expect(stroke.lineCap).toBe(LineCap.Round);
    expect(stroke.lineJoin).toBe(LineJoin.Round);
    expect(stroke.miterLimit).toBe(10);
    expect(stroke.widthType).toBe(ScalarValue.StaticScalar);
    expect((stroke.width as StaticScalarT).value).toBe(5);
  });

  it('converts trim shape', () => {
    const anim = roundTrip(makeLayer([{
      ty: 'tm',
      s: { a: 0, k: 10 },
      e: { a: 0, k: 90 },
      o: { a: 0, k: 0 },
      m: 2,
    }]));
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.TrimShape);
    const trim = shape.item as TrimShapeT;
    expect((trim.start as StaticScalarT).value).toBe(10);
    expect((trim.end as StaticScalarT).value).toBe(90);
  });
});

// ─── Group shapes ───────────────────────────────────────────────────────

describe('group shapes', () => {
  it('converts group with nested children and transform', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, ks: {},
        shapes: [{
          ty: 'gr',
          it: [
            { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [50, 50] }, r: { a: 0, k: 0 } },
            { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 }, r: 1 },
            { ty: 'tr', p: { a: 0, k: [25, 25] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 45 }, o: { a: 0, k: 100 } },
          ],
        }],
      }],
    });
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.GroupShape);
    const group = shape.item as GroupShapeT;
    expect(group.shapes.length).toBe(2); // rect + fill (tr becomes group transform)
    expect(group.shapes[0].itemType).toBe(ShapeItem.RectShape);
    expect(group.shapes[1].itemType).toBe(ShapeItem.FillShape);
    expect(group.transform).not.toBeNull();
    const t = group.transform!;
    expect(t.rotationType).toBe(ScalarValue.StaticScalar);
    expect((t.rotation as StaticScalarT).value).toBe(45);
  });
});

// ─── Gradient stops ──────────────────────────────────────────────────────

describe('gradient stops', () => {
  it('converts gradient fill with correct stop format', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, ks: {},
        shapes: [{
          ty: 'gf',
          t: 1, // linear
          s: { a: 0, k: [0, 0] },
          e: { a: 0, k: [100, 0] },
          g: { p: 2, k: { a: 0, k: [0, 1, 0, 0, 1, 0, 0, 1] } },
          o: { a: 0, k: 100 },
          r: 1,
        }],
      }],
    });
    const shape = shapesOf(anim.layers[0])[0];
    expect(shape.itemType).toBe(ShapeItem.GradientFillShape);
    const gf = shape.item as GradientFillShapeT;
    expect(gf.gradientType).toBe(GradientType.Linear);
    // Color stops and opacity stops stay separate (they have their own positions); the player merges them.
    expect(gf.stops!.colors.map((c) => [c.position, c.r, c.g, c.b])).toEqual([[0, 1, 0, 0], [1, 0, 0, 1]]);
    expect(gf.stops!.alphas).toEqual([]);
    expect(gf.stopsKeyframes.length).toBe(0);
  });

  it('handles radial gradient type', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, ks: {},
        shapes: [{
          ty: 'gf', t: 2, // radial
          s: { a: 0, k: [50, 50] }, e: { a: 0, k: [100, 50] },
          g: { p: 1, k: { a: 0, k: [0, 1, 1, 1] } },
          o: { a: 0, k: 100 }, r: 1,
        }],
      }],
    });
    const gf = shapesOf(anim.layers[0])[0].item as GradientFillShapeT;
    expect(gf.gradientType).toBe(GradientType.Radial);
  });
});

// ─── Masks ──────────────────────────────────────────────────────────────

describe('masks', () => {
  it('preserves mask path, opacity, mode, and inverted flag', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes: [],
        masksProperties: [{
          pt: {
            a: 0,
            k: { v: [[0, 0], [100, 0], [100, 100], [0, 100]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]], c: true },
          },
          o: { a: 0, k: 50 },
          mode: 's',
          inv: true,
        }],
      }],
    });
    const mask = anim.layers[0].masks[0];
    expect(mask.pathType).toBe(PathValue.StaticPath);
    expect(mask.opacityType).toBe(ScalarValue.StaticScalar);
    expect((mask.opacity as StaticScalarT).value).toBe(50);
    expect(mask.mode).toBe(MaskMode.Subtract);
    expect(mask.inverted).toBe(true);
  });

  it('defaults to Add mode', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes: [],
        masksProperties: [{
          pt: { a: 0, k: { v: [[0, 0]], i: [[0, 0]], o: [[0, 0]], c: false } },
          o: { a: 0, k: 100 },
          mode: 'a',
        }],
      }],
    });
    expect(anim.layers[0].masks[0].mode).toBe(MaskMode.Add);
  });
});

// ─── Precomp assets ─────────────────────────────────────────────────────

describe('precomp assets', () => {
  it('preserves precomp id and nested layers', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{ ty: 0, ind: 1, ip: 0, op: 30, refId: 'comp_1', ks: {} }],
      assets: [{
        id: 'comp_1',
        layers: [{
          ty: 4, ind: 1, nm: 'Inner Shape', ip: 0, op: 30,
          ks: {}, shapes: [{ ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [20, 20] }, r: { a: 0, k: 0 } }],
        }],
      }],
    });
    expect(anim.precomps.length).toBe(1);
    expect(anim.precomps[0].id).toBe('comp_1');
    expect(anim.precomps[0].layers.length).toBe(1);
    expect(anim.precomps[0].layers[0].name).toBe('Inner Shape');
    expect(anim.precomps[0].layers[0] && shapesOf(anim.precomps[0].layers[0]).length).toBe(1);
  });

  it('skips assets without layers', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [],
      assets: [
        { id: 'image_1' }, // no layers — image asset, should be skipped
        { id: 'comp_1', layers: [] },
      ],
    });
    expect(anim.precomps.length).toBe(1);
    expect(anim.precomps[0].id).toBe('comp_1');
  });
});

// ─── Edge cases ──────────────────────────────────────────────────────────

describe('edge cases', () => {
  it('handles empty layers array', () => {
    const anim = roundTrip({ w: 100, h: 100, fr: 30, ip: 0, op: 30, layers: [] });
    expect(anim.layers).toEqual([]);
  });

  it('handles layer with no shapes', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes: [] }],
    });
    expect(shapesOf(anim.layers[0])).toEqual([]);
  });

  it('handles null transform (empty ks)', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{ ty: 4, ind: 1, ip: 0, op: 30, ks: {}, shapes: [] }],
    });
    // Transform should exist but with NONE types for missing props
    const t = anim.layers[0].transform;
    expect(t).not.toBeNull();
  });

  it('keeps repeaters and polystars', () => {
    const anim = roundTrip({
      w: 100, h: 100, fr: 30, ip: 0, op: 30,
      layers: [{
        ty: 4, ind: 1, ip: 0, op: 30, ks: {},
        shapes: [
          { ty: 'rp', c: { a: 0, k: 3 } }, // repeater
          { ty: 'sr', sy: 1, pt: { a: 0, k: 5 } }, // polystar
          { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } },
        ],
      }],
    });
    expect(shapesOf(anim.layers[0]).map((s) => s.itemType)).toEqual([ShapeItem.RepeaterShape, ShapeItem.PolystarShape, ShapeItem.RectShape]);
  });

  it('drops shapes it cannot draw and keeps hidden ones, marked', () => {
    const dropped: string[] = [];
    const binary = convertLottieToYgganim(
      {
        w: 100, h: 100, fr: 30, ip: 0, op: 30,
        layers: [{
          ty: 4, ind: 1, ip: 0, op: 30, ks: {},
          shapes: [
            { ty: 'zzz' },
            { ty: 'rc', hd: true, p: { a: 0, k: [0, 0] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } },
            { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } },
          ],
        }],
      } as never,
      { onUnsupported: (f) => dropped.push(f) },
    );
    const anim = Animation.getRootAsAnimation(new flatbuffers.ByteBuffer(binary)).unpack();
    expect(shapesOf(anim.layers[0]).map((s) => [s.itemType, s.hidden])).toEqual([[ShapeItem.RectShape, true], [ShapeItem.RectShape, false]]);
    expect(dropped).toEqual(['shape type "zzz"']);
  });

  it('produces valid FlatBuffers binary with YGGA identifier', () => {
    const binary = convertLottieToYgganim({ w: 100, h: 100, fr: 30, ip: 0, op: 30, layers: [] } as never);
    expect(binary).toBeInstanceOf(Uint8Array);
    expect(binary.length).toBeGreaterThan(0);
    const buf = new flatbuffers.ByteBuffer(binary);
    expect(Animation.bufferHasIdentifier(buf)).toBe(true);
  });
});

// ─── Utility ─────────────────────────────────────────────────────────────

function flattenShapes(anim: AnimationT): ShapeT[] {
  const result: ShapeT[] = [];
  function collectFromLayers(layers: LayerT[]) {
    for (const layer of layers) {
      collectFromShapes(shapesOf(layer));
    }
  }
  function collectFromShapes(shapes: ShapeT[]) {
    for (const shape of shapes) {
      result.push(shape);
      if (shape.itemType === ShapeItem.GroupShape) {
        collectFromShapes((shape.item as GroupShapeT).shapes);
      }
    }
  }
  collectFromLayers(anim.layers);
  for (const precomp of anim.precomps) {
    collectFromLayers(precomp.layers);
  }
  return result;
}

describe('mattes', () => {
  it('take the layer above in the list when there is no tp, whatever the indices', async () => {
    const { convertLottie } = await import('../convert/lottie-converter.js');
    const layer = (nm: string, ind: number, extra: object = {}) => ({ ty: 3, nm, ind, ip: 0, op: 10, st: 0, ks: {}, ...extra });
    const anim = convertLottie({
      v: '5.7.0', w: 10, h: 10, fr: 30, ip: 0, op: 10,
      // Indices count up the list here, so `ind - 1` would name the wrong layer.
      layers: [layer('matte', 3, { td: 1 }), layer('matted', 2, { tt: 1 }), layer('other', 1), layer('picked', 4, { tp: 1, tt: 2 })],
    } as never);
    expect(anim.layers.map((l) => l.matteParent)).toEqual([-1, 3, -1, 1]);
  });
});

describe('a file that is not a Lottie', () => {
  it('is named as such', () => {
    for (const junk of [{}, { layers: 3 }, null]) expect(() => convertLottie(junk as never)).toThrow('not a Lottie animation');
  });
});
