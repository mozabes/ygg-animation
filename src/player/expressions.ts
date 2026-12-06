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
import type { AnimationT, EffectControlT, EffectT, LayerT, ShapeT, GroupShapeT } from '../schema/ygg-animation.js';
import { AnimatedColorT, AnimatedPathT, AnimatedScalarT, AnimatedVectorT } from '../schema/ygg-animation.js';
import { Bindings, locate, toNumber, type Stage } from './bindings.js';
import {
  cubicLength, cubicPoint, cubicTAtLength, segmentCount, segmentOf, type Cubic, type Pt, type SubPath,
} from './geometry.js';
import { Mat2D } from './matrix.js';

// ─── Math helpers (the names bodymovin's output uses) ────────────────────

type Val = number | number[];
const isArr = (v: unknown): v is number[] => Array.isArray(v);
const plain = (v: any): Val => (isArr(v) ? Array.from(v, (x) => +x) : +toNumber(v));

function zip(a: any, b: any, f: (x: number, y: number) => number): Val {
  a = plain(a);
  b = plain(b);
  if (isArr(a) && isArr(b)) return a.map((x, i) => f(x, b[i] ?? 0));
  if (isArr(a)) return a.map((x) => f(x, b as number));
  if (isArr(b)) return b.map((y) => f(a as number, y));
  return f(a, b);
}

const add = (a: any, b: any) => zip(a, b, (x, y) => x + y);
const sub = (a: any, b: any) => zip(a, b, (x, y) => x - y);
const mul = (a: any, b: any) => zip(a, b, (x, y) => x * y);
const div = (a: any, b: any) => zip(a, b, (x, y) => x / y);
const mod = (a: any, b: any) => zip(a, b, (x, y) => x % y);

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

interface CompInfo {
  layers: LayerT[];
  name: string;
}

interface Ctx {
  /** Objects built for one frame, shared by every expression that asks for them that frame. */
  memo: { frame: number; version: number; layers: Map<LayerT, any>; props: Map<string, any> };
  bindings: Bindings;
  anim: AnimationT;
  comps: Map<LayerT, CompInfo>;
  frameRate: number;
}

const DEG = Math.PI / 180;

function worldMatrix(ctx: Ctx, layer: LayerT, frame: number, depth = 0): Mat2D {
  const t = layer.transform;
  const read = (key: string, fallback: any) => (t ? ctx.bindings.read(layer, `transform.${key}`, frame) : fallback) ?? fallback;
  const p = read('position', [0, 0]) as number[];
  const a = read('anchor', [0, 0]) as number[];
  const s = read('scale', [100, 100]) as number[];
  const r = +toNumber(read('rotation', 0));
  const local = new Mat2D().translate(p[0], p[1]).rotate(r * DEG).scale(s[0] / 100, s[1] / 100).translate(-a[0], -a[1]);
  const parent = layer.parentIndex >= 0 && depth < 32 ? ctx.comps.get(layer)?.layers.find((l) => l.index === layer.parentIndex) : undefined;
  return parent && parent !== layer ? Mat2D.mul(worldMatrix(ctx, parent, frame, depth + 1), local) : local;
}

const API = Symbol('api');
const API_KEYS = [
  'value', 'valueAtTime', 'velocityAtTime', 'velocity', 'numKeys', 'key', 'nearestKey', 'loopOut', 'loopIn',
  'loopOutDuration', 'loopInDuration', 'propertyGroup', 'wiggle', 'smooth', 'temporalWiggle',
];

function protoWithApi(base: object): object {
  const proto = Object.create(base);
  for (const k of API_KEYS) {
    Object.defineProperty(proto, k, {
      configurable: true,
      get(this: any) {
        const make = this[API];
        return make ? make()[k] : undefined;
      },
    });
  }
  return proto;
}
const NUMBER_PROTO = protoWithApi(Number.prototype);
const ARRAY_PROTO = protoWithApi(Array.prototype);

/**
 * A number or array that also answers the property API (`value`, `valueAtTime`, `numKeys`, ...),
 * which is how AE properties behave in arithmetic. The API object is built on first use.
 */
function boxed(value: Val, makeApi?: () => Record<string, unknown>): any {
  const v: any = isArr(value) ? Array.from(value) : new Number(value);
  if (makeApi) {
    let api: Record<string, unknown> | undefined;
    Object.setPrototypeOf(v, isArr(value) ? ARRAY_PROTO : NUMBER_PROTO);
    Object.defineProperty(v, API, { configurable: true, enumerable: false, value: () => (api ??= makeApi()) });
  }
  return v;
}

/** Object.assign for function targets (a function's own `name` is read-only, so assignment fails). */
function decorate<T extends object, E extends Record<string, unknown>>(target: T, props: E): T & E {
  const t = target as Record<string, unknown>;
  for (const k in props) {
    // Only `name` and `length` of a function are read-only; the rest is a plain (fast) assignment.
    if (k === 'name' || k === 'length') Object.defineProperty(target, k, { value: props[k], enumerable: true, configurable: true, writable: true });
    else t[k] = props[k];
  }
  return target as T & E;
}

/** A property that is computed the first time it is read (references between layers must not eagerly evaluate each other). */
function defineLazy(target: object, key: string, compute: () => unknown) {
  Object.defineProperty(target, key, {
    enumerable: false,
    configurable: true,
    get() {
      const v = compute();
      Object.defineProperty(target, key, { value: v, enumerable: false, configurable: true, writable: true });
      return v;
    },
  });
}

function matches(name: unknown, query: unknown): boolean {
  return typeof query === 'number' ? false : String(name ?? '') === String(query);
}

function pathApi(p: SubPath, frame: number, ctx: Ctx, fr: number) {
  // Segments and their lengths, worked out the first time a position on the path is asked for.
  let all: Cubic[] | undefined;
  let lens: number[] = [];
  let T = 0;
  const at = (percent: number): { c: Cubic; t: number } => {
    if (!all) {
      all = Array.from({ length: segmentCount(p) }, (_, k) => segmentOf(p, k));
      lens = all.map((c) => cubicLength(c));
      T = lens.reduce((n, l) => n + l, 0);
    }
    let target = Math.min(1, Math.max(0, percent)) * T;
    for (let k = 0; k < all.length; k++) {
      const c = all[k];
      const len = lens[k];
      if (target <= len || k === all.length - 1) return { c, t: cubicTAtLength(c, Math.min(target, len), len) };
      target -= len;
    }
    return { c: all[0], t: 0 };
  };
  void frame; void ctx; void fr;
  const out: any = { v: p.v, i: p.i, o: p.o, closed: p.closed };
  const api: Record<string, unknown> = {
    points: () => p.v.map((q) => [q[0], q[1]]),
    inTangents: () => p.i.map((q, k) => [q[0] - p.v[k][0], q[1] - p.v[k][1]]),
    outTangents: () => p.o.map((q, k) => [q[0] - p.v[k][0], q[1] - p.v[k][1]]),
    isClosed: () => p.closed,
    pointOnPath: (percent: number) => {
      const { c, t } = at(+toNumber(percent));
      return cubicPoint(c, t);
    },
    tangentOnPath: (percent: number) => {
      const { c, t } = at(+toNumber(percent));
      const a = cubicPoint(c, Math.max(0, t - 0.001));
      const b = cubicPoint(c, Math.min(1, t + 0.001));
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    },
    normalOnPath: (percent: number) => {
      const t = (api.tangentOnPath as (n: number) => number[])(percent);
      return [t[1], -t[0]];
    },
  };
  for (const [k, f] of Object.entries(api)) Object.defineProperty(out, k, { value: f, enumerable: false });
  return out;
}

function createPath(points: Pt[], inT: Pt[] = [], outT: Pt[] = [], closed = true): SubPath {
  return {
    v: points.map((q) => [q[0], q[1]] as Pt),
    i: points.map((q, k) => [q[0] + (inT[k]?.[0] ?? 0), q[1] + (inT[k]?.[1] ?? 0)] as Pt),
    o: points.map((q, k) => [q[0] + (outT[k]?.[0] ?? 0), q[1] + (outT[k]?.[1] ?? 0)] as Pt),
    closed,
  };
}

/** Keyframe list of a slot's original property, if it has one. */
function keyframesOf(ctx: Ctx, layer: LayerT, path: string): { time: number }[] {
  return ctx.bindings.keyframes(layer, path);
}

/** The model an expression sees for a property at `frame`. */
function frameMemo(ctx: Ctx, frame: number) {
  const m = ctx.memo;
  if (m.frame !== frame || m.version !== ctx.bindings.version) {
    m.frame = frame;
    m.version = ctx.bindings.version;
    m.layers.clear();
    m.props.clear();
  }
  return m;
}

function propertyObject(ctx: Ctx, layer: LayerT, path: string, frame: number, own: boolean): any {
  const memo = frameMemo(ctx, frame);
  const key = `${own ? 1 : 0}${layer.index}\n${path}\n${ctx.comps.get(layer)?.name}`;
  let hit = memo.props.get(key);
  if (hit === undefined) {
    hit = buildPropertyObject(ctx, layer, path, frame, own);
    memo.props.set(key, hit);
  }
  return hit;
}

function buildPropertyObject(ctx: Ctx, layer: LayerT, path: string, frame: number, own: boolean): any {
  const { bindings, frameRate: fr } = ctx;
  const sample = (f: number) => (own ? bindings.readBase(layer, path, f) : bindings.read(layer, path, f));
  const wrap = (raw: unknown, f: number): any => {
    if (raw && typeof raw === 'object' && 'closed' in (raw as any) && Array.isArray((raw as any).v)) return pathApi(raw as SubPath, f, ctx, fr);
    return boxed(plain(raw as any), () => ({ ...api(f), value: plain(raw as any), get velocity() { return derivative(f / fr); }, get numKeys() { return keys().length; } }));
  };
  const keys = () => keyframesOf(ctx, layer, path);
  const keyObj = (n: number) => {
    const k = keys()[n - 1];
    if (!k) throw new Error('Key index out of range');
    return { time: k.time / fr, index: n, value: wrapAt(k.time) };
  };
  const wrapAt = (frameNo: number) => wrap(sample(frameNo), frameNo);
  const derivative = (t: number) => {
    // lottie-web: (value(t - 0.001 s) - value(t)) / -0.001. A backward step, so at a keyframe the
    // velocity is that of the segment arriving there, not an average with the one leaving.
    const step = 0.001;
    const a = plain(sample(t * fr));
    const b = plain(sample((t - step) * fr));
    return mul(sub(a, b), 1 / step);
  };
  const loop = (kind: 'in' | 'out', type = 'cycle', numKeys = 0): any => {
    const ks = keys();
    if (ks.length < 2) return wrapAt(frame);
    const first = ks[0].time;
    const last = ks[ks.length - 1].time;
    let n = Math.min(numKeys || ks.length - 1, ks.length - 1);
    const lo = kind === 'out' ? ks[ks.length - 1 - n].time : first;
    const hi = kind === 'out' ? last : ks[n].time;
    const outside = kind === 'out' ? frame > hi : frame < lo;
    if (!outside) return wrapAt(frame);
    const span = hi - lo;
    if (span <= 0) return wrapAt(lo);
    const k = kind === 'out' ? Math.floor((frame - lo) / span) : Math.floor((frame - hi) / span) + 0;
    const wrapped = kind === 'out' ? lo + ((frame - lo) % span) : hi - ((hi - frame) % span || 0);
    if (type === 'pingpong') {
      const phase = ((frame - lo) / span) % 2;
      const u = phase < 0 ? phase + 2 : phase;
      return wrapAt(u <= 1 ? lo + u * span : hi - (u - 1) * span);
    }
    if (type === 'offset') {
      const delta = sub(sample(hi) as any, sample(lo) as any);
      return boxed(plain(add(sample(wrapped) as any, mul(delta, kind === 'out' ? k : k + 1) as any)) as any, () => api(frame));
    }
    if (type === 'continue') {
      const edge = kind === 'out' ? hi : lo;
      return boxed(plain(add(sample(edge) as any, mul(derivative(edge / fr), (frame - edge) / fr) as any)) as any, () => api(frame));
    }
    return wrapAt(wrapped);
  };
  function api(f: number): Record<string, unknown> {
    return {
      valueAtTime: (t: number) => wrapAt(+toNumber(t) * fr),
      velocityAtTime: (t: number) => derivative(+toNumber(t)),
      key: (n: number) => keyObj(n),
      nearestKey: (t: number) => {
        const ks = keys();
        if (!ks.length) throw new Error('No keys');
        let best = 0;
        ks.forEach((k, i) => Math.abs(k.time / fr - +toNumber(t)) < Math.abs(ks[best].time / fr - +toNumber(t)) && (best = i));
        return keyObj(best + 1);
      },
      loopOut: (type?: string, n?: number) => loop('out', type, n),
      loopIn: (type?: string, n?: number) => loop('in', type, n),
      loopOutDuration: (type?: string, d = 0) => loop('out', type),
      loopInDuration: (type?: string, d = 0) => loop('in', type),
      propertyGroup: (n = 1) => groupOf(ctx, layer, path, n, frame),
      wiggle: (freq: number, amp: number, octaves = 1, mult = 0.5, t = f / fr) => {
        let base = plain(sample(f) as any);
        const seed = (layer.index ?? 0) * 977 + path.length;
        for (let o = 0; o < octaves; o++) {
          const m = mult ** o;
          const nz = (axis: number) => noise1(t * freq * 2 ** o, seed + axis * 131 + o * 17) * amp * m;
          base = isArr(base) ? base.map((x, i) => x + nz(i)) : base + nz(0);
        }
        return base;
      },
      smooth: () => plain(sample(f) as any),
      temporalWiggle: (freq: number, amp: number) => (api(f).wiggle as any)(freq, amp),
    };
  }
  return wrapAt(frame);
}

function groupOf(ctx: Ctx, layer: LayerT, path: string, n: number, frame: number): any {
  const fx = /^effects\/#(\d+)\//.exec(path);
  if (fx && n === 1) return effectObject(ctx, layer, layer.effects[+fx[1]], +fx[1], frame);
  return layerObject(ctx, layer, frame);
}

function controlValue(ctx: Ctx, layer: LayerT, fxIndex: number, c: EffectControlT, ci: number, frame: number): any {
  const base = `effects/#${fxIndex}/#${ci}`;
  if (c.kind === 2) return propertyObject(ctx, layer, `${base}.color`, frame, false);
  if (c.kind === 3) return propertyObject(ctx, layer, `${base}.vector`, frame, false);
  const v = propertyObject(ctx, layer, `${base}.scalar`, frame, false);
  if (c.kind === 10) {
    const target = ctx.comps.get(layer)?.layers.find((l) => l.index === +toNumber(v));
    return target ? layerObject(ctx, target, frame) : null;
  }
  return v;
}

function effectObject(ctx: Ctx, layer: LayerT, fx: EffectT, fxIndex: number, frame: number): any {
  const get = (q: string | number) => {
    const i = typeof q === 'number' ? q - 1 : fx.controls.findIndex((c) => matches(c.name, q) || matches(c.matchName, q));
    const c = fx.controls[i];
    if (!c) throw new Error(`No control "${q}" in effect "${fx.name}"`);
    return controlValue(ctx, layer, fxIndex, c, i, frame);
  };
  return decorate(get, { name: fx.name, matchName: fx.matchName });
}

function shapeGroup(ctx: Ctx, layer: LayerT, chain: string[], list: ShapeT[], frame: number): any {
  const pick = (q: string | number): { shape: ShapeT; at: number } => {
    if (typeof q === 'number') return { shape: list[q - 1], at: q - 1 };
    const at = list.findIndex((s) => s.name === q || MATCH[s.type] === q);
    return { shape: list[at], at };
  };
  const get = (q: string | number): any => {
    // Match names name the container levels; contents are 1-based.
    if (q === 'ADBE Root Vectors Group' || q === 'ADBE Vectors Group' || q === 'Contents') return shapeGroup(ctx, layer, chain, list, frame);
    const { shape, at } = pick(q);
    if (!shape) throw new Error(`No shape "${q}"`);
    const next = [...chain, `#${at}`];
    if (shape.type === 0) return shapeGroup(ctx, layer, next, (shape.item as GroupShapeT).shapes, frame);
    // A leaf: callable with the match name of its property, and carrying the properties directly.
    const item: any = (name: string | number) => {
      const field = /shape|path/i.test(String(name)) ? 'path' : /color|fill|stroke/i.test(String(name)) ? 'color' : /opacity/i.test(String(name)) ? 'opacity' : undefined;
      if (!field || !(`${field}Type` in (shape.item as any))) throw new Error(`No property "${name}"`);
      return propertyObject(ctx, layer, `shapes/${next.join('/')}.${field}`, frame, false);
    };
    for (const field of ['path', 'color', 'opacity', 'size', 'position']) {
      if (`${field}Type` in (shape.item as any)) defineLazy(item, field, () => propertyObject(ctx, layer, `shapes/${next.join('/')}.${field}`, frame, false));
    }
    return item;
  };
  const out: any = get;
  defineLazy(out, 'path', () => {
    const at = list.findIndex((s) => s.type === 3);
    return at < 0 ? undefined : propertyObject(ctx, layer, `shapes/${[...chain, `#${at}`].join('/')}.path`, frame, false);
  });
  return out;
}
const MATCH: Record<number, string> = { 3: 'ADBE Vector Shape', 4: 'ADBE Vector Graphic - Fill', 5: 'ADBE Vector Graphic - Stroke', 0: 'ADBE Vector Group' };

function layerObject(ctx: Ctx, layer: LayerT, frame: number): any {
  const memo = frameMemo(ctx, frame);
  let hit = memo.layers.get(layer);
  if (!hit) memo.layers.set(layer, (hit = buildLayerObject(ctx, layer, frame)));
  return hit;
}

function buildLayerObject(ctx: Ctx, layer: LayerT, frame: number): any {
  const comp = ctx.comps.get(layer);
  const prop = (path: string) => propertyObject(ctx, layer, path, frame, false);
  const fr = ctx.frameRate;
  let transformObj: any;
  let rootGroup: any;
  const root = (q: string | number) => (rootGroup ??= shapeGroup(ctx, layer, [], layer.shapes, frame))(q);
  const transform = () => {
    if (!transformObj) {
      transformObj = () => null;
      for (const [k, path] of [['position', 'transform.position'], ['anchorPoint', 'transform.anchor'], ['scale', 'transform.scale'], ['rotation', 'transform.rotation'], ['opacity', 'transform.opacity']]) {
        defineLazy(transformObj, k, () => prop(path));
      }
    }
    return transformObj;
  };
  const toComp = (pt: Val) => {
    const p = plain(pt) as number[];
    return worldMatrix(ctx, layer, frame).apply(p[0], p[1]);
  };
  const fromComp = (pt: Val) => {
    const p = plain(pt) as number[];
    const inv = worldMatrix(ctx, layer, frame).invert();
    return inv ? inv.apply(p[0], p[1]) : p;
  };
  const effect = (q: string | number) => {
    const i = typeof q === 'number' ? q - 1 : layer.effects.findIndex((e) => matches(e.name, q) || matches(e.matchName, q));
    const fx = layer.effects[i];
    if (!fx) throw new Error(`No effect "${q}" on layer "${layer.name}"`);
    return effectObject(ctx, layer, fx, i, frame);
  };
  const mask = (q: string | number) => {
    const all = [...layer.masks, ...layer.referenceMasks];
    const i = typeof q === 'number' ? q - 1 : all.findIndex((m) => matches(m.name, q));
    if (i < 0) throw new Error(`No mask "${q}"`);
    const key = i < layer.masks.length ? `masks/#${i}` : `masks/${all[i].name}`;
    const m: any = {};
    defineLazy(m, 'maskPath', () => prop(`${key}.path`));
    defineLazy(m, 'maskOpacity', () => prop(`${key}.opacity`));
    defineLazy(m, 'maskExpansion', () => prop(`${key}.expansion`));
    return m;
  };
  const MEMBERS = new Set(['index', 'name', 'hasParent', 'inPoint', 'outPoint', 'startTime', 'transform', 'position', 'anchorPoint', 'scale', 'rotation', 'opacity', 'timeRemap', 'content', 'effect', 'mask', 'toComp', 'fromComp', 'toWorld', 'fromWorld', 'sourceTime', 'comp']);
  const member = (k: string): unknown => {
    switch (k) {
      case 'index': return layer.index;
      case 'name': return layer.name;
      case 'hasParent': return layer.parentIndex >= 0;
      case 'inPoint': return layer.inPoint / fr;
      case 'outPoint': return layer.outPoint / fr;
      case 'startTime': return layer.startTime / fr;
      case 'transform': return transform();
      case 'position': case 'anchorPoint': case 'scale': case 'rotation': case 'opacity': return (transform() as any)[k];
      case 'timeRemap': return layer.timeRemap ? prop('timeRemap') : undefined;
      case 'content': return root;
      case 'effect': return effect;
      case 'mask': return mask;
      case 'toComp': case 'toWorld': return toComp;
      case 'fromComp': case 'fromWorld': return fromComp;
      case 'sourceTime': return (t = frame / fr) => t;
      case 'comp': return comp;
      default: return undefined;
    }
  };
  // A proxy, not an object with twenty properties defined: these are built every frame.
  return new Proxy(() => null, {
    apply: (_t, _this, args) => {
      const q = args[0];
      if (q === 'ADBE Root Vectors Group' || q === 'Contents') return root;
      if (q === 'ADBE Transform Group' || q === 'Transform') return transform();
      return root(q);
    },
    get: (_t, k) => (typeof k === 'string' ? member(k) : undefined),
    has: (_t, k) => typeof k === 'string' && MEMBERS.has(k),
  });
}

// ─── Compiling ───────────────────────────────────────────────────────────

const helpers = Object.assign(Object.create(null), {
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
  random: (a?: any, b?: any) => {
    const lo = b === undefined ? 0 : +toNumber(a);
    const hi = b === undefined ? (a === undefined ? 1 : +toNumber(a)) : +toNumber(b);
    return lo + Math.random() * (hi - lo);
  },
  seedRandom: () => undefined,
  gaussRandom: () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5,
  noise: (x: any) => noise1(+toNumber(x), 7),
  createPath,
  timeToFrames: (t: number, fps?: number) => Math.round(t * (fps ?? 30)),
  framesToTime: (f: number, fps?: number) => f / (fps ?? 30),
  $bm_sum: add, $bm_sub: sub, $bm_mul: mul, $bm_div: div, $bm_mod: mod,
});

export interface CompiledExpression {
  (env: { base: unknown; frame: number; layer: LayerT; path: string; ctx: Ctx }): unknown;
}

/** Compile expression source; throws on a syntax error. */
export function compileExpression(source: string): CompiledExpression {
  // `with` lets the expression's free names resolve against `scope`. The function body is
  // sloppy-mode on purpose (bodymovin output assigns to `value`). The scope is built once per
  // expression; its names read `cur`, the call in progress.
  const fn = new Function('__scope', `with (__scope) { ${source}\nreturn typeof $bm_rt === 'undefined' ? undefined : $bm_rt; }`) as (s: object) => unknown;
  interface Cur {
    env: Parameters<CompiledExpression>[0];
    time: number;
    layerObj?: any;
    compObj?: any;
    propObj?: any;
  }
  let cur!: Cur;
  const thisLayer = () => (cur.layerObj ??= layerObject(cur.env.ctx, cur.env.layer, cur.env.frame));
  const thisProperty = () => (cur.propObj ??= propertyObject(cur.env.ctx, cur.env.layer, cur.env.path, cur.env.frame, true));
  const thisComp = (): any => {
    if (cur.compObj) return cur.compObj;
    const { ctx, layer, frame } = cur.env;
    const comp = ctx.comps.get(layer);
    const obj: any = decorate((q: string | number) => obj.layer(q), {
      layer: (q: string | number) => {
        const list = comp?.layers ?? [];
        const found = typeof q === 'number' ? list.find((l) => l.index === q) : list.find((l) => l.name === q);
        if (!found) throw new Error(`No layer "${q}"`);
        return layerObject(ctx, found, frame);
      },
      name: comp?.name ?? '',
      numLayers: comp?.layers.length ?? 0,
      width: ctx.anim.width,
      height: ctx.anim.height,
      frameDuration: 1 / ctx.frameRate,
      duration: (ctx.anim.outPoint - ctx.anim.inPoint) / ctx.frameRate,
      displayStartTime: 0,
    });
    return (cur.compObj = obj);
  };

  const scope = Object.create(helpers);
  const getters: Record<string, () => unknown> = {
    time: () => cur.time,
    index: () => cur.env.layer.index,
    thisLayer,
    thisComp,
    thisProperty,
    effect: () => thisLayer().effect,
    mask: () => thisLayer().mask,
    content: () => thisLayer().content,
    comp: () => (_q: string) => thisComp(),
    key: () => (n: number) => thisProperty().key(n),
    nearestKey: () => (t: number) => thisProperty().nearestKey(t),
    valueAtTime: () => (t: number) => thisProperty().valueAtTime(t),
    velocityAtTime: () => (t: number) => thisProperty().velocityAtTime(t),
    loopOut: () => (a?: string, n?: number) => thisProperty().loopOut(a, n),
    loopIn: () => (a?: string, n?: number) => thisProperty().loopIn(a, n),
    wiggle: () => (...a: any[]) => thisProperty().wiggle(...a),
    numKeys: () => thisProperty().numKeys,
    velocity: () => thisProperty().velocity,
    toComp: () => thisLayer().toComp,
    fromComp: () => thisLayer().fromComp,
    fromCompToSurface: () => thisLayer().fromComp,
    anchorPoint: () => thisLayer().anchorPoint,
    position: () => thisLayer().position,
    scale: () => thisLayer().scale,
    rotation: () => thisLayer().rotation,
    opacity: () => thisLayer().opacity,
    framesToTime: () => (f: number) => f / cur.env.ctx.frameRate,
    timeToFrames: () => (t = cur.time) => Math.round(t * cur.env.ctx.frameRate),
  };
  for (const [k, get] of Object.entries(getters)) Object.defineProperty(scope, k, { get, set: () => {}, configurable: true });
  scope.value = undefined;
  scope.$bm_rt = undefined;
  // Free names that aren't ours (Math, Number, ...) must reach the real globals, but the proxy
  // only claims the names the scope has.
  const proxy = new Proxy(scope, { has: (t, k) => typeof k === 'string' && k in t });

  return (env) => {
    const prev = cur;
    const prevValue = scope.value;
    const prevRt = scope.$bm_rt;
    cur = { env, time: env.frame / env.ctx.frameRate };
    const base = env.base;
    scope.value = isArr(base) ? Array.from(base as number[]) : base && typeof base === 'object' ? base : boxed(plain(base as any));
    scope.$bm_rt = undefined;
    try {
      return fn(proxy);
    } finally {
      scope.value = prevValue;
      scope.$bm_rt = prevRt;
      cur = prev; // an expression reached again through another one (a different frame) must not leave its state behind
    }
  };
}

export interface ExpressionOptions {
  /** Called when an expression throws; it then yields the keyframed value. */
  onError?: (error: unknown, layer: LayerT, path: string) => void;
}

function allLayerSets(anim: AnimationT): CompInfo[] {
  return [{ layers: anim.layers, name: String(anim.name ?? '') }, ...anim.precomps.map((p) => ({ layers: p.layers, name: String(p.id ?? '') }))];
}

/** Attach every expression in `anim` to `bindings`. Returns how many were attached. */
export function installExpressions(bindings: Bindings, anim: AnimationT, options: ExpressionOptions = {}): number {
  const comps = new Map<LayerT, CompInfo>();
  for (const c of allLayerSets(anim)) for (const l of c.layers) comps.set(l, c);
  const ctx: Ctx = { bindings, anim, comps, frameRate: anim.frameRate || 30, memo: { frame: NaN, version: -1, layers: new Map(), props: new Map() } };
  let count = 0;
  const warned = new Set<string>();
  for (const info of comps.values()) {
    for (const layer of info.layers) {
      for (const e of layer.expressions) {
        let compiled: CompiledExpression;
        try {
          compiled = compileExpression(String(e.source));
        } catch (err) {
          options.onError?.(err, layer, String(e.path));
          continue;
        }
        const path = String(e.path);
        const stage: Stage = (base, frame) => {
          try {
            const out = compiled({ base, frame, layer, path, ctx });
            return out === undefined ? base : out;
          } catch (err) {
            const key = `${layer.name}:${path}:${String((err as Error)?.message)}`;
            if (!warned.has(key)) {
              warned.add(key);
              options.onError?.(err, layer, path);
            }
            return base;
          }
        };
        if (bindings.setExpression(layer, path, stage)) count++;
      }
    }
  }
  return count;
}
