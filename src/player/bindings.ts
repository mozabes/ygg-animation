/**
 * Property bindings: anything that changes a property's value from outside its keyframes.
 *
 * Every driven property is a *slot*: the object that owns it, the field, and the original
 * keyframes. Its value at a frame is the pipeline
 *
 *     keyframes  ->  expression  ->  override
 *
 * and before a layer draws, each of its dynamic slots writes that value into the owner as a static
 * property, so the renderer reads it like any other. Nothing in the renderer knows about bindings.
 * The original keyframes are kept and put back when a binding is removed.
 *
 * Properties are addressed by path (the same strings `Expression.path` stores):
 *   transform.position | transform.opacity | ...      the layer transform
 *   timeRemap                                         a precomp layer's time remap
 *   camera.zoom | camera.lookAt | camera.lookAtZ      a camera layer's own properties
 *   shapes/<seg>/<seg>.<field>                        a shape item's property (`color`, `size`, `path`, ...)
 *   shapes/<seg>.transform.<field>                    a group's transform
 *   masks/<seg>.<field>                               a mask property (`path`, `opacity`, `expansion`)
 *   effects/<seg>/<seg>.<scalar|vector|color>         an effect control's value
 *   text.<field>                                      the text document (`text`, `size`, `fill`, ...)
 * A `<seg>` is `#n` (the n-th) or a name.
 */
import type { EffectControlT, GroupShapeT, LayerT, MaskT, ShapeT, TextDocumentT } from '../schema/ygg-animation.js';
import { cameraOf, precompOf, shapesOf, textOf } from '../layers.js';
import { StaticColorT, StaticPathT, StaticScalarT, StaticVectorT } from '../schema/ygg-animation.js';
import { ColorValue, PathValue, ScalarValue, VectorValue } from '../schema/ygg-animation.js';
import type { SubPath } from './geometry.js';
import { resolveColor, resolvePath, resolveScalar, resolveVector } from './properties.js';

export type PropKind = 'scalar' | 'vector' | 'color' | 'path';

/** Computes a property's value at `frame` from the value the stage before it produced. */
export type Stage = (base: unknown, frame: number) => unknown;

/** A literal, or a function of the value the property would otherwise have. */
export type OverrideValue =
  | number
  | number[]
  | string
  | boolean
  | ((base: any, ctx: { frame: number; time: number }) => unknown);
export type LayerOverrides = Record<string, OverrideValue>;
/** Layer id (or name) -> property path -> value. */
export type Overrides = Record<string, LayerOverrides>;

export interface Slot {
  layer: LayerT;
  path: string;
  owner: any;
  key: string;
  kind: PropKind;
  origType: number;
  origValue: any;
  expression?: Stage;
  override?: Stage;
  /** True when the value depends on the frame (an expression or a function override). */
  dynamic: boolean;
  /** The static object this slot last wrote, reused frame to frame. */
  written: any;
  /** The last value computed, and what it was computed for. */
  cacheFrame?: number;
  cacheVersion?: number;
  cacheValue?: unknown;
}

const COLOR_KEYS = new Set(['color', 'fillColor', 'strokeColor']);
const VECTOR_KEYS = new Set(['anchor', 'position', 'scale', 'size', 'startPoint', 'endPoint', 'vector', 'lookAt']);

export function kindOf(key: string): PropKind {
  if (COLOR_KEYS.has(key)) return 'color';
  if (VECTOR_KEYS.has(key)) return 'vector';
  if (key === 'path') return 'path';
  return 'scalar';
}

// ─── Path lookup ─────────────────────────────────────────────────────────

function pick<T>(list: T[], seg: string): T | undefined {
  if (seg.startsWith('#')) return list[Number(seg.slice(1))];
  return list.find((x: any) => x.name === seg);
}

const TEXT_FIELDS = new Set(['text', 'size', 'font', 'justify', 'tracking', 'lineHeight', 'baselineShift', 'fill', 'stroke', 'strokeWidth']);

interface Target {
  owner: any;
  key: string;
}

/** The owner and field a path names on `layer`, or null if it names nothing there. */
export function locate(layer: LayerT, path: string): Target | null {
  if (path === 'timeRemap') {
    const pl = precompOf(layer);
    return pl ? { owner: pl, key: 'timeRemap' } : null;
  }
  if (path.startsWith('camera.')) {
    const camera = cameraOf(layer);
    return camera ? { owner: camera, key: path.slice(7) } : null;
  }
  if (path.startsWith('transform.')) return layer.transform ? { owner: layer.transform, key: path.slice(10) } : null;
  const dot = path.indexOf('.');
  const head = dot < 0 ? path : path.slice(0, dot);
  const rest = dot < 0 ? '' : path.slice(dot + 1);
  const [kind, ...segs] = head.split('/');
  if (kind === 'shapes') {
    let list: ShapeT[] = shapesOf(layer);
    let shape: ShapeT | undefined;
    for (const seg of segs) {
      shape = pick(list, seg);
      if (!shape) return null;
      list = (shape.item as GroupShapeT)?.shapes ?? [];
    }
    if (!shape) return null;
    if (rest.startsWith('transform.')) {
      const t = (shape.item as any).transform;
      return t ? { owner: t, key: rest.slice(10) } : null;
    }
    return { owner: shape.item, key: rest };
  }
  if (kind === 'masks') {
    const mask: MaskT | undefined = pick(layer.masks, segs[0]);
    return mask ? { owner: mask, key: rest } : null;
  }
  if (kind === 'effects') {
    const fx = pick(layer.effects, segs[0]);
    const control: EffectControlT | undefined = fx && pick(fx.controls, segs[1]);
    return control ? { owner: control, key: rest } : null;
  }
  return null;
}

function typeKeyOf(owner: any, key: string): string | null {
  return owner && `${key}Type` in owner ? `${key}Type` : null;
}

// ─── Reading and writing values ──────────────────────────────────────────

function readBase(slot: Slot, frame: number): unknown {
  switch (slot.kind) {
    case 'scalar':
      return resolveScalar(slot.origType, slot.origValue, frame, slot.key === 'opacity' || slot.key === 'scaleZ' ? 100 : 0);
    case 'vector':
      return resolveVector(slot.origType, slot.origValue, frame, slot.key === 'scale' ? [100, 100] : [0, 0]);
    case 'color':
      return resolveColor(slot.origType, slot.origValue, frame);
    case 'path':
      return resolvePath(slot.origType, slot.origValue, frame);
  }
}

/** A number out of whatever an expression produced: a number, a one-element array, a boxed number. */
export function toNumber(v: unknown, fallback = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  if (Array.isArray(v)) return toNumber(v[0], fallback);
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v && typeof (v as any).valueOf === 'function') {
    const p = (v as any).valueOf();
    if (typeof p === 'number') return p;
  }
  return fallback;
}

/** `#rrggbb`, `#rgb` or `rgb(...)` to [r, g, b] in 0..1. */
export function parseColor(s: string): number[] | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s.trim());
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  }
  const rgb = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i.exec(s);
  return rgb ? [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255] : null;
}

function write(slot: Slot, v: unknown) {
  const { owner, key } = slot;
  const typeKey = typeKeyOf(owner, key)!;
  switch (slot.kind) {
    case 'scalar': {
      let s = slot.written as StaticScalarT | undefined;
      if (!s || owner[key] !== s) s = slot.written = new StaticScalarT();
      s.value = toNumber(v);
      owner[typeKey] = ScalarValue.StaticScalar;
      owner[key] = s;
      break;
    }
    case 'vector': {
      let s = slot.written as StaticVectorT | undefined;
      if (!s || owner[key] !== s) s = slot.written = new StaticVectorT();
      const a = Array.isArray(v) ? v : [v, v];
      s.x = toNumber(a[0]);
      s.y = toNumber(a[1], s.x);
      owner[typeKey] = VectorValue.StaticVector;
      owner[key] = s;
      break;
    }
    case 'color': {
      let s = slot.written as StaticColorT | undefined;
      if (!s || owner[key] !== s) s = slot.written = new StaticColorT();
      const a = typeof v === 'string' ? (parseColor(v) ?? [0, 0, 0]) : Array.isArray(v) ? v : [0, 0, 0];
      s.r = toNumber(a[0]);
      s.g = toNumber(a[1]);
      s.b = toNumber(a[2]);
      s.a = a.length > 3 ? toNumber(a[3], 1) : 1;
      owner[typeKey] = ColorValue.StaticColor;
      owner[key] = s;
      break;
    }
    case 'path': {
      const p = v as SubPath | null;
      if (!p || !Array.isArray(p.v)) break;
      const flat: number[] = [];
      p.v.forEach((pt, i) => flat.push(pt[0], pt[1], p.i[i][0] - pt[0], p.i[i][1] - pt[1], p.o[i][0] - pt[0], p.o[i][1] - pt[1]));
      owner[typeKey] = PathValue.StaticPath;
      owner[key] = new StaticPathT(flat, p.closed);
      break;
    }
  }
}

function restore(slot: Slot) {
  const typeKey = typeKeyOf(slot.owner, slot.key);
  if (!typeKey) return;
  slot.owner[typeKey] = slot.origType;
  slot.owner[slot.key] = slot.origValue;
}

function makeSlot(layer: LayerT, path: string): Slot | null {
  const target = locate(layer, path);
  if (!target) return null;
  const typeKey = typeKeyOf(target.owner, target.key);
  if (!typeKey) return null;
  return {
    layer,
    path,
    owner: target.owner,
    key: target.key,
    kind: kindOf(target.key),
    origType: target.owner[typeKey],
    origValue: target.owner[target.key],
    dynamic: false,
    written: undefined,
  };
}

// ─── The binding set ─────────────────────────────────────────────────────

export class Bindings {
  private byLayer = new Map<LayerT, Map<string, Slot>>();
  /** Slots of properties nothing drives, kept so readers can hold on to them. */
  private undriven = new Map<LayerT, Map<string, Slot>>();
  private textPatches: { layer: LayerT; original: TextDocumentT[] }[] = [];
  private depth = 0;
  /** Bumped whenever the set of bindings changes, so caches built on it can tell. */
  version = 0;

  constructor(
    /** Every layer in the animation, main composition and precomps. */
    private allLayers: () => LayerT[],
    private frameRate: number,
  ) {}

  /** True if any property of `layer` is driven. */
  has(layer: LayerT): boolean {
    return this.byLayer.has(layer);
  }

  /** True if the layer has a driven property whose value depends on the frame. */
  isDynamic(layer: LayerT): boolean {
    const slots = this.byLayer.get(layer);
    if (slots) for (const s of slots.values()) if (s.dynamic) return true;
    return false;
  }

  /**
   * The slot of the property at `path`, driven or not (null if the path names nothing). The same
   * object is returned every time, and stays the property's slot if a binding is added or removed
   * later, so a reader can keep it.
   */
  slot(layer: LayerT, path: string): Slot | null {
    const driven = this.byLayer.get(layer)?.get(path);
    if (driven) return driven;
    let idle = this.undriven.get(layer);
    const found = idle?.get(path);
    if (found) return found;
    const slot = makeSlot(layer, path);
    if (!slot) return null;
    if (!idle) this.undriven.set(layer, (idle = new Map()));
    idle.set(path, slot);
    return slot;
  }

  private slotFor(layer: LayerT, path: string): Slot | null {
    const slot = this.slot(layer, path);
    if (!slot) return null;
    // Driven from now on.
    this.undriven.get(layer)?.delete(path);
    let slots = this.byLayer.get(layer);
    if (!slots) this.byLayer.set(layer, (slots = new Map()));
    slots.set(path, slot);
    return slot;
  }

  private refresh(slot: Slot) {
    this.version++;
    slot.dynamic = slot.expression !== undefined || (slot.override !== undefined && (slot.override as any).dynamic === true);
    if (!slot.expression && !slot.override) {
      restore(slot);
      const slots = this.byLayer.get(slot.layer);
      slots?.delete(slot.path);
      if (slots && !slots.size) this.byLayer.delete(slot.layer);
      let idle = this.undriven.get(slot.layer);
      if (!idle) this.undriven.set(slot.layer, (idle = new Map()));
      idle.set(slot.path, slot);
      slot.cacheFrame = undefined;
    } else if (!slot.dynamic) {
      write(slot, this.valueAt(slot, 0)); // constant: written once
    }
  }

  /** Attach (or remove, with null) an expression on a property. Returns false if the path names nothing. */
  setExpression(layer: LayerT, path: string, stage: Stage | null): boolean {
    const slot = this.slotFor(layer, path);
    if (!slot) return false;
    slot.expression = stage ?? undefined;
    this.refresh(slot);
    return true;
  }

  /** Replace all overrides. Keys match a layer's `id` or `name`. */
  setOverrides(overrides: Overrides | null | undefined) {
    for (const slots of [...this.byLayer.values()]) {
      for (const slot of [...slots.values()]) {
        if (slot.override) {
          slot.override = undefined;
          this.refresh(slot);
        }
      }
    }
    for (const p of this.textPatches) textOf(p.layer)!.documents = p.original;
    this.textPatches = [];
    this.version++;
    if (!overrides) return;
    for (const layer of this.allLayers()) {
      const key = [String(layer.id ?? ''), String(layer.name ?? '')].find((k) => k && overrides[k]);
      if (!key) continue;
      for (const [path, value] of Object.entries(overrides[key])) this.overrideProperty(layer, path, value);
    }
  }

  private overrideProperty(layer: LayerT, path: string, value: OverrideValue) {
    if (path.startsWith('text.')) {
      const field = path.slice(5);
      const tl = textOf(layer);
      if (!TEXT_FIELDS.has(field) || !tl || !tl.documents.length) return;
      let patch = this.textPatches.find((p) => p.layer === layer);
      if (!patch) this.textPatches.push((patch = { layer, original: tl.documents }));
      const v = (field === 'fill' || field === 'stroke') && typeof value === 'string' ? parseColor(value) : value;
      // New document objects, so the text layout cache (keyed by document) rebuilds.
      tl.documents = tl.documents.map((d) => Object.assign(Object.create(Object.getPrototypeOf(d)), d, { [field]: v }));
      return;
    }
    const slot = this.slotFor(layer, path);
    if (!slot) return;
    if (typeof value === 'function') {
      const stage: Stage = (base, frame) => value(base, { frame, time: frame / this.frameRate });
      (stage as any).dynamic = true;
      slot.override = stage;
    } else {
      slot.override = () => value;
    }
    this.refresh(slot);
  }

  /** The value of a slot at `frame` through the whole pipeline (does not write). */
  valueAt(slot: Slot, frame: number): unknown {
    if (this.depth > 32) return readBase(slot, frame); // expressions that read each other in a loop
    // Expressions read each other's values many times a frame; compute each once.
    if (slot.cacheFrame === frame && slot.cacheVersion === this.version) return slot.cacheValue;
    this.depth++;
    try {
      let v = readBase(slot, frame);
      if (slot.expression) v = slot.expression(v, frame);
      if (slot.override) v = slot.override(v, frame);
      slot.cacheFrame = frame;
      slot.cacheVersion = this.version;
      slot.cacheValue = v;
      return v;
    } finally {
      this.depth--;
    }
  }

  /** Write this frame's values of every dynamic property of `layer` into the tree. */
  prepare(layer: LayerT, frame: number) {
    const slots = this.byLayer.get(layer);
    if (!slots) return;
    for (const slot of slots.values()) if (slot.dynamic) write(slot, this.valueAt(slot, frame));
  }

  /** The value of the property at `path` on `layer` at `frame`, with bindings applied. */
  read(layer: LayerT, path: string, frame: number): unknown {
    const slot = this.slot(layer, path);
    return slot ? this.valueAt(slot, frame) : undefined;
  }

  /** The keyframed value of a slot, ignoring expressions and overrides. */
  baseAt(slot: Slot, frame: number): unknown {
    return readBase(slot, frame);
  }

  /** The keyframed value, ignoring expressions and overrides. */
  /**
   * The property's own keyframes (empty if it isn't animated). Not read from the tree: a dynamic
   * slot has a static value written over its keyframes while the layer draws.
   */
  keyframes(layer: LayerT, path: string): { time: number }[] {
    const slot = this.slot(layer, path);
    const v = slot?.origValue as { keyframes?: { time: number }[] } | undefined;
    return slot && v && Array.isArray(v.keyframes) ? v.keyframes : [];
  }

  readBase(layer: LayerT, path: string, frame: number): unknown {
    const slot = this.slot(layer, path);
    return slot ? readBase(slot, frame) : undefined;
  }

  /** Put every property back to its keyframes. */
  dispose() {
    for (const slots of this.byLayer.values()) for (const slot of slots.values()) restore(slot);
    for (const p of this.textPatches) textOf(p.layer)!.documents = p.original;
    this.byLayer.clear();
    this.undriven.clear();
    this.textPatches = [];
    this.version++;
  }
}
