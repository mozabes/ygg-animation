/**
 * A layer's content is a union: these read it without casting at every use. A layer whose content
 * is missing or of another kind reads as empty.
 */
import {
  LayerContent,
  MaskMode,
  type MaskT,
  type AnimationT,
  type AudioLayerT,
  type CameraLayerT,
  type ImageLayerT,
  type LayerT,
  type PrecompLayerT,
  type ShapeLayerT,
  type ShapeT,
  type SlotLayerT,
  type SolidLayerT,
  type TextLayerT,
} from './schema/ygg-animation.js';

const NO_SHAPES: ShapeT[] = [];

export const isKind = (l: LayerT, kind: LayerContent) => l.contentType === kind;
export const shapesOf = (l: LayerT): ShapeT[] => (l.contentType === LayerContent.ShapeLayer ? (l.content as ShapeLayerT).shapes : NO_SHAPES);
export const solidOf = (l: LayerT) => (l.contentType === LayerContent.SolidLayer ? (l.content as SolidLayerT) : null);
export const imageOf = (l: LayerT) => (l.contentType === LayerContent.ImageLayer ? (l.content as ImageLayerT) : null);
export const precompOf = (l: LayerT) => (l.contentType === LayerContent.PrecompLayer ? (l.content as PrecompLayerT) : null);
export const textOf = (l: LayerT) => (l.contentType === LayerContent.TextLayer ? (l.content as TextLayerT) : null);
export const cameraOf = (l: LayerT) => (l.contentType === LayerContent.CameraLayer ? (l.content as CameraLayerT) : null);
export const audioOf = (l: LayerT) => (l.contentType === LayerContent.AudioLayer ? (l.content as AudioLayerT) : null);
export const slotOf = (l: LayerT) => (l.contentType === LayerContent.SlotLayer ? (l.content as SlotLayerT) : null);

/** Does this layer take part in a run of 3D layers that paints by depth? */
export const joinsDepthRun = (l: LayerT) => l.threeD && !ignoredByDepth(l);

/** Layers with no picture of their own: nulls, cameras and sound. */
export const isUnseen = (l: LayerT) =>
  l.contentType === LayerContent.NullLayer || l.contentType === LayerContent.CameraLayer || l.contentType === LayerContent.AudioLayer;

/** Layers that neither paint nor stand between 3D layers. */
export const ignoredByDepth = (l: LayerT) => l.hidden || l.isMatteSource || isUnseen(l);

/** What an app calls a slot (and overrides call any layer): its `id`, else its `name`. */
export const slotKey = (l: LayerT) => String(l.id || l.name || '');

/** Is this a slot, or a precomp with one somewhere inside it? */
export function hostsSlots(anim: AnimationT, layer: LayerT, seen = new Set<number>()): boolean {
  if (layer.contentType === LayerContent.SlotLayer) return true;
  const index = precompOf(layer)?.precomp;
  if (index === undefined || seen.has(index)) return false;
  seen.add(index);
  const found = !!anim.precomps[index]?.layers.some((l) => hostsSlots(anim, l, seen));
  seen.delete(index);
  return found;
}

const drawn = new WeakMap<MaskT[], MaskT[]>();

/** The masks that are drawn: `masks` without the ones set to `None` (kept for expressions to read). */
export function drawnMasks(layer: LayerT): MaskT[] {
  const all = layer.masks;
  if (all.length === 0) return all;
  let hit = drawn.get(all);
  if (!hit) drawn.set(all, (hit = all.some((m) => m.mode === MaskMode.None) ? all.filter((m) => m.mode !== MaskMode.None) : all));
  return hit;
}
