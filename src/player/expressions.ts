/**
 * Expression evaluation: After Effects expressions (as exported by bodymovin: plain JavaScript
 * with `$bm_rt`, `div()`, `sum()`, ...) run against a small model of the composition.
 *
 * An expression is a stage in the property pipeline (see bindings.ts): it receives the keyframed
 * value and the frame and returns the property's value. `compileExpression` turns source into a
 * stage factory; `installExpressions` attaches every expression in an animation.
 *
 * Expressions are JavaScript, evaluated with `new Function`. Run only files you trust, or bake
 * the expressions into keyframes first (`bakeExpressions`) and load the result with
 * `expressions: false`.
 */
import { precompOf, shapesOf } from '../layers.js';
import { ShapeItem, type AnimationT, type EffectT, type LayerT, type ShapeT, type GroupShapeT } from '../schema/ygg-animation.js';
import { Bindings, toNumber, type Slot, type Stage } from './bindings.js';
import {
  cubicPoint, cubicTAtLength, pathMetrics, type Cubic, type Pt, type SubPath,
} from './geometry.js';
import { Mat2D } from './matrix.js';
import { motionAngle } from './properties.js';

// ─── Math helpers (the names bodymovin's output uses) ────────────────────

type Val = number | number[];
const isArr = (v: unknown): v is number[] => Array.isArray(v);
/** A plain number or a fresh plain array of numbers, whatever the value is wrapped in. */
function plain(v: any): Val {
  if (typeof v === 'number') return v;
  if (isArr(v)) {
    const n = v.length;
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) out[i] = +v[i];
    return out;
  }
  return +toNumber(v);
}

function zip(a: any, b: any, f: (x: number, y: number) => number): Val {
  if (!isArr(a)) a = typeof a === 'number' ? a : +toNumber(a);
  if (!isArr(b)) b = typeof b === 'number' ? b : +toNumber(b);
  if (isArr(a)) {
    const n = a.length;
    const out = new Array<number>(n);
    if (isArr(b)) for (let i = 0; i < n; i++) out[i] = f(+a[i], +(b[i] ?? 0));
    else for (let i = 0; i < n; i++) out[i] = f(+a[i], b);
    return out;
  }
  if (isArr(b)) {
    const n = b.length;
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) out[i] = f(a, +b[i]);
    return out;
  }
  return f(a, b);
}

const addf = (x: number, y: number) => x + y;
const subf = (x: number, y: number) => x - y;
const mulf = (x: number, y: number) => x * y;
const divf = (x: number, y: number) => x / y;
const modf = (x: number, y: number) => x % y;
// A number op a number is by far the commonest call; keep it free of the general path.
const add = (a: any, b: any): Val => (typeof a === 'number' && typeof b === 'number' ? a + b : zip(a, b, addf));
const sub = (a: any, b: any): Val => (typeof a === 'number' && typeof b === 'number' ? a - b : zip(a, b, subf));
const mul = (a: any, b: any): Val => (typeof a === 'number' && typeof b === 'number' ? a * b : zip(a, b, mulf));
const div = (a: any, b: any): Val => (typeof a === 'number' && typeof b === 'number' ? a / b : zip(a, b, divf));
const mod = (a: any, b: any): Val => (typeof a === 'number' && typeof b === 'number' ? a % b : zip(a, b, modf));

function length(a: any, b?: any): number {
  if (b !== undefined) {
    const d = sub(a, b) as Val;
    return isArr(d) ? Math.hypot(...d) : Math.abs(d);
  }
  const v = plain(a);
  return isArr(v) ? Math.hypot(...v) : Math.abs(v);
}

const clamp = (v: any, lo: any, hi: any): Val => {
  const x = plain(v);
  return isArr(x) ? x.map((q, i) => Math.min(Math.max(q, isArr(lo) ? lo[i] : +lo), isArr(hi) ? hi[i] : +hi)) : Math.min(Math.max(x, +toNumber(lo)), +toNumber(hi));
};

function interp(t: number, t1: number, t2: number, v1: any, v2: any, shape: (u: number) => number): Val {
  let u = t1 === t2 ? 0 : (t - t1) / (t2 - t1);
  u = shape(Math.min(1, Math.max(0, u)));
  return zip(v1, v2, (a, b) => a + (b - a) * u);
}
// AE's two-argument forms (linear(t, v1, v2)) are 0..1 ranges.
function ranged(shape: (u: number) => number) {
  return (t: any, a: any, b: any, c?: any, d?: any): Val =>
    c === undefined ? interp(+toNumber(t), 0, 1, a, b, shape) : interp(+toNumber(t), +toNumber(a), +toNumber(b), c, d, shape);
}
const linear = ranged((u) => u);
const ease = ranged((u) => u * u * (3 - 2 * u));
const easeIn = ranged((u) => u * u * u);
const easeOut = ranged((u) => 1 - (1 - u) ** 3);

// Deterministic noise: wiggle and random must give the same picture every run.
function hash(n: number): number {
  let x = Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}
function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash(i * 31 + seed) * (1 - u) + hash((i + 1) * 31 + seed) * u) * 2 - 1;
}

// ─── The composition model ───────────────────────────────────────────────
//
// Everything an expression can reach is built once and kept: a *handle* for each property, an
// interface object for each layer, comp, effect, shape group and mask. They do not hold a frame;
// they read `ctx.frame`, the frame of the evaluation in progress, whenever they are asked. So an
// expression does almost no allocation per frame: it looks things up in objects that already
// exist, and the few values it makes (a number or array that also answers `valueAtTime` and
// friends) are small instances of fixed classes.

interface CompInfo {
  layers: LayerT[];
  name: string;
  width: number;
  height: number;
}

export interface ExpressionContext {
  bindings: Bindings;
  anim: AnimationT;
  comps: Map<LayerT, CompInfo>;
  frameRate: number;
  /** The frame being evaluated (set around every expression call). */
  frame: number;
  handles: Map<LayerT, Map<string, Handle>>;
  /** Say something is wrong with an expression, once. */
  report?: (error: unknown, layer: LayerT, path: string) => void;
  ownHandles: Map<LayerT, Map<string, Handle>>;
  layerIfs: Map<LayerT, any>;
  compIfs: Map<CompInfo, any>;
  effectIfs: Map<EffectT, any>;
  worldDepth: number;
}
type Ctx = ExpressionContext;

const DEG = Math.PI / 180;

function getter(target: object, key: string, get: () => unknown) {
  Object.defineProperty(target, key, { get, enumerable: true, configurable: true });
}
function data(target: object, key: string, value: unknown) {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
}

function matches(name: unknown, query: unknown): boolean {
  return typeof query === 'number' ? false : String(name ?? '') === String(query);
}

// ─── Paths as expressions see them ───────────────────────────────────────

/** The members every property value answers, whatever its shape (they live on the prototypes). */
const API: PropertyDescriptorMap = {
  value: { get(this: any) { return this.h.plainAt(this.f, this); } },
  velocity: { get(this: any) { return this.h.velocity(this.f); } },
  numKeys: { get(this: any) { return this.h.keys().length; } },
  valueAtTime: { value(this: any, t: unknown) { return this.h.valueAtTime(t); } },
  velocityAtTime: { value(this: any, t: unknown) { return this.h.velocityAtTime(t); } },
  key: { value(this: any, n: number) { return this.h.key(n); } },
  nearestKey: { value(this: any, t: unknown) { return this.h.nearestKey(t); } },
  loopOut: { value(this: any, type?: string, n?: number) { return this.h.loop('out', type, n, this.f); } },
  loopIn: { value(this: any, type?: string, n?: number) { return this.h.loop('in', type, n, this.f); } },
  loopOutDuration: { value(this: any, type?: string) { return this.h.loop('out', type, 0, this.f); } },
  loopInDuration: { value(this: any, type?: string) { return this.h.loop('in', type, 0, this.f); } },
  propertyGroup: { value(this: any, n = 1) { return this.h.group(n); } },
  wiggle: { value(this: any, freq: number, amp: number, octaves?: number, mult?: number, t?: number) { return this.h.wiggle(this.f, freq, amp, octaves, mult, t); } },
  temporalWiggle: { value(this: any, freq: number, amp: number) { return this.h.wiggle(this.f, freq, amp); } },
  smooth: { value(this: any) { return this.h.plainAt(this.f, this); } },
};

class PropNum extends Number {
  constructor(v: number, readonly h: Handle, readonly f: number) {
    super(v);
  }
}
Object.defineProperties(PropNum.prototype, API);

class PropVec extends Array<number> {
  declare h: Handle;
  declare f: number;
  static get [Symbol.species]() {
    return Array;
  }
  static of2(src: ArrayLike<number>, h: Handle, f: number): PropVec {
    const v = new PropVec();
    for (let i = 0; i < src.length; i++) v.push(+src[i]);
    // Not enumerable: a vector that comes back out of an expression should compare as its numbers.
    Object.defineProperties(v, { h: { value: h }, f: { value: f } });
    return v;
  }
}
Object.defineProperties(PropVec.prototype, API);

class PropPath {
  readonly v: Pt[];
  readonly i: Pt[];
  readonly o: Pt[];
  readonly closed: boolean;
  constructor(readonly h: Handle, readonly f: number, private readonly p: SubPath) {
    this.v = p.v;
    this.i = p.i;
    this.o = p.o;
    this.closed = p.closed;
  }
  /** The segment holding `percent` of the path's length, and where in it. */
  private at(percent: number): { c: Cubic; t: number } {
    const { cubics: all, lengths: lens, total } = pathMetrics(this.p);
    let target = Math.min(1, Math.max(0, percent)) * total;
    for (let k = 0; k < all.length; k++) {
      const len = lens[k];
      if (target <= len || k === all.length - 1) return { c: all[k], t: cubicTAtLength(all[k], Math.min(target, len), len) };
      target -= len;
    }
    return { c: all[0], t: 0 };
  }
  points(): Pt[] {
    return this.v.map((q) => [q[0], q[1]] as Pt);
  }
  inTangents(): Pt[] {
    return this.i.map((q, k) => [q[0] - this.v[k][0], q[1] - this.v[k][1]] as Pt);
  }
  outTangents(): Pt[] {
    return this.o.map((q, k) => [q[0] - this.v[k][0], q[1] - this.v[k][1]] as Pt);
  }
  isClosed(): boolean {
    return this.closed;
  }
  pointOnPath(percent: unknown): Pt {
    const { c, t } = this.at(+toNumber(percent));
    return cubicPoint(c, t);
  }
  tangentOnPath(percent: unknown): Pt {
    const { c, t } = this.at(+toNumber(percent));
    const a = cubicPoint(c, Math.max(0, t - 0.001));
    const b = cubicPoint(c, Math.min(1, t + 0.001));
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  }
  normalOnPath(percent: unknown): Pt {
    const t = this.tangentOnPath(percent);
    return [t[1], -t[0]];
  }
}
Object.defineProperties(PropPath.prototype, API);

function createPath(points: Pt[], inT: Pt[] = [], outT: Pt[] = [], closed = true): SubPath {
  return {
    v: points.map((q) => [q[0], q[1]] as Pt),
    i: points.map((q, k) => [q[0] + (inT[k]?.[0] ?? 0), q[1] + (inT[k]?.[1] ?? 0)] as Pt),
    o: points.map((q, k) => [q[0] + (outT[k]?.[0] ?? 0), q[1] + (outT[k]?.[1] ?? 0)] as Pt),
    closed,
  };
}

// ─── Deterministic noise (wiggle) ────────────────────────────────────────

/** A number out of a string, so each property draws its own random numbers. */
function hashText(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h;
}

/**
 * `random()` for one property. The numbers depend only on the property, the seed, the whole frame (unless
 * `seedRandom(n, true)` made them timeless) and how many were drawn before, so seeking, baking and rendering
 * a video all see the same ones.
 */
class Dice {
  private s = { frame: 0, seed: 0, timeless: false, drawn: 0 };
  constructor(private base: number) {}
  /** Begin an evaluation; gives what to `resume`, as one evaluation may run inside another of the same property. */
  start(frame: number) {
    const before = this.s;
    this.s = { frame: Math.floor(frame + 1e-6), seed: 0, timeless: false, drawn: 0 };
    return before;
  }
  resume(before: Dice['s']) {
    this.s = before;
  }
  seed(seed: number, timeless: boolean) {
    this.s.seed = seed;
    this.s.timeless = timeless;
    this.s.drawn = 0;
  }
  next(): number {
    const { frame, seed, timeless } = this.s;
    let h = 0x9e3779b9 ^ this.base;
    for (const n of [Math.round(seed * 1000), timeless ? -1 : frame, this.s.drawn++]) {
      h = Math.imul(h ^ n, 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      h ^= h >>> 16;
    }
    return (h >>> 0) / 4294967296;
  }
  /** After Effects' forms: (), (max), (min, max), where either may be an array. */
  between(a?: unknown, b?: unknown, gauss = false): Val {
    const roll = () => (gauss ? (this.next() + this.next() + this.next()) / 3 : this.next());
    const lo = b === undefined ? 0 : plain(a);
    const hi = b === undefined ? (a === undefined ? 1 : plain(a)) : plain(b);
    const at = (v: unknown, i: number) => +toNumber(isArr(v) ? (v as number[])[i] : v);
    if (!isArr(lo) && !isArr(hi)) return at(lo, 0) + roll() * (at(hi, 0) - at(lo, 0));
    const n = Math.max(isArr(lo) ? (lo as number[]).length : 0, isArr(hi) ? (hi as number[]).length : 0);
    return Array.from({ length: n }, (_, i) => at(lo, i) + roll() * (at(hi, i) - at(lo, i)));
  }
}

const noKeys: { time: number }[] = [];

// ─── A property ──────────────────────────────────────────────────────────

/**
 * One property of one layer. `own` reads only its keyframes (what `thisProperty` means inside the
 * property's own expression, where reading the full value would recurse); otherwise the whole
 * pipeline (keyframes, expression, override), which is what other properties see.
 */
class Handle {
  readonly slot: Slot | null;
  private cFrame = NaN;
  private cVersion = -1;
  private cValue: unknown;
  private ks?: { time: number }[];
  private axes?: [Handle, Handle];

  constructor(
    readonly ctx: Ctx,
    readonly layer: LayerT,
    readonly path: string,
    readonly own: boolean,
  ) {
    this.slot = ctx.bindings.slot(layer, path);
    // A position with separate x and y is still one [x, y] to an expression.
    if (path === 'transform.position' && layer.transform?.splitPosition) {
      this.axes = [handleOf(ctx, layer, 'transform.positionX', false), handleOf(ctx, layer, 'transform.positionY', false)];
    }
  }

  raw(f: number): unknown {
    if (this.axes) return this.axes.map((a) => +toNumber(a.raw(f)));
    const s = this.slot;
    if (!s) return undefined;
    return this.own ? this.ctx.bindings.baseAt(s, f) : this.ctx.bindings.valueAt(s, f);
  }

  private wrap(raw: unknown, f: number): any {
    if (raw && typeof raw === 'object' && !isArr(raw) && 'closed' in (raw as object) && isArr((raw as SubPath).v)) return new PropPath(this, f, raw as SubPath);
    if (isArr(raw)) return PropVec.of2(raw, this, f);
    return new PropNum(+toNumber(raw), this, f);
  }

  /** The value at the frame being evaluated (the same object for everyone who asks this frame). */
  value(f: number): any {
    const b = this.ctx.bindings;
    if (this.cFrame === f && this.cVersion === b.version) return this.cValue;
    const v = this.wrap(this.raw(f), f);
    this.cFrame = f;
    this.cVersion = b.version;
    this.cValue = v;
    return v;
  }

  /** The value at some other frame. */
  at(f: number): any {
    return this.wrap(this.raw(f), f);
  }

  /** A plain number / array / path for `value`. */
  plainAt(f: number, wrapped: any): unknown {
    if (wrapped instanceof PropNum) return +wrapped;
    if (wrapped instanceof PropVec) return plain(wrapped);
    return wrapped;
  }

  keys(): { time: number }[] {
    if (this.ks) return this.ks;
    if (this.axes) {
      const times = new Set(this.axes.flatMap((a) => a.keys().map((k) => k.time)));
      return (this.ks = [...times].sort((a, b) => a - b).map((time) => ({ time })));
    }
    const v = this.slot?.origValue as { keyframes?: { time: number }[] } | undefined;
    return (this.ks = v && Array.isArray(v.keyframes) ? v.keyframes : noKeys);
  }

  valueAtTime(t: unknown): any {
    return this.at(+toNumber(t) * this.ctx.frameRate);
  }

  velocity(f: number): Val {
    return this.velocityAtTime(f / this.ctx.frameRate);
  }

  /** lottie-web: (value(t - 0.001 s) - value(t)) / -0.001, a step back, so at a keyframe it is the arriving segment's. */
  velocityAtTime(t: unknown): Val {
    const fr = this.ctx.frameRate;
    const time = +toNumber(t);
    const a = plain(this.raw(time * fr));
    const b = plain(this.raw((time - 0.001) * fr));
    return mul(sub(a, b), 1000);
  }

  key(n: number): { time: number; index: number; value: any } {
    const k = this.keys()[n - 1];
    if (!k) throw new Error('Key index out of range');
    return { time: k.time / this.ctx.frameRate, index: n, value: this.at(k.time) };
  }

  nearestKey(t: unknown): { time: number; index: number; value: any } {
    const ks = this.keys();
    if (!ks.length) throw new Error('No keys');
    const fr = this.ctx.frameRate;
    const time = +toNumber(t);
    let best = 0;
    for (let i = 1; i < ks.length; i++) if (Math.abs(ks[i].time / fr - time) < Math.abs(ks[best].time / fr - time)) best = i;
    return this.key(best + 1);
  }

  loop(kind: 'in' | 'out', type = 'cycle', numKeys = 0, frame: number): any {
    const ks = this.keys();
    if (ks.length < 2) return this.value(frame);
    const first = ks[0].time;
    const last = ks[ks.length - 1].time;
    const n = Math.min(numKeys || ks.length - 1, ks.length - 1);
    const lo = kind === 'out' ? ks[ks.length - 1 - n].time : first;
    const hi = kind === 'out' ? last : ks[n].time;
    const outside = kind === 'out' ? frame > hi : frame < lo;
    if (!outside) return this.value(frame);
    const span = hi - lo;
    if (span <= 0) return this.at(lo);
    const k = kind === 'out' ? Math.floor((frame - lo) / span) : Math.floor((frame - hi) / span);
    const wrapped = kind === 'out' ? lo + ((frame - lo) % span) : hi - ((hi - frame) % span || 0);
    if (type === 'pingpong') {
      const phase = ((frame - lo) / span) % 2;
      const u = phase < 0 ? phase + 2 : phase;
      return this.at(u <= 1 ? lo + u * span : hi - (u - 1) * span);
    }
    if (type === 'offset') {
      const delta = sub(this.raw(hi) as any, this.raw(lo) as any);
      return this.wrap(plain(add(this.raw(wrapped) as any, mul(delta, kind === 'out' ? k : k + 1))), frame);
    }
    if (type === 'continue') {
      const edge = kind === 'out' ? hi : lo;
      return this.wrap(plain(add(this.raw(edge) as any, mul(this.velocityAtTime(edge / this.ctx.frameRate), (frame - edge) / this.ctx.frameRate))), frame);
    }
    return this.at(wrapped);
  }

  wiggle(f: number, freq: number, amp: number, octaves = 1, mult = 0.5, t = f / this.ctx.frameRate): Val {
    let base = plain(this.raw(f));
    const seed = (this.layer.index ?? 0) * 977 + this.path.length;
    for (let o = 0; o < octaves; o++) {
      const m = mult ** o;
      const nz = (axis: number) => noise1(t * freq * 2 ** o, seed + axis * 131 + o * 17) * amp * m;
      base = isArr(base) ? base.map((x, i) => x + nz(i)) : base + nz(0);
    }
    return base;
  }

  group(n: number): unknown {
    const fx = /^effects\/#(\d+)\//.exec(this.path);
    if (fx && n === 1) return effectIf(this.ctx, this.layer, this.layer.effects[+fx[1]], +fx[1]);
    return layerIf(this.ctx, this.layer);
  }
}

/** The one handle for a property (and `own`-ness). */
function handleOf(ctx: Ctx, layer: LayerT, path: string, own: boolean): Handle {
  const table = own ? ctx.ownHandles : ctx.handles;
  let m = table.get(layer);
  if (!m) table.set(layer, (m = new Map()));
  let h = m.get(path);
  if (!h) m.set(path, (h = new Handle(ctx, layer, path, own)));
  return h;
}

// ─── Layers, comps, effects, shapes ──────────────────────────────────────

function layerIf(ctx: Ctx, layer: LayerT): any {
  let L = ctx.layerIfs.get(layer);
  if (!L) ctx.layerIfs.set(layer, (L = makeLayerIf(ctx, layer)));
  return L;
}

function compIf(ctx: Ctx, info: CompInfo): any {
  let C = ctx.compIfs.get(info);
  if (C) return C;
  const byName = new Map<string, LayerT | undefined>();
  const byIndex = new Map<number, LayerT | undefined>();
  const list = info.layers;
  C = (q: string | number) => C.layer(q);
  data(C, 'layer', (q: string | number) => {
    const n = typeof q === 'number' ? q : typeof q === 'string' ? q : +toNumber(q);
    let found: LayerT | undefined;
    if (typeof n === 'number') {
      if (!byIndex.has(n)) byIndex.set(n, list.find((l) => l.index === n));
      found = byIndex.get(n);
    } else {
      if (!byName.has(n)) byName.set(n, list.find((l) => l.name === n));
      found = byName.get(n);
    }
    if (!found) throw new Error(`No layer "${q}"`);
    return layerIf(ctx, found);
  });
  data(C, 'name', info.name);
  data(C, 'numLayers', list.length);
  data(C, 'width', info.width);
  data(C, 'height', info.height);
  data(C, 'frameDuration', 1 / ctx.frameRate);
  data(C, 'duration', (ctx.anim.outPoint - ctx.anim.inPoint) / ctx.frameRate);
  data(C, 'displayStartTime', 0);
  ctx.compIfs.set(info, C);
  return C;
}

function effectIf(ctx: Ctx, layer: LayerT, fx: EffectT, fxIndex: number): any {
  let E = ctx.effectIfs.get(fx);
  if (E) return E;
  const controls = new Map<string | number, { read: () => unknown }>();
  E = (q: string | number) => {
    let c = controls.get(q);
    if (!c) {
      const i = typeof q === 'number' ? q - 1 : fx.controls.findIndex((k) => matches(k.name, q) || matches(k.matchName, q));
      const control = fx.controls[i];
      if (!control) throw new Error(`No control "${q}" in effect "${fx.name}"`);
      const base = `effects/#${fxIndex}/#${i}`;
      const h = (field: string) => handleOf(ctx, layer, `${base}.${field}`, false);
      let read: () => unknown;
      if (control.kind === 2) read = () => h('color').value(ctx.frame);
      else if (control.kind === 3) read = () => h('vector').value(ctx.frame);
      else if (control.kind === 10) {
        const list = ctx.comps.get(layer)?.layers ?? [];
        read = () => {
          const target = list.find((l) => l.index === +toNumber(h('scalar').value(ctx.frame)));
          return target ? layerIf(ctx, target) : null;
        };
      } else read = () => h('scalar').value(ctx.frame);
      controls.set(q, (c = { read }));
    }
    return c.read();
  };
  data(E, 'name', fx.name);
  data(E, 'matchName', fx.matchName);
  ctx.effectIfs.set(fx, E);
  return E;
}

const MATCH: Record<number, string> = {
  [ShapeItem.PathShape]: 'ADBE Vector Shape', [ShapeItem.FillShape]: 'ADBE Vector Graphic - Fill',
  [ShapeItem.StrokeShape]: 'ADBE Vector Graphic - Stroke', [ShapeItem.GroupShape]: 'ADBE Vector Group',
};

function shapeGroupIf(ctx: Ctx, layer: LayerT, chain: string[], list: ShapeT[]): any {
  const kids = new Map<string | number, any>();
  const out: any = (q: string | number): any => {
    // Match names name the container levels; contents are 1-based.
    if (q === 'ADBE Root Vectors Group' || q === 'ADBE Vectors Group' || q === 'Contents') return out;
    const hit = kids.get(q);
    if (hit) return hit;
    const at = typeof q === 'number' ? q - 1 : list.findIndex((s) => s.name === q || MATCH[s.itemType] === q);
    const shape = list[at];
    if (!shape) throw new Error(`No shape "${q}"`);
    const next = [...chain, `#${at}`];
    let child: any;
    if (shape.itemType === ShapeItem.GroupShape) child = shapeGroupIf(ctx, layer, next, (shape.item as GroupShapeT).shapes);
    else {
      // A leaf: callable with the match name of its property, and carrying the properties directly.
      const prop = (field: string) => handleOf(ctx, layer, `shapes/${next.join('/')}.${field}`, false).value(ctx.frame);
      child = (name: string | number) => {
        const field = /shape|path/i.test(String(name)) ? 'path' : /color|fill|stroke/i.test(String(name)) ? 'color' : /opacity/i.test(String(name)) ? 'opacity' : undefined;
        if (!field || !(`${field}Type` in (shape.item as any))) throw new Error(`No property "${name}"`);
        return prop(field);
      };
      for (const field of ['path', 'color', 'opacity', 'size', 'position']) {
        if (`${field}Type` in (shape.item as any)) getter(child, field, () => prop(field));
      }
    }
    kids.set(q, child);
    return child;
  };
  getter(out, 'path', () => {
    const at = list.findIndex((s) => s.itemType === ShapeItem.PathShape);
    return at < 0 ? undefined : handleOf(ctx, layer, `shapes/${[...chain, `#${at}`].join('/')}.path`, false).value(ctx.frame);
  });
  return out;
}

function makeLayerIf(ctx: Ctx, layer: LayerT): any {
  const fr = ctx.frameRate;
  const comp = ctx.comps.get(layer);
  const h = (path: string) => handleOf(ctx, layer, path, false);
  let rootGroup: any;
  const root = (q: string | number) => (rootGroup ??= shapeGroupIf(ctx, layer, [], shapesOf(layer)))(q);

  const transform: any = (q: string | number) => {
    const key = String(q).replace(/^ADBE /, '').replace(/^Rotate Z$/, 'Rotation').replace(/\s+/g, '').toLowerCase();
    const field = ['position', 'anchorPoint', 'scale', 'rotation', 'opacity'].find((k) => k.toLowerCase() === key);
    if (!field) throw new Error(`No transform property "${q}"`);
    return transform[field];
  };
  getter(transform, 'position', () => h('transform.position').value(ctx.frame));
  getter(transform, 'anchorPoint', () => h('transform.anchor').value(ctx.frame));
  getter(transform, 'scale', () => h('transform.scale').value(ctx.frame));
  getter(transform, 'rotation', () => h('transform.rotation').value(ctx.frame));
  getter(transform, 'opacity', () => h('transform.opacity').value(ctx.frame));

  // The layer's matrix to the composition, for the frame being evaluated.
  const parent = layer.parentIndex >= 0 ? comp?.layers.find((l) => l.index === layer.parentIndex) : undefined;
  let mFrame = NaN;
  let mVersion = -1;
  let mat: Mat2D = new Mat2D();
  /** The turn auto-orient adds, from the position's own keyframes (as the renderer does). */
  const orient = (f: number): number => {
    const s = layer.autoOrient && !layer.transform?.splitPosition ? h('transform.position').slot : null;
    return s && !s.expression && !s.override ? (motionAngle(s.origType, s.origValue, f) ?? 0) : 0;
  };
  const world = (): Mat2D => {
    const f = ctx.frame;
    if (mFrame === f && mVersion === ctx.bindings.version) return mat;
    const raw = (key: string, fallback: unknown) => (layer.transform ? h(`transform.${key}`).raw(f) : fallback) ?? fallback;
    const p = raw('position', [0, 0]) as number[];
    const a = raw('anchor', [0, 0]) as number[];
    const s = raw('scale', [100, 100]) as number[];
    const r = +toNumber(raw('rotation', 0));
    const sk = +toNumber(raw('skew', 0));
    const sa = +toNumber(raw('skewAxis', 0));
    let m = new Mat2D().translate(p[0], p[1]).rotate(r * DEG + orient(f)).skewFromAxis(sk * DEG, sa * DEG).scale(s[0] / 100, s[1] / 100).translate(-a[0], -a[1]);
    if (parent && parent !== layer && ctx.worldDepth < 32) {
      ctx.worldDepth++;
      try {
        m = Mat2D.mul((layerIf(ctx, parent) as any)._world(), m);
      } finally {
        ctx.worldDepth--;
      }
    }
    mFrame = f;
    mVersion = ctx.bindings.version;
    return (mat = m);
  };
  const toComp = (pt: unknown) => {
    const p = plain(pt) as number[];
    return world().apply(p[0], p[1]);
  };
  const fromComp = (pt: unknown) => {
    const p = plain(pt) as number[];
    const inv = world().invert();
    return inv ? inv.apply(p[0], p[1]) : p;
  };

  const effects = new Map<string | number, any>();
  const effect = (q: string | number) => {
    let e = effects.get(q);
    if (!e) {
      const i = typeof q === 'number' ? q - 1 : layer.effects.findIndex((x) => matches(x.name, q) || matches(x.matchName, q));
      const fx = layer.effects[i];
      if (!fx) throw new Error(`No effect "${q}" on layer "${layer.name}"`);
      effects.set(q, (e = effectIf(ctx, layer, fx, i)));
    }
    return e;
  };
  const masks = new Map<string | number, any>();
  const mask = (q: string | number) => {
    let m = masks.get(q);
    if (!m) {
      const all = layer.masks;
      const i = typeof q === 'number' ? q - 1 : all.findIndex((k) => matches(k.name, q));
      if (i < 0 || !all[i]) throw new Error(`No mask "${q}"`);
      const key = i < layer.masks.length ? `masks/#${i}` : `masks/${all[i].name}`;
      m = {};
      getter(m, 'maskPath', () => h(`${key}.path`).value(ctx.frame));
      getter(m, 'maskOpacity', () => h(`${key}.opacity`).value(ctx.frame));
      getter(m, 'maskExpansion', () => h(`${key}.expansion`).value(ctx.frame));
      masks.set(q, m);
    }
    return m;
  };

  const L: any = (q: string | number) => {
    if (q === 'ADBE Root Vectors Group' || q === 'Contents') return root;
    if (q === 'ADBE Transform Group' || q === 'Transform') return transform;
    return root(q);
  };
  data(L, 'index', layer.index);
  data(L, 'name', layer.name);
  data(L, 'hasParent', layer.parentIndex >= 0);
  data(L, 'inPoint', layer.inPoint / fr);
  data(L, 'outPoint', layer.outPoint / fr);
  data(L, 'startTime', layer.startTime / fr);
  data(L, 'transform', transform);
  for (const k of ['position', 'anchorPoint', 'scale', 'rotation', 'opacity']) getter(L, k, () => transform[k]);
  if (precompOf(layer)?.timeRemap) getter(L, 'timeRemap', () => h('timeRemap').value(ctx.frame));
  data(L, 'content', root);
  data(L, 'effect', effect);
  data(L, 'mask', mask);
  data(L, 'toComp', toComp);
  data(L, 'fromComp', fromComp);
  data(L, 'toWorld', toComp);
  data(L, 'fromWorld', fromComp);
  data(L, 'sourceTime', (t = ctx.frame / fr) => t);
  data(L, 'comp', comp);
  Object.defineProperty(L, '_world', { value: world, enumerable: false });
  return L;
}

// ─── Math the expressions can call (the names bodymovin's output uses) ───

const helpers: Record<string, unknown> = Object.assign(Object.create(null), {
  add, sum: add, sub, mul, div, mod, clamp, linear, ease, easeIn, easeOut, length,
  degreesToRadians: (d: any) => +toNumber(d) * DEG,
  radiansToDegrees: (r: any) => +toNumber(r) / DEG,
  normalize: (v: any) => div(v, length(v) || 1),
  dot: (a: any, b: any) => (plain(a) as number[]).reduce((n, x, i) => n + x * (plain(b) as number[])[i], 0),
  cross: (a: any, b: any) => {
    const [x1, y1, z1] = plain(a) as number[];
    const [x2, y2, z2] = plain(b) as number[];
    return [y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2];
  },
  noise: (x: any) => noise1(+toNumber(x), 7),
  createPath,
  timeToFrames: (t: number, fps?: number) => Math.round(t * (fps ?? 30)),
  framesToTime: (f: number, fps?: number) => f / (fps ?? 30),
  $bm_sum: add, $bm_sub: sub, $bm_mul: mul, $bm_div: div, $bm_mod: mod,
});

// ─── Compiling ───────────────────────────────────────────────────────────

/** What a compiled expression needs to run for one property of one layer. */
export interface ExpressionInstance {
  (base: unknown, frame: number): unknown;
}
export type CompiledExpression = (ctx: ExpressionContext, layer: LayerT, path: string) => ExpressionInstance;

/** Names an expression gets that are the same on every call (bound once, when it is attached). */
const STATIC_NAMES = [
  'thisLayer', 'thisComp', 'effect', 'mask', 'content', 'comp', 'index', 'key', 'nearestKey', 'valueAtTime', 'velocityAtTime',
  'transform', 'loopOut', 'loopIn', 'wiggle', 'random', 'gaussRandom', 'seedRandom', 'toComp', 'fromComp', 'fromCompToSurface', 'framesToTime', 'timeToFrames',
];
/** Names that depend on the call; they are parameters of the compiled function, and only the ones the source mentions are computed. */
const CALL_NAMES = ['thisProperty', 'numKeys', 'velocity', 'position', 'anchorPoint', 'scale', 'rotation', 'opacity'];

/**
 * Compile expression source (throws on a syntax error). The result is made once per expression
 * and attached to a property with `(ctx, layer, path)`.
 *
 * The source becomes the body of a function whose free names are real variables: the helpers and
 * layer / comp / property objects it mentions are bound once; `time`, `value` and the few that
 * change per call are parameters. There is no `with` and no Proxy in the way.
 */
export function compileExpression(source: string): CompiledExpression {
  // Bare names only: `transform.position` mentions `position` as a property, not the variable.
  const mentioned = new Set(Array.from(source.matchAll(/(?<![.\w$])[A-Za-z_$][\w$]*/g), (m) => m[0]));
  // A name the model owns (timeToFrames, which needs this composition's rate) wins over the plain helper.
  const helperNames = Object.keys(helpers).filter((n) => mentioned.has(n) && !STATIC_NAMES.includes(n));
  const staticNames = STATIC_NAMES.filter((n) => mentioned.has(n));
  const callNames = CALL_NAMES.filter((n) => mentioned.has(n));
  if (/\bMath\s*\.\s*random\b/.test(source)) staticNames.push('Math');
  const code =
    (helperNames.length ? `var ${helperNames.map((n) => `${n} = S.h.${n}`).join(', ')};\n` : '') +
    (staticNames.length ? `var ${staticNames.map((n) => `${n} = S.s.${n}`).join(', ')};\n` : '') +
    // Sloppy mode on purpose: bodymovin output assigns to undeclared names.
    `return function (time, value${callNames.map((n) => `, ${n}`).join('')}) {\nvar $bm_rt;\n${source}\n;return $bm_rt;\n};`;
  const make = new Function('S', code) as (S: { h: typeof helpers; s: Record<string, unknown> }) => (...args: unknown[]) => unknown;

  return (ctx, layer, path) => {
    const own = handleOf(ctx, layer, path, true);
    const L = layerIf(ctx, layer);
    const C = compIf(ctx, ctx.comps.get(layer)!);
    const comp = (name: unknown) => {
      for (const info of new Set(ctx.comps.values())) if (info.name && info.name === String(name)) return compIf(ctx, info);
      ctx.report?.(new Error(`No composition "${name}"; using the one the layer is in`), layer, path);
      return C;
    };
    const fr = ctx.frameRate;
    const dice = new Dice(layer.index * 977 + hashText(path));
    const statics: Record<string, unknown> = {
      thisLayer: L,
      thisComp: C,
      effect: L.effect,
      mask: L.mask,
      content: L.content,
      transform: L.transform,
      comp,
      index: layer.index,
      key: (n: number) => own.key(n),
      nearestKey: (t: unknown) => own.nearestKey(t),
      valueAtTime: (t: unknown) => own.valueAtTime(t),
      velocityAtTime: (t: unknown) => own.velocityAtTime(t),
      loopOut: (type?: string, n?: number) => own.loop('out', type, n, ctx.frame),
      loopIn: (type?: string, n?: number) => own.loop('in', type, n, ctx.frame),
      wiggle: (freq: number, amp: number, octaves?: number, mult?: number, t?: number) => own.wiggle(ctx.frame, freq, amp, octaves, mult, t),
      random: (a?: unknown, b?: unknown) => dice.between(a, b),
      gaussRandom: (a?: unknown, b?: unknown) => dice.between(a, b, true),
      seedRandom: (seed: unknown, timeless?: unknown) => dice.seed(+toNumber(seed), !!timeless),
      Math: Object.create(Math, { random: { value: () => dice.next() } }),
      toComp: L.toComp,
      fromComp: L.fromComp,
      fromCompToSurface: L.fromComp,
      framesToTime: (f: number) => f / fr,
      timeToFrames: (t = ctx.frame / fr) => Math.round(t * fr),
    };
    const run = make({ h: helpers, s: statics });
    const perCall: Record<string, () => unknown> = {
      thisProperty: () => own.value(ctx.frame),
      numKeys: () => own.keys().length,
      velocity: () => own.velocity(ctx.frame),
      position: () => L.position,
      anchorPoint: () => L.anchorPoint,
      scale: () => L.scale,
      rotation: () => L.rotation,
      opacity: () => L.opacity,
    };
    const fetchers = callNames.map((n) => perCall[n]);
    const args: unknown[] = new Array(2 + fetchers.length);

    return (base, frame) => {
      const prev = ctx.frame;
      ctx.frame = frame;
      const rolled = dice.start(frame);
      try {
        args[0] = frame / fr;
        args[1] = typeof base === 'number' ? base : isArr(base) ? plain(base) : base && typeof base === 'object' ? base : +toNumber(base);
        for (let i = 0; i < fetchers.length; i++) args[2 + i] = fetchers[i]();
        return run.apply(null, args);
      } finally {
        ctx.frame = prev;
        dice.resume(rolled);
      }
    };
  };
}

export interface ExpressionOptions {
  /** Called when an expression throws; it then yields the keyframed value. */
  onError?: (error: unknown, layer: LayerT, path: string) => void;
}

function allLayerSets(anim: AnimationT): CompInfo[] {
  const { width, height } = anim;
  const out: CompInfo[] = [{ layers: anim.layers, name: String(anim.name ?? ''), width, height }, ...anim.precomps.map((p) => ({ layers: p.layers, name: String(p.id ?? ''), width, height }))];
  // A precomp's size is kept on the layers that show it.
  for (const { layers } of [...out]) {
    for (const l of layers) {
      const pl = precompOf(l);
      const inside = pl && out[pl.precomp + 1];
      if (!inside || pl.precomp < 0) continue;
      if (pl.clipWidth > 0) inside.width = pl.clipWidth;
      if (pl.clipHeight > 0) inside.height = pl.clipHeight;
    }
  }
  return out;
}

/** Attach every expression in `anim` to `bindings`. Returns how many were attached. */
export function installExpressions(bindings: Bindings, anim: AnimationT, options: ExpressionOptions = {}): number {
  const comps = new Map<LayerT, CompInfo>();
  for (const c of allLayerSets(anim)) for (const l of c.layers) comps.set(l, c);
  const ctx: Ctx = {
    bindings, anim, comps, frameRate: anim.frameRate || 30, frame: NaN,
    handles: new Map(), ownHandles: new Map(), layerIfs: new Map(), compIfs: new Map(), effectIfs: new Map(), worldDepth: 0,
  };
  let count = 0;
  const warned = new Set<string>();
  const report = (ctx.report = (err: unknown, layer: LayerT, path: string) => {
    const key = `${layer.name}:${path}:${String((err as Error)?.message)}`;
    if (warned.has(key)) return;
    warned.add(key);
    options.onError?.(err, layer, path);
  });
  const compiledBySource = new Map<string, CompiledExpression>();
  for (const info of comps.values()) {
    for (const layer of info.layers) {
      for (const e of layer.expressions) {
        const path = String(e.path);
        const source = String(e.source);
        let instance: ExpressionInstance;
        try {
          let compiled = compiledBySource.get(source);
          if (!compiled) compiledBySource.set(source, (compiled = compileExpression(source)));
          instance = compiled(ctx, layer, path);
        } catch (err) {
          options.onError?.(err, layer, path);
          continue;
        }
        const stage: Stage = (base, frame) => {
          try {
            const out = instance(base, frame);
            return out === undefined ? base : out;
          } catch (err) {
            report(err, layer, path);
            return base;
          }
        };
        if (bindings.setExpression(layer, path, stage)) count++;
      }
    }
  }
  return count;
}
