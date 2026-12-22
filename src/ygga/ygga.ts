/**
 * Read and write .ygga text (see spec.ts for the shape of the format).
 *
 *   parseYgga(text | object)  ->  AnimationT      (throws YggaError listing every problem found)
 *   stringifyYgga(anim)       ->  text
 */
import * as S from '../schema/ygg-animation.js';
import { ANIMATION, FILTER, FILTER_KINDS, LAYER, LAYER_KINDS, MASK, SHAPE, SHAPE_KINDS, TRANSFORM, type Field, type Kind, type ReadCtx, type Spec } from './spec.js';
import {
  closest, formatColor, formatEase, fromBase64, norm, parseColorValue, parseEase, shortFloat as sf, shorts, toBase64,
} from './values.js';
import { stringifyCompact } from './pretty.js';
import { validateAnimation } from './validate.js';
import { finalizeAnimation } from '../format.js';

export interface YggaIssue {
  /** Where, like `layers[0].shapes[1].fill`. */
  path: string;
  message: string;
  /** `warning`: the file loads and draws, but probably not as intended. Absent means an error. */
  severity?: 'warning';
}

export class YggaError extends Error {
  constructor(readonly issues: YggaIssue[]) {
    const shown = issues.slice(0, 20).map((i) => `  ${i.path || '(root)'}: ${i.message}`);
    if (issues.length > 20) shown.push(`  ...and ${issues.length - 20} more`);
    super(`Invalid .ygga (${issues.length} problem${issues.length === 1 ? '' : 's'}):\n${shown.join('\n')}`);
    this.name = 'YggaError';
  }
}

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const nonNull = (v: unknown) => v !== null && v !== undefined;
const join = (path: string, key: string | number) => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key);

// ═════════════════════════════════════════════════════════════════════════
// Reading
// ═════════════════════════════════════════════════════════════════════════

/** Parse .ygga text (or an already-parsed object) into the animation the player and packer take. */
export function parseYgga(input: string | object): S.AnimationT {
  let value: unknown = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch (e) {
      throw new YggaError([{ path: '', message: `not valid JSON: ${(e as Error).message}` }]);
    }
  }
  const issues: YggaIssue[] = [];
  const c: ReadCtx = { err: (path, message) => issues.push({ path, message }), pending: [], assets: [] };
  if (isObj(value) && isNum(value.outPoint)) c.defaultOut = value.outPoint;
  const anim = readTable(ANIMATION, value, '', c) as S.AnimationT | null;
  if (anim) resolveAssets(anim, c);
  if (anim && isObj(value)) {
    for (const k of ['width', 'height', 'outPoint'] as const) {
      if (!(k in value)) c.err(k, k === 'outPoint' ? 'missing: the last frame (a number of frames, at frameRate per second)' : `missing: the composition ${k} in pixels`);
      else if (isNum(value[k]) && value[k] <= 0) c.err(k, 'must be greater than 0');
    }
    if (!('frameRate' in value)) anim.frameRate = 30;
  }
  if (issues.length || !anim) throw new YggaError(issues.length ? issues : [{ path: '', message: 'expected an object' }]);
  if (!anim.version) anim.version = '5.7.0';
  finalizeAnimation(anim);
  const semantic = validateAnimation(anim);
  if (semantic.some((i) => i.severity !== 'warning')) throw new YggaError(semantic);
  return anim;
}

/** Problems with .ygga text, without throwing: errors, and warnings (`severity: 'warning'`) for a file that loads. */
export function checkYgga(input: string | object): YggaIssue[] {
  try {
    return validateAnimation(parseYgga(input)).filter((i) => i.severity === 'warning');
  } catch (e) {
    if (e instanceof YggaError) return e.issues;
    throw e;
  }
}

function allowedKeys(spec: Spec): string[] {
  return [...Object.keys(spec.fields), ...(spec.inline ? Object.keys(TRANSFORM.fields) : []), ...(spec.extraKeys ?? [])];
}

function checkUnknown(spec: Spec, v: Record<string, any>, path: string, c: ReadCtx, extra: string[] = []) {
  const ok = [...allowedKeys(spec), ...extra];
  for (const k of Object.keys(v)) {
    if (ok.includes(k)) continue;
    const near = closest(k, ok);
    c.err(join(path, k), `unknown field${near ? `; did you mean "${near}"?` : `. ${spec.name} fields: ${ok.join(', ')}`}`);
  }
}

function readTable(spec: Spec, v: unknown, path: string, c: ReadCtx, extra: string[] = []): any {
  if (!isObj(v)) {
    c.err(path, `expected an object for a ${spec.name}`);
    return null;
  }
  checkUnknown(spec, v, path, c, extra);
  const o = spec.make();
  for (const [name, f] of Object.entries(spec.fields)) {
    if (!(name in v)) {
      if (f.required) c.err(join(path, name), `missing required field`);
      continue;
    }
    readField(o, f.key ?? name, f.kind, v[name], join(path, name), c);
  }
  if (spec.inline) {
    const t = readInlineTransform(v, path, c);
    if (t) o[spec.inline.key] = t;
    else if (spec.inline.always) o[spec.inline.key] = new S.TransformT();
  }
  spec.after?.(o, v, c, path);
  const hook = HOOKS[spec.name];
  if (hook) hook.read(o, v, path, c);
  return o;
}

function readInlineTransform(v: Record<string, any>, path: string, c: ReadCtx): S.TransformT | null {
  const names = Object.keys(TRANSFORM.fields);
  if (!names.some((n) => n in v)) return null;
  const t = new S.TransformT();
  for (const n of names) if (n in v) readField(t, TRANSFORM.fields[n].key ?? n, TRANSFORM.fields[n].kind, v[n], join(path, n), c);
  if (!('splitPosition' in v) && ('positionX' in v || 'positionY' in v)) t.splitPosition = true;
  return t;
}

function readField(o: any, key: string, kind: Kind, v: unknown, path: string, c: ReadCtx) {
  switch (kind.k) {
    case 'num':
      if (isNum(v)) o[key] = v;
      else c.err(path, `expected a number, got ${describe(v)}`);
      return;
    case 'str':
      if (typeof v === 'string') o[key] = v;
      else c.err(path, `expected a string, got ${describe(v)}`);
      return;
    case 'bool':
      if (typeof v === 'boolean') o[key] = v;
      else c.err(path, `expected true or false, got ${describe(v)}`);
      return;
    case 'enum': {
      const names = Object.values(kind.map);
      if (typeof v === 'string') {
        const hit = Object.entries(kind.map).find(([, n]) => norm(n) === norm(v));
        if (hit) o[key] = Number(hit[0]);
        else {
          const near = closest(v, names);
          c.err(path, `"${v}" is not one of ${names.join(', ')}${near ? `; did you mean "${near}"?` : ''}`);
        }
      } else if (isNum(v) && v in kind.map) o[key] = v;
      else c.err(path, `expected one of ${names.join(', ')}, got ${describe(v)}`);
      return;
    }
    case 'scalar':
    case 'vector':
    case 'color':
    case 'path':
      readValue(o, key, kind.k, v, path, c);
      return;
    case 'table': {
      const t = readTable(kind.spec(), v, path, c);
      if (t) o[key] = t;
      return;
    }
    case 'list': {
      if (!Array.isArray(v)) {
        c.err(path, `expected a list, got ${describe(v)}`);
        return;
      }
      const spec = kind.spec();
      if (spec === LAYER) o[key] = readLayers(v, path, c);
      else o[key] = v.map((x, i) => (spec === SHAPE ? readShape(x, join(path, i), c) : spec === FILTER ? readFilter(x, join(path, i), c) : readTable(spec, x, join(path, i), c))).filter(nonNull);
      return;
    }
    case 'floats':
      if (Array.isArray(v) && v.every(isNum)) o[key] = v;
      else c.err(path, 'expected a list of numbers');
      return;
    case 'rgb': {
      const col = parseColorValue(v);
      if (col) o[key] = new S.RgbaT(col[0], col[1], col[2], col[3] ?? 1);
      else c.err(path, `expected a color like "#3373f2" or [r, g, b], got ${describe(v)}`);
      return;
    }
    case 'paths': {
      if (!Array.isArray(v)) return void c.err(path, 'expected a list of contours: { closed, points }');
      const out: S.StaticPathT[] = [];
      v.forEach((x, i) => {
        const p = readPathValue(x, join(path, i), c);
        if (p) out.push(new S.StaticPathT(p.vertices, p.closed));
      });
      o[key] = out;
      return;
    }
    case 'bytes':
      if (typeof v === 'string') {
        try {
          o[key] = fromBase64(v);
        } catch {
          c.err(path, 'expected base64 text');
        }
      } else c.err(path, 'expected base64 text');
      return;
    case 'ease': {
      const e = parseEase(v);
      if (e) o[key] = new S.BezierHandleT(...e);
      else c.err(path, `expected one of linear, ease, easeIn, easeOut, easeInOut or [outX, outY, inX, inY], got ${describe(v)}`);
      return;
    }
    case 'ref':
      if (isNum(v)) o[key] = v;
      else if (typeof v === 'string') c.pending.push({ layer: o, key: key as 'parentIndex' | 'matteParent', name: v, path });
      else c.err(path, `expected a layer index or layer name, got ${describe(v)}`);
      return;
  }
}

function describe(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return `a list of ${v.length}`;
  if (typeof v === 'string') return `"${v.length > 24 ? v.slice(0, 24) + '…' : v}"`;
  return typeof v === 'object' ? 'an object' : String(v);
}

// ─── Layers (indices default to position, names resolve to indices) ───────

function readLayers(v: unknown[], path: string, c: ReadCtx): S.LayerT[] {
  const outer = c.pending.splice(0);
  const layers: S.LayerT[] = [];
  v.forEach((x, i) => {
    const l = readLayer(x, join(path, i), c);
    if (!l) return;
    if (!(isObj(x) && 'index' in x)) l.index = i + 1;
    if (!(isObj(x) && 'outPoint' in x) && c.defaultOut !== undefined) l.outPoint = c.defaultOut;
    layers.push(l);
  });
  for (const p of c.pending.splice(0)) {
    const hits = layers.filter((l) => l.name === p.name);
    const owner = (p.layer as { name?: string }).name;
    const who = owner ? `layer "${owner}"` : 'this layer';
    const field = p.key === 'matteParent' ? 'matteParent' : 'parent';
    const others = layers.filter((l) => l.name && l.name !== owner).map((l) => `"${l.name}"`);
    if (hits.length === 1 && hits[0] === (p.layer as unknown)) {
      c.err(p.path, `${who} names itself as its ${field}. Remove "${field}", or name a different layer.`);
    } else if (hits.length === 1) p.layer[p.key] = hits[0].index;
    else if (hits.length) c.err(p.path, `${who}: ${hits.length} layers are named "${p.name}", so "${field}" is ambiguous. Give them distinct names, or use the layer's "index" number.`);
    else
      c.err(
        p.path,
        `${who} has ${field} "${p.name}", but no layer has that name. ` +
          (field === 'parent' ? `"parent" is optional: a layer with none sits at the composition's origin; with one, the layer moves, rotates and scales with it. ` : '') +
          (others.length ? `Other layers here: ${others.join(', ')}. Use one of those, or remove "${field}".` : `There are no other layers to point at, so remove "${field}".`),
      );
  }
  c.pending.push(...outer);
  const seen = new Set<number>();
  for (const l of layers) {
    if (seen.has(l.index)) c.err(path, `two layers have index ${l.index}`);
    seen.add(l.index);
  }
  return layers;
}

/** A layer is flat in text: its own fields and its type's fields side by side. */
function readLayer(v: unknown, path: string, c: ReadCtx): S.LayerT | null {
  if (!isObj(v)) {
    c.err(path, 'expected an object for a layer');
    return null;
  }
  const names = LAYER_KINDS.map((k) => k.name);
  const t = v.type;
  const kind = typeof t === 'string' ? LAYER_KINDS.find((k) => norm(k.name) === norm(t)) : undefined;
  if (!kind) {
    const near = typeof t === 'string' ? closest(t, names) : null;
    c.err(join(path, 'type'), t === undefined ? `missing "type": one of ${names.join(', ')}` : `unknown layer type ${describe(t)}${near ? `; did you mean "${near}"?` : `. Types: ${names.join(', ')}`}`);
    return null;
  }
  // Each table reads its own fields; the unknown-field check happens once, in the content read,
  // against this type's fields and the layer's.
  const everyKey = ['type', ...LAYER_KINDS.flatMap((k) => allowedKeys(k.spec))];
  const layer = readTable(LAYER, v, path, c, everyKey) as S.LayerT | null;
  const content = readTable(kind.spec, v, path, c, ['type', ...allowedKeys(LAYER)]);
  if (!layer || !content) return null;
  layer.contentType = kind.content;
  layer.content = content;
  if (kind.asset) {
    if (typeof v.refId === 'string') c.assets.push({ content, key: kind.asset, id: v.refId, path: join(path, 'refId') });
    else if ('refId' in v) c.err(join(path, 'refId'), `expected a string, got ${describe(v.refId)}`);
    else c.err(join(path, 'refId'), `missing: the id of the ${kind.asset} this layer ${kind.asset === 'audio' ? 'plays' : 'shows'}`);
  }
  return layer;
}

type AssetKind = 'precomp' | 'image' | 'audio';
const assetsOf = (anim: S.AnimationT, kind: AssetKind) => (kind === 'precomp' ? anim.precomps : kind === 'image' ? anim.images : anim.audio);

/** Turn the `refId`s read from text into indices, now that the precomps and images are known. */
function resolveAssets(anim: S.AnimationT, c: ReadCtx) {
  for (const a of c.assets) {
    const list = assetsOf(anim, a.key) as { id: string | null }[];
    const at = list.findIndex((x) => String(x.id) === a.id);
    if (at >= 0) {
      a.content[a.key] = at;
      continue;
    }
    const near = closest(a.id, list.map((x) => String(x.id)));
    c.err(a.path, `no ${a.key} with id "${a.id}"${near ? `; did you mean "${near}"?` : list.length ? `. Ids: ${list.map((x) => x.id).join(', ')}` : ' (the file has none)'}`);
  }
}

// ─── Shapes ──────────────────────────────────────────────────────────────

function readShape(v: unknown, path: string, c: ReadCtx): S.ShapeT | null {
  if (!isObj(v)) {
    c.err(path, `expected an object, got ${describe(v)}`);
    return null;
  }
  const names = SHAPE_KINDS.map((k) => k.name);
  const t = v.type;
  const kind = typeof t === 'string' ? SHAPE_KINDS.find((k) => norm(k.name) === norm(t)) : undefined;
  if (!kind) {
    const near = typeof t === 'string' ? closest(t, names) : null;
    c.err(join(path, 'type'), t === undefined ? `missing "type": one of ${names.join(', ')}` : `unknown shape type ${describe(t)}${near ? `; did you mean "${near}"?` : `. Types: ${names.join(', ')}`}`);
    return null;
  }
  const shape = new S.ShapeT(kind.type);
  if ('name' in v) {
    if (typeof v.name === 'string') shape.name = v.name;
    else c.err(join(path, 'name'), 'expected a string');
  }
  if ('hidden' in v) {
    if (typeof v.hidden === 'boolean') shape.hidden = v.hidden;
    else c.err(join(path, 'hidden'), 'expected true or false');
  }
  shape.item = readTable(kind.spec, v, path, c, ['type', 'name', 'hidden']);
  return shape;
}

function writeShape(s: S.ShapeT): any {
  const kind = SHAPE_KINDS.find((k) => k.type === s.itemType)!;
  const out: any = { type: kind.name };
  if (s.name !== null && s.name !== undefined) out.name = String(s.name);
  if (s.hidden) out.hidden = true;
  Object.assign(out, writeTable(kind.spec, s.item));
  return out;
}

function readFilter(v: unknown, path: string, c: ReadCtx): S.FilterT | null {
  if (!isObj(v)) {
    c.err(path, `expected an object, got ${describe(v)}`);
    return null;
  }
  const names = FILTER_KINDS.map((k) => k.name);
  const t = v.type;
  const kind = typeof t === 'string' ? FILTER_KINDS.find((k) => norm(k.name) === norm(t)) : undefined;
  if (!kind) {
    const near = typeof t === 'string' ? closest(t, names) : null;
    c.err(join(path, 'type'), t === undefined ? `missing "type": one of ${names.join(', ')}` : `unknown filter type ${describe(t)}${near ? `; did you mean "${near}"?` : `. Types: ${names.join(', ')}`}`);
    return null;
  }
  const filter = new S.FilterT(kind.type);
  if ('hidden' in v) {
    if (typeof v.hidden === 'boolean') filter.hidden = v.hidden;
    else c.err(join(path, 'hidden'), 'expected true or false');
  }
  filter.item = readTable(kind.spec, v, path, c, ['type', 'hidden']);
  return filter;
}

function writeFilter(f: S.FilterT): any {
  const kind = FILTER_KINDS.find((k) => k.type === f.itemType)!;
  const out: any = { type: kind.name };
  if (f.hidden) out.hidden = true;
  Object.assign(out, writeTable(kind.spec, f.item));
  return out;
}

// ─── Values: scalar | vector | color | path, each static or { keys } ──────

const UNION = {
  scalar: { type: S.ScalarValue, st: S.ScalarValue.StaticScalar, an: S.ScalarValue.AnimatedScalar },
  vector: { type: S.VectorValue, st: S.VectorValue.StaticVector, an: S.VectorValue.AnimatedVector },
  color: { type: S.ColorValue, st: S.ColorValue.StaticColor, an: S.ColorValue.AnimatedColor },
  path: { type: S.PathValue, st: S.PathValue.StaticPath, an: S.PathValue.AnimatedPath },
} as const;

type VKind = 'scalar' | 'vector' | 'color' | 'path';

function readValue(o: any, key: string, kind: VKind, v: unknown, path: string, c: ReadCtx) {
  const u = UNION[kind];
  if (isObj(v) && 'keys' in v && (kind !== 'path' || !('points' in v))) {
    const extra = Object.keys(v).filter((k) => k !== 'keys');
    for (const k of extra) c.err(join(path, k), 'unknown field; an animated value is just { keys: [...] }');
    if (!Array.isArray(v.keys) || !v.keys.length) {
      c.err(join(path, 'keys'), 'expected a non-empty list of keyframes');
      return;
    }
    const kfs: any[] = v.keys.map((k, i) => readKeyframe(kind, k, join(join(path, 'keys'), i), c)).filter(nonNull);
    o[key + 'Type'] = u.an;
    o[key] = kind === 'scalar' ? new S.AnimatedScalarT(kfs) : kind === 'vector' ? new S.AnimatedVectorT(kfs) : kind === 'color' ? new S.AnimatedColorT(kfs) : new S.AnimatedPathT(kfs);
    return;
  }
  const staticValue = readStatic(kind, v, path, c);
  if (staticValue === undefined) return;
  o[key + 'Type'] = u.st;
  o[key] = staticValue;
}

const SHAPES_OF_VALUE: Record<VKind, string> = {
  scalar: 'a number (or { keys: [{ t, v }] })',
  vector: '[x, y] (or { keys: [{ t, v: [x, y] }] })',
  color: 'a color like "#3373f2" or [r, g, b] (or { keys: [...] })',
  path: '{ closed, points: [[x, y], ...] } (or { keys: [...] })',
};

function readStatic(kind: VKind, v: unknown, path: string, c: ReadCtx): any {
  switch (kind) {
    case 'scalar':
      if (isNum(v)) return new S.StaticScalarT(v);
      break;
    case 'vector':
      if (Array.isArray(v) && v.length === 2 && v.every(isNum)) return new S.StaticVectorT(v[0], v[1]);
      break;
    case 'color': {
      const col = parseColorValue(v);
      if (col) return new S.StaticColorT(...col);
      break;
    }
    case 'path': {
      const p = readPathValue(v, path, c);
      if (p === undefined) return undefined;
      if (p) return new S.StaticPathT(p.vertices, p.closed);
      return undefined;
    }
  }
  c.err(path, `expected ${SHAPES_OF_VALUE[kind]}, got ${describe(v)}`);
  return undefined;
}

/** `{ closed, points }` into flat vertices [x, y, inX, inY, outX, outY] (tangents relative to the vertex). */
function readPathValue(v: unknown, path: string, c: ReadCtx): { vertices: number[]; closed: boolean } | null | undefined {
  if (!isObj(v)) {
    c.err(path, `expected ${SHAPES_OF_VALUE.path}, got ${describe(v)}`);
    return undefined;
  }
  for (const k of Object.keys(v)) if (k !== 'closed' && k !== 'points') c.err(join(path, k), `unknown field${closest(k, ['closed', 'points']) ? `; did you mean "${closest(k, ['closed', 'points'])}"?` : ''}`);
  if (!Array.isArray(v.points)) {
    c.err(join(path, 'points'), 'expected a list of points: [x, y] or { p: [x, y], in: [dx, dy], out: [dx, dy] }');
    return undefined;
  }
  const vertices: number[] = [];
  let ok = true;
  const pt = (a: unknown) => Array.isArray(a) && a.length === 2 && a.every(isNum);
  v.points.forEach((p, i) => {
    const at = join(join(path, 'points'), i);
    if (pt(p)) vertices.push(p[0], p[1], 0, 0, 0, 0);
    else if (isObj(p) && pt(p.p)) {
      for (const k of Object.keys(p)) if (!['p', 'in', 'out'].includes(k)) c.err(join(at, k), 'unknown field; a point is { p, in, out }');
      if ('in' in p && !pt(p.in)) {
        ok = false;
        c.err(join(at, 'in'), 'expected [dx, dy], the handle offset from the point');
      }
      if ('out' in p && !pt(p.out)) {
        ok = false;
        c.err(join(at, 'out'), 'expected [dx, dy], the handle offset from the point');
      }
      const i2 = pt(p.in) ? p.in : [0, 0];
      const o2 = pt(p.out) ? p.out : [0, 0];
      vertices.push(p.p[0], p.p[1], i2[0], i2[1], o2[0], o2[1]);
    } else {
      ok = false;
      c.err(at, 'expected [x, y] or { p: [x, y], in: [dx, dy], out: [dx, dy] }');
    }
  });
  if ('closed' in v && typeof v.closed !== 'boolean') {
    c.err(join(path, 'closed'), 'expected true or false');
    return undefined;
  }
  return ok ? { vertices, closed: v.closed === true } : undefined;
}

function writePathValue(vertices: ArrayLike<number>, closed: boolean): any {
  const points: any[] = [];
  for (let i = 0; i + 5 < vertices.length + 0; i += 6) {
    const [x, y, ix, iy, ox, oy] = shorts([vertices[i], vertices[i + 1], vertices[i + 2], vertices[i + 3], vertices[i + 4], vertices[i + 5]]);
    if (!ix && !iy && !ox && !oy) points.push([x, y]);
    else {
      const p: any = { p: [x, y] };
      if (ix || iy) p.in = [ix, iy];
      if (ox || oy) p.out = [ox, oy];
      points.push(p);
    }
  }
  const out: any = {};
  if (closed) out.closed = true;
  out.points = points;
  return out;
}

// ─── Keyframes ───────────────────────────────────────────────────────────

const KEY_FIELDS: Record<VKind, string[]> = {
  scalar: ['t', 'v', 'ease', 'hold'],
  vector: ['t', 'v', 'ease', 'easeY', 'hold', 'motion'],
  color: ['t', 'v', 'ease', 'hold'],
  path: ['t', 'v', 'ease', 'hold'],
};

function readKeyframe(kind: VKind, k: unknown, path: string, c: ReadCtx): any {
  if (!isObj(k)) {
    c.err(path, `expected a keyframe { t, v }, got ${describe(k)}`);
    return null;
  }
  const allowed = KEY_FIELDS[kind];
  for (const key of Object.keys(k)) if (!allowed.includes(key)) c.err(join(path, key), `unknown keyframe field${closest(key, allowed) ? `; did you mean "${closest(key, allowed)}"?` : `. Keyframe fields: ${allowed.join(', ')}`}`);
  if (!isNum(k.t)) c.err(join(path, 't'), `a keyframe needs "t", the frame number`);
  if (!('v' in k)) c.err(join(path, 'v'), `a keyframe needs "v", the value`);
  const time = isNum(k.t) ? k.t : 0;
  let kf: any;
  const vPath = join(path, 'v');
  switch (kind) {
    case 'scalar': {
      const v = k.v;
      if (!isNum(v)) c.err(vPath, `expected a number, got ${describe(v)}`);
      kf = new S.ScalarKeyframeT(time, isNum(v) ? v : 0);
      break;
    }
    case 'vector': {
      const v = k.v;
      if (!(Array.isArray(v) && v.length === 2 && v.every(isNum))) c.err(vPath, `expected [x, y], got ${describe(v)}`);
      kf = new S.VectorKeyframeT(time, Array.isArray(v) ? Number(v[0]) || 0 : 0, Array.isArray(v) ? Number(v[1]) || 0 : 0);
      if ('easeY' in k) readField(kf, 'easingY', { k: 'ease' }, k.easeY, join(path, 'easeY'), c);
      if ('motion' in k) {
        const m = k.motion;
        const pt = (a: unknown) => Array.isArray(a) && a.length === 2 && a.every(isNum);
        if (isObj(m) && pt(m.out) && pt(m.in) && Object.keys(m).length === 2) {
          kf.spatial = true;
          [kf.outTangentX, kf.outTangentY] = m.out;
          [kf.inTangentX, kf.inTangentY] = m.in;
        } else c.err(join(path, 'motion'), 'expected { out: [dx, dy], in: [dx, dy] }, the motion path handles');
      }
      break;
    }
    case 'color': {
      const col = parseColorValue(k.v);
      if (!col) c.err(vPath, `expected a color like "#3373f2" or [r, g, b], got ${describe(k.v)}`);
      kf = new S.ColorKeyframeT(time, ...(col ?? [0, 0, 0, 1]));
      break;
    }
    case 'path': {
      const p = readPathValue(k.v, vPath, c);
      kf = new S.PathKeyframeT(time, p?.vertices ?? [], p?.closed ?? false);
      break;
    }
  }
  if ('ease' in k) readField(kf, 'easing', { k: 'ease' }, k.ease, join(path, 'ease'), c);
  if ('hold' in k) readField(kf, 'hold', { k: 'bool' }, k.hold, join(path, 'hold'), c);
  return kf;
}

function writeKeyframe(kind: VKind, kf: any): any {
  const out: any = { t: sf(kf.time) };
  switch (kind) {
    case 'scalar':
      out.v = sf(kf.value);
      break;
    case 'vector':
      out.v = [sf(kf.x), sf(kf.y)];
      break;
    case 'color':
      out.v = formatColor(kf.r, kf.g, kf.b, kf.a);
      break;
    case 'path':
      out.v = writePathValue(kf.vertices, kf.closed);
      break;
  }
  if (kf.easing) out.ease = formatEase(kf.easing);
  if (kf.easingY) out.easeY = formatEase(kf.easingY);
  if (kf.hold) out.hold = true;
  if (kf.spatial) out.motion = { out: shorts([kf.outTangentX, kf.outTangentY]), in: shorts([kf.inTangentX, kf.inTangentY]) };
  return out;
}

// ─── Gradients: colorStops / alphaStops, or { keys } for animated stops ───

const HOOKS: Record<string, { read(o: any, v: any, path: string, c: ReadCtx): void; write(o: any, out: any): void }> = {
  gradientFill: { read: readGradient, write: writeGradient },
  gradientStroke: { read: readGradient, write: writeGradient },
};

/** colorStops [[pos, color]...] and alphaStops [[pos, alpha]...] <-> the schema's typed stops. */
function readStops(color: unknown, alpha: unknown, path: string, c: ReadCtx): S.GradientStopsT | null {
  const out = new S.GradientStopsT();
  let ok = true;
  if (!Array.isArray(color) || !color.length) {
    c.err(join(path, 'colorStops'), 'expected a non-empty list of [position, color] pairs, position 0..1');
    return null;
  }
  color.forEach((s, i) => {
    const col = Array.isArray(s) && s.length === 2 && isNum(s[0]) ? parseColorValue(s[1]) : null;
    if (!col) {
      ok = false;
      c.err(join(join(path, 'colorStops'), i), 'expected [position, color], like [0, "#ff0000"]');
    } else out.colors.push(new S.ColorStopT(s[0], col[0], col[1], col[2]));
  });
  if (alpha !== undefined) {
    if (!Array.isArray(alpha)) {
      ok = false;
      c.err(join(path, 'alphaStops'), 'expected a list of [position, alpha] pairs');
    } else
      alpha.forEach((s, i) => {
        if (Array.isArray(s) && s.length === 2 && s.every(isNum)) out.alphas.push(new S.AlphaStopT(s[0], s[1]));
        else {
          ok = false;
          c.err(join(join(path, 'alphaStops'), i), 'expected [position, alpha], like [0, 1]');
        }
      });
  }
  return ok ? out : null;
}

function writeStops(stops: S.GradientStopsT | null): { colorStops: any[]; alphaStops?: any[] } {
  const colorStops = (stops?.colors ?? []).map((s) => [sf(s.position), formatColor(s.r, s.g, s.b)]);
  const alphaStops = (stops?.alphas ?? []).map((s) => [sf(s.position), sf(s.alpha)]);
  return alphaStops.length ? { colorStops, alphaStops } : { colorStops };
}

function readGradient(o: any, v: any, path: string, c: ReadCtx) {
  if ('keys' in v) {
    if (!Array.isArray(v.keys) || !v.keys.length) return c.err(join(path, 'keys'), 'expected a non-empty list of keyframes { t, colorStops, alphaStops?, ease? }');
    o.stopsKeyframes = v.keys
      .map((k: any, i: number) => {
        const at = join(join(path, 'keys'), i);
        if (!isObj(k)) return c.err(at, 'expected a keyframe { t, colorStops, alphaStops?, ease?, hold? }'), null;
        for (const key of Object.keys(k)) if (!['t', 'colorStops', 'alphaStops', 'ease', 'hold'].includes(key)) c.err(join(at, key), 'unknown keyframe field');
        if (!isNum(k.t)) c.err(join(at, 't'), `a keyframe needs "t", the frame number`);
        const kf = new S.GradientKeyframeT(isNum(k.t) ? k.t : 0, readStops(k.colorStops, k.alphaStops, at, c));
        if ('ease' in k) readField(kf, 'easing', { k: 'ease' }, k.ease, join(at, 'ease'), c);
        if ('hold' in k) readField(kf, 'hold', { k: 'bool' }, k.hold, join(at, 'hold'), c);
        return kf;
      })
      .filter(nonNull);
    o.stops = o.stopsKeyframes[0]?.stops ?? null;
    return;
  }
  if (!('colorStops' in v)) return c.err(join(path, 'colorStops'), 'a gradient needs colorStops: [[0, "#ff0000"], [1, "#0000ff"]]');
  o.stops = readStops(v.colorStops, v.alphaStops, path, c);
}

function writeGradient(o: any, out: any) {
  if (o.stopsKeyframes?.length) {
    out.keys = o.stopsKeyframes.map((k: any) => {
      const kf: any = { t: sf(k.time), ...writeStops(k.stops) };
      if (k.easing) kf.ease = formatEase(k.easing);
      if (k.hold) kf.hold = true;
      return kf;
    });
  } else if (o.stops) Object.assign(out, writeStops(o.stops));
}

// ═════════════════════════════════════════════════════════════════════════
// Writing
// ═════════════════════════════════════════════════════════════════════════

/** An animation as .ygga text. */
export function stringifyYgga(anim: S.AnimationT): string {
  return stringifyCompact(writeYgga(anim)) + '\n';
}

/** An animation as a plain object in the .ygga shape. */
export function writeYgga(anim: S.AnimationT): any {
  animOut = anim.outPoint;
  curAnim = anim;
  return writeTable(ANIMATION, anim);
}
/** The animation being written: a layer that ends with it doesn't say so. */
let animOut = NaN;
/** The animation being written, for turning asset indices back into ids. */
let curAnim: S.AnimationT | null = null;

function writeTable(spec: Spec, o: any): any {
  const out: any = {};
  if (!o) return out;
  const base = spec.make();
  const lists: any = {};
  for (const [name, f] of Object.entries(spec.fields)) {
    const w = writeField(o, f.key ?? name, f, base);
    if (w === undefined) continue;
    // Child lists (shapes, masks, ...) come last, after the table's own values and transform.
    (f.kind.k === 'list' ? lists : out)[name] = w;
  }
  if (spec.inline) {
    const t = o[spec.inline.key];
    if (t) Object.assign(out, writeTransform(t));
  }
  const hook = HOOKS[spec.name];
  if (hook) hook.write(o, out);
  return Object.assign(out, lists);
}

function writeTransform(t: any): any {
  const base = new S.TransformT();
  const out: any = {};
  for (const [name, f] of Object.entries(TRANSFORM.fields)) {
    const w = writeField(t, f.key ?? name, f, base);
    if (w !== undefined) out[name] = w;
  }
  // Implied by positionX / positionY.
  if (out.splitPosition === true && (out.positionX !== undefined || out.positionY !== undefined)) delete out.splitPosition;
  return out;
}

function writeField(o: any, key: string, f: Field, base: any): any {
  const v = o[key];
  const kind = f.kind;
  switch (kind.k) {
    case 'num':
      return v === base[key] && !f.required ? undefined : sf(v);
    case 'str':
      return v === null || v === undefined ? undefined : String(v);
    case 'bool':
      return v === base[key] ? undefined : v;
    case 'enum':
      return v === base[key] && !f.required ? undefined : (kind.map[v] ?? v);
    case 'scalar':
    case 'vector':
    case 'color':
    case 'path':
      return writeValue(o, key, kind.k);
    case 'table':
      return v ? writeTable(kind.spec(), v) : undefined;
    case 'list': {
      if (!v || !v.length) return undefined;
      const spec = kind.spec();
      if (spec === SHAPE) return v.map(writeShape);
      if (spec === FILTER) return v.map(writeFilter);
      if (spec === LAYER) return v.map((l: any, i: number) => writeLayer(l, i));
      return v.map((x: any) => writeTable(spec, x));
    }
    case 'floats':
      return v?.length ? shorts(v) : undefined;
    case 'rgb': {
      return v ? formatColor(v.r, v.g, v.b, v.a) : undefined;
    }
    case 'paths':
      return v?.length ? v.map((p: S.StaticPathT) => writePathValue(p.vertices, p.closed)) : undefined;
    case 'bytes':
      return v?.length ? toBase64(v) : undefined;
    case 'ease':
      return v ? formatEase(v) : undefined;
    case 'ref':
      return v === base[key] ? undefined : v;
  }
}

function writeLayer(l: any, i: number): any {
  const kind = LAYER_KINDS.find((k) => k.content === l.contentType) ?? LAYER_KINDS.find((k) => k.name === 'null')!;
  const own = writeTable(LAYER, l);
  const content = l.content ? writeTable(kind.spec, l.content) : {};
  if (kind.asset && l.content) {
    const target = curAnim && assetsOf(curAnim, kind.asset)[l.content[kind.asset]];
    if (target) content.refId = String(target.id);
  }
  // Values first, then the lists (masks, shapes, effects...), as in every other table.
  const isList = (k: string) => LAYER.fields[k]?.kind.k === 'list' || kind.spec.fields[k]?.kind.k === 'list';
  const merged: any = { type: kind.name };
  const both = { ...own, ...content };
  for (const k of Object.keys(both)) if (!isList(k)) merged[k] = both[k];
  for (const k of Object.keys(both)) if (isList(k)) merged[k] = both[k];
  const out = merged;
  // An index equal to the layer's position (1-based) is the default; leave it out.
  if (l.index === i + 1) delete out.index;
  else out.index = l.index;
  if (l.outPoint === animOut) delete out.outPoint;
  return reorderLayer(out);
}

/** Put identity fields first so a layer reads top-down: what it is, where it sits, then its content. */
function reorderLayer(o: any): any {
  const order = ['type', 'name', 'id', 'index', 'parent', 'inPoint', 'outPoint', 'startTime', 'timeStretch', 'hidden', 'blendMode', 'matteType', 'isMatteSource', 'matteParent', 'anchor', 'position', 'scale', 'rotation', 'opacity', 'skew', 'skewAxis'];
  const out: any = {};
  for (const k of order) if (k in o) out[k] = o[k];
  for (const k of Object.keys(o)) if (!(k in out)) out[k] = o[k];
  return out;
}

function writeValue(o: any, key: string, kind: VKind): any {
  const u = UNION[kind];
  const type = o[key + 'Type'];
  const v = o[key];
  if (!v || type === 0) return undefined;
  if (type === u.an) return { keys: v.keyframes.map((k: any) => writeKeyframe(kind, k)) };
  switch (kind) {
    case 'scalar':
      return sf(v.value);
    case 'vector':
      return [sf(v.x), sf(v.y)];
    case 'color':
      return formatColor(v.r, v.g, v.b, v.a);
    case 'path':
      return writePathValue(v.vertices, v.closed);
  }
}

export { MASK };
