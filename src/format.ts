/**
 * File-level facts every producer fills in the same way: the format revision and the features a
 * file needs, plus the helpers for ids and for rounding paths. The Lottie converter, the `.ygga` reader and the baker all end by calling this.
 */
import { precompOf, shapesOf } from './layers.js';
import { Feature, LayerContent, ShapeItem, type AnimationT, type LayerT, type ShapeT } from './schema/ygg-animation.js';

/** The schema revision this build reads and writes. */
export const FORMAT_VERSION = 1;

/** Features this build can draw. A file that lists any other is refused. */
export const SUPPORTED_FEATURES: readonly Feature[] = [Feature.Expressions, Feature.Text, Feature.Effects, Feature.Shaping, Feature.Slots, Feature.ThreeD, Feature.Filters];

function eachLayer(anim: AnimationT): LayerT[] {
  return [...anim.layers, ...anim.precomps.flatMap((p) => p.layers)];
}

function eachShape(shapes: ShapeT[], visit: (s: ShapeT) => void) {
  for (const s of shapes) {
    visit(s);
    if (s.itemType === ShapeItem.GroupShape) eachShape((s.item as unknown as { shapes: ShapeT[] }).shapes, visit);
  }
}

/**
 * Give every layer, shape and mask a `uid` (in document order, starting at 1, keeping any that are
 * already set). Nothing in the player reads them and they cost about a tenth of a compressed file,
 * so producers don't call this: a tool that wants stable identities does, before it saves.
 */
export function assignUids(anim: AnimationT): AnimationT {
  let next = 1;
  const taken = new Set<number>();
  const layers = eachLayer(anim);
  const give = (o: { uid: number }) => {
    if (o.uid && !taken.has(o.uid)) taken.add(o.uid);
    else o.uid = 0;
  };
  // First pass keeps ids that are already there and unique, second hands out the rest.
  const all: { uid: number }[] = [];
  for (const l of layers) {
    all.push(l, ...l.masks);
    eachShape(shapesOf(l), (s) => all.push(s));
  }
  all.forEach(give);
  for (const o of all) {
    if (o.uid) continue;
    while (taken.has(next)) next++;
    o.uid = next;
    taken.add(next);
  }
  return anim;
}

/** Path coordinates are stored in steps of 1/PATH_STEPS of a unit (an error of at most 0.008). */
export const PATH_STEPS = 64;

/**
 * Round every path coordinate (vertices and tangents) to 1/64. Imported data carries noise below
 * any visible size; as float32 that noise is incompressible, and rounding it away makes path-heavy
 * files 15-30% smaller after compression.
 */
export function quantizePaths(anim: AnimationT): AnimationT {
  const seen = new Set<object>();
  const visit = (o: unknown) => {
    if (!o || typeof o !== 'object' || ArrayBuffer.isView(o) || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o)) {
      if (typeof o[0] !== 'number') for (const x of o) visit(x);
      return;
    }
    const v = (o as { vertices?: unknown }).vertices;
    if (Array.isArray(v)) for (let i = 0; i < v.length; i++) v[i] = Math.round(v[i] * PATH_STEPS) / PATH_STEPS;
    for (const x of Object.values(o)) visit(x);
  };
  visit(anim);
  return anim;
}

const SHAPING_ITEMS = new Set<ShapeItem>([ShapeItem.ZigZagShape, ShapeItem.OffsetPathShape, ShapeItem.PuckerBloatShape, ShapeItem.TwistShape, ShapeItem.MergePathsShape]);

/** Anything `Feature.Shaping` covers. */
function usesShaping(layer: LayerT): boolean {
  if (layer.masks.some((m) => m.feather)) return true;
  if (layer.contentType === LayerContent.TextLayer) {
    const text = layer.content as unknown as { path: unknown; documents: { boxSize: number[] }[] };
    if (text.path || text.documents.some((d) => d.boxSize.length)) return true;
  }
  let found = false;
  eachShape(shapesOf(layer), (s) => (found ||= SHAPING_ITEMS.has(s.itemType)));
  return found;
}

/**
 * Set the format version, the required features and `expressionsBaked`. The Lottie converter, the
 * `.ygga` reader and the baker all end by calling this.
 */
export function finalizeAnimation(anim: AnimationT): AnimationT {
  const layers = eachLayer(anim);
  const features = new Set<Feature>();
  if (layers.some((l) => l.expressions.length > 0)) features.add(Feature.Expressions);
  if (layers.some((l) => l.contentType === LayerContent.TextLayer)) features.add(Feature.Text);
  if (layers.some((l) => l.effects.length > 0)) features.add(Feature.Effects);
  if (layers.some(usesShaping)) features.add(Feature.Shaping);
  if (layers.some((l) => l.contentType === LayerContent.SlotLayer)) features.add(Feature.Slots);
  if (layers.some((l) => l.threeD || l.contentType === LayerContent.CameraLayer)) features.add(Feature.ThreeD);
  if (layers.some((l) => l.filters.some((f) => !f.hidden))) features.add(Feature.Filters);
  anim.formatVersion = FORMAT_VERSION;
  anim.requiredFeatures = [...features].sort((a, b) => a - b);
  anim.expressionsBaked = !features.has(Feature.Expressions) && anim.expressionsBaked;
  return anim;
}

/** Throws if the file needs something this build cannot do. */
export function checkSupported(anim: AnimationT): void {
  const names: Record<number, string> = { [Feature.Expressions]: 'expressions', [Feature.Text]: 'text', [Feature.Effects]: 'effects', [Feature.Shaping]: 'shaping', [Feature.Slots]: 'slots', [Feature.ThreeD]: '3D', [Feature.Filters]: 'filters' };
  for (const f of anim.requiredFeatures) {
    if (!SUPPORTED_FEATURES.includes(f)) throw new Error(`This file needs a feature this player does not have (${names[f] ?? `#${f}`}); update ygg-animation`);
  }
  if (anim.formatVersion > FORMAT_VERSION) throw new Error(`This file is format version ${anim.formatVersion}; this build reads up to ${FORMAT_VERSION}`);
  // Drawing a precomp that contains itself would never end.
  const open = new Set<number>();
  const done = new Set<number>();
  const visit = (index: number) => {
    if (done.has(index)) return;
    if (open.has(index)) throw new Error(`Precomp "${anim.precomps[index].id}" contains itself`);
    open.add(index);
    for (const l of anim.precomps[index].layers) {
      const inner = precompOf(l)?.precomp ?? -1;
      if (anim.precomps[inner]) visit(inner);
    }
    open.delete(index);
    done.add(index);
  };
  anim.precomps.forEach((_, i) => visit(i));
}
