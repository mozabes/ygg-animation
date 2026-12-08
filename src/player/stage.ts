/**
 * A player's surfaces when the app's own content sits inside the layer stack. A composition is cut at
 * every slot layer, and at every precomp layer with a slot somewhere inside: each run of drawn layers
 * gets a canvas, each slot a box the app fills, and each such precomp a group holding its own canvases,
 * boxes and groups. They are stacked inside the app's element in paint order.
 *
 * So a composition with n slots (or precomps holding one) has at most n + 1 canvases: what paints below the first,
 * between each pair, and above the last. Where 3D layers are involved, the camera can change what is below what:
 * each frame the layers are dealt into those canvases afresh, and `z-index` puts the slots in order (elements are
 * never moved, so content keeps its state).
 */
import { hostsSlots, ignoredByDepth, joinsDepthRun, precompOf, slotKey, slotOf } from '../layers.js';
import { BlendMode, LayerContent, SlotKind, type AnimationT, type LayerT } from '../schema/ygg-animation.js';
import { GpuSurface, type GpuDevice, type GpuErrorHandler, type GpuSlotContent } from './gpu.js';
import type { Mat2D } from './matrix.js';
import type { Ctx2D, OpenFrame, Placement } from './render.js';
import { affineOf, gpuProjection, projectRect, toGpu, IDENTITY4, type Mat3 } from './space.js';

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
  /** The canvas for what paints after `gap` of the composition's slots and before the next. */
  | { kind: 'run'; canvas: HTMLCanvasElement; ctx: Ctx2D; gap: number }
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

/** The CSS transform that puts a box where `h` (layer space to device pixels) has it. */
function cssTransform(h: Mat3, x: number, y: number, reach: number): string {
  const m = affineOf(h, reach);
  if (m) return `matrix(${m.a * x},${m.b * y},${m.c * x},${m.d * y},${m.e * x},${m.f * y})`;
  return `matrix3d(${[h[0] * x, h[3] * y, 0, h[6], h[1] * x, h[4] * y, 0, h[7], 0, 0, 1, 0, h[2] * x, h[5] * y, 0, h[8]].join(',')})`;
}

/** CSS's names for the blend modes, in the order of the schema's. */
const BLEND: Partial<Record<BlendMode, string>> = {
  [BlendMode.Multiply]: 'multiply', [BlendMode.Screen]: 'screen', [BlendMode.Overlay]: 'overlay', [BlendMode.Darken]: 'darken',
  [BlendMode.Lighten]: 'lighten', [BlendMode.ColorDodge]: 'color-dodge', [BlendMode.ColorBurn]: 'color-burn',
  [BlendMode.HardLight]: 'hard-light', [BlendMode.SoftLight]: 'soft-light', [BlendMode.Difference]: 'difference',
  [BlendMode.Exclusion]: 'exclusion', [BlendMode.Hue]: 'hue', [BlendMode.Saturation]: 'saturation',
  [BlendMode.Color]: 'color', [BlendMode.Luminosity]: 'luminosity',
};

const draws = (l: LayerT) => !ignoredByDepth(l) && l.contentType !== LayerContent.SlotLayer;
/** Does the stack have to be cut here? A matte source is never shown, so what is inside it is not either. */
const cuts = (anim: AnimationT, l: LayerT) => !l.isMatteSource && hostsSlots(anim, l);
const pathKey = (l: LayerT) => slotKey(l) || `#${l.index}`;
const MAX_DEPTH = 32;

/** The runs of 3D layers that hold a slot, or a precomp holding one: their order changes with the camera. */
function sortedRuns(anim: AnimationT, layers: LayerT[]): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  const flush = () => {
    if (run.length > 1 && run.some((i) => cuts(anim, layers[i]))) out.push(run);
    run = [];
  };
  layers.forEach((layer, i) => {
    if (joinsDepthRun(layer)) run.push(i);
    else if (!ignoredByDepth(layer)) flush();
  });
  flush();
  return out;
}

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

  /** Compositions whose slots can change places, and so need their `z-index` set each frame. */
  const reordered = new Set<Part[]>();

  const build = (layers: LayerT[], into: HTMLElement, prefix: string, depth: number): Part[] => {
    const parts: Part[] = [];
    const append = (el: HTMLElement) => {
      into.appendChild(el);
      if (into === host) added.push(el);
    };
    const cut = (i: number) => cuts(anim, layers[i]) && depth <= MAX_DEPTH;
    // Layers are listed top first: the slots, bottom first.
    const at = layers.map((_, i) => i).filter(cut).reverse();
    const runs = sortedRuns(anim, layers);
    /** Can anything ever be painted after the `gap`th slot and before the next? */
    const drawable = (gap: number) => {
      const below = at[gap - 1] ?? layers.length;
      const above = at[gap] ?? -1;
      if (layers.slice(above + 1, below).some(draws)) return true;
      // Within reach of a sorted run, any of its layers can come to be here.
      return runs.some((run) => run[0] <= below && run[run.length - 1] >= above && run.some((i) => draws(layers[i])));
    };
    const run = (gap: number) => {
      if (!drawable(gap)) return;
      const canvas = makeCanvas();
      canvases.push(canvas);
      append(canvas);
      parts.push({ kind: 'run', canvas, ctx: canvas.getContext('2d') as Ctx2D, gap });
    };
    // Bottom first, so elements are appended in paint order.
    for (let gap = 0; gap < at.length; gap++) {
      run(gap);
      const layer = layers[at[gap]];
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
    run(at.length);
    if (runs.length) reordered.add(parts);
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

  const place = (list: Part[], frame: OpenFrame, view: StageView, layers: LayerT[]) => {
    const { x, y } = view;
    const reach = 4 * Math.max(anim.width, anim.height);
    // Deal this frame's paint order into the canvases, one more each time a slot is passed.
    const gaps: LayerT[][] = [[]];
    const passed = new Map<LayerT, number>();
    const held = new Set(list.flatMap((part) => (part.kind === 'run' ? [] : [part.layer])));
    for (const layer of frame.order()) {
      if (held.has(layer)) {
        passed.set(layer, gaps.length - 1);
        gaps.push([]);
      } else gaps[gaps.length - 1].push(layer);
    }
    const sorting = reordered.has(list);
    for (const part of list) {
      if (part.kind === 'run') {
        const dealt = gaps[part.gap] ?? [];
        frame.draw(part.ctx, dealt);
        if (sorting) {
          part.canvas.style.zIndex = String(2 * part.gap);
          part.canvas.style.visibility = dealt.length ? '' : 'hidden';
        }
        continue;
      }
      if (sorting) part.element.style.zIndex = String(2 * (passed.get(part.layer) ?? 0) + 1);
      const { layer, element } = part;
      const at: Placement = frame.place(layer);
      const { matrix: h, opacity } = at;
      const inner = part.kind === 'group' ? frame.enter(layer) : null;
      let shown = at.visible && (part.kind !== 'gpu' || part.surface.ready);
      // A box turned wholly behind the viewer is not drawn. (A GPU slot draws its own 3D scene, which may not be.)
      const slot = slotOf(layer);
      if (slot && part.kind === 'slot') shown &&= projectRect(h, 0, 0, slot.width, slot.height).length > 0;
      // Hidden, never removed: the app's content keeps its state while the layer is out.
      element.style.visibility = shown ? '' : 'hidden';
      if (!shown) continue;
      element.style.opacity = String(opacity);
      if (part.kind === 'gpu') {
        part.surface.render({
          frame: frame.frame,
          time: frame.frame / view.frameRate,
          model: toGpu(at.model),
          view: toGpu(at.camera?.view ?? IDENTITY4),
          projection: gpuProjection(view.base, view.width, view.height, at.camera),
        });
        continue;
      }
      if (part.kind === 'slot') {
        element.style.transform = cssTransform(h, x, y, reach);
        continue;
      }
      const { clipWidth: w, clipHeight: hgt } = precompOf(layer)!;
      if (w > 0 && hgt > 0) {
        const corners = projectRect(h, 0, 0, w, hgt);
        element.style.clipPath = `polygon(${(corners.length ? corners : [[0, 0]]).map(([px, py]) => `${px * x}px ${py * y}px`).join(',')})`;
      }
      if (inner) place(part.parts, inner, view, anim.precomps[precompOf(layer)!.precomp].layers);
    }
  };

  return {
    canvases,
    surfaces,
    slots,
    draw: (frame, view) => place(parts, frame, view, anim.layers),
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
