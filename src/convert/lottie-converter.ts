/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Lottie JSON -> .yggab.
 *
 * Semantics follow lottie-web (the reference player): keyframe values come from `s` (or the
 * previous keyframe's `e` in the older format), `h: 1` holds, per-axis easing arrays are kept,
 * and `to` / `ti` make a keyframe travel along a motion path. Hidden shapes and unsupported
 * shape modifiers are dropped; everything the player can draw is carried through.
 */
import * as flatbuffers from 'flatbuffers';
import { AnimationT, AnimatedScalarT, AnimatedVectorT, AnimatedColorT, AnimatedPathT, StaticScalarT, StaticVectorT, StaticColorT, StaticPathT, ScalarKeyframeT, VectorKeyframeT, ColorKeyframeT, PathKeyframeT, GradientKeyframeT, BezierHandleT, TransformT, LayerT, ShapeT, GroupShapeT, RectShapeT, EllipseShapeT, PathShapeT, FillShapeT, StrokeShapeT, GradientFillShapeT, GradientStrokeShapeT, TrimShapeT, TransformShapeT, PolystarShapeT, RoundedCornersShapeT, RepeaterShapeT, DashT, MaskT, ZigZagShapeT, OffsetPathShapeT, PuckerBloatShapeT, TwistShapeT, MergePathsShapeT, TextPathT, PrecompT, AudioAssetT, AudioLayerT, ImageAssetT, FontT, GlyphT, TextDocumentT, TextAnimatorT, EffectT, EffectControlT, ExpressionT, FilterT, FilterItem, GaussianBlurFilterT, DropShadowFilterT } from '../schema/ygg-animation.js';
import {
  LayerContent,
  ShapeLayerT,
  SolidLayerT,
  ImageLayerT,
  PrecompLayerT,
  TextLayerT,
  NullLayerT,
  CameraLayerT,
  ShapeItem,
  ScalarValue,
  VectorValue,
  ColorValue,
  PathValue,
  BlendMode,
  MatteType,
  MaskMode,
  FillRule,
  GradientType,
  LineCap,
  LineJoin,
  TrimMode,
  PolystarType,
  RepeaterComposite,
  DashKind,
  ZigZagPoint,
  MergeMode,
  MarkerT,
  RgbaT,
  ColorStopT,
  AlphaStopT,
  GradientStopsT,
} from '../schema/ygg-animation.js';
import { Animation } from '../schema/ygg-animation/animation.js';
import { finalizeAnimation, quantizePaths } from '../format.js';
import { installPathCodec } from '../pathcodec.js';

// ─── Lottie JSON types (minimal, just what we read) ────────────────────

export interface LottieAnimation {
  v?: string;
  nm?: string;
  w: number;
  h: number;
  fr: number;
  ip: number;
  op: number;
  layers: LottieLayer[];
  assets?: LottieAsset[];
  /** Named ranges: `tm` start frame, `cm` name (lottie-web also accepts JSON here), `dr` duration. */
  markers?: { tm?: number; cm?: string; dr?: number }[];
}

interface LottieAsset {
  id: string;
  layers?: LottieLayer[];
  w?: number;
  h?: number;
  /** Image file name, or a data URI when embedded. */
  p?: string;
  /** Image folder. */
  u?: string;
  /** 1 when `p` is embedded. */
  e?: number;
}

interface LottieLayer {
  /** 1 for a 3D layer. */
  ddd?: number;
  /** A camera layer's zoom. */
  pe?: any;
  ty: number;
  ind?: number;
  nm?: string;
  parent?: number;
  ip: number;
  op: number;
  st?: number;
  sr?: number;
  ks?: any;
  bm?: number;
  tt?: number;
  td?: number;
  tp?: number;
  ao?: number;
  hd?: boolean;
  masksProperties?: any[];
  shapes?: any[];
  refId?: string;
  tm?: any;
  w?: number;
  h?: number;
  sw?: number;
  sh?: number;
  sc?: string;
  t?: any;
  ef?: any[];
}

export interface ConvertOptions {
  /**
   * Supplies the bytes of an image or sound that isn't embedded in the JSON (`u` + `p`), to embed them in
   * the file. Without it the file keeps the reference (`ImageAsset.uri`) and the player loads the
   * image at run time (see `PlayerOptions.imageBase`).
   */
  resolveImage?: (folder: string, file: string) => Uint8Array | null;
  /** Called for each Lottie feature that was dropped because the player can't draw it. */
  onUnsupported?: (feature: string) => void;
}

/** Build a generated object-API record from named fields (every field has a default). */
function make<T extends object>(Ctor: new () => T, fields: Partial<T>): T {
  return Object.assign(new Ctor(), fields);
}

// ─── Keyframes ─────────────────────────────────────────────────────────

/** A Lottie property is animated when `k` is a list of keyframe objects. */
function isAnimated(prop: any): boolean {
  return Array.isArray(prop?.k) && prop.k.length > 0 && typeof prop.k[0] === 'object' && prop.k[0] !== null && 't' in prop.k[0];
}

const first = (v: any) => (Array.isArray(v) ? v[0] : v);

/** Easing for one axis of a keyframe's out (o) / in (i) handles. */
function easingAxis(kf: any, axis: number): BezierHandleT | null {
  if (!kf.o || !kf.i) return null;
  const pick = (v: any) => (Array.isArray(v) ? (v[axis] ?? v[0]) : v);
  return new BezierHandleT(pick(kf.o.x) ?? 0, pick(kf.o.y) ?? 0, pick(kf.i.x) ?? 1, pick(kf.i.y) ?? 1);
}

/** True when the y-axis easing differs from x (Lottie per-dimension easing). */
function hasAxisEasing(kf: any): boolean {
  const differs = (v: any) => Array.isArray(v) && v.length > 1 && v[1] !== v[0];
  return !!kf.o && !!kf.i && (differs(kf.o.x) || differs(kf.o.y) || differs(kf.i.x) || differs(kf.i.y));
}

/**
 * Keyframes with their start values resolved. Lottie's older format stores a segment's end
 * value in `e` and leaves the last keyframe without `s`; newer files put every value in `s`.
 */
function keyframesWithValues(kfs: any[]): { kf: any; value: any }[] {
  const out: { kf: any; value: any }[] = [];
  for (let i = 0; i < kfs.length; i++) {
    const kf = kfs[i];
    if (kf?.t === undefined) continue;
    let value = kf.s;
    if (value === undefined) value = kfs[i - 1]?.e;
    if (value === undefined) value = out[out.length - 1]?.value;
    if (value === undefined) continue;
    out.push({ kf, value });
  }
  return out;
}

// ─── Scalar properties ─────────────────────────────────────────────────

function convertScalarProp(prop: any, fallback = 0): { type: ScalarValue; value: StaticScalarT | AnimatedScalarT } {
  if (isAnimated(prop)) {
    const keyframes = keyframesWithValues(prop.k).map(
      ({ kf, value }) =>
        new ScalarKeyframeT(kf.t, first(value) ?? 0, easingAxis(kf, 0), kf.h === 1),
    );
    return { type: ScalarValue.AnimatedScalar, value: new AnimatedScalarT(keyframes) };
  }
  const k = prop?.k;
  const v = first(k);
  return { type: ScalarValue.StaticScalar, value: new StaticScalarT(typeof v === 'number' ? v : fallback) };
}

/** Optional scalar: NONE when the property is absent. */
function optionalScalar(prop: any): { type: ScalarValue; value: StaticScalarT | AnimatedScalarT | null } {
  if (prop === undefined || prop === null) return { type: ScalarValue.NONE, value: null };
  return convertScalarProp(prop);
}

// ─── Vector properties ─────────────────────────────────────────────────

function convertVectorProp(prop: any, fallback: [number, number] = [0, 0]): { type: VectorValue; value: StaticVectorT | AnimatedVectorT } {
  if (isAnimated(prop)) {
    const keyframes = keyframesWithValues(prop.k).map(({ kf, value }) => {
      const s = Array.isArray(value) ? value : [value, value];
      const spatial = Array.isArray(kf.to) || Array.isArray(kf.ti);
      return make(VectorKeyframeT, {
        time: kf.t,
        x: s[0] ?? 0,
        y: s[1] ?? 0,
        easing: easingAxis(kf, 0),
        easingY: hasAxisEasing(kf) ? easingAxis(kf, 1) : null,
        hold: kf.h === 1,
        spatial,
        outTangentX: kf.to?.[0] ?? 0,
        outTangentY: kf.to?.[1] ?? 0,
        inTangentX: kf.ti?.[0] ?? 0,
        inTangentY: kf.ti?.[1] ?? 0,
      });
    });
    return { type: VectorValue.AnimatedVector, value: new AnimatedVectorT(keyframes) };
  }
  const k = prop?.k;
  const arr = Array.isArray(k) ? k : typeof k === 'number' ? [k, k] : fallback;
  return { type: VectorValue.StaticVector, value: new StaticVectorT(arr[0] ?? fallback[0], arr[1] ?? fallback[1]) };
}

// ─── Color properties ──────────────────────────────────────────────────

function convertColorProp(prop: any): { type: ColorValue; value: StaticColorT | AnimatedColorT } {
  if (isAnimated(prop)) {
    const keyframes = keyframesWithValues(prop.k).map(({ kf, value: s }) =>
      make(ColorKeyframeT, {
        time: kf.t,
        r: s[0] ?? 0,
        g: s[1] ?? 0,
        b: s[2] ?? 0,
        a: s[3] ?? 1,
        easing: easingAxis(kf, 0),
        hold: kf.h === 1,
      }),
    );
    return { type: ColorValue.AnimatedColor, value: new AnimatedColorT(keyframes) };
  }
  const k = prop?.k ?? [0, 0, 0, 1];
  return { type: ColorValue.StaticColor, value: new StaticColorT(k[0] ?? 0, k[1] ?? 0, k[2] ?? 0, k[3] ?? 1) };
}

// ─── Path properties ───────────────────────────────────────────────────

/** Lottie path data -> [x, y, inX, inY, outX, outY] per vertex (tangents relative). */
function flattenPathData(shapeData: any): { vertices: number[]; closed: boolean } {
  const v = shapeData?.v ?? [];
  const i = shapeData?.i ?? [];
  const o = shapeData?.o ?? [];
  const vertices: number[] = [];
  for (let idx = 0; idx < v.length; idx++) {
    vertices.push(v[idx]?.[0] ?? 0, v[idx]?.[1] ?? 0, i[idx]?.[0] ?? 0, i[idx]?.[1] ?? 0, o[idx]?.[0] ?? 0, o[idx]?.[1] ?? 0);
  }
  return { vertices, closed: shapeData?.c ?? false };
}

function convertPathProp(prop: any): { type: PathValue; value: StaticPathT | AnimatedPathT | null } {
  if (!prop) return { type: PathValue.NONE, value: null };
  if (isAnimated(prop)) {
    const keyframes = keyframesWithValues(prop.k).map(({ kf, value }) => {
      const { vertices, closed } = flattenPathData(first(value));
      return make(PathKeyframeT, { time: kf.t, vertices, closed, easing: easingAxis(kf, 0), hold: kf.h === 1 });
    });
    return { type: PathValue.AnimatedPath, value: new AnimatedPathT(keyframes) };
  }
  const { vertices, closed } = flattenPathData(prop.k);
  return { type: PathValue.StaticPath, value: new StaticPathT(vertices, closed) };
}

// ─── Transform ─────────────────────────────────────────────────────────

/**
 * A static property equal to the player's default is stored as absent, which costs no bytes.
 * After Effects writes every transform property on every group (skew 0, scale 100, ...).
 */
function scalarOrNone(prop: any, dflt: number): { type: ScalarValue; value: StaticScalarT | AnimatedScalarT | null } {
  if (prop === undefined || prop === null) return { type: ScalarValue.NONE, value: null };
  const c = convertScalarProp(prop, dflt);
  return c.type === ScalarValue.StaticScalar && (c.value as StaticScalarT).value === dflt ? { type: ScalarValue.NONE, value: null } : c;
}

function vectorOrNone(prop: any, dflt: [number, number]): { type: VectorValue; value: StaticVectorT | AnimatedVectorT | null } {
  if (prop === undefined || prop === null) return { type: VectorValue.NONE, value: null };
  const c = convertVectorProp(prop, dflt);
  if (c.type === VectorValue.StaticVector) {
    const v = c.value as StaticVectorT;
    if (v.x === dflt[0] && v.y === dflt[1]) return { type: VectorValue.NONE, value: null };
  }
  return c;
}

/** One component of a vector property as a property of its own (Lottie keeps x, y and z together). */
function component(prop: any, axis: number, dflt: number): any {
  if (prop === undefined || prop === null) return null;
  if (!isAnimated(prop)) return { k: (Array.isArray(prop.k) ? prop.k[axis] : undefined) ?? dflt };
  return {
    a: 1,
    k: keyframesWithValues(prop.k).map(({ kf, value }) => ({
      t: kf.t,
      s: [(Array.isArray(value) ? value[axis] : undefined) ?? dflt],
      h: kf.h,
      ...(kf.o && kf.i ? { o: { x: pickAxis(kf.o.x, axis), y: pickAxis(kf.o.y, axis) }, i: { x: pickAxis(kf.i.x, axis), y: pickAxis(kf.i.y, axis) } } : {}),
    })),
  };
}
const pickAxis = (v: any, axis: number) => (Array.isArray(v) ? (v[axis] ?? v[0]) : v);

/** The z parts of a 3D layer's or a camera's transform. */
function depthTransform(ks: any): Partial<TransformT> {
  const fields: [string, any, number][] = [
    ['positionZ', ks.p?.s === true ? ks.p.z : component(ks.p, 2, 0), 0],
    ['anchorZ', component(ks.a, 2, 0), 0],
    ['scaleZ', component(ks.s, 2, 100), 100],
    ['rotationX', ks.rx, 0],
    ['rotationY', ks.ry, 0],
    ['orientationX', component(ks.or, 0, 0), 0],
    ['orientationY', component(ks.or, 1, 0), 0],
    ['orientationZ', component(ks.or, 2, 0), 0],
  ];
  const out: Record<string, unknown> = {};
  for (const [name, prop, dflt] of fields) {
    const c = scalarOrNone(prop, dflt);
    out[`${name}Type`] = c.type;
    out[name] = c.value;
  }
  return out as Partial<TransformT>;
}

function convertTransform(ks: any, threeD = false): TransformT {
  ks = ks ?? {};
  const anchor = vectorOrNone(ks.a, [0, 0]);
  const split = ks.p?.s === true;
  const position = split ? { type: VectorValue.NONE, value: null } : vectorOrNone(ks.p, [0, 0]);
  const scale = vectorOrNone(ks.s, [100, 100]);
  // 3D layers export rz instead of r; the player is 2D, so z rotation is the rotation.
  const rotation = scalarOrNone(ks.r ?? ks.rz, 0);
  const opacity = scalarOrNone(ks.o, 100);
  const skew = scalarOrNone(ks.sk, 0);
  const skewAxis = scalarOrNone(ks.sa, 0);
  const px = split ? convertScalarProp(ks.p.x, 0) : { type: ScalarValue.NONE, value: null };
  const py = split ? convertScalarProp(ks.p.y, 0) : { type: ScalarValue.NONE, value: null };
  return make(TransformT, {
    anchorType: anchor.type,
    anchor: anchor.value,
    positionType: position.type,
    position: position.value,
    scaleType: scale.type,
    scale: scale.value,
    rotationType: rotation.type,
    rotation: rotation.value,
    opacityType: opacity.type,
    opacity: opacity.value,
    skewType: skew.type,
    skew: skew.value,
    skewAxisType: skewAxis.type,
    skewAxis: skewAxis.value,
    splitPosition: split,
    positionXType: px.type,
    positionX: px.value,
    positionYType: py.type,
    positionY: py.value,
    ...(threeD ? depthTransform(ks) : {}),
  });
}

// ─── Shapes ────────────────────────────────────────────────────────────

function shape(itemType: ShapeItem, item: ShapeT['item']): ShapeT {
  return new ShapeT(itemType, item);
}

// ─── Expressions ───────────────────────────────────────────────────────

/** Where the layer being converted collects its expressions, and the shape path it is inside. */
let sink: ExpressionT[] | null = null;
let shapePath: string[] = [];

function note(prefix: string, field: string, prop: any) {
  if (sink && prop && typeof prop.x === 'string' && prop.x.trim()) sink.push(make(ExpressionT, { path: `${prefix}${field}`, source: prop.x }));
}

/** Lottie property key -> our field, per shape type, for the properties expressions can drive. */
const SHAPE_EXPR_FIELDS: Record<string, Record<string, string>> = {
  rc: { p: 'position', s: 'size', r: 'roundness' },
  el: { p: 'position', s: 'size' },
  sh: { ks: 'path' },
  sr: { p: 'position', pt: 'points', r: 'rotation', or: 'outerRadius', os: 'outerRoundness', ir: 'innerRadius', is: 'innerRoundness' },
  fl: { c: 'color', o: 'opacity' },
  st: { c: 'color', o: 'opacity', w: 'width' },
  gf: { o: 'opacity', s: 'startPoint', e: 'endPoint', h: 'highlightLength', a: 'highlightAngle' },
  gs: { o: 'opacity', w: 'width', s: 'startPoint', e: 'endPoint', h: 'highlightLength', a: 'highlightAngle' },
  tm: { s: 'start', e: 'end', o: 'offset' },
  rd: { r: 'radius' },
  rp: { c: 'copies', o: 'offset' },
  zz: { s: 'size', r: 'ridges' },
  op: { a: 'amount', ml: 'miterLimit' },
  pb: { a: 'amount' },
  tw: { a: 'angle', c: 'center' },
};

const hasExpression = (prop: any) => !!prop && typeof prop.x === 'string' && !!prop.x.trim();

function noteShape(s: any, opts: ConvertOptions) {
  if (!sink) return;
  const fields = SHAPE_EXPR_FIELDS[s.ty] ?? {};
  const prefix = `shapes/${shapePath.join('/')}.`;
  for (const [key, field] of Object.entries(fields)) note(prefix, field, s[key]);
  if (s.ty === 'st' || s.ty === 'gs') (Array.isArray(s.d) ? s.d : []).forEach((d: any, i: number) => note(`${prefix}dashes/#${i}.`, 'value', d?.v));
  if (s.ty === 'rp') {
    noteTransform(`${prefix}transform.`, s.tr);
    note(prefix, 'startOpacity', s.tr?.so);
    note(prefix, 'endOpacity', s.tr?.eo);
  }
  if (s.ty === 'tr') return noteTransform(`${prefix}transform.`, s);
  // What nothing here can drive (a gradient's colors, a zig zag's point type) is said, not lost.
  for (const key of Object.keys(s)) if (!(key in fields) && hasExpression(s[key])) opts.onUnsupported?.(`expression on "${s.nm ?? s.ty}" (${s.ty}.${key})`);
  if (hasExpression(s.g?.k)) opts.onUnsupported?.(`expression on "${s.nm ?? s.ty}" (gradient colors)`);
}

const TRANSFORM_EXPR_FIELDS: Record<string, string> = { p: 'position', a: 'anchor', s: 'scale', r: 'rotation', rz: 'rotation', o: 'opacity', sk: 'skew', sa: 'skewAxis' };

function noteTransform(prefix: string, ks: any) {
  if (!sink || !ks) return;
  for (const [key, field] of Object.entries(TRANSFORM_EXPR_FIELDS)) note(prefix, field, ks[key]);
  if (ks.p?.s === true) {
    note(prefix, 'positionX', ks.p.x);
    note(prefix, 'positionY', ks.p.y);
  }
}

/** Convert a shape list, tracking each kept shape's index for expression paths. */
function convertShapes(list: any[], opts: ConvertOptions): ShapeT[] {
  const out: ShapeT[] = [];
  for (const item of list) {
    shapePath.push(`#${out.length}`);
    const child = convertShape(item, opts);
    shapePath.pop();
    if (child) out.push(child);
  }
  return out;
}

/** Lottie writes a solid's color as "#rrggbb". */
function hexToRgba(hex: unknown): RgbaT | null {
  const m = typeof hex === 'string' ? /^#?([0-9a-f]{6})$/i.exec(hex) : null;
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return new RgbaT(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1);
}

function convertShape(s: any, opts: ConvertOptions): ShapeT | null {
  const out = convertShapeItem(s, opts);
  if (out) {
    if (typeof s.nm === 'string') out.name = s.nm;
    if (s.hd === true) out.hidden = true;
    noteShape(s, opts);
  }
  return out;
}

function convertShapeItem(s: any, opts: ConvertOptions): ShapeT | null {
  switch (s.ty) {
    case 'gr': {
      const children: ShapeT[] = [];
      let transform: TransformT | null = null;
      for (const item of s.it ?? []) {
        if (item.ty === 'tr') {
          transform = convertTransform(item);
          noteTransform(`shapes/${shapePath.join('/')}.transform.`, item);
        } else {
          shapePath.push(`#${children.length}`);
          const child = convertShape(item, opts);
          shapePath.pop();
          if (child) children.push(child);
        }
      }
      return shape(ShapeItem.GroupShape, new GroupShapeT(children, transform));
    }
    case 'rc': {
      const p = convertVectorProp(s.p);
      const size = convertVectorProp(s.s);
      const r = convertScalarProp(s.r, 0);
      return shape(ShapeItem.RectShape, make(RectShapeT, {
        positionType: p.type, position: p.value, sizeType: size.type, size: size.value,
        roundnessType: r.type, roundness: r.value, direction: s.d ?? 1,
      }));
    }
    case 'el': {
      const p = convertVectorProp(s.p);
      const size = convertVectorProp(s.s);
      return shape(ShapeItem.EllipseShape, make(EllipseShapeT, {
        positionType: p.type, position: p.value, sizeType: size.type, size: size.value, direction: s.d ?? 1,
      }));
    }
    case 'sh': {
      const path = convertPathProp(s.ks);
      return shape(ShapeItem.PathShape, new PathShapeT(path.type, path.value));
    }
    case 'sr': {
      const p = convertVectorProp(s.p);
      const pt = convertScalarProp(s.pt, 5);
      const r = convertScalarProp(s.r, 0);
      const or = convertScalarProp(s.or, 0);
      const os = convertScalarProp(s.os, 0);
      const ir = optionalScalar(s.ir);
      const is = optionalScalar(s.is);
      return shape(ShapeItem.PolystarShape, make(PolystarShapeT, {
        starType: s.sy === 2 ? PolystarType.Polygon : PolystarType.Star,
        positionType: p.type, position: p.value,
        pointsType: pt.type, points: pt.value,
        rotationType: r.type, rotation: r.value,
        outerRadiusType: or.type, outerRadius: or.value,
        outerRoundnessType: os.type, outerRoundness: os.value,
        innerRadiusType: ir.type, innerRadius: ir.value,
        innerRoundnessType: is.type, innerRoundness: is.value,
        direction: s.d ?? 1,
      }));
    }
    case 'fl': {
      const c = convertColorProp(s.c);
      const o = convertScalarProp(s.o, 100);
      return shape(ShapeItem.FillShape, new FillShapeT(c.type, c.value, o.type, o.value, s.r === 2 ? FillRule.EvenOdd : FillRule.NonZero));
    }
    case 'st': {
      const c = convertColorProp(s.c);
      const o = convertScalarProp(s.o, 100);
      const w = convertScalarProp(s.w, 1);
      return shape(ShapeItem.StrokeShape, make(StrokeShapeT, {
        colorType: c.type, color: c.value, opacityType: o.type, opacity: o.value, widthType: w.type, width: w.value,
        ...strokeStyle(s),
      }));
    }
    case 'gf':
    case 'gs': {
      const start = convertVectorProp(s.s);
      const end = convertVectorProp(s.e);
      const o = convertScalarProp(s.o, 100);
      const h = optionalScalar(s.h);
      const a = optionalScalar(s.a);
      const g = convertGradient(s.g);
      const common = {
        gradientType: s.t === 2 ? GradientType.Radial : GradientType.Linear,
        startPointType: start.type, startPoint: start.value, endPointType: end.type, endPoint: end.value,
        opacityType: o.type, opacity: o.value,
        stops: g.stops, stopsKeyframes: g.keyframes,
        highlightLengthType: h.type, highlightLength: h.value, highlightAngleType: a.type, highlightAngle: a.value,
      };
      if (s.ty === 'gf') {
        return shape(ShapeItem.GradientFillShape, make(GradientFillShapeT, {
          ...common, rule: s.r === 2 ? FillRule.EvenOdd : FillRule.NonZero,
        }));
      }
      const w = convertScalarProp(s.w, 1);
      return shape(ShapeItem.GradientStrokeShape, make(GradientStrokeShapeT, {
        ...common, widthType: w.type, width: w.value, ...strokeStyle(s),
      }));
    }
    case 'tm': {
      const st = convertScalarProp(s.s, 0);
      const e = convertScalarProp(s.e, 100);
      const o = convertScalarProp(s.o, 0);
      return shape(ShapeItem.TrimShape, new TrimShapeT(
        st.type, st.value, e.type, e.value, o.type, o.value, s.m === 2 ? TrimMode.Individually : TrimMode.Simultaneously,
      ));
    }
    case 'rd': {
      const r = convertScalarProp(s.r, 0);
      return shape(ShapeItem.RoundedCornersShape, new RoundedCornersShapeT(r.type, r.value));
    }
    case 'zz': {
      const size = convertScalarProp(s.s, 0);
      const ridges = convertScalarProp(s.r, 0);
      // `pt` is a property in Lottie, but it is a switch: take its first value.
      const pt = Array.isArray(s.pt?.k) ? s.pt.k[0]?.s?.[0] ?? s.pt.k[0] : s.pt?.k;
      return shape(ShapeItem.ZigZagShape, make(ZigZagShapeT, {
        sizeType: size.type, size: size.value, ridgesType: ridges.type, ridges: ridges.value,
        point: pt === 2 ? ZigZagPoint.Smooth : ZigZagPoint.Corner,
      }));
    }
    case 'op': {
      const a = convertScalarProp(s.a, 0);
      const ml = convertScalarProp(s.ml, 4);
      const join = s.lj === 2 ? LineJoin.Round : s.lj === 3 ? LineJoin.Bevel : LineJoin.Miter;
      return shape(ShapeItem.OffsetPathShape, make(OffsetPathShapeT, {
        amountType: a.type, amount: a.value, join, miterLimitType: ml.type, miterLimit: ml.value,
      }));
    }
    case 'pb': {
      const a = convertScalarProp(s.a, 0);
      return shape(ShapeItem.PuckerBloatShape, make(PuckerBloatShapeT, { amountType: a.type, amount: a.value }));
    }
    case 'tw': {
      const a = convertScalarProp(s.a, 0);
      const c = convertVectorProp(s.c);
      return shape(ShapeItem.TwistShape, make(TwistShapeT, { angleType: a.type, angle: a.value, centerType: c.type, center: c.value }));
    }
    case 'mm':
      return shape(ShapeItem.MergePathsShape, make(MergePathsShapeT, { mode: s.mm >= 1 && s.mm <= 5 ? s.mm : MergeMode.Merge }));
    case 'rp': {
      const c = convertScalarProp(s.c, 1);
      const o = convertScalarProp(s.o, 0);
      const so = convertScalarProp(s.tr?.so, 100);
      const eo = convertScalarProp(s.tr?.eo, 100);
      return shape(ShapeItem.RepeaterShape, make(RepeaterShapeT, {
        copiesType: c.type, copies: c.value, offsetType: o.type, offset: o.value,
        composite: s.m === 2 ? RepeaterComposite.Below : RepeaterComposite.Above,
        transform: convertTransform(s.tr),
        startOpacityType: so.type, startOpacity: so.value, endOpacityType: eo.type, endOpacity: eo.value,
      }));
    }
    case 'tr':
      return shape(ShapeItem.TransformShape, new TransformShapeT(convertTransform(s)));
    default:
      opts.onUnsupported?.(`shape type "${s.ty}"`);
      return null;
  }
}

/** Lottie line caps / joins are 1-based and default to round. */
function strokeStyle(s: any) {
  const dashes = (Array.isArray(s.d) ? s.d : []).map((d: any) => {
    const v = convertScalarProp(d.v, 0);
    const kind = d.n === 'o' ? DashKind.Offset : d.n === 'g' ? DashKind.Gap : DashKind.Dash;
    return new DashT(kind, v.type, v.value);
  });
  return {
    lineCap: ((s.lc ?? 2) - 1) as LineCap,
    lineJoin: ((s.lj ?? 2) - 1) as LineJoin,
    miterLimit: s.ml ?? 4,
    dashes,
  };
}

/**
 * Lottie gradient: `p` color stops as [pos, r, g, b] each, optionally followed by [pos, alpha]
 * opacity stops (at their own positions).
 */
function gradientStops(raw: ArrayLike<number>, count: number): GradientStopsT {
  const colors: ColorStopT[] = [];
  for (let i = 0; i < count && i * 4 + 3 < raw.length; i++) colors.push(new ColorStopT(raw[i * 4], raw[i * 4 + 1], raw[i * 4 + 2], raw[i * 4 + 3]));
  const alphas: AlphaStopT[] = [];
  for (let i = count * 4; i + 1 < raw.length; i += 2) alphas.push(new AlphaStopT(raw[i], raw[i + 1]));
  return new GradientStopsT(colors, alphas);
}

function convertGradient(g: any): { stops: GradientStopsT; keyframes: GradientKeyframeT[] } {
  const count = g?.p ?? 0;
  const k = g?.k;
  if (isAnimated(k)) {
    const keyframes = keyframesWithValues(k.k).map(({ kf, value }) =>
      make(GradientKeyframeT, { time: kf.t, stops: gradientStops(value, count), easing: easingAxis(kf, 0), hold: kf.h === 1 }),
    );
    return { stops: keyframes[0]?.stops ?? new GradientStopsT(), keyframes };
  }
  return { stops: gradientStops(Array.isArray(k?.k) ? k.k : [], count), keyframes: [] };
}

// ─── Masks ─────────────────────────────────────────────────────────────

const MASK_MODES: Record<string, MaskMode> = {
  a: MaskMode.Add,
  s: MaskMode.Subtract,
  i: MaskMode.Intersect,
  f: MaskMode.Difference,
  d: MaskMode.Difference,
  n: MaskMode.None,
};

function convertMask(m: any): MaskT | null {
  const path = convertPathProp(m.pt);
  const opacity = convertScalarProp(m.o, 100);
  const x = optionalScalar(m.x);
  const f = m.f ? convertVectorProp(m.f) : { type: VectorValue.NONE, value: null };
  const feathered = f.type === VectorValue.AnimatedVector || (f.type === VectorValue.StaticVector && ((f.value as StaticVectorT).x !== 0 || (f.value as StaticVectorT).y !== 0));
  return make(MaskT, {
    ...(feathered ? { featherType: f.type, feather: f.value } : {}),
    pathType: path.type, path: path.value, opacityType: opacity.type, opacity: opacity.value,
    mode: MASK_MODES[m.mode] ?? MaskMode.Add, inverted: m.inv === true, expansionType: x.type, expansion: x.value,
    // Expressions find masks by name (`thisComp.layer('x').mask('Mask 2')`).
    name: typeof m.nm === 'string' ? m.nm : null,
  });
}

// ─── Layers ────────────────────────────────────────────────────────────

/** Where each asset id sits in the animation's `precomps` and `images`: layers refer to them by index. */
let assetIndex = { precomp: new Map<string, number>(), image: new Map<string, number>(), audio: new Map<string, number>() };

const EFFECT_KINDS = new Set([0, 1, 2, 3, 4, 7, 10]); // 10: layer control (the value is a layer index)

/** A Lottie property with every number in its values scaled (for ranges that differ from ours). */
function scaleProp(prop: any, by: number): any {
  if (!prop) return prop;
  const scale = (v: any): any => (typeof v === 'number' ? v * by : Array.isArray(v) ? v.map(scale) : v);
  if (prop.a === 1 && Array.isArray(prop.k)) return { ...prop, k: prop.k.map((kf: any) => ({ ...kf, s: scale(kf.s), e: scale(kf.e) })) };
  return { ...prop, k: scale(prop.k) };
}

/**
 * After Effects' Gaussian Blur (ty 29) and Drop Shadow (ty 25) become drawn filters. Their controls come in
 * a fixed order: blur [blurriness, dimensions, repeat edges]; shadow [color, opacity 0-255, direction,
 * distance, softness, shadow only]. Other effects draw nothing, as in lottie-web's canvas renderer.
 * A control driven by an expression keeps it (convertEffects); the filter reads the control.
 */
function convertFilters(ef: any[] | undefined, expressions: ExpressionT[]): FilterT[] {
  const out: FilterT[] = [];
  // Which effect this is, counting as convertEffects does.
  let effect = 0;
  const follow = (e: any, fields: string[]) => {
    let control = 0;
    (e.ef as any[]).forEach((x, i) => {
      if (!EFFECT_KINDS.has(x?.ty) || !x.v) return;
      control++;
      if (!fields[i] || typeof x.v.x !== 'string' || !x.v.x.trim()) return;
      const read = `effect(${effect})(${control})`;
      expressions.push(make(ExpressionT, {
        path: `filters/#${out.length - 1}.${fields[i]}`,
        source: `$bm_rt = ${fields[i] === 'opacity' ? `div(${read}, 2.55)` : read};`,
      }));
    });
  };
  for (const e of ef ?? []) {
    if (Array.isArray(e.ef)) effect++;
    const c = Array.isArray(e.ef) ? e.ef.map((x: any) => x?.v) : [];
    const hidden = e.en === 0;
    if (e.ty === 29) {
      const dims = c[1]?.a ? 1 : Number(c[1]?.k ?? 1);
      out.push(make(FilterT, { itemType: FilterItem.GaussianBlurFilter, hidden, item: make(GaussianBlurFilterT, {
        ...scalarField('blurriness', c[0] ?? { a: 0, k: 0 }),
        dimensions: dims === 2 || dims === 3 ? dims : 1,
      }) }));
      if (c.length) follow(e, ['blurriness']);
    } else if (e.ty === 25) {
      const color = convertColorProp(c[0] ?? { a: 0, k: [0, 0, 0, 1] });
      out.push(make(FilterT, { itemType: FilterItem.DropShadowFilter, hidden, item: make(DropShadowFilterT, {
        colorType: color.type, color: color.value,
        ...scalarField('opacity', scaleProp(c[1] ?? { a: 0, k: 127.5 }, 100 / 255)),
        ...scalarField('direction', c[2] ?? { a: 0, k: 135 }),
        ...scalarField('distance', c[3] ?? { a: 0, k: 5 }),
        ...scalarField('softness', c[4] ?? { a: 0, k: 0 }),
      }) }));
      if (c.length) follow(e, ['color', 'opacity', 'direction', 'distance', 'softness']);
    }
  }
  return out;
}

function scalarField(name: string, prop: any): Record<string, unknown> {
  const v = convertScalarProp(prop, 0);
  return { [`${name}Type`]: v.type, [name]: v.value };
}

/** Effect controls (sliders, colors, ...) are kept so expressions can read them; blur and drop shadow are also drawn (convertFilters). */
function convertEffects(ef: any[] | undefined, expressions: ExpressionT[]): EffectT[] {
  const out: EffectT[] = [];
  for (const e of ef ?? []) {
    if (!Array.isArray(e.ef)) continue;
    const controls: EffectControlT[] = [];
    for (const c of e.ef) {
      if (!EFFECT_KINDS.has(c.ty) || !c.v) continue;
      const at = `effects/#${out.length}/#${controls.length}.`;
      const kind = c.ty as number;
      const control = make(EffectControlT, { name: c.nm ?? null, matchName: c.mn ?? null, kind });
      if (kind === 2) {
        const v = convertColorProp(c.v);
        control.colorType = v.type;
        control.color = v.value;
        note(at, 'color', c.v);
      } else if (kind === 3) {
        const v = convertVectorProp(c.v);
        control.vectorType = v.type;
        control.vector = v.value;
        note(at, 'vector', c.v);
      } else {
        const v = convertScalarProp(c.v, 0);
        control.scalarType = v.type;
        control.scalar = v.value;
        note(at, 'scalar', c.v);
      }
      controls.push(control);
    }
    out.push(make(EffectT, { name: e.nm ?? null, matchName: e.mn ?? null, controls }));
  }
  return out;
}

function convertLayer(l: LottieLayer, opts: ConvertOptions, above?: LottieLayer): LayerT {
  if (l.ty === 5) {
    if (hasExpression(l.t?.d)) opts.onUnsupported?.(`expression on the text of layer "${l.nm ?? ''}"`);
    if (l.t?.m?.g > 1 && (l.t?.a ?? []).some(isLiveAnimator)) opts.onUnsupported?.('text anchor grouping other than characters (treated as characters)');
    for (const a of l.t?.a ?? []) for (const k of ['bl', 'fh', 'fs', 'fb']) if (a.a?.[k]) opts.onUnsupported?.(`text animator property ${k}`);
  }
  if (!DRAWN_LAYERS.has(l.ty)) opts.onUnsupported?.(`${OTHER_LAYERS[l.ty] ?? `layer type ${l.ty}`} layer "${l.nm ?? l.ind ?? ''}"`);
  if (l.ty === 6 && !assetIndex.audio.has(String(l.refId))) opts.onUnsupported?.(`audio layer "${l.nm ?? l.ind ?? ''}" (the file does not have its recording)`);
  if (((l as any).sy ?? []).length) opts.onUnsupported?.(`layer styles on "${l.nm ?? l.ind ?? ''}"`);
  const expressions: ExpressionT[] = [];
  sink = expressions;
  shapePath = [];
  const shapes = convertShapes(l.shapes ?? [], opts);
  noteTransform('transform.', l.ks);
  if (l.ddd === 1) {
    note('transform.', 'rotationX', l.ks?.rx);
    note('transform.', 'rotationY', l.ks?.ry);
  }
  note('', 'timeRemap', l.tm);
  if (l.ty === 6 && assetIndex.audio.has(String(l.refId))) note('', 'audio.volume', (l as any).au?.lv);
  const masks: MaskT[] = [];
  (l.masksProperties ?? []).forEach((m: any) => {
    const c = convertMask(m);
    if (!c) return;
    const at = `masks/#${masks.length}.`;
    // A mask set to "None" is kept (expressions can read its path) with mode None: never drawn.
    if (m.mode !== 'n') {
      note(at, 'opacity', m.o);
      note(at, 'expansion', m.x);
    }
    note(at, 'path', m.pt);
    masks.push(c);
  });
  const effects = convertEffects(l.ef, expressions);
  const filters = convertFilters(l.ef, expressions);
  sink = null;
  const tm = l.tm ? convertScalarProp(l.tm, 0) : null;
  return make(LayerT, {
    ...layerContent(l, tm, shapes),
    index: l.ind ?? 0,
    name: l.nm ?? null,
    parentIndex: l.parent ?? -1,
    inPoint: l.ip,
    outPoint: l.op,
    startTime: l.st ?? 0,
    // A camera's `a` is the point it looks at, not an anchor.
    transform: convertTransform(l.ty === 13 ? { ...l.ks, a: undefined } : l.ks, l.ty === 13 || l.ddd === 1),
    threeD: l.ddd === 1 && l.ty !== 13,
    blendMode: (l.bm ?? 0) as BlendMode,
    matteType: (l.tt ?? 0) as MatteType,
    masks,
    timeStretch: l.sr ?? 1,
    hidden: l.hd === true,
    isMatteSource: l.td === 1,
    // lottie-web's SVG renderer takes the matte from the layer above in the list when there is no `tp`
    // (its canvas renderer uses `ind - 1`, which agrees only when indices count down the list).
    matteParent: l.tp ?? (l.tt && above?.ind !== undefined ? above.ind : -1),
    autoOrient: l.ao === 1,
    effects,
    expressions,
    filters,
  });
}

/** Lottie layer types that convert. Others are reported and become nulls, so layers parented to them still move. */
const DRAWN_LAYERS = new Set([0, 1, 2, 3, 4, 5, 6, 13]);
const OTHER_LAYERS: Record<number, string> = { 7: 'video placeholder', 8: 'image sequence', 9: 'video', 10: 'image placeholder', 11: 'guide', 12: 'adjustment', 14: 'light', 15: 'data' };

/** The layer's type and the fields only that type has. */
function layerContent(l: LottieLayer, tm: { type: ScalarValue; value: any } | null, shapes?: ShapeT[]): { contentType: LayerContent; content: LayerT['content'] } {
  switch (l.ty) {
    case 4:
      return { contentType: LayerContent.ShapeLayer, content: new ShapeLayerT(shapes ?? []) };
    case 1:
      return { contentType: LayerContent.SolidLayer, content: new SolidLayerT(l.sw ?? 0, l.sh ?? 0, hexToRgba(l.sc)) };
    case 2:
      return { contentType: LayerContent.ImageLayer, content: new ImageLayerT(assetIndex.image.get(String(l.refId)) ?? -1) };
    case 6: {
      const audio = assetIndex.audio.get(String(l.refId));
      if (audio === undefined) return { contentType: LayerContent.NullLayer, content: new NullLayerT() };
      const volume = scalarOrNone((l as any).au?.lv, 100);
      return { contentType: LayerContent.AudioLayer, content: new AudioLayerT(audio, volume.type, volume.value) };
    }
    case 0:
      return {
        contentType: LayerContent.PrecompLayer,
        content: new PrecompLayerT(assetIndex.precomp.get(String(l.refId)) ?? -1, tm?.type ?? ScalarValue.NONE, tm?.value ?? null, l.w ?? 0, l.h ?? 0),
      };
    case 5:
      return {
        contentType: LayerContent.TextLayer,
        content: new TextLayerT(convertTextDocuments(l.t), (l.t?.a ?? []).filter(isLiveAnimator).map(convertTextAnimator), convertTextPath(l.t?.p)),
      };
    case 13: {
      const zoom = scalarOrNone(l.pe, -1);
      const at = l.ks?.a ? convertVectorProp(l.ks.a) : null;
      const atZ = scalarOrNone(component(l.ks?.a, 2, 0), 0);
      return {
        contentType: LayerContent.CameraLayer,
        content: make(CameraLayerT, {
          zoomType: zoom.type, zoom: zoom.value,
          lookAtType: at?.type ?? VectorValue.NONE, lookAt: at?.value ?? null,
          lookAtZType: atZ.type, lookAtZ: atZ.value,
        }),
      };
    }
    default:
      return { contentType: LayerContent.NullLayer, content: new NullLayerT() };
  }
}

// ─── Text ──────────────────────────────────────────────────────────────

/** A text animator that changes something (an all-default range selector is how AE writes "none"). */
function isLiveAnimator(a: any): boolean {
  return Object.entries<any>(a?.a ?? {}).some(([key, v]) => {
    const k = v?.k;
    if (v?.a === 1 || (Array.isArray(k) && typeof k[0] === 'object')) return true; // animated
    if (key === 'o') return k !== 100;
    if (key === 's') return !(Array.isArray(k) && k.slice(0, 2).every((x: number) => x === 100));
    if (Array.isArray(k)) return k.some((x: number) => x !== 0);
    return k !== 0;
  });
}

function convertTextAnimator(a: any): TextAnimatorT {
  const sel = a.s ?? {};
  const props = a.a ?? {};
  const start = optionalScalar(sel.s);
  const end = optionalScalar(sel.e);
  const offset = optionalScalar(sel.o);
  const amount = optionalScalar(sel.a);
  const high = optionalScalar(sel.xe);
  const low = optionalScalar(sel.ne);
  const fill = props.fc ? convertColorProp(props.fc) : { type: ColorValue.NONE, value: null };
  const stroke = props.sc ? convertColorProp(props.sc) : { type: ColorValue.NONE, value: null };
  const sw = optionalScalar(props.sw);
  const tracking = optionalScalar(props.t);
  const smooth = optionalScalar(sel.sm);
  const transform = convertTransform(props);
  // An explicit opacity of 100 still matters: it blends back toward opaque after another animator.
  if (props.o && transform.opacityType === ScalarValue.NONE) {
    const o = convertScalarProp(props.o, 100);
    transform.opacityType = o.type;
    transform.opacity = o.value;
  }
  return make(TextAnimatorT, {
    units: sel.r ?? 1,
    basedOn: sel.b ?? 1,
    shape: sel.sh ?? 1,
    rangeStartType: start.type, rangeStart: start.value,
    rangeEndType: end.type, rangeEnd: end.value,
    rangeOffsetType: offset.type, rangeOffset: offset.value,
    amountType: amount.type, amount: amount.value,
    easeHighType: high.type, easeHigh: high.value,
    easeLowType: low.type, easeLow: low.value,
    randomize: sel.rn === 1,
    transform,
    fillColorType: fill.type, fillColor: fill.value,
    strokeColorType: stroke.type, strokeColor: stroke.value,
    strokeWidthType: sw.type, strokeWidth: sw.value,
    trackingType: tracking.type, tracking: tracking.value,
    smoothnessType: smooth.type, smoothness: smooth.value,
  });
}

/** Lottie's `t.p`: which mask the text follows. Its switches may be plain values or properties. */
function convertTextPath(p: any): TextPathT | null {
  if (p?.m === undefined) return null;
  const on = (v: any, dflt: boolean) => (v === undefined ? dflt : Boolean(typeof v === 'object' ? v.k : v));
  const first = optionalScalar(p.f);
  const last = optionalScalar(p.l);
  return make(TextPathT, {
    mask: p.m,
    firstMarginType: first.type, firstMargin: first.value, lastMarginType: last.type, lastMargin: last.value,
    reverse: on(p.r, false), perpendicular: on(p.p, true), forceAlignment: on(p.a, false),
  });
}

function convertTextDocuments(t: any): TextDocumentT[] {
  const frames: any[] = t?.d?.k ?? [];
  return frames.map((kf) => {
    const d = kf.s ?? {};
    return make(TextDocumentT, {
      time: kf.t ?? 0,
      text: String(d.t ?? ''),
      font: d.f ?? null,
      size: d.s ?? 0,
      justify: d.j ?? 0,
      tracking: d.tr ?? 0,
      lineHeight: d.lh ?? 0,
      baselineShift: d.ls ?? 0,
      fill: Array.isArray(d.fc) ? new RgbaT(d.fc[0] ?? 0, d.fc[1] ?? 0, d.fc[2] ?? 0, 1) : null,
      stroke: Array.isArray(d.sc) ? new RgbaT(d.sc[0] ?? 0, d.sc[1] ?? 0, d.sc[2] ?? 0, 1) : null,
      strokeWidth: d.sw ?? 0,
      strokeOverFill: d.of === true,
      boxSize: Array.isArray(d.sz) ? [d.sz[0] ?? 0, d.sz[1] ?? 0] : [],
      boxPosition: Array.isArray(d.sz) ? [d.ps?.[0] ?? 0, d.ps?.[1] ?? 0] : [],
    });
  });
}

function convertFonts(json: LottieAnimation): FontT[] {
  const list: any[] = (json as any).fonts?.list ?? [];
  return list.map((f) => make(FontT, { name: f.fName ?? null, family: f.fFamily ?? null, style: f.fStyle ?? null, ascent: f.ascent ?? 0 }));
}

function convertGlyphs(json: LottieAnimation, opts: ConvertOptions): GlyphT[] {
  sink = null;
  const chars: any[] = (json as any).chars ?? [];
  return chars.map((c) => make(GlyphT, {
    ch: c.ch ?? '',
    family: c.fFamily ?? null,
    style: c.style ?? null,
    size: c.size ?? 100,
    advance: c.w ?? 0,
    paths: glyphPaths(c.data?.shapes ?? [], opts),
  }));
}

/** A glyph's contours: Lottie nests them in groups of path shapes. */
function glyphPaths(shapes: any[], opts: ConvertOptions, out: StaticPathT[] = []): StaticPathT[] {
  for (const s of shapes) {
    if (s?.ty === 'gr') glyphPaths(s.it ?? [], opts, out);
    else if (s?.ty === 'sh') {
      const p = convertPathProp(s.ks);
      if (p.type === PathValue.StaticPath) out.push(p.value as StaticPathT);
      else opts.onUnsupported?.('animated glyph outline');
    }
  }
  return out;
}

// ─── Assets ────────────────────────────────────────────────────────────

function decodeDataUri(uri: string): { mime: string; data: Uint8Array } | null {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(uri);
  if (!m) return null;
  const mime = m[1] ?? 'application/octet-stream';
  const body = m[3];
  if (m[2]) {
    const bin = atob(body);
    const data = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
    return { mime, data };
  }
  return { mime, data: new TextEncoder().encode(decodeURIComponent(body)) };
}

function mimeFromName(name: string): string {
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? 'image/svg+xml' : ext === 'mp3' ? 'audio/mpeg' : ext === 'wav' ? 'audio/wav' : ext === 'm4a' || ext === 'aac' ? 'audio/mp4' : ext === 'ogg' || ext === 'opus' ? 'audio/ogg' : 'application/octet-stream';
}

function convertAudio(a: LottieAsset, opts: ConvertOptions): AudioAssetT | null {
  if (!a.p) return null;
  if (a.e === 1 || a.p.startsWith('data:')) {
    const found = decodeDataUri(a.p);
    if (!found) opts.onUnsupported?.(`audio "${a.id}" (unreadable data URI)`);
    return found && new AudioAssetT(a.id, found.mime, found.data as unknown as number[]);
  }
  const data = opts.resolveImage?.(a.u ?? '', a.p);
  return new AudioAssetT(a.id, mimeFromName(a.p), (data ?? []) as unknown as number[], data?.length ? null : `${a.u ?? ''}${a.p}`);
}

function convertImage(a: LottieAsset, opts: ConvertOptions): ImageAssetT | null {
  if (!a.p) return null;
  let found: { mime: string; data: Uint8Array } | null = null;
  if (a.e === 1 || a.p.startsWith('data:')) {
    found = decodeDataUri(a.p);
    if (!found) opts.onUnsupported?.(`image "${a.id}" (unreadable data URI)`);
  } else {
    const data = opts.resolveImage?.(a.u ?? '', a.p) ?? null;
    if (data && data.length > 0) found = { mime: mimeFromName(a.p), data };
  }
  const base = { id: a.id, width: a.w ?? 0, height: a.h ?? 0 };
  if (found) return make(ImageAssetT, { ...base, mime: found.mime, data: found.data as unknown as number[] });
  if (a.e === 1 || a.p.startsWith('data:')) return null;
  // Not embedded and nobody supplied the bytes: keep the reference; the player loads it.
  return make(ImageAssetT, { ...base, mime: mimeFromName(a.p), uri: `${a.u ?? ''}${a.p}` });
}

// ─── Root conversion ───────────────────────────────────────────────────

// ─── Legacy exports ──────────────────────────────────────────────────────

/**
 * lottie-web upgrades old exports before it renders them (`checkVersion` + `checkColors` and
 * `checkShapes` in lottie.js). Same rules here, so old files convert to what lottie-web draws:
 *   < 4.1.9   fill / stroke colors are 0-255, not 0-1
 *   < 4.4.18  the closed flag lives on the shape (`closed`) and the mask (`cl`), not in the path (`c`)
 * Returns the input untouched when it is new enough; otherwise a corrected deep copy.
 */
function upgradeLegacy(json: LottieAnimation): LottieAnimation {
  const older = (min: [number, number, number]) => {
    const v = json.v ? json.v.split('.').map(Number) : [100, 100, 100];
    for (let i = 0; i < 3; i++) if (min[i] !== v[i]) return min[i] > v[i];
    return false;
  };
  const colors = older([4, 1, 9]);
  const shapes = older([4, 4, 18]);
  if (!colors && !shapes) return json;
  const out = structuredClone(json) as LottieAnimation;

  const fixShapes = (arr: any[]) => {
    for (const it of arr) {
      if (it.ty === 'gr') fixShapes(it.it);
      else if (colors && (it.ty === 'fl' || it.ty === 'st') && it.c?.k) {
        const scale = (c: number[] | undefined) => c && [0, 1, 2, 3].forEach((i) => c[i] !== undefined && (c[i] /= 255));
        if (typeof it.c.k[0] === 'object') for (const kf of it.c.k) { scale(kf.s); scale(kf.e); }
        else scale(it.c.k);
      } else if (shapes && it.ty === 'sh' && it.ks?.k) {
        const k = it.ks.k;
        if (k.i) k.c = it.closed;
        else for (const kf of k) { if (kf.s) kf.s[0].c = it.closed; if (kf.e) kf.e[0].c = it.closed; }
      }
    }
  };
  const fixLayers = (layers: any[]) => {
    for (const l of layers) {
      if (shapes && l.hasMask) {
        for (const m of l.masksProperties ?? []) {
          const k = m.pt?.k;
          if (!k) continue;
          if (k.i) k.c = m.cl;
          else for (const kf of k) { if (kf.s) kf.s[0].c = m.cl; if (kf.e) kf.e[0].c = m.cl; }
        }
      }
      if (l.ty === 4 && l.shapes) fixShapes(l.shapes);
    }
  };
  fixLayers(out.layers as any[]);
  for (const a of out.assets ?? []) if (Array.isArray(a.layers)) fixLayers(a.layers as any[]);
  return out;
}

/** Convert a parsed Lottie animation to the object tree (before packing). */
export function convertLottie(source: LottieAnimation, opts: ConvertOptions = {}): AnimationT {
  if (!Array.isArray(source?.layers)) throw new Error('This is not a Lottie animation: it has no "layers" list');
  const json = upgradeLegacy(source);
  const assets = json.assets ?? [];
  // Nothing on an asset says it is sound: only that an audio layer plays it.
  const heard = new Set([json.layers, ...assets.map((a) => a.layers ?? [])].flat().filter((l) => l.ty === 6).map((l) => String(l.refId)));
  const audio = assets.filter((a) => heard.has(String(a.id))).map((a) => convertAudio(a, opts)).filter((a): a is AudioAssetT => a !== null);
  const images = assets.filter((a) => !Array.isArray(a.layers) && !heard.has(String(a.id))).map((a) => convertImage(a, opts)).filter((i): i is ImageAssetT => i !== null);
  const precompAssets = assets.filter((a) => Array.isArray(a.layers));
  assetIndex = {
    precomp: new Map(precompAssets.map((a, i) => [String(a.id), i])),
    image: new Map(images.map((im, i) => [String(im.id), i])),
    audio: new Map(audio.map((a, i) => [String(a.id), i])),
  };
  return finalizeAnimation(quantizePaths(make(AnimationT, {
    version: json.v ?? '0.0.0',
    name: json.nm ?? null,
    width: json.w,
    height: json.h,
    frameRate: json.fr,
    inPoint: json.ip,
    outPoint: json.op,
    layers: json.layers.map((l, i, all) => convertLayer(l, opts, all[i - 1])),
    precomps: precompAssets.map((a) => new PrecompT(a.id, a.layers!.map((l, i, all) => convertLayer(l, opts, all[i - 1])))),
    images,
    audio,
    fonts: convertFonts(json),
    glyphs: convertGlyphs(json, opts),
    markers: (json.markers ?? []).map((m) => make(MarkerT, { name: m.cm ?? '', time: m.tm ?? 0, duration: m.dr ?? 0 })),
  })));
}

/** Pack an object tree into .yggab bytes. */
export function packAnimation(anim: AnimationT): Uint8Array {
  installPathCodec();
  if (!anim.audio?.length) return pack(anim, () => 0); // a silent file carries nothing for it
  return pack(anim);
}

const audioVector = Animation.createAudioVector;
function pack(anim: AnimationT, vector = audioVector): Uint8Array {
  Animation.createAudioVector = vector;
  const builder = new flatbuffers.Builder(1024);
  const offset = anim.pack(builder);
  Animation.finishAnimationBuffer(builder, offset);
  return builder.asUint8Array();
}

export function convertLottieToYgganim(json: LottieAnimation, opts: ConvertOptions = {}): Uint8Array {
  return packAnimation(convertLottie(json, opts));
}
