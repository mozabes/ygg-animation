/**
 * A player's surfaces when the app's own content sits inside the layer stack. A composition is cut at
 * every slot layer, and at every precomp layer with a slot somewhere inside: each run of drawn layers
 * gets a canvas, each slot a box the app fills, and each such precomp a group holding its own canvases,
 * boxes and groups. They are stacked inside the app's element in paint order.
 */
import { hostsSlots, precompOf, slotKey, slotOf } from '../layers.js';
import { BlendMode, LayerContent, SlotKind, type AnimationT, type LayerT } from '../schema/ygg-animation.js';
import { GpuSurface, type GpuDevice, type GpuErrorHandler, type GpuSlotContent } from './gpu.js';
import { Mat2D } from './matrix.js';
import type { Ctx2D, OpenFrame } from './render.js';

/** A slot of the file, and the box to put its content in. */
export interface PlayerSlot {
  /** 'element' takes UI in `element`; 'gpu' takes WebGPU drawing (the player's `gpu` option). */
  readonly kind: 'element' | 'gpu';
  /** The layer's `id`, or its `name` when that is empty. */
  readonly name: string;
  /**
   * `name`, prefixed by the precomp layers it is inside ("left/card"). It tells apart the slots of a
   * precomp that is used more than once. The same as `name` in the root composition.
   */
  readonly path: string;
  /** The box's own size, before the layer's transform. */
  readonly width: number;
  readonly height: number;
  /**
   * The box, `width` x `height` CSS pixels, which the player moves and fades with the layer. It stays the same
   * element as long as the player lives. null for a GPU slot, and when the player draws to a canvas: there is
   * nowhere to put content.
   */
  readonly element: HTMLElement | null;
}

type Part =
  | { kind: 'run'; canvas: HTMLCanvasElement; ctx: Ctx2D; from: number; to: number }
  | { kind: 'slot'; layer: LayerT; element: HTMLElement }
  | { kind: 'group'; layer: LayerT; element: HTMLElement; parts: Part[] }
  | { kind: 'gpu'; layer: LayerT; element: HTMLCanvasElement; surface: GpuSurface };

export interface Stage {
  /** The 2D canvases, bottom first. There is always at least one. */
  canvases: HTMLCanvasElement[];
  /** Every canvas, GPU slots' too: they all take the stage's size. */
  surfaces: HTMLCanvasElement[];
  /** Bottom first. */
  slots: PlayerSlot[];
  /** Draw the canvases and put the boxes where `frame` has them. */
  draw(frame: OpenFrame, view: StageView): void;
  /** Whether any GPU slot has been given something to draw (and so a device is wanted). */
  setGpu(content: Record<string, GpuSlotContent> | null, device: GpuDevice | null): boolean;
  destroy(): void;
}

export interface StageView {
  /** Turn device pixels into CSS pixels. */
  x: number;
  y: number;
  /** Composition space to device pixels, and the surfaces' size in those. */
  base: Mat2D;
  width: number;
  height: number;
  frameRate: number;
}

/** A 2D affine matrix as a column-major 4x4. */
const mat4 = (m: Mat2D) => new Float32Array([m.a, m.b, 0, 0, m.c, m.d, 0, 0, 0, 0, 1, 0, m.e, m.f, 0, 1]);

/** Composition space to WebGPU clip space. z runs away from the viewer, as in After Effects. */
function projectionOf({ base: m, width, height }: StageView): Float32Array {
  const depth = 10000;
  return new Float32Array([
    (2 * m.a) / width, (-2 * m.b) / height, 0, 0,
    (2 * m.c) / width, (-2 * m.d) / height, 0, 0,
    0, 0, 1 / (2 * depth), 0,
    (2 * m.e) / width - 1, 1 - (2 * m.f) / height, 0.5, 1,
  ]);
}

/** CSS's names for the blend modes, in the order of the schema's. */
const BLEND: Partial<Record<BlendMode, string>> = {
  [BlendMode.Multiply]: 'multiply', [BlendMode.Screen]: 'screen', [BlendMode.Overlay]: 'overlay', [BlendMode.Darken]: 'darken',
  [BlendMode.Lighten]: 'lighten', [BlendMode.ColorDodge]: 'color-dodge', [BlendMode.ColorBurn]: 'color-burn',
  [BlendMode.HardLight]: 'hard-light', [BlendMode.SoftLight]: 'soft-light', [BlendMode.Difference]: 'difference',
  [BlendMode.Exclusion]: 'exclusion', [BlendMode.Hue]: 'hue', [BlendMode.Saturation]: 'saturation',
  [BlendMode.Color]: 'color', [BlendMode.Luminosity]: 'luminosity',
};

const draws = (l: LayerT) => !l.hidden && !l.isMatteSource && l.contentType !== LayerContent.NullLayer && l.contentType !== LayerContent.SlotLayer;
/** Does the stack have to be cut here? A matte source is never shown, so what is inside it is not either. */
const cuts = (anim: AnimationT, l: LayerT) => !l.isMatteSource && hostsSlots(anim, l);
const pathKey = (l: LayerT) => slotKey(l) || `#${l.index}`;
const MAX_DEPTH = 32;

/** Walk the slots of a composition, bottom first. */
function walkSlots(anim: AnimationT, layers: LayerT[], prefix: string, visit: (layer: LayerT, path: string) => void, depth = 0) {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (!cuts(anim, layer) || depth > MAX_DEPTH) continue;
    if (slotOf(layer)) visit(layer, prefix + slotKey(layer));
    else walkSlots(anim, anim.precomps[precompOf(layer)!.precomp].layers, `${prefix}${pathKey(layer)}/`, visit, depth + 1);
  }
}

const describe = (layer: LayerT, path: string, element: HTMLElement | null): PlayerSlot => ({
  kind: slotOf(layer)!.kind === SlotKind.Gpu ? 'gpu' : 'element', name: slotKey(layer), path, width: slotOf(layer)!.width, height: slotOf(layer)!.height, element,
});

/** The file's slots with nowhere to go, for a player drawing to one canvas. */
export function unhostedSlots(anim: AnimationT): PlayerSlot[] {
  const out: PlayerSlot[] = [];
  walkSlots(anim, anim.layers, '', (layer, path) => out.push(describe(layer, path, null)));
  return out;
}

export function createStage(host: HTMLElement, anim: AnimationT, report: GpuErrorHandler): Stage {
  const doc = host.ownerDocument;
  const before = { position: host.style.position, overflow: host.style.overflow, isolation: host.style.isolation };
  if (!host.style.position && (doc.defaultView?.getComputedStyle(host).position ?? 'static') === 'static') host.style.position = 'relative';
  host.style.overflow = 'hidden';
  host.style.isolation = 'isolate';

  const added: HTMLElement[] = [];
  const canvases: HTMLCanvasElement[] = [];
  const surfaces: HTMLCanvasElement[] = [];
  const gpus: GpuSurface[] = [];
  const slots: PlayerSlot[] = [];
  const make = <T extends HTMLElement>(el: T, css: string): T => {
    el.style.cssText = `position:absolute;left:0;top:0;margin:0;${css}`;
    return el;
  };
  const makeCanvas = (css = '') => {
    // Canvases ignore the pointer, so clicks reach the slot content below them.
    const canvas = make(doc.createElement('canvas'), `width:100%;height:100%;display:block;pointer-events:none${css}`);
    surfaces.push(canvas);
    return canvas;
  };

  const build = (layers: LayerT[], into: HTMLElement, prefix: string, depth: number): Part[] => {
    const parts: Part[] = [];
    const append = (el: HTMLElement) => {
      into.appendChild(el);
      if (into === host) added.push(el);
    };
    const run = (from: number, to: number) => {
      if (!layers.slice(from, to).some(draws)) return;
      const canvas = makeCanvas();
      canvases.push(canvas);
      append(canvas);
      parts.push({ kind: 'run', canvas, ctx: canvas.getContext('2d') as Ctx2D, from, to });
    };
    // Layers are listed top first, so walking from the end appends elements in paint order.
    let end = layers.length;
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (!cuts(anim, layer) || depth > MAX_DEPTH) continue;
      run(i + 1, end);
      end = i;
      const slot = slotOf(layer);
      if (slot?.kind === SlotKind.Gpu) {
        const element = makeCanvas(';visibility:hidden');
        element.dataset.yggSlot = prefix + slotKey(layer);
        append(element);
        const info = describe(layer, prefix + slotKey(layer), null);
        slots.push(info);
        const surface = new GpuSurface(element, info, report);
        gpus.push(surface);
        parts.push({ kind: 'gpu', layer, element, surface });
      } else if (slot) {
        // Inside a group, which lets the pointer through, a box has to ask for it back.
        const element = make(doc.createElement('div'), `width:${slot.width}px;height:${slot.height}px;transform-origin:0 0;visibility:hidden${depth ? ';pointer-events:auto' : ''}`);
        element.dataset.yggSlot = prefix + slotKey(layer);
        append(element);
        slots.push(describe(layer, prefix + slotKey(layer), element));
        parts.push({ kind: 'slot', layer, element });
      } else {
        // A group isolates what is inside, as a precomp does, and takes its opacity, blend mode and clip.
        const element = make(doc.createElement('div'), 'width:100%;height:100%;isolation:isolate;pointer-events:none;visibility:hidden');
        element.dataset.yggGroup = prefix + pathKey(layer);
        element.style.mixBlendMode = BLEND[layer.blendMode] ?? '';
        append(element);
        parts.push({ kind: 'group', layer, element, parts: build(anim.precomps[precompOf(layer)!.precomp].layers, element, `${prefix}${pathKey(layer)}/`, depth + 1) });
      }
    }
    run(0, end);
    return parts;
  };

  const parts = build(anim.layers, host, '', 0);
  if (canvases.length === 0) {
    // Nothing draws, but a player always has a canvas.
    const canvas = makeCanvas();
    canvases.push(canvas);
    host.prepend(canvas);
    added.push(canvas);
  }

  const place = (list: Part[], frame: OpenFrame, view: StageView) => {
    const { x, y } = view;
    for (const part of list) {
      if (part.kind === 'run') {
        frame.draw(part.ctx, part.from, part.to);
        continue;
      }
      const { layer, element } = part;
      const { visible, matrix: m, opacity } = frame.place(layer);
      const inner = part.kind === 'group' ? frame.enter(layer) : null;
      const shown = visible && (part.kind !== 'gpu' || part.surface.ready);
      // Hidden, never removed: the app's content keeps its state while the layer is out.
      element.style.visibility = shown ? '' : 'hidden';
      if (!shown) continue;
      element.style.opacity = String(opacity);
      if (part.kind === 'gpu') {
        const unbase = view.base.invert();
        if (!unbase) continue;
        part.surface.render({
          frame: frame.frame,
          time: frame.frame / view.frameRate,
          model: mat4(Mat2D.mul(unbase, m)),
          projection: projectionOf(view),
        });
        continue;
      }
      if (part.kind === 'slot') {
        element.style.transform = `matrix(${m.a * x},${m.b * y},${m.c * x},${m.d * y},${m.e * x},${m.f * y})`;
        continue;
      }
      const { clipWidth: w, clipHeight: h } = precompOf(layer)!;
      if (w > 0 && h > 0) {
        const corner = (px: number, py: number) => `${(m.a * px + m.c * py + m.e) * x}px ${(m.b * px + m.d * py + m.f) * y}px`;
        element.style.clipPath = `polygon(${corner(0, 0)},${corner(w, 0)},${corner(w, h)},${corner(0, h)})`;
      }
      if (inner) place(part.parts, inner, view);
    }
  };

  return {
    canvases,
    surfaces,
    slots,
    draw: (frame, view) => place(parts, frame, view),
    setGpu(content, device) {
      let wanted = false;
      for (const gpu of gpus) {
        const fill = content?.[gpu.slot.path] ?? content?.[gpu.slot.name] ?? null;
        wanted ||= !!fill;
        gpu.set(fill, device);
        if (!gpu.ready) gpu.canvas.style.visibility = 'hidden';
      }
      return wanted;
    },
    destroy() {
      for (const gpu of gpus) gpu.release();
      for (const el of added) el.remove();
      Object.assign(host.style, before);
    },
  };
}
