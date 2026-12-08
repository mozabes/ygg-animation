/**
 * The .ygga reference, generated from the spec the reader and writer use (src/ygga/spec.ts), so
 * it is always the real format. Plain TypeScript (no DOM): the site page and the llms.txt builder
 * both use it.
 */
import { ALL_SPECS, LAYER_KINDS, SHAPE_KINDS, type Field, type Kind, type Spec } from '../../../src/ygga/spec';

export interface FieldDoc {
  name: string;
  type: string;
  required: boolean;
  default?: string;
}
export interface TableDoc {
  id: string;
  title: string;
  /** For shapes: the value of `type`. */
  typeValue?: string;
  summary: string;
  inlineTransform: boolean;
  fields: FieldDoc[];
  /** Fields the table reads and writes by hand. */
  extra: FieldDoc[];
}

const TRANSFORM_NAMES = 'position anchor scale rotation opacity skew skewAxis splitPosition positionX positionY positionZ anchorZ scaleZ rotationX rotationY orientationX orientationY orientationZ';

const SUMMARY: Record<string, string> = {
  animation: 'The whole file: a canvas size, a length, and layers (top first).',
  layer: 'One thing on the canvas. `type` says what it is; the fields of that type (the layer tables below) are written beside these. Its transform fields are written directly on it.',
  shapeLayer: 'A layer of shapes (type "shape"). Everything it draws comes from its shapes list.',
  solidLayer: 'A rectangle of one color from (0, 0) to (width, height) in layer space (type "solid").',
  imageLayer: 'A bitmap from the images list (type "image"), drawn at (0, 0) at the image\'s own size.',
  precompLayer: 'Another animation from the precomps list, drawn inside this layer (type "precomp").',
  textLayer: 'Text drawn from glyph outlines (type "text").',
  nullLayer: 'Draws nothing; exists to be a parent (type "null").',
  slotLayer: 'A box in the layer stack that the app fills with its own content (type "slot"), addressed by the layer\'s id or name. Its kind is element (UI) or gpu (WebGPU drawing). May be inside precomps; no masks, mattes or blend mode.',
  cameraLayer: 'A viewpoint for the 3D layers (threeD: true) of its composition (type "camera"). It sits at its position and positionZ; zoom is the distance at which a layer draws at its own size; lookAt turns it to face a point.',
  transform: 'The five controls every layer or group has, written inline on the layer, group, repeater or text animator that owns them. The z and extra rotation fields apply to 3D layers and cameras.',
  mask: 'A path that cuts the layer it is on.',
  group: 'Shapes bundled with their paint, with their own transform.',
  rect: 'A rectangle outline.',
  ellipse: 'A circle or oval outline.',
  path: 'Any outline, from points and handles.',
  fill: 'Paints the inside of the shapes above it in the same list.',
  stroke: 'Draws along the edge of the shapes above it in the same list.',
  gradientFill: 'A fill that fades between colors. Stops: colorStops, alphaStops, or keys to animate.',
  gradientStroke: 'A stroke that fades between colors. Same stop fields as gradientFill.',
  trim: 'Shows only part of the length of the paths above it (percent).',
  polystar: 'A star or regular polygon outline.',
  roundedCorners: 'Rounds the corners of the shapes above it.',
  repeater: 'Copies the shapes above it, each with one more dose of a transform.',
  zigZag: 'Turns each segment of the paths above it into zig zags: `ridges` per segment, `size` high, pointed or smooth.',
  offsetPath: 'Grows (positive `amount`) or shrinks the paths above it.',
  puckerBloat: 'Positive `amount` (percent) bloats the paths above it into petals; negative puckers them into points.',
  twist: 'Turns the paths above it about `center`, most at the middle. Not checked against After Effects.',
  mergePaths: 'Combines the paths above it: merge, add, subtract (the first listed minus the rest), intersect or exclude. Not checked against After Effects.',
  textPath: 'Lays a text layer along one of its masks, starting `firstMargin` along it.',
  dash: 'One dash, gap or offset in a stroke dash pattern.',
  precomp: 'A named animation (its own layers) that precomp layers can play.',
  image: 'A bitmap an image layer draws, embedded as base64 or referenced by uri.',
  font: 'A font a text layer refers to.',
  glyph: 'One character outline for text drawn without a system font.',
  textDocument: 'What a text layer says, from time t until the next document.',
  textAnimator: 'Per-character animation driven by a range selector.',
  effect: 'Effect controls (sliders, colors...) that expressions can read.',
  effectControl: 'One control of an effect.',
  expression: 'JavaScript that computes one property each frame.',
};

function typeOf(k: Kind): string {
  switch (k.k) {
    case 'num': return 'number';
    case 'str': return 'string';
    case 'bool': return 'true | false';
    case 'enum': return Object.values(k.map).map((v) => `"${v}"`).join(' | ');
    case 'scalar': return 'scalar: number | { keys }';
    case 'vector': return 'vector: [x, y] | { keys }';
    case 'color': return 'color: "#rrggbb" | [r, g, b, a?] | { keys }';
    case 'path': return 'path: { closed, points } | { keys }';
    case 'table': return k.spec().name;
    case 'list': return `[${k.spec().name}]`;
    case 'floats': return '[number]';
    case 'rgb': return 'color: "#rrggbb" | [r, g, b]';
    case 'bytes': return 'base64 string';
    case 'paths': return '[path: { closed, points }]';
    case 'ease': return 'easing: name | [outX, outY, inX, inY]';
    case 'ref': return 'layer index | layer name';
  }
}

function defaultOf(spec: Spec, name: string, f: Field): string | undefined {
  if (spec.name === 'animation' && name === 'frameRate') return '30'; // the reader's default, not the schema's
  const base = spec.make();
  const v = base[f.key ?? name];
  if (f.required || v === undefined || v === null) return undefined;
  if (f.kind.k === 'enum') return `"${f.kind.map[v] ?? v}"`;
  if (f.kind.k === 'list' || f.kind.k === 'floats') return undefined;
  if (f.kind.k === 'num' || f.kind.k === 'bool') return String(v);
  return undefined;
}

const EXTRA: Record<string, FieldDoc[]> = {
  gradientFill: stops(),
  gradientStroke: stops(),
};
function stops(): FieldDoc[] {
  return [
    { name: 'colorStops', type: '[[position 0..1, color]]', required: true },
    { name: 'alphaStops', type: '[[position 0..1, alpha 0..1]]', required: false },
    { name: 'keys', type: '[{ t, colorStops, alphaStops?, ease?, hold? }] (instead of colorStops, to animate)', required: false },
  ];
}

export function tables(): TableDoc[] {
  return ALL_SPECS.map((spec) => {
    const shape = SHAPE_KINDS.find((k) => k.spec === spec);
    const layerKind = LAYER_KINDS.find((k) => k.spec === spec);
    const fields: FieldDoc[] = Object.entries(spec.fields).map(([name, f]) => ({
      name,
      type: typeOf(f.kind),
      required: !!f.required,
      default: defaultOf(spec, name, f),
    }));
    if (spec.name === 'layer') {
      fields.unshift({ name: 'type', type: LAYER_KINDS.map((k) => `"${k.name}"`).join(' | '), required: true });
    }
    const extra = [...(EXTRA[spec.name] ?? [])];
    if (layerKind?.asset) {
      extra.push({ name: 'refId', type: `string: the id of the ${layerKind.asset} to show`, required: true });
    }
    const kind = shape?.name ?? layerKind?.name;
    const group = shape ? 'shape' : layerKind ? 'layer' : '';
    return {
      id: group ? `${group}-${kind}` : spec.name,
      title: group ? `${group} ${kind}` : spec.name,
      typeValue: kind,
      summary: SUMMARY[spec.name] ?? '',
      inlineTransform: !!spec.inline,
      fields,
      extra,
    };
  });
}

export const valueForms = [
  ['scalar', '`5`, or `{ "keys": [{ "t": 0, "v": 0, "ease": "easeOut" }, { "t": 30, "v": 100 }] }`'],
  ['vector', '`[x, y]`, or `{ "keys": [{ "t": 0, "v": [0, 0] }, ...] }`; a key can add `easeY`, `hold`, and `motion: { out: [dx, dy], in: [dx, dy] }`'],
  ['color', '`"#3373f2"` (also `#rgb`, `#rrggbbaa`), or `[r, g, b]` / `[r, g, b, a]` in 0..1, or `{ "keys": [{ "t", "v": color }] }`'],
  ['path', '`{ "closed": true, "points": [[x, y], { "p": [x, y], "in": [dx, dy], "out": [dx, dy] }] }`, or `{ "keys": [{ "t", "v": path }] }`. In/out are offsets from the point.'],
  ['easing', '`"linear" | "ease" | "easeIn" | "easeOut" | "easeInOut"` or `[outX, outY, inX, inY]` (CSS cubic-bezier). Written on a keyframe, it shapes the segment leaving it.'],
  ['shape item', '`{ "type": "<shape type>", "name"?: string, ...fields }`; types: ' + SHAPE_KINDS.map((k) => k.name).join(', ')],
] as const;

export const rules = [
  'Frames are counted from 0. Time fields (`t`, `inPoint`, `outPoint`, `startTime`) are frames, not seconds.',
  'Layers are listed top first: the first layer is drawn over the ones after it.',
  '`index` defaults to the layer position (1-based). `parent` and `matteParent` accept an index or a layer name.',
  'A layer without `outPoint` lasts as long as the animation. The animation needs `width`, `height` and `outPoint`; `frameRate` defaults to 30.',
  'A `fill`, `stroke` or `gradient*` paints every shape above it in the same list (and nested groups). Modifiers (`trim`, `roundedCorners`, `repeater`, `zigZag`, `offsetPath`, `puckerBloat`, `twist`, `mergePaths`) act on the shapes above them.',
  'Shapes and groups are positioned relative to their layer or group; (0, 0) is the shape\'s center. y grows downward. Rotation is degrees, clockwise. Scale is percent.',
  'A matte source layer sets `isMatteSource: true` and comes before the layer that sets `matteType`.',
  'Keys must have `t` and `v`. Morphing paths need the same point count in each key.',
  `Transform fields (${TRANSFORM_NAMES}) are written directly on layers, groups, repeaters, transform shapes and text animators.`,
  'Expressions assign `$bm_rt` and run as JavaScript (only run files you trust).',
  '3D is opt-in: a layer with `"threeD": true` takes `positionZ`, `rotationX`, `rotationY` (+z is away from the viewer) and is seen by the composition\'s `camera` layer. Layers without it stay flat on the screen.',
  'A `slot` layer is a box the app fills with its own UI, or with WebGPU drawing when `"kind": "gpu"`. It draws nothing by itself and takes no masks, matte or blend mode.',
];
