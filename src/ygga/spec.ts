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
const named = (map: Record<number, string>): Kind => ({ k: 'enum', map });
const en = (e: object): Field => ({ kind: enumKind(e) });
const nm = (map: Record<number, string>): Field => ({ kind: named(map) });
const tbl = (spec: () => Spec): Field => ({ kind: { k: 'table', spec } });
const list = (spec: () => Spec): Field => ({ kind: { k: 'list', spec } });

// ─── Transform ───────────────────────────────────────────────────────────

export const TRANSFORM: Spec = {
  name: 'transform',
  make: () => new S.TransformT(),
  fields: {
    anchor: vector, position: vector, scale: vector, rotation: scalar, opacity: scalar, skew: scalar, skewAxis: scalar,
    splitPosition: bool, positionX: scalar, positionY: scalar,
  },
};
const inlineTransform = { key: 'transform', always: true };

// ─── Keyframes (read and written by hand: their value is a union of shapes) ───

export const KEYFRAME_FIELDS = ['t', 'v', 'ease', 'easeY', 'hold', 'motion', 'colorStops', 'alphaStops'];

// ─── Shapes ──────────────────────────────────────────────────────────────

const DIRECTION = { 1: 'clockwise', 3: 'counterclockwise' };

const RECT: Spec = { name: 'rect', make: () => new S.RectShapeT(), fields: { position: vector, size: vector, roundness: scalar, direction: nm(DIRECTION) } };
const ELLIPSE: Spec = { name: 'ellipse', make: () => new S.EllipseShapeT(), fields: { position: vector, size: vector, direction: nm(DIRECTION) } };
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
  extraKeys: ['colorStops', 'alphaStops', 'keys', 'mergedStops'],
};
const GRADIENT_STROKE: Spec = {
  name: 'gradientStroke',
  make: () => new S.GradientStrokeShapeT(),
  fields: { ...gradientFields, width: scalar, lineCap: en(S.LineCap), lineJoin: en(S.LineJoin), miterLimit: num, dashes: list(() => DASH) },
  extraKeys: ['colorStops', 'alphaStops', 'keys', 'mergedStops'],
};
const TRIM: Spec = { name: 'trim', make: () => new S.TrimShapeT(), fields: { start: scalar, end: scalar, offset: scalar, mode: en(S.TrimMode) } };
const TRANSFORM_SHAPE: Spec = { name: 'transform', make: () => new S.TransformShapeT(), fields: {}, inline: inlineTransform };
const POLYSTAR: Spec = {
  name: 'polystar',
  make: () => new S.PolystarShapeT(),
  fields: {
    starType: en(S.PolystarType), position: vector, points: scalar, rotation: scalar, outerRadius: scalar, outerRoundness: scalar,
    innerRadius: scalar, innerRoundness: scalar, direction: nm(DIRECTION),
  },
};
const ROUNDED: Spec = { name: 'roundedCorners', make: () => new S.RoundedCornersShapeT(), fields: { radius: scalar } };
const REPEATER: Spec = {
  name: 'repeater',
  make: () => new S.RepeaterShapeT(),
  fields: { copies: scalar, offset: scalar, composite: en(S.RepeaterComposite), startOpacity: scalar, endOpacity: scalar },
  inline: inlineTransform,
};
const GROUP: Spec = { name: 'group', make: () => new S.GroupShapeT(), fields: { shapes: list(() => SHAPE) }, inline: inlineTransform };

/** The shape types, by friendly name: schema ShapeType, ShapeItem union member, class and spec. */
export const SHAPE_KINDS: { name: string; type: S.ShapeType; item: S.ShapeItem; spec: Spec }[] = [
  { name: 'group', type: S.ShapeType.Group, item: S.ShapeItem.GroupShape, spec: GROUP },
  { name: 'rect', type: S.ShapeType.Rect, item: S.ShapeItem.RectShape, spec: RECT },
  { name: 'ellipse', type: S.ShapeType.Ellipse, item: S.ShapeItem.EllipseShape, spec: ELLIPSE },
  { name: 'path', type: S.ShapeType.Path, item: S.ShapeItem.PathShape, spec: PATH },
  { name: 'fill', type: S.ShapeType.Fill, item: S.ShapeItem.FillShape, spec: FILL },
  { name: 'stroke', type: S.ShapeType.Stroke, item: S.ShapeItem.StrokeShape, spec: STROKE },
  { name: 'gradientFill', type: S.ShapeType.GradientFill, item: S.ShapeItem.GradientFillShape, spec: GRADIENT_FILL },
  { name: 'gradientStroke', type: S.ShapeType.GradientStroke, item: S.ShapeItem.GradientStrokeShape, spec: GRADIENT_STROKE },
  { name: 'trim', type: S.ShapeType.Trim, item: S.ShapeItem.TrimShape, spec: TRIM },
  { name: 'transform', type: S.ShapeType.Transform, item: S.ShapeItem.TransformShape, spec: TRANSFORM_SHAPE },
  { name: 'polystar', type: S.ShapeType.Polystar, item: S.ShapeItem.PolystarShape, spec: POLYSTAR },
  { name: 'roundedCorners', type: S.ShapeType.RoundedCorners, item: S.ShapeItem.RoundedCornersShape, spec: ROUNDED },
  { name: 'repeater', type: S.ShapeType.Repeater, item: S.ShapeItem.RepeaterShape, spec: REPEATER },
];

/** A Shape is a union wrapper; it is read and written by hand (see ygga.ts). */
export const SHAPE: Spec = { name: 'shape', make: () => new S.ShapeT(), fields: {} };

// ─── Masks, text, effects, assets, layers ────────────────────────────────

export const MASK: Spec = {
  name: 'mask',
  make: () => new S.MaskT(),
  fields: { path: { kind: { k: 'path' } }, opacity: scalar, mode: en(S.MaskMode), inverted: bool, expansion: scalar, name: str },
};

const TEXT_DOCUMENT: Spec = {
  name: 'textDocument',
  make: () => new S.TextDocumentT(),
  fields: {
    t: { key: 'time', kind: { k: 'num' } }, text: { ...str, required: true }, font: str, size: num,
    justify: nm({ 0: 'left', 1: 'right', 2: 'center' }), tracking: num, lineHeight: num, baselineShift: num,
    fill: { kind: { k: 'rgb' } }, stroke: { kind: { k: 'rgb' } }, strokeWidth: num, strokeOverFill: bool,
  },
};

const TEXT_ANIMATOR: Spec = {
  name: 'textAnimator',
  make: () => new S.TextAnimatorT(),
  fields: {
    units: nm({ 1: 'percent', 2: 'index' }),
    basedOn: nm({ 1: 'characters', 2: 'charactersNoSpaces', 3: 'words', 4: 'lines' }),
    shape: nm({ 1: 'square', 2: 'rampUp', 3: 'rampDown', 4: 'triangle', 5: 'round', 6: 'smooth' }),
    rangeStart: scalar, rangeEnd: scalar, rangeOffset: scalar, amount: scalar, easeHigh: scalar, easeLow: scalar, randomize: bool,
    fillColor: color, strokeColor: color, strokeWidth: scalar, tracking: scalar, smoothness: scalar,
  },
  inline: { key: 'transform', always: false },
};

const EFFECT_CONTROL: Spec = {
  name: 'effectControl',
  make: () => new S.EffectControlT(),
  fields: {
    name: str, matchName: str,
    kind: nm({ 0: 'slider', 1: 'angle', 2: 'color', 3: 'point', 4: 'checkbox', 7: 'dropdown', 10: 'layer' }),
    scalar, vector, color,
  },
};
const EFFECT: Spec = { name: 'effect', make: () => new S.EffectT(), fields: { name: str, matchName: str, controls: list(() => EFFECT_CONTROL) } };
const EXPRESSION: Spec = { name: 'expression', make: () => new S.ExpressionT(), fields: { path: { ...str, required: true }, source: { ...str, required: true } } };

export const LAYER: Spec = {
  name: 'layer',
  make: () => new S.LayerT(),
  fields: {
    type: { ...en(S.LayerType), required: true },
    index: num, name: str, id: str,
    parent: { key: 'parentIndex', kind: { k: 'ref' } },
    inPoint: num, outPoint: num, startTime: num, timeStretch: num, hidden: bool, autoOrient: bool,
    blendMode: en(S.BlendMode), matteType: en(S.MatteType), isMatteSource: bool, matteParent: { kind: { k: 'ref' } },
    masks: list(() => MASK), referenceMasks: list(() => MASK),
    shapes: list(() => SHAPE),
    refId: str, timeRemap: scalar, precompWidth: num, precompHeight: num,
    solidWidth: num, solidHeight: num, solidColor: str,
    text: list(() => TEXT_DOCUMENT), textAnimators: list(() => TEXT_ANIMATOR),
    effects: list(() => EFFECT), expressions: list(() => EXPRESSION),
  },
  inline: inlineTransform,
};

const PRECOMP: Spec = { name: 'precomp', make: () => new S.PrecompT(), fields: { id: { ...str, required: true }, layers: { kind: { k: 'list', spec: () => LAYER } } } };
const IMAGE: Spec = {
  name: 'image',
  make: () => new S.ImageAssetT(),
  fields: { id: { ...str, required: true }, width: num, height: num, mime: str, data: { kind: { k: 'bytes' } }, uri: str },
};
const FONT: Spec = { name: 'font', make: () => new S.FontT(), fields: { name: str, family: str, style: str, ascent: num } };
const GLYPH: Spec = {
  name: 'glyph',
  make: () => new S.GlyphT(),
  fields: { ch: { ...str, required: true }, family: str, style: str, size: num, advance: num, shapes: list(() => SHAPE) },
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
    layers: list(() => LAYER), precomps: list(() => PRECOMP), images: list(() => IMAGE), fonts: list(() => FONT), glyphs: list(() => GLYPH),
    markers: list(() => MARKER),
  },
};

/** Every table spec, for generating the reference docs from the same data the reader uses. */
export const ALL_SPECS: Spec[] = [
  ANIMATION, MARKER, LAYER, TRANSFORM, MASK, ...SHAPE_KINDS.map((k) => k.spec), DASH, PRECOMP, IMAGE, FONT, GLYPH,
  TEXT_DOCUMENT, TEXT_ANIMATOR, EFFECT, EFFECT_CONTROL, EXPRESSION,
];

export { fromBase64, toBase64 };
