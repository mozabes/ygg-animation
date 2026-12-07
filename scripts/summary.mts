/**
 * One line per .yggab / .yggabz: layer, shape and path counts plus a checksum of every path
 * vertex, from the TypeScript reader. The Rust reader (ygg-animation-rs, `cargo run -p ygg-format
 * --example summary`) prints the same lines; the two must match, which proves the packed-path
 * decode and the tree agree. Usage: npx tsx scripts/summary.mts <files...>
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { decode } from '../src/player/player.js';
import { LayerContent, PathValue, ShapeItem } from '../src/schema/ygg-animation.js';
import type { AnimationT, LayerT, ShapeT, PathKeyframeT, StaticPathT, AnimatedPathT } from '../src/schema/ygg-animation.js';

let layers = 0, shapes = 0, paths = 0, verts = 0, vsum = 0;
const addVerts = (v: number[]) => { verts += v.length; for (const x of v) vsum += x; };
const pathValue = (t: PathValue, v: unknown) => {
  if (t === PathValue.StaticPath) { paths++; addVerts((v as StaticPathT).vertices); }
  else if (t === PathValue.AnimatedPath) for (const k of (v as AnimatedPathT).keyframes as PathKeyframeT[]) { paths++; addVerts(k.vertices); }
};
const walkShapes = (list: ShapeT[]) => {
  for (const s of list) {
    shapes++;
    const it = s.item as any;
    if (s.itemType === ShapeItem.PathShape) pathValue(it.pathType, it.path);
    else if (s.itemType === ShapeItem.GroupShape) walkShapes(it.shapes);
  }
};
const walkLayers = (list: LayerT[]) => {
  for (const l of list) {
    layers++;
    if (l.contentType === LayerContent.ShapeLayer) walkShapes((l.content as any).shapes);
    for (const m of l.masks) pathValue(m.pathType, m.path);
  }
};
for (const file of process.argv.slice(2)) {
  layers = shapes = paths = verts = 0; vsum = 0;
  const a: AnimationT = await decode(new Uint8Array(readFileSync(file)));
  walkLayers(a.layers);
  for (const p of a.precomps) walkLayers(p.layers);
  console.log(`${basename(file)} layers=${layers} precomps=${a.precomps.length} images=${a.images.length} shapes=${shapes} paths=${paths} verts=${verts} vsum=${Math.round(vsum * 1000) / 1000}`);
}
