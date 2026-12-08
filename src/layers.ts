/**
 * A layer's content is a union: these read it without casting at every use. A layer whose content
 * is missing or of another kind reads as empty.
 */
import {
  LayerContent,
  MaskMode,
  type MaskT,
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
export const slotOf = (l: LayerT) => (l.contentType === LayerContent.SlotLayer ? (l.content as SlotLayerT) : null);

/** What an app calls a slot (and overrides call any layer): its `id`, else its `name`. */
export const slotKey = (l: LayerT) => String(l.id || l.name || '');

const drawn = new WeakMap<MaskT[], MaskT[]>();

/** The masks that are drawn: `masks` without the ones set to `None` (kept for expressions to read). */
export function drawnMasks(layer: LayerT): MaskT[] {
  const all = layer.masks;
  if (all.length === 0) return all;
  let hit = drawn.get(all);
  if (!hit) drawn.set(all, (hit = all.some((m) => m.mode === MaskMode.None) ? all.filter((m) => m.mode !== MaskMode.None) : all));
  return hit;
}
