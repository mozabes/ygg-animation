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
 * The original keyframes are kept and put back when a binding is removed. A player applies its values only
 * while it draws (`use`), so players sharing one animation never see each other's.
 *
 * Properties are addressed by path (the same strings `Expression.path` stores):
 *   transform.position | transform.opacity | ...      the layer transform
 *   timeRemap                                         a precomp layer's time remap
 *   audio.volume                                     an audio layer's volume, in percent
 *   camera.zoom | camera.lookAt | camera.lookAtZ      a camera layer's own properties
 *   shapes/<seg>/<seg>.<field>                        a shape item's property (`color`, `size`, `path`, ...)
 *   shapes/<seg>.transform.<field>                    a group's or a repeater's transform
 *   shapes/<seg>.dashes/#n.value                      a stroke's dash, gap or dash offset
 *   masks/<seg>.<field>                               a mask property (`path`, `opacity`, `expansion`)
 *   filters/#n.<field>                                a drawn filter's property (`blurriness`, `distance`, ...)
 *   effects/<seg>/<seg>.<scalar|vector|color>         an effect control's value
 *   text.<field>                                      the text document (`text`, `size`, `fill`, ...)
 * A `<seg>` is `#n` (the n-th) or a name.
 */
import type { EffectControlT, GroupShapeT, LayerT, MaskT, ShapeT, TextDocumentT } from '../schema/ygg-animation.js';
import { audioOf, cameraOf, precompOf, shapesOf, textOf } from '../layers.js';
import { RgbaT, TwistShapeT, ZigZagShapeT, StaticColorT, StaticPathT, StaticScalarT, StaticVectorT } from '../schema/ygg-animation.js';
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
  /** What the owner held when the bindings were last released, to put back. */
  heldType?: number;
  heldValue?: any;
  /** The last value computed, and what it was computed for. */
  cacheFrame?: number;
  cacheVersion?: number;
  cacheValue?: unknown;
}

const COLOR_KEYS = new Set(['color', 'fillColor', 'strokeColor']);
const VECTOR_KEYS = new Set(['anchor', 'position', 'scale', 'size', 'startPoint', 'endPoint', 'vector', 'lookAt']);

/** What kind of value `owner`'s field `key` holds. */
export function kindOf(key: string, owner?: unknown): PropKind {
  if (key === 'size' && owner instanceof ZigZagShapeT) return 'scalar';
  if (key === 'center' && owner instanceof TwistShapeT) return 'vector';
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
  if (path === 'audio.volume') {
    const audio = audioOf(layer);
    return audio ? { owner: audio, key: 'volume' } : null;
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
    const dash = /^dashes\/#(\d+)\.(.+)$/.exec(rest);
    if (dash) {
      const d = (shape.item as any).dashes?.[+dash[1]];
      return d ? { owner: d, key: dash[2] } : null;
    }
    return { owner: shape.item, key: rest };
  }
  if (kind === 'masks') {
    const mask: MaskT | undefined = pick(layer.masks, segs[0]);
    return mask ? { owner: mask, key: rest } : null;
  }
  if (kind === 'filters') {
    const filter = pick(layer.filters, segs[0] ?? '');
    return filter?.item ? { owner: filter.item, key: rest } : null;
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
      return resolveScalar(slot.origType, slot.origValue, frame, slot.key === 'opacity' || slot.key === 'scaleZ' || slot.key === 'volume' ? 100 : 0);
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

/** A text document's fill or stroke from a color string or [r, g, b]; anything else means none. */
function documentColor(v: unknown): RgbaT | null {
  const c = typeof v === 'string' ? parseColor(v) : Array.isArray(v) ? v : null;
  return c && c.length >= 3 ? new RgbaT(toNumber(c[0]), toNumber(c[1]), toNumber(c[2]), 1) : null;
}

/** The numbers a property of this kind takes from whatever an expression or override gave (not for paths). */
export function componentsOf(kind: Exclude<PropKind, 'path'>, v: unknown): number[] {
  if (kind === 'scalar') return [toNumber(v)];
  if (kind === 'vector') {
    const a = Array.isArray(v) ? v : [v, v]; // one number is both
    const x = toNumber(a[0]);
    return [x, toNumber(a[1], x)];
  }
  const a = typeof v === 'string' ? (parseColor(v) ?? []) : Array.isArray(v) ? v : [];
  return [toNumber(a[0]), toNumber(a[1]), toNumber(a[2]), a.length > 3 ? toNumber(a[3], 1) : 1];
}

const isSplit = (layer: LayerT) => !!layer.transform?.splitPosition;
const AXES = ['transform.positionX', 'transform.positionY'];

function write(slot: Slot, v: unknown) {
  const { owner, key } = slot;
  const typeKey = typeKeyOf(owner, key)!;
  switch (slot.kind) {
    case 'scalar': {
      let s = slot.written as StaticScalarT | undefined;
      if (!s || owner[key] !== s) s = slot.written = new StaticScalarT();
      [s.value] = componentsOf('scalar', v);
      owner[typeKey] = ScalarValue.StaticScalar;
      owner[key] = s;
      break;
    }
    case 'vector': {
      let s = slot.written as StaticVectorT | undefined;
      if (!s || owner[key] !== s) s = slot.written = new StaticVectorT();
      [s.x, s.y] = componentsOf('vector', v);
      owner[typeKey] = VectorValue.StaticVector;
      owner[key] = s;
      break;
    }
    case 'color': {
      let s = slot.written as StaticColorT | undefined;
      if (!s || owner[key] !== s) s = slot.written = new StaticColorT();
      [s.r, s.g, s.b, s.a] = componentsOf('color', v);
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
    kind: kindOf(target.key, target.owner),
    origType: target.owner[typeKey],
    origValue: target.owner[target.key],
    dynamic: false,
    written: undefined,
  };
}

// ─── The binding set ─────────────────────────────────────────────────────

/** Versions are unique across binding sets: analysis results are cached per layer, and players may share layers. */
let versions = 0;

export class Bindings {
  /** The driven slots. */
  private byLayer = new Map<LayerT, Set<Slot>>();
  /** Every slot asked for, driven or not, by each path that names it (`#1` and a name can be the same property). */
  private known = new Map<LayerT, Map<string, Slot>>();
  private textPatches: { layer: LayerT; original: TextDocumentT[]; patched: TextDocumentT[] }[] = [];
  /** False between uses once released: the tree then holds its own keyframes. */
  private applied = true;
  private depth = 0;
  /** Bumped whenever the set of bindings changes, so caches built on it can tell. */
  version = ++versions;
  /** The version at which each layer's own bindings last changed. */
  private changed = new Map<LayerT, number>();

  constructor(
    /** Every layer in the animation, main composition and precomps. */
    private allLayers: () => LayerT[],
    private frameRate: number,
  ) {}

  /** Put the tree back as it was, keeping the bindings: from now on they are applied only inside `use`. */
  release() {
    if (!this.applied) return;
    this.applied = false;
    for (const slots of this.byLayer.values()) {
      for (const slot of slots) {
        const typeKey = typeKeyOf(slot.owner, slot.key)!;
        slot.heldType = slot.owner[typeKey];
        slot.heldValue = slot.owner[slot.key];
        restore(slot);
      }
    }
    for (const p of this.textPatches) textOf(p.layer)!.documents = p.original;
  }

  /** Run `fn` with the driven values in the tree, then put the tree back. */
  use<T>(fn: () => T): T {
    if (this.applied) return fn();
    this.applied = true;
    for (const slots of this.byLayer.values()) {
      for (const slot of slots) {
        slot.owner[typeKeyOf(slot.owner, slot.key)!] = slot.heldType;
        slot.owner[slot.key] = slot.heldValue;
      }
    }
    for (const p of this.textPatches) textOf(p.layer)!.documents = p.patched;
    try {
      return fn();
    } finally {
      this.release();
    }
  }

  /** True if any property of `layer` is driven. */
  has(layer: LayerT): boolean {
    return this.byLayer.has(layer);
  }

  /** True if the layer has a driven property (whose path starts with `within`) with a value that depends on the frame. */
  isDynamic(layer: LayerT, within = ''): boolean {
    const slots = this.byLayer.get(layer);
    if (slots) for (const s of slots) if (s.dynamic && s.path.startsWith(within)) return true;
    return false;
  }

  /** Like `version`, but bumped only when this layer's own properties are bound or let go (replaced text aside). */
  versionOf(layer: LayerT): number {
    return this.changed.get(layer) ?? 0;
  }

  /**
   * The slot of the property at `path`, driven or not (null if the path names nothing). The same
   * object is returned every time, and stays the property's slot if a binding is added or removed
   * later, so a reader can keep it.
   */
  slot(layer: LayerT, path: string): Slot | null {
    let known = this.known.get(layer);
    const found = known?.get(path);
    if (found) return found;
    const made = makeSlot(layer, path);
    if (!made) return null;
    if (!known) this.known.set(layer, (known = new Map()));
    let slot = made;
    for (const s of known.values()) if (s.owner === made.owner && s.key === made.key) slot = s;
    known.set(path, slot);
    return slot;
  }

  private slotFor(layer: LayerT, path: string): Slot | null {
    const slot = this.slot(layer, path);
    if (!slot) return null;
    // Driven from now on.
    let slots = this.byLayer.get(layer);
    if (!slots) this.byLayer.set(layer, (slots = new Set()));
    slots.add(slot);
    return slot;
  }

  private refresh(slot: Slot) {
    this.version = ++versions;
    this.changed.set(slot.layer, this.version);
    slot.dynamic = slot.expression !== undefined || (slot.override !== undefined && (slot.override as any).dynamic === true);
    if (!slot.expression && !slot.override) {
      restore(slot);
      const slots = this.byLayer.get(slot.layer);
      slots?.delete(slot);
      if (slots && !slots.size) this.byLayer.delete(slot.layer);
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

  /**
   * Replace all overrides. Keys match a layer's `id` or `name`. Returns the ones that match nothing, as
   * "layer" or "layer: path".
   */
  setOverrides(overrides: Overrides | null | undefined): string[] {
    for (const slots of [...this.byLayer.values()]) {
      for (const slot of [...slots]) {
        if (slot.override) {
          slot.override = undefined;
          this.refresh(slot);
        }
      }
    }
    for (const p of this.textPatches) textOf(p.layer)!.documents = p.original;
    this.textPatches = [];
    this.version = ++versions;
    if (!overrides) return [];
    const unused = new Set(Object.keys(overrides));
    const misses: string[] = [];
    for (const layer of this.allLayers()) {
      const key = [String(layer.id ?? ''), String(layer.name ?? '')].find((k) => k && overrides[k]);
      if (!key) continue;
      unused.delete(key);
      for (const [path, value] of Object.entries(overrides[key])) if (!this.overrideProperty(layer, path, value)) misses.push(`${key}: ${path}`);
    }
    return [...unused, ...misses];
  }

  /** False if the path names nothing on the layer. */
  private overrideProperty(layer: LayerT, path: string, value: OverrideValue): boolean {
    if (path.startsWith('text.')) {
      const field = path.slice(5);
      const tl = textOf(layer);
      if (!TEXT_FIELDS.has(field) || !tl || !tl.documents.length) return false;
      let patch = this.textPatches.find((p) => p.layer === layer);
      if (!patch) this.textPatches.push((patch = { layer, original: tl.documents, patched: tl.documents }));
      const v = field === 'fill' || field === 'stroke' ? documentColor(value) : value;
      // New document objects, so the text layout cache (keyed by document) rebuilds.
      tl.documents = patch.patched = tl.documents.map((d) => Object.assign(Object.create(Object.getPrototypeOf(d)), d, { [field]: v }));
      return true;
    }
    const dynamic = typeof value === 'function';
    const stage: Stage = dynamic ? (base, frame) => value(base, { frame, time: frame / this.frameRate }) : () => value;
    // Position is one [x, y] or two numbers, as the file has it; overrides may speak of it either way.
    if (path === 'transform.position' && isSplit(layer)) {
      const axes = AXES.map((p) => this.slotFor(layer, p));
      axes.forEach((slot, i) => {
        if (slot) this.addOverride(slot, (base, frame) => {
          const whole = axes.map((s, k) => (k === i ? toNumber(base) : s ? toNumber(this.beforeOverride(s, frame)) : 0));
          return componentsOf('vector', stage(whole, frame))[i];
        }, dynamic);
      });
      return axes.some(Boolean);
    }
    const axis = isSplit(layer) ? -1 : AXES.indexOf(path);
    if (axis >= 0) {
      const slot = this.slotFor(layer, 'transform.position');
      if (!slot) return false;
      this.addOverride(slot, (base, frame) => {
        const at = componentsOf('vector', base);
        at[axis] = toNumber(stage(at[axis], frame));
        return at;
      }, dynamic || !!slot.origValue?.keyframes);
      return true;
    }
    const slot = this.slotFor(layer, path);
    if (slot) this.addOverride(slot, stage, dynamic);
    return !!slot;
  }

  /** Put a stage on top of the slot's overrides (one property can be named twice, or an axis at a time). */
  private addOverride(slot: Slot, stage: Stage, dynamic: boolean) {
    const below = slot.override;
    const next: Stage = below ? (base, frame) => stage(below(base, frame), frame) : stage;
    if (dynamic || (below as any)?.dynamic) (next as any).dynamic = true;
    slot.override = next;
    this.refresh(slot);
  }

  private beforeOverride(slot: Slot, frame: number): unknown {
    const base = readBase(slot, frame);
    return slot.expression ? slot.expression(base, frame) : base;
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
    for (const slot of slots) if (slot.dynamic) write(slot, this.valueAt(slot, frame));
  }

  /** The value of the property at `path` on `layer` at `frame`, with bindings applied. */
  read(layer: LayerT, path: string, frame: number): unknown {
    if (path === 'transform.position' && isSplit(layer)) return AXES.map((p) => toNumber(this.read(layer, p, frame)));
    if (AXES.includes(path) && layer.transform && !isSplit(layer)) return componentsOf('vector', this.read(layer, 'transform.position', frame))[AXES.indexOf(path)];
    const slot = this.slot(layer, path);
    return slot ? this.valueAt(slot, frame) : undefined;
  }

  /** The keyframed value of a slot, ignoring expressions and overrides. */
  baseAt(slot: Slot, frame: number): unknown {
    return readBase(slot, frame);
  }

  /**
   * The property's own keyframes (empty if it isn't animated). Not read from the tree: a dynamic
   * slot has a static value written over its keyframes while the layer draws.
   */
  keyframes(layer: LayerT, path: string): { time: number }[] {
    const slot = this.slot(layer, path);
    const v = slot?.origValue as { keyframes?: { time: number }[] } | undefined;
    return slot && v && Array.isArray(v.keyframes) ? v.keyframes : [];
  }

  /** The keyframed value, ignoring expressions and overrides. */
  readBase(layer: LayerT, path: string, frame: number): unknown {
    const slot = this.slot(layer, path);
    return slot ? readBase(slot, frame) : undefined;
  }

  /** Put every property back to its keyframes. */
  dispose() {
    for (const slots of this.byLayer.values()) for (const slot of slots) restore(slot);
    for (const p of this.textPatches) textOf(p.layer)!.documents = p.original;
    this.version = ++versions;
    for (const layer of this.byLayer.keys()) this.changed.set(layer, this.version);
    this.byLayer.clear();
    this.known.clear();
    this.textPatches = [];
  }
}
