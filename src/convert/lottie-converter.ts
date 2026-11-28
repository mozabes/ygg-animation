/* eslint-disable @typescript-eslint/no-explicit-any */
import * as flatbuffers from 'flatbuffers';
import {
  AnimationT,
  AnimatedScalarT,
  AnimatedVectorT,
  AnimatedColorT,
  AnimatedPathT,
  StaticScalarT,
  StaticVectorT,
  StaticColorT,
  StaticPathT,
  ScalarKeyframeT,
  VectorKeyframeT,
  ColorKeyframeT,
  PathKeyframeT,
  BezierHandleT,
  TransformT,
  LayerT,
  ShapeT,
  GroupShapeT,
  RectShapeT,
  EllipseShapeT,
  PathShapeT,
  FillShapeT,
  StrokeShapeT,
  GradientFillShapeT,
  GradientStrokeShapeT,
  TrimShapeT,
  TransformShapeT,
  MaskT,
  PrecompT,
} from '../schema/ygg-animation.js';
import {
  LayerType,
  ShapeType,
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
} from '../schema/ygg-animation.js';
import { Animation } from '../schema/ygg-animation/animation.js';

// ─── Lottie JSON types (minimal, just what we read) ────────────────────

interface LottieAnimation {
  v?: string;
  nm?: string;
  w: number;
  h: number;
  fr: number;
  ip: number;
  op: number;
  layers: LottieLayer[];
  assets?: LottieAsset[];
}

interface LottieAsset {
  id: string;
  layers?: LottieLayer[];
}

interface LottieLayer {
  ty: number;
  ind?: number;
  nm?: string;
  parent?: number;
  ip: number;
  op: number;
  st?: number;
  ks?: any;
  bm?: number;
  tt?: number;
  masksProperties?: any[];
  shapes?: any[];
  refId?: string;
  tm?: any;
  sw?: number;
  sh?: number;
  sc?: string;
}

// ─── Easing ────────────────────────────────────────────────────────────

function convertEasing(kf: any): BezierHandleT | null {
  if (!kf.o || !kf.i) return null;
  const ox = Array.isArray(kf.o.x) ? kf.o.x[0] : kf.o.x;
  const oy = Array.isArray(kf.o.y) ? kf.o.y[0] : kf.o.y;
  const ix = Array.isArray(kf.i.x) ? kf.i.x[0] : kf.i.x;
  const iy = Array.isArray(kf.i.y) ? kf.i.y[0] : kf.i.y;
  return new BezierHandleT(ox ?? 0, oy ?? 0, ix ?? 0, iy ?? 0);
}

// ─── Scalar properties ─────────────────────────────────────────────────

function convertScalarProp(prop: any): {
  type: ScalarValue;
  value: StaticScalarT | AnimatedScalarT | null;
} {
  if (!prop) return { type: ScalarValue.NONE, value: null };

  if (prop.a === 1 && Array.isArray(prop.k)) {
    const keyframes = convertScalarKeyframes(prop.k);
    return {
      type: ScalarValue.AnimatedScalar,
      value: new AnimatedScalarT(keyframes),
    };
  }

  const val = Array.isArray(prop.k) ? prop.k[0] : (prop.k ?? 0);
  return {
    type: ScalarValue.StaticScalar,
    value: new StaticScalarT(val),
  };
}

function convertScalarKeyframes(kfs: any[]): ScalarKeyframeT[] {
  const result: ScalarKeyframeT[] = [];
  for (let i = 0; i < kfs.length; i++) {
    const kf = kfs[i];
    if (kf.t === undefined) continue;

    // Value: prefer "s" (start value), fall back to "e" from previous keyframe
    let value = 0;
    if (kf.s !== undefined) {
      value = Array.isArray(kf.s) ? kf.s[0] : kf.s;
    }

    result.push(new ScalarKeyframeT(kf.t, value, convertEasing(kf)));
  }
  return result;
}

// ─── Vector properties ─────────────────────────────────────────────────

function convertVectorProp(prop: any): {
  type: VectorValue;
  value: StaticVectorT | AnimatedVectorT | null;
} {
  if (!prop) return { type: VectorValue.NONE, value: null };

  if (prop.a === 1 && Array.isArray(prop.k)) {
    const keyframes = convertVectorKeyframes(prop.k);
    return {
      type: VectorValue.AnimatedVector,
      value: new AnimatedVectorT(keyframes),
    };
  }

  const k = prop.k ?? [0, 0];
  return {
    type: VectorValue.StaticVector,
    value: new StaticVectorT(k[0] ?? 0, k[1] ?? 0),
  };
}

function convertVectorKeyframes(kfs: any[]): VectorKeyframeT[] {
  const result: VectorKeyframeT[] = [];
  for (const kf of kfs) {
    if (kf.t === undefined) continue;
    const s = kf.s ?? [0, 0];
    result.push(
      new VectorKeyframeT(kf.t, s[0] ?? 0, s[1] ?? 0, convertEasing(kf))
    );
  }
  return result;
}

// ─── Color properties ──────────────────────────────────────────────────

function convertColorProp(prop: any): {
  type: ColorValue;
  value: StaticColorT | AnimatedColorT | null;
} {
  if (!prop) return { type: ColorValue.NONE, value: null };

  if (prop.a === 1 && Array.isArray(prop.k)) {
    const keyframes = convertColorKeyframes(prop.k);
    return {
      type: ColorValue.AnimatedColor,
      value: new AnimatedColorT(keyframes),
    };
  }

  const k = prop.k ?? [0, 0, 0, 1];
  return {
    type: ColorValue.StaticColor,
    value: new StaticColorT(k[0] ?? 0, k[1] ?? 0, k[2] ?? 0, k[3] ?? 1),
  };
}

function convertColorKeyframes(kfs: any[]): ColorKeyframeT[] {
  const result: ColorKeyframeT[] = [];
  for (const kf of kfs) {
    if (kf.t === undefined) continue;
    const s = kf.s ?? [0, 0, 0, 1];
    result.push(
      new ColorKeyframeT(
        kf.t,
        s[0] ?? 0,
        s[1] ?? 0,
        s[2] ?? 0,
        s[3] ?? 1,
        convertEasing(kf)
      )
    );
  }
  return result;
}

// ─── Path properties ───────────────────────────────────────────────────

function flattenPathData(
  shapeData: any
): { vertices: number[]; closed: boolean } {
  const v = shapeData.v ?? [];
  const i = shapeData.i ?? [];
  const o = shapeData.o ?? [];
  const closed = shapeData.c ?? false;
  const vertices: number[] = [];
  for (let idx = 0; idx < v.length; idx++) {
    vertices.push(
      v[idx]?.[0] ?? 0,
      v[idx]?.[1] ?? 0,
      i[idx]?.[0] ?? 0,
      i[idx]?.[1] ?? 0,
      o[idx]?.[0] ?? 0,
      o[idx]?.[1] ?? 0
    );
  }
  return { vertices, closed };
}

function convertPathProp(prop: any): {
  type: PathValue;
  value: StaticPathT | AnimatedPathT | null;
} {
  if (!prop) return { type: PathValue.NONE, value: null };

  if (prop.a === 1 && Array.isArray(prop.k)) {
    const keyframes: PathKeyframeT[] = [];
    for (const kf of prop.k) {
      if (kf.t === undefined) continue;
      const s = kf.s?.[0] ?? kf.s ?? {};
      const { vertices, closed } = flattenPathData(s);
      keyframes.push(
        new PathKeyframeT(kf.t, vertices, closed, convertEasing(kf))
      );
    }
    return { type: PathValue.AnimatedPath, value: new AnimatedPathT(keyframes) };
  }

  // Static — prop.k is the shape data directly
  const shapeData = prop.k ?? {};
  const { vertices, closed } = flattenPathData(shapeData);
  return {
    type: PathValue.StaticPath,
    value: new StaticPathT(vertices, closed),
  };
}

// ─── Transform ─────────────────────────────────────────────────────────

function convertTransform(ks: any): TransformT | null {
  if (!ks) return null;
  const anchor = convertVectorProp(ks.a);
  const position = convertVectorProp(ks.p);
  const scale = convertVectorProp(ks.s);
  const rotation = convertScalarProp(ks.r);
  const opacity = convertScalarProp(ks.o);

  return new TransformT(
    anchor.type,
    anchor.value,
    position.type,
    position.value,
    scale.type,
    scale.value,
    rotation.type,
    rotation.value,
    opacity.type,
    opacity.value
  );
}

// ─── Shapes ────────────────────────────────────────────────────────────

function convertShape(s: any): ShapeT | null {
  switch (s.ty) {
    case 'gr':
      return convertGroupShape(s);
    case 'rc':
      return convertRectShape(s);
    case 'el':
      return convertEllipseShape(s);
    case 'sh':
      return convertPathShape(s);
    case 'fl':
      return convertFillShape(s);
    case 'st':
      return convertStrokeShape(s);
    case 'gf':
      return convertGradientFillShape(s);
    case 'gs':
      return convertGradientStrokeShape(s);
    case 'tm':
      return convertTrimShape(s);
    case 'tr':
      return convertTransformShape(s);
    default:
      // Unsupported shape types (rp=repeater, sr=polystar, etc.) — skip
      return null;
  }
}

function convertGroupShape(s: any): ShapeT {
  const children: ShapeT[] = [];
  let transform: TransformT | null = null;

  for (const item of s.it ?? []) {
    if (item.ty === 'tr') {
      transform = convertTransform(item);
    } else {
      const child = convertShape(item);
      if (child) children.push(child);
    }
  }

  return new ShapeT(
    ShapeType.Group,
    ShapeItem.GroupShape,
    new GroupShapeT(children, transform)
  );
}

function convertRectShape(s: any): ShapeT {
  const pos = convertVectorProp(s.p);
  const size = convertVectorProp(s.s);
  const round = convertScalarProp(s.r);
  return new ShapeT(
    ShapeType.Rect,
    ShapeItem.RectShape,
    new RectShapeT(pos.type, pos.value, size.type, size.value, round.type, round.value)
  );
}

function convertEllipseShape(s: any): ShapeT {
  const pos = convertVectorProp(s.p);
  const size = convertVectorProp(s.s);
  return new ShapeT(
    ShapeType.Ellipse,
    ShapeItem.EllipseShape,
    new EllipseShapeT(pos.type, pos.value, size.type, size.value)
  );
}

function convertPathShape(s: any): ShapeT {
  const path = convertPathProp(s.ks);
  return new ShapeT(
    ShapeType.Path,
    ShapeItem.PathShape,
    new PathShapeT(path.type, path.value)
  );
}

function convertFillShape(s: any): ShapeT {
  const color = convertColorProp(s.c);
  const opacity = convertScalarProp(s.o);
  const rule = s.r === 2 ? FillRule.EvenOdd : FillRule.NonZero;
  return new ShapeT(
    ShapeType.Fill,
    ShapeItem.FillShape,
    new FillShapeT(color.type, color.value, opacity.type, opacity.value, rule)
  );
}

function convertStrokeShape(s: any): ShapeT {
  const color = convertColorProp(s.c);
  const opacity = convertScalarProp(s.o);
  const width = convertScalarProp(s.w);
  const lc = (s.lc ?? 1) - 1; // Lottie 1-indexed → our 0-indexed enum
  const lj = (s.lj ?? 1) - 1;
  return new ShapeT(
    ShapeType.Stroke,
    ShapeItem.StrokeShape,
    new StrokeShapeT(
      color.type,
      color.value,
      opacity.type,
      opacity.value,
      width.type,
      width.value,
      lc as LineCap,
      lj as LineJoin,
      s.ml ?? 4
    )
  );
}

function convertGradientFillShape(s: any): ShapeT {
  const gradType =
    s.t === 2 ? GradientType.Radial : GradientType.Linear;
  const start = convertVectorProp(s.s);
  const end = convertVectorProp(s.e);
  const opacity = convertScalarProp(s.o);
  const rule = s.r === 2 ? FillRule.EvenOdd : FillRule.NonZero;
  const stops = convertGradientStops(s.g);
  return new ShapeT(
    ShapeType.GradientFill,
    ShapeItem.GradientFillShape,
    new GradientFillShapeT(
      gradType,
      start.type,
      start.value,
      end.type,
      end.value,
      stops,
      opacity.type,
      opacity.value,
      rule
    )
  );
}

function convertGradientStrokeShape(s: any): ShapeT {
  const gradType =
    s.t === 2 ? GradientType.Radial : GradientType.Linear;
  const start = convertVectorProp(s.s);
  const end = convertVectorProp(s.e);
  const opacity = convertScalarProp(s.o);
  const width = convertScalarProp(s.w);
  const lc = (s.lc ?? 1) - 1;
  const lj = (s.lj ?? 1) - 1;
  const stops = convertGradientStops(s.g);
  return new ShapeT(
    ShapeType.GradientStroke,
    ShapeItem.GradientStrokeShape,
    new GradientStrokeShapeT(
      gradType,
      start.type,
      start.value,
      end.type,
      end.value,
      stops,
      opacity.type,
      opacity.value,
      width.type,
      width.value,
      lc as LineCap,
      lj as LineJoin,
      s.ml ?? 4
    )
  );
}

function convertGradientStops(g: any): number[] {
  if (!g?.k?.k) return [];
  const raw: number[] = Array.isArray(g.k.k) ? g.k.k : [];
  const count = g.p ?? 0;
  // Lottie stores color stops as [stop, r, g, b, ...] with count entries,
  // optionally followed by opacity stops. We merge to [stop, r, g, b, a, ...]
  const stops: number[] = [];
  for (let i = 0; i < count; i++) {
    const base = i * 4;
    stops.push(
      raw[base] ?? 0,     // stop position
      raw[base + 1] ?? 0, // r
      raw[base + 2] ?? 0, // g
      raw[base + 3] ?? 0, // b
      1.0                  // a (default, opacity stops handled separately if present)
    );
  }
  // If there are opacity stops after the color stops
  const opacityOffset = count * 4;
  if (raw.length > opacityOffset) {
    const opacityCount = Math.floor((raw.length - opacityOffset) / 2);
    for (let i = 0; i < Math.min(opacityCount, count); i++) {
      const oi = opacityOffset + i * 2;
      stops[i * 5 + 4] = raw[oi + 1] ?? 1.0;
    }
  }
  return stops;
}

function convertTrimShape(s: any): ShapeT {
  const start = convertScalarProp(s.s);
  const end = convertScalarProp(s.e);
  const offset = convertScalarProp(s.o);
  const mode = s.m === 2 ? TrimMode.Individually : TrimMode.Simultaneously;
  return new ShapeT(
    ShapeType.Trim,
    ShapeItem.TrimShape,
    new TrimShapeT(
      start.type,
      start.value,
      end.type,
      end.value,
      offset.type,
      offset.value,
      mode
    )
  );
}

function convertTransformShape(s: any): ShapeT {
  return new ShapeT(
    ShapeType.Transform,
    ShapeItem.TransformShape,
    new TransformShapeT(convertTransform(s))
  );
}

// ─── Masks ─────────────────────────────────────────────────────────────

function convertMask(m: any): MaskT {
  const path = convertPathProp(m.pt);
  const opacity = convertScalarProp(m.o);
  const modeMap: Record<string, MaskMode> = {
    a: MaskMode.Add,
    s: MaskMode.Subtract,
    i: MaskMode.Intersect,
    d: MaskMode.Difference,
  };
  return new MaskT(
    path.type,
    path.value,
    opacity.type,
    opacity.value,
    modeMap[m.mode] ?? MaskMode.Add,
    m.inv ?? false
  );
}

// ─── Layers ────────────────────────────────────────────────────────────

const LAYER_TYPE_MAP: Record<number, LayerType> = {
  0: LayerType.Precomp,
  1: LayerType.Solid,
  3: LayerType.Null,
  4: LayerType.Shape,
};

function convertLayer(l: LottieLayer): LayerT {
  const type = LAYER_TYPE_MAP[l.ty] ?? LayerType.Null;
  const transform = convertTransform(l.ks);
  const shapes = (l.shapes ?? [])
    .map(convertShape)
    .filter((s): s is ShapeT => s !== null);
  const masks = (l.masksProperties ?? []).map(convertMask);
  const timeRemap = l.tm ? convertScalarProp(l.tm) : null;

  return new LayerT(
    type,
    l.ind ?? 0,
    l.nm ?? null,
    l.parent ?? -1,
    l.ip,
    l.op,
    l.st ?? 0,
    transform,
    (l.bm ?? 0) as BlendMode,
    (l.tt ?? 0) as MatteType,
    masks,
    shapes,
    l.refId ?? null,
    timeRemap?.type ?? ScalarValue.NONE,
    timeRemap?.value ?? null,
    l.sw ?? 0,
    l.sh ?? 0,
    l.sc ?? null
  );
}

// ─── Root conversion ───────────────────────────────────────────────────

function convertPrecomps(assets: LottieAsset[]): PrecompT[] {
  return assets
    .filter((a) => Array.isArray(a.layers))
    .map(
      (a) =>
        new PrecompT(
          a.id,
          a.layers!.map(convertLayer)
        )
    );
}

export function convertLottieToYgganim(json: LottieAnimation): Uint8Array {
  const anim = new AnimationT(
    json.v ?? '0.0.0',
    json.nm ?? null,
    json.w,
    json.h,
    json.fr,
    json.ip,
    json.op,
    json.layers.map(convertLayer),
    convertPrecomps(json.assets ?? [])
  );

  const builder = new flatbuffers.Builder(1024);
  const offset = anim.pack(builder);
  Animation.finishAnimationBuffer(builder, offset);
  return builder.asUint8Array();
}
