/**
 * A player's surfaces when the app's own content sits inside the layer stack. The root composition is
 * cut at every slot layer: each run of drawn layers gets a canvas, each slot gets a box the app fills,
 * and they are stacked inside the app's element in paint order.
 */
import { slotKey, slotOf } from '../layers.js';
import { LayerContent, type AnimationT, type LayerT } from '../schema/ygg-animation.js';
import type { openFrame } from './render.js';

/** A slot of the file, and the box to put its content in. */
export interface PlayerSlot {
  /** The layer's `id`, or its `name` when that is empty. */
  readonly name: string;
  /** The box's own size, before the layer's transform. */
  readonly width: number;
  readonly height: number;
  /**
   * The box, `width` x `height` CSS pixels, which the player moves and fades with the layer. It stays the same
   * element as long as the player lives. null when the player draws to a canvas: there is nowhere to put content.
   */
  readonly element: HTMLElement | null;
}

export interface Run {
  canvas: HTMLCanvasElement;
  /** `layers[from]` up to, not including, `layers[to]`. */
  from: number;
  to: number;
}

export interface Stage {
  /** Bottom first. There is always at least one. */
  runs: Run[];
  slots: PlayerSlot[];
  /** Put the slot boxes where `frame` has them. `x` and `y` turn device pixels into CSS pixels. */
  place(frame: ReturnType<typeof openFrame>, x: number, y: number): void;
  destroy(): void;
}

const slotLayers = (anim: AnimationT) => anim.layers.filter((l) => slotOf(l));

/** The file's slots with nowhere to go, for a player drawing to one canvas. */
export function unhostedSlots(anim: AnimationT): PlayerSlot[] {
  return slotLayers(anim).map((l) => ({ name: slotKey(l), width: slotOf(l)!.width, height: slotOf(l)!.height, element: null }));
}

const draws = (l: LayerT) => !l.hidden && !l.isMatteSource && l.contentType !== LayerContent.NullLayer && l.contentType !== LayerContent.SlotLayer;

export function createStage(host: HTMLElement, anim: AnimationT): Stage {
  const doc = host.ownerDocument;
  const before = { position: host.style.position, overflow: host.style.overflow, isolation: host.style.isolation };
  if (!host.style.position && (doc.defaultView?.getComputedStyle(host).position ?? 'static') === 'static') host.style.position = 'relative';
  host.style.overflow = 'hidden';
  host.style.isolation = 'isolate';

  const added: HTMLElement[] = [];
  const add = <T extends HTMLElement>(el: T, css: string): T => {
    el.style.cssText = `position:absolute;left:0;top:0;margin:0;${css}`;
    host.appendChild(el);
    added.push(el);
    return el;
  };

  const runs: Run[] = [];
  const slots: PlayerSlot[] = [];
  const boxes: { layer: LayerT; element: HTMLElement }[] = [];
  const addRun = (from: number, to: number) => {
    // The bottom canvas is always made (it is `player.canvas`); others only if something draws on them.
    if (runs.length > 0 && !anim.layers.slice(from, to).some(draws)) return;
    // Canvases ignore the pointer, so clicks reach the slot content below them.
    runs.push({ canvas: add(doc.createElement('canvas'), 'width:100%;height:100%;display:block;pointer-events:none'), from, to });
  };

  // Layers are listed top first, so walking from the end appends elements in paint order.
  let end = anim.layers.length;
  for (let i = anim.layers.length - 1; i >= 0; i--) {
    const layer = anim.layers[i];
    const slot = slotOf(layer);
    if (!slot) continue;
    if (runs.length === 0 || end > i + 1) addRun(i + 1, end);
    end = i;
    const name = slotKey(layer);
    const element = add(doc.createElement('div'), `width:${slot.width}px;height:${slot.height}px;transform-origin:0 0;visibility:hidden`);
    element.dataset.yggSlot = name;
    boxes.push({ layer, element });
    slots.push({ name, width: slot.width, height: slot.height, element });
  }
  if (runs.length === 0 || end > 0) addRun(0, end);

  return {
    runs,
    slots,
    place(frame, x, y) {
      for (const { layer, element } of boxes) {
        const { visible, matrix: m, opacity } = frame.place(layer);
        // Hidden, never removed: the app's content keeps its state while the layer is out.
        element.style.visibility = visible ? '' : 'hidden';
        if (!visible) continue;
        element.style.opacity = String(opacity);
        element.style.transform = `matrix(${m.a * x},${m.b * y},${m.c * x},${m.d * y},${m.e * x},${m.f * y})`;
      }
    },
    destroy() {
      for (const el of added) el.remove();
      Object.assign(host.style, before);
    },
  };
}
