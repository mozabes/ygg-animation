/**
 * File-level facts every producer fills in the same way: ids, the format revision and the features
 * a file needs. The Lottie converter, the `.ygga` reader and the baker all end by calling this.
 */
import { shapesOf } from './layers.js';
import { Feature, LayerContent, ShapeItem, type AnimationT, type LayerT, type ShapeT } from './schema/ygg-animation.js';

/** The schema revision this build reads and writes. */
export const FORMAT_VERSION = 1;

/** Features this build can draw. A file that lists any other is refused. */
export const SUPPORTED_FEATURES: readonly Feature[] = [Feature.Expressions, Feature.Text, Feature.Effects];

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
 * already set), and set the format version, the required features and `expressionsBaked`.
 */
export function finalizeAnimation(anim: AnimationT): AnimationT {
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
  for (const g of anim.glyphs) eachShape(g.shapes, (s) => all.push(s));
  all.forEach(give);
  for (const o of all) {
    if (o.uid) continue;
    while (taken.has(next)) next++;
    o.uid = next;
    taken.add(next);
  }

  const features = new Set<Feature>();
  if (layers.some((l) => l.expressions.length > 0)) features.add(Feature.Expressions);
  if (layers.some((l) => l.contentType === LayerContent.TextLayer)) features.add(Feature.Text);
  if (layers.some((l) => l.effects.length > 0)) features.add(Feature.Effects);
  anim.formatVersion = FORMAT_VERSION;
  anim.requiredFeatures = [...features].sort((a, b) => a - b);
  anim.expressionsBaked = !features.has(Feature.Expressions) && anim.expressionsBaked;
  return anim;
}

/** Throws if the file needs something this build cannot do. */
export function checkSupported(anim: AnimationT): void {
  const names: Record<number, string> = { [Feature.Expressions]: 'expressions', [Feature.Text]: 'text', [Feature.Effects]: 'effects' };
  for (const f of anim.requiredFeatures) {
    if (!SUPPORTED_FEATURES.includes(f)) throw new Error(`This file needs a feature this player does not have (${names[f] ?? `#${f}`}); update ygg-animation`);
  }
  if (anim.formatVersion > FORMAT_VERSION) throw new Error(`This file is format version ${anim.formatVersion}; this build reads up to ${FORMAT_VERSION}`);
}
