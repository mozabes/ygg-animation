/**
 * The .ygga text format, as data: one spec per schema table. The reader and the writer both walk
 * these, so they cannot drift apart. See docs in the README ("The .ygga format").
 *
 * Friendly names are the schema's own camelCase names. What changes is how values are written:
 *   scalar  5                          | { keys: [{ t, v, ease }] }
 *   vector  [x, y]                     | { keys: [...] }
 *   color   "#3373f2" or [r, g, b, a?] | { keys: [...] }
 *   path    { closed, points: [[x, y] | { p: [x, y], in: [dx, dy], out: [dx, dy] }] } | { keys: [...] }
 * and a Transform's fields are written directly on the layer / group / repeater that owns it.
 */
import * as S from '../schema/ygg-animation.js';
import { fromBase64, lowerFirst, toBase64 } from './values.js';

// ─── Kinds ───────────────────────────────────────────────────────────────

export type Kind =
  | { k: 'num' }
  | { k: 'str' }
  | { k: 'bool' }
  | { k: 'enum'; map: Record<number, string> }
  | { k: 'scalar' | 'vector' | 'color' | 'path' }
  | { k: 'table'; spec: () => Spec }
  | { k: 'list'; spec: () => Spec }
  | { k: 'floats' }
  | { k: 'rgb' }
  | { k: 'paths' }
  | { k: 'bytes' }
  | { k: 'ease' }
  | { k: 'ref' };

export interface Field {
  /** The property name on the generated object, if it differs from the friendly name. */
  key?: string;
  kind: Kind;
  required?: boolean;
}

export interface Spec {
  name: string;
  make: () => any;
  fields: Record<string, Field>;
  /** The Transform this table holds is written inline (its fields sit beside the table's own). */
  inline?: { key: string; always: boolean };
  /** Keys the table's `custom` hooks read and write on their own. */
  extraKeys?: string[];
  /** After the generic read: handle `extraKeys`. */
  after?: (o: any, v: any, c: ReadCtx, path: string) => void;
  /** After the generic write: emit `extraKeys`. */
  also?: (o: any, out: any) => void;
}

export interface ReadCtx {
  err(path: string, message: string): void;
  /** The animation's outPoint: a layer that doesn't say when it ends lasts as long as the animation. */
  defaultOut?: number;
  /** `refId`s waiting for the animation's precomps and images to be read, to become indices. */
  readonly assets: { content: any; key: 'precomp' | 'image' | 'audio'; id: string; path: string }[];
  readonly pending: { layer: any; key: 'parentIndex' | 'matteParent'; name: string; path: string }[];
}

const num: Field = { kind: { k: 'num' } };
const str: Field = { kind: { k: 'str' } };
const bool: Field = { kind: { k: 'bool' } };
const scalar: Field = { kind: { k: 'scalar' } };
const vector: Field = { kind: { k: 'vector' } };
const color: Field = { kind: { k: 'color' } };
const ease: Field = { key: 'easing', kind: { k: 'ease' } };

const enumKind = (e: object): Kind => {
  const map: Record<number, string> = {};
  for (const [name, value] of Object.entries(e)) if (typeof value === 'number' && name !== 'NONE') map[value] = lowerFirst(name);
  return { k: 'enum', map };
};
const en = (e: object): Field => ({ kind: enumKind(e) });
const tbl = (spec: () => Spec): Field => ({ kind: { k: 'table', spec } });
const list = (spec: () => Spec): Field => ({ kind: { k: 'list', spec } });

// ─── Transform ───────────────────────────────────────────────────────────

export const TRANSFORM: Spec = {
  name: 'transform',
  make: () => new S.TransformT(),
  fields: {
    anchor: vector, position: vector, scale: vector, rotation: scalar, opacity: scalar, skew: scalar, skewAxis: scalar,
    splitPosition: bool, positionX: scalar, positionY: scalar,
    positionZ: scalar, anchorZ: scalar, scaleZ: scalar, rotationX: scalar, rotationY: scalar,
    orientationX: scalar, orientationY: scalar, orientationZ: scalar,
  },
};
const inlineTransform = { key: 'transform', always: true };

// ─── Keyframes (read and written by hand: their value is a union of shapes) ───

export const KEYFRAME_FIELDS = ['t', 'v', 'ease', 'easeY', 'hold', 'motion', 'colorStops', 'alphaStops'];

// ─── Shapes ──────────────────────────────────────────────────────────────


const RECT: Spec = { name: 'rect', make: () => new S.RectShapeT(), fields: { position: vector, size: vector, roundness: scalar, direction: en(S.PathDirection) } };
const ELLIPSE: Spec = { name: 'ellipse', make: () => new S.EllipseShapeT(), fields: { position: vector, size: vector, direction: en(S.PathDirection) } };
const PATH: Spec = { name: 'path', make: () => new S.PathShapeT(), fields: { path: { kind: { k: 'path' } } } };
const FILL: Spec = { name: 'fill', make: () => new S.FillShapeT(), fields: { color, opacity: scalar, rule: en(S.FillRule) } };
const DASH: Spec = { name: 'dash', make: () => new S.DashT(), fields: { kind: { ...en(S.DashKind), required: true }, value: { ...scalar, required: true } } };
const STROKE: Spec = {
  name: 'stroke',
  make: () => new S.StrokeShapeT(),
  fields: { color, opacity: scalar, width: scalar, lineCap: en(S.LineCap), lineJoin: en(S.LineJoin), miterLimit: num, dashes: list(() => DASH) },
};
const gradientFields = {
  gradientType: en(S.GradientType), startPoint: vector, endPoint: vector, opacity: scalar,
  highlightLength: scalar, highlightAngle: scalar,
};
const GRADIENT_FILL: Spec = {
  name: 'gradientFill',
  make: () => new S.GradientFillShapeT(),
  fields: { ...gradientFields, rule: en(S.FillRule) },
  extraKeys: ['colorStops', 'alphaStops', 'keys'],
};
const GRADIENT_STROKE: Spec = {
  name: 'gradientStroke',
  make: () => new S.GradientStrokeShapeT(),
  fields: { ...gradientFields, width: scalar, lineCap: en(S.LineCap), lineJoin: en(S.LineJoin), miterLimit: num, dashes: list(() => DASH) },
  extraKeys: ['colorStops', 'alphaStops', 'keys'],
};
const TRIM: Spec = { name: 'trim', make: () => new S.TrimShapeT(), fields: { start: scalar, end: scalar, offset: scalar, mode: en(S.TrimMode) } };
const TRANSFORM_SHAPE: Spec = { name: 'transform', make: () => new S.TransformShapeT(), fields: {}, inline: inlineTransform };
const POLYSTAR: Spec = {
  name: 'polystar',
  make: () => new S.PolystarShapeT(),
  fields: {
    starType: en(S.PolystarType), position: vector, points: scalar, rotation: scalar, outerRadius: scalar, outerRoundness: scalar,
    innerRadius: scalar, innerRoundness: scalar, direction: en(S.PathDirection),
  },
};
const ROUNDED: Spec = { name: 'roundedCorners', make: () => new S.RoundedCornersShapeT(), fields: { radius: scalar } };
const ZIGZAG: Spec = { name: 'zigZag', make: () => new S.ZigZagShapeT(), fields: { size: scalar, ridges: scalar, point: en(S.ZigZagPoint) } };
const OFFSET_PATH: Spec = { name: 'offsetPath', make: () => new S.OffsetPathShapeT(), fields: { amount: scalar, join: en(S.LineJoin), miterLimit: scalar } };
const PUCKER_BLOAT: Spec = { name: 'puckerBloat', make: () => new S.PuckerBloatShapeT(), fields: { amount: scalar } };
const TWIST: Spec = { name: 'twist', make: () => new S.TwistShapeT(), fields: { angle: scalar, center: vector } };
const MERGE_PATHS: Spec = { name: 'mergePaths', make: () => new S.MergePathsShapeT(), fields: { mode: en(S.MergeMode) } };
const REPEATER: Spec = {
  name: 'repeater',
  make: () => new S.RepeaterShapeT(),
  fields: { copies: scalar, offset: scalar, composite: en(S.RepeaterComposite), startOpacity: scalar, endOpacity: scalar },
  inline: inlineTransform,
};
const GROUP: Spec = { name: 'group', make: () => new S.GroupShapeT(), fields: { shapes: list(() => SHAPE) }, inline: inlineTransform };

/** The shape types, by friendly name: schema ShapeItem, ShapeItem union member, class and spec. */
export const SHAPE_KINDS: { name: string; type: S.ShapeItem; spec: Spec }[] = [
  { name: 'group', type: S.ShapeItem.GroupShape, spec: GROUP },
  { name: 'rect', type: S.ShapeItem.RectShape, spec: RECT },
  { name: 'ellipse', type: S.ShapeItem.EllipseShape, spec: ELLIPSE },
  { name: 'path', type: S.ShapeItem.PathShape, spec: PATH },
  { name: 'fill', type: S.ShapeItem.FillShape, spec: FILL },
  { name: 'stroke', type: S.ShapeItem.StrokeShape, spec: STROKE },
  { name: 'gradientFill', type: S.ShapeItem.GradientFillShape, spec: GRADIENT_FILL },
  { name: 'gradientStroke', type: S.ShapeItem.GradientStrokeShape, spec: GRADIENT_STROKE },
  { name: 'trim', type: S.ShapeItem.TrimShape, spec: TRIM },
  { name: 'transform', type: S.ShapeItem.TransformShape, spec: TRANSFORM_SHAPE },
  { name: 'polystar', type: S.ShapeItem.PolystarShape, spec: POLYSTAR },
  { name: 'roundedCorners', type: S.ShapeItem.RoundedCornersShape, spec: ROUNDED },
  { name: 'repeater', type: S.ShapeItem.RepeaterShape, spec: REPEATER },
  { name: 'zigZag', type: S.ShapeItem.ZigZagShape, spec: ZIGZAG },
  { name: 'offsetPath', type: S.ShapeItem.OffsetPathShape, spec: OFFSET_PATH },
  { name: 'puckerBloat', type: S.ShapeItem.PuckerBloatShape, spec: PUCKER_BLOAT },
  { name: 'twist', type: S.ShapeItem.TwistShape, spec: TWIST },
  { name: 'mergePaths', type: S.ShapeItem.MergePathsShape, spec: MERGE_PATHS },
];

/** A Shape is a union wrapper; it is read and written by hand (see ygga.ts). */
export const SHAPE: Spec = { name: 'shape', make: () => new S.ShapeT(), fields: {} };

// ─── Masks, text, effects, assets, layers ────────────────────────────────

export const MASK: Spec = {
  name: 'mask',
  make: () => new S.MaskT(),
  fields: { path: { kind: { k: 'path' } }, opacity: scalar, mode: en(S.MaskMode), inverted: bool, expansion: scalar, feather: vector, name: str },
};

const TEXT_DOCUMENT: Spec = {
  name: 'textDocument',
  make: () => new S.TextDocumentT(),
  fields: {
    t: { key: 'time', kind: { k: 'num' } }, text: { ...str, required: true }, font: str, size: num,
    justify: en(S.TextJustify), tracking: num, lineHeight: num, baselineShift: num,
    fill: { kind: { k: 'rgb' } }, stroke: { kind: { k: 'rgb' } }, strokeWidth: num, strokeOverFill: bool,
    boxSize: { kind: { k: 'floats' } }, boxPosition: { kind: { k: 'floats' } },
  },
};

const TEXT_ANIMATOR: Spec = {
  name: 'textAnimator',
  make: () => new S.TextAnimatorT(),
  fields: {
    units: en(S.RangeUnits),
    basedOn: en(S.RangeBasedOn),
    shape: en(S.RangeShape),
    rangeStart: scalar, rangeEnd: scalar, rangeOffset: scalar, amount: scalar, easeHigh: scalar, easeLow: scalar, randomize: bool,
    fillColor: color, strokeColor: color, strokeWidth: scalar, tracking: scalar, smoothness: scalar,
  },
  inline: { key: 'transform', always: false },
};

const TEXT_PATH: Spec = {
  name: 'textPath',
  make: () => new S.TextPathT(),
  fields: { mask: num, firstMargin: scalar, lastMargin: scalar, reverse: bool, perpendicular: bool, forceAlignment: bool },
};

const EFFECT_CONTROL: Spec = {
  name: 'effectControl',
  make: () => new S.EffectControlT(),
  fields: {
    name: str, matchName: str,
    kind: en(S.EffectKind),
    scalar, vector, color,
  },
};
/** The filter types, by friendly name. Missing values take After Effects' defaults (see render.ts). */
export const FILTER_KINDS: { name: string; type: S.FilterItem; spec: Spec }[] = [
  { name: 'gaussianBlur', type: S.FilterItem.GaussianBlurFilter, spec: { name: 'gaussianBlur', make: () => new S.GaussianBlurFilterT(), fields: { blurriness: scalar, dimensions: en(S.BlurDimensions) } } },
  { name: 'dropShadow', type: S.FilterItem.DropShadowFilter, spec: { name: 'dropShadow', make: () => new S.DropShadowFilterT(), fields: { color, opacity: scalar, direction: scalar, distance: scalar, softness: scalar } } },
];

/** A Filter is a union wrapper, read and written by hand like a Shape. */
export const FILTER: Spec = { name: 'filter', make: () => new S.FilterT(), fields: {} };

const EFFECT: Spec = { name: 'effect', make: () => new S.EffectT(), fields: { name: str, matchName: str, controls: list(() => EFFECT_CONTROL) } };
const EXPRESSION: Spec = { name: 'expression', make: () => new S.ExpressionT(), fields: { path: { ...str, required: true }, source: { ...str, required: true } } };

export const LAYER: Spec = {
  name: 'layer',
  make: () => new S.LayerT(),
  fields: {
    index: num, name: str, id: str,
    parent: { key: 'parentIndex', kind: { k: 'ref' } },
    inPoint: num, outPoint: num, startTime: num, timeStretch: num, hidden: bool, autoOrient: bool, threeD: bool, cache: bool,
    blendMode: en(S.BlendMode), matteType: en(S.MatteType), isMatteSource: bool, matteParent: { kind: { k: 'ref' } },
    masks: list(() => MASK), filters: list(() => FILTER),
    effects: list(() => EFFECT), expressions: list(() => EXPRESSION),
  },
  inline: inlineTransform,
};

/**
 * What a layer is: the friendly `type`, the schema's `LayerContent` and the table that holds the
 * type-specific fields. In text these sit beside the layer's own fields (the layer is flat); `refId`
 * (a precomp's or image's id) is read and written by name and stored as an index into the asset list.
 */
export const LAYER_KINDS: { name: string; content: S.LayerContent; spec: Spec; asset?: 'precomp' | 'image' | 'audio' }[] = [
  { name: 'shape', content: S.LayerContent.ShapeLayer, spec: { name: 'shapeLayer', make: () => new S.ShapeLayerT(), fields: { shapes: list(() => SHAPE) } } },
  {
    name: 'solid', content: S.LayerContent.SolidLayer,
    spec: { name: 'solidLayer', make: () => new S.SolidLayerT(), fields: { width: num, height: num, color: { kind: { k: 'rgb' } } } },
  },
  { name: 'image', content: S.LayerContent.ImageLayer, asset: 'image', spec: { name: 'imageLayer', make: () => new S.ImageLayerT(), fields: {}, extraKeys: ['refId'] } },
  {
    name: 'precomp', content: S.LayerContent.PrecompLayer, asset: 'precomp',
    spec: { name: 'precompLayer', make: () => new S.PrecompLayerT(), fields: { timeRemap: scalar, clipWidth: num, clipHeight: num }, extraKeys: ['refId'] },
  },
  {
    name: 'text', content: S.LayerContent.TextLayer,
    spec: { name: 'textLayer', make: () => new S.TextLayerT(), fields: { documents: list(() => TEXT_DOCUMENT), animators: list(() => TEXT_ANIMATOR), path: tbl(() => TEXT_PATH) } },
  },
  { name: 'null', content: S.LayerContent.NullLayer, spec: { name: 'nullLayer', make: () => new S.NullLayerT(), fields: {} } },
  { name: 'slot', content: S.LayerContent.SlotLayer, spec: { name: 'slotLayer', make: () => new S.SlotLayerT(), fields: { kind: en(S.SlotKind), width: num, height: num } } },
  { name: 'camera', content: S.LayerContent.CameraLayer, spec: { name: 'cameraLayer', make: () => new S.CameraLayerT(), fields: { zoom: scalar, lookAt: vector, lookAtZ: scalar } } },
  { name: 'audio', content: S.LayerContent.AudioLayer, asset: 'audio', spec: { name: 'audioLayer', make: () => new S.AudioLayerT(), fields: { volume: scalar }, extraKeys: ['refId'] } },
];

const PRECOMP: Spec = { name: 'precomp', make: () => new S.PrecompT(), fields: { id: { ...str, required: true }, layers: { kind: { k: 'list', spec: () => LAYER } } } };
const IMAGE: Spec = {
  name: 'image',
  make: () => new S.ImageAssetT(),
  fields: { id: { ...str, required: true }, width: num, height: num, mime: str, data: { kind: { k: 'bytes' } }, uri: str },
};
const AUDIO: Spec = {
  name: 'audio',
  make: () => new S.AudioAssetT(),
  fields: { id: { ...str, required: true }, mime: str, data: { kind: { k: 'bytes' } }, uri: str },
};
const FONT: Spec = {
  name: 'font',
  make: () => new S.FontT(),
  fields: { name: str, family: str, style: str, ascent: num, data: { kind: { k: 'bytes' } }, format: en(S.FontFormat) },
};
const GLYPH: Spec = {
  name: 'glyph',
  make: () => new S.GlyphT(),
  fields: { ch: { ...str, required: true }, family: str, style: str, size: num, advance: num, paths: { kind: { k: 'paths' } } },
};

/** A named range of the timeline: `time` and `duration` are frames. */
export const MARKER: Spec = {
  name: 'marker',
  make: () => new S.MarkerT(),
  fields: { name: str, time: num, duration: num },
};

export const ANIMATION: Spec = {
  name: 'animation',
  make: () => new S.AnimationT(),
  fields: {
    version: str, name: str, width: num, height: num, frameRate: num, inPoint: num, outPoint: num,
    layers: list(() => LAYER), precomps: list(() => PRECOMP), images: list(() => IMAGE), audio: list(() => AUDIO), fonts: list(() => FONT), glyphs: list(() => GLYPH),
    markers: list(() => MARKER),
  },
};

/** Every table spec, for generating the reference docs from the same data the reader uses. */
export const ALL_SPECS: Spec[] = [
  ANIMATION, MARKER, LAYER, ...LAYER_KINDS.map((k) => k.spec), TRANSFORM, MASK, ...SHAPE_KINDS.map((k) => k.spec), ...FILTER_KINDS.map((k) => k.spec), DASH, PRECOMP, IMAGE, AUDIO, FONT, GLYPH,
  TEXT_DOCUMENT, TEXT_ANIMATOR, EFFECT, EFFECT_CONTROL, EXPRESSION,
];

export { fromBase64, toBase64 };
