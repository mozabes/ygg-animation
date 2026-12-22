/**
 * Text layers. A document (string, font, size, ...) is laid out from the animation's glyph
 * outlines into ordinary shape groups, which then draw like a shape layer: masks, mattes and
 * blends all work on text for free. Layout is cached per layer and document.
 */
import { textOf } from '../layers.js';
import { AnimationT, FillShapeT, FontT, GlyphT, GroupShapeT, PathShapeT, PathValue, LayerT, ShapeT, StaticColorT, type RgbaT, StaticScalarT, StaticVectorT, StrokeShapeT, TextAnimatorT, TextDocumentT, TransformT } from '../schema/ygg-animation.js';
import { resolveColor, resolvePath, resolveScalar, resolveVector, solveCubicBezier } from './properties.js';
import { cubicLength, cubicPoint, cubicTAtLength, segmentCount, segmentOf, type SubPath } from './geometry.js';
import {
  ColorValue,
  FillRule,
  ScalarValue,
  ShapeItem,
  VectorValue,
} from '../schema/ygg-animation.js';

interface Library {
  glyphs: Map<string, GlyphT>;
  fonts: Map<string, { family: string; style: string; ascent: number }>;
}

const libraries = new WeakMap<AnimationT, Library>();
// Keyed by document object: replacing a document (an override) drops its layout.
const staticLayouts = new WeakMap<TextDocumentT, ShapeT[]>();
const frameLayouts = new WeakMap<TextDocumentT, { frame: number; version: number; shapes: ShapeT[] }>();

/** Fonts carried in the file, registered once per family and style so `fillText` can use them. */
const registered = new Map<string, Promise<void>>();
function registerFont(f: FontT): Promise<void> | undefined {
  const key = `${f.family}|${f.style}`;
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return;
  const known = registered.get(key);
  if (known) return known;
  const face = new FontFace(String(f.family), new Uint8Array(f.data).buffer, {
    weight: /bold/i.test(String(f.style)) ? 'bold' : 'normal',
    style: /italic|oblique/i.test(String(f.style)) ? 'italic' : 'normal',
  });
  const done = face.load().then(
    () => void (document.fonts as unknown as { add(f: FontFace): void }).add(face),
    () => void registered.delete(key),
  );
  registered.set(key, done);
  return done;
}

/** Resolves when the fonts the file carries can be drawn with; null when it carries none. */
export function embeddedFonts(anim: AnimationT): Promise<unknown> | null {
  const loading = anim.fonts.filter((f) => f.data.length).map(registerFont).filter(Boolean);
  return loading.length ? Promise.all(loading) : null;
}

function library(anim: AnimationT): Library {
  let lib = libraries.get(anim);
  if (!lib) {
    lib = { glyphs: new Map(), fonts: new Map() };
    for (const g of anim.glyphs) lib.glyphs.set(`${g.family}|${g.style}|${g.ch}`, g);
    for (const f of anim.fonts) {
      lib.fonts.set(String(f.name), { family: String(f.family), style: String(f.style), ascent: f.ascent });
      if (f.data.length) registerFont(f);
    }
    libraries.set(anim, lib);
  }
  return lib;
}

const docsOf = (l: LayerT): TextDocumentT[] => textOf(l)?.documents ?? [];
const animatorsOf = (l: LayerT): TextAnimatorT[] => textOf(l)?.animators ?? [];

/** The document in effect at `frame`: documents are hold keyframes. */
export function documentAt(layer: LayerT, frame: number): number {
  let at = 0;
  for (let i = 0; i < docsOf(layer).length; i++) if (docsOf(layer)[i].time <= frame) at = i;
  return at;
}

const num = (v: number) => new StaticScalarT(v);

interface Pose {
  x: number;
  y: number;
  sx: number;
  sy: number;
  rot: number;
  opacity: number;
  ax: number;
  ay: number;
  skew: number;
  skewAxis: number;
}

function transformOf(p: Pose): TransformT {
  const t = new TransformT();
  t.positionType = VectorValue.StaticVector;
  t.position = new StaticVectorT(p.x, p.y);
  t.scaleType = VectorValue.StaticVector;
  t.scale = new StaticVectorT(p.sx, p.sy);
  t.anchorType = VectorValue.StaticVector;
  t.anchor = new StaticVectorT(p.ax, p.ay);
  t.opacityType = ScalarValue.StaticScalar;
  t.opacity = num(p.opacity);
  t.rotationType = ScalarValue.StaticScalar;
  t.rotation = num(p.rot);
  if (p.skew) {
    t.skewType = ScalarValue.StaticScalar;
    t.skew = num(p.skew);
    t.skewAxisType = ScalarValue.StaticScalar;
    t.skewAxis = num(p.skewAxis);
  }
  return t;
}

/** A document color as [r, g, b], or [] for none. */
const rgbOf = (c: RgbaT | null): number[] => (c ? [c.r, c.g, c.b] : []);

function paint(doc: TextDocumentT, fillOverride?: number[], strokeOverride?: number[], widthOverride?: number): ShapeT[] {
  const out: ShapeT[] = [];
  const f = fillOverride ?? rgbOf(doc.fill);
  if (f.length >= 3) {
    out.push(new ShapeT(ShapeItem.FillShape,
      new FillShapeT(ColorValue.StaticColor, new StaticColorT(f[0], f[1], f[2], 1), ScalarValue.StaticScalar, num(100), FillRule.NonZero)));
  }
  const s = strokeOverride ?? rgbOf(doc.stroke);
  const sw = widthOverride ?? doc.strokeWidth;
  if (s.length >= 3 && sw > 0) {
    const stroke = new StrokeShapeT();
    stroke.colorType = ColorValue.StaticColor;
    stroke.color = new StaticColorT(s[0], s[1], s[2], 1);
    stroke.opacityType = ScalarValue.StaticScalar;
    stroke.opacity = num(100);
    stroke.widthType = ScalarValue.StaticScalar;
    stroke.width = num(sw);
    const item = new ShapeT(ShapeItem.StrokeShape, stroke);
    if (doc.strokeOverFill) out.push(item);
    else out.unshift(item);
  }
  return out;
}

const bodies = new WeakMap<GlyphT, ShapeT[]>();

/** A glyph's contours as path shapes (once per glyph, so layouts can be cached by identity). */
function bodyOf(glyph: GlyphT): ShapeT[] {
  let body = bodies.get(glyph);
  if (!body) bodies.set(glyph, (body = glyph.paths.map((p) => new ShapeT(ShapeItem.PathShape, new PathShapeT(PathValue.StaticPath, p)))));
  return body;
}

// ─── Range selectors ─────────────────────────────────────────────────────

interface Unit {
  /** Index of this character in each animator's counting unit, set per animator. */
  idx: number[];
}

function shuffled(total: number, seed: number): number[] {
  const order = Array.from({ length: total }, (_, i) => i);
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = total - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** How much of an animator reaches the unit at `ind` (lottie-web's selector, same curves). */
function coverage(an: TextAnimatorT, ind: number, total: number, frame: number): number {
  const divisor = an.units === 2 ? 1 : 100 / Math.max(1, total);
  const offset = resolveScalar(an.rangeOffsetType, an.rangeOffset, frame, 0) / divisor;
  let s = resolveScalar(an.rangeStartType, an.rangeStart, frame, 0) / divisor + offset;
  let e = resolveScalar(an.rangeEndType, an.rangeEnd, frame, 100) / divisor + offset;
  if (s > e) [s, e] = [e, s];
  const ne = resolveScalar(an.easeLowType, an.easeLow, frame, 0);
  const xe = resolveScalar(an.easeHighType, an.easeHigh, frame, 0);
  const x1 = ne > 0 ? ne / 100 : 0;
  const y1 = ne > 0 ? 0 : -ne / 100;
  const x2 = xe > 0 ? 1 - xe / 100 : 1;
  const y2 = xe > 0 ? 1 : 1 + xe / 100;
  const easer = (v: number) => solveCubicBezier(v, x1, y1, x2, y2);
  let mult = 0;
  switch (an.shape) {
    case 2: // ramp up
      mult = e === s ? (ind >= e ? 1 : 0) : Math.max(0, Math.min(0.5 / (e - s) + (ind - s) / (e - s), 1));
      break;
    case 3: // ramp down
      mult = e === s ? (ind >= e ? 0 : 1) : 1 - Math.max(0, Math.min(0.5 / (e - s) + (ind - s) / (e - s), 1));
      break;
    case 4: // triangle
      if (e !== s) {
        mult = Math.max(0, Math.min(0.5 / (e - s) + (ind - s) / (e - s), 1));
        mult = mult < 0.5 ? mult * 2 : 1 - 2 * (mult - 0.5);
      }
      break;
    case 5: { // round
      if (e !== s) {
        const tot = e - s;
        const i = Math.min(Math.max(0, ind + 0.5 - s), tot);
        const x = -tot / 2 + i;
        const r = tot / 2;
        mult = Math.sqrt(Math.max(0, 1 - (x * x) / (r * r)));
      }
      break;
    }
    case 6: { // smooth
      if (e !== s) {
        const i = Math.min(Math.max(0, ind + 0.5 - s), e - s);
        mult = (1 + Math.cos(Math.PI + (Math.PI * 2 * i) / (e - s))) / 2;
      }
      break;
    }
    default: // square
      if (ind >= Math.floor(s)) {
        mult = ind - s < 0 ? Math.max(0, Math.min(Math.min(e, 1) - (s - ind), 1)) : Math.max(0, Math.min(e - ind, 1));
      }
  }
  mult = easer(mult);
  const smooth = resolveScalar(an.smoothnessType, an.smoothness, frame, 100) * 0.01;
  if (smooth !== 1) {
    const sm = smooth === 0 ? 1e-8 : smooth;
    const threshold = 0.5 - sm * 0.5;
    mult = mult < threshold ? 0 : Math.min(1, (mult - threshold) / sm);
  }
  return mult * (resolveScalar(an.amountType, an.amount, frame, 100) / 100);
}

// ─── Layout ──────────────────────────────────────────────────────────────

interface Placed extends Unit {
  glyph: GlyphT | undefined;
  body: ShapeT[];
  line: number;
  space: boolean;
}

interface Laid {
  lines: Placed[][];
  /** Units each animator counts, by `based_on`: [chars, chars without spaces, words, lines]. */
  totals: number[];
}

const laidOut = new WeakMap<TextDocumentT, Laid>();

// Lottie also breaks lines with U+0003.
// oxlint-disable-next-line no-control-regex
const NEWLINES = /\r\n|\r|\n|\u0003/;
const isSpace = (ch: string) => ch === ' ' || ch === '\u00a0' || ch === '\t';

/** Break one line to fit a box, as lottie-web does: at the last space, else before the character. */
export function wrapLine(row: string, boxWidth: number, advance: (ch: string) => number, tracking: number): string[] {
  const chars = Array.from(row);
  const lines: string[] = [];
  let start = 0;
  let width = 0;
  let space = -1;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === ' ') space = i;
    const w = advance(ch);
    // `i > start` keeps a character wider than the box on a line of its own.
    if (width + w > boxWidth && ch !== ' ' && i > start) {
      const cut = space >= start ? space : i;
      lines.push(chars.slice(start, cut).join(''));
      start = cut === space ? cut + 1 : cut;
      i = start - 1;
      width = 0;
      space = -1;
    } else width += w + tracking;
  }
  lines.push(chars.slice(start).join(''));
  return lines;
}

function place(anim: AnimationT, doc: TextDocumentT): Laid {
  let laid = laidOut.get(doc);
  if (laid) return laid;
  const lib = library(anim);
  const font = lib.fonts.get(String(doc.font)) ?? { family: '', style: '' };
  let rows = String(doc.text ?? '').split(NEWLINES);
  if (doc.boxSize.length) {
    const advance = (ch: string) => ((lib.glyphs.get(`${font.family}|${font.style}|${ch}`)?.advance ?? 0) * doc.size) / 100;
    rows = rows.flatMap((row) => wrapLine(row, doc.boxSize[0], advance, (doc.tracking / 1000) * doc.size));
  }
  const totals = [0, 0, 0, rows.length];
  let word = 0;
  const lines = rows.map((row, line) => {
    let inWord = false;
    return Array.from(row).map((ch) => {
      const glyph = lib.glyphs.get(`${font.family}|${font.style}|${ch}`);
      const space = isSpace(ch);
      if (space) inWord = false;
      else if (!inWord) { inWord = true; word++; }
      const placed: Placed = {
        glyph, body: glyph ? bodyOf(glyph) : [], line, space,
        // by based_on: chars, chars without spaces (spaces share the next one's index), words, lines
        idx: [totals[0], totals[1], Math.max(0, word - 1), line],
      };
      totals[0]++;
      if (!space) totals[1]++;
      return placed;
    });
  });
  totals[2] = word;
  laid = { lines, totals };
  laidOut.set(doc, laid);
  return laid;
}

function compose(anim: AnimationT, layer: LayerT, doc: TextDocumentT, frame: number): ShapeT[] {
  const laid = place(anim, doc);
  const animators = animatorsOf(layer);
  const k = doc.size / 100;
  const track = (doc.tracking / 1000) * doc.size;
  const lineHeight = doc.lineHeight || doc.size * 1.2;
  const basePaint = animators.length ? undefined : paint(doc);
  // Randomized animators count units in a fixed shuffled order.
  const orders = animators.map((an) => (an.randomize ? shuffled(laid.totals[an.basedOn - 1] ?? 1, 1) : undefined));
  const groups: ShapeT[] = [];

  const font = library(anim).fonts.get(String(doc.font));
  const box = doc.boxSize.length ? { x: doc.boxPosition[0] ?? 0, y: (doc.boxPosition[1] ?? 0) + ((font?.ascent ?? 0) * doc.size) / 100, width: doc.boxSize[0] } : null;
  const follow = textPathOf(layer, frame);

  laid.lines.forEach((line, row) => {
    const effects = line.map((c) => {
      const e = { mult: [] as number[], extraTrack: 0 };
      animators.forEach((an, j) => {
        const total = Math.max(1, laid.totals[an.basedOn - 1] ?? 1);
        const raw = c.idx[an.basedOn - 1];
        const ind = orders[j] ? (orders[j] as number[])[Math.min(raw, total - 1)] : raw;
        const m = coverage(an, ind, total, frame);
        e.mult.push(m);
        if (an.trackingType !== ScalarValue.NONE) e.extraTrack += (resolveScalar(an.trackingType, an.tracking, frame, 0) / 1000) * doc.size * m;
      });
      return e;
    });
    // Trailing spaces don't count toward a line's width.
    let end = line.length;
    while (end > 0 && line[end - 1].space) end--;
    let width = 0;
    line.slice(0, end).forEach((c, i) => {
      if (c.glyph) width += (c.glyph.advance * doc.size) / 100 + track + (i === 0 && doc.justify === 0 ? 0 : effects[i].extraTrack);
    });
    if (end) width -= track;
    const align = doc.justify === 1 ? 1 : doc.justify === 2 ? 0.5 : 0;
    // Where this line starts: from the origin, inside the box, or along the path.
    let x: number;
    if (follow) x = follow.start + (follow.length - width) * align;
    else if (box) x = box.x + (box.width - width) * align;
    else x = -width * align;
    const y = (box && !follow ? box.y : 0) + row * lineHeight - doc.baselineShift;

    line.forEach((c, i) => {
      const g = c.glyph;
      if (!g) return;
      if (!(i === 0 && doc.justify === 0)) x += effects[i].extraTrack; // lottie-web skips a line's first character
      const adv = (g.advance * doc.size) / 100;
      const pose: Pose = { x: x + adv / 2, y, sx: doc.size, sy: doc.size, rot: 0, opacity: 100, ax: g.advance / 2, ay: 0, skew: 0, skewAxis: 0 };
      let fill: number[] | undefined;
      let stroke: number[] | undefined;
      let sw: number | undefined;
      animators.forEach((an, j) => {
        const m = effects[i].mult[j];
        if (m === 0) return;
        const tr = an.transform;
        if (tr) {
          const p = resolveVector(tr.positionType, tr.position, frame, [0, 0]);
          pose.x += p[0] * m;
          pose.y += p[1] * m;
          const a = resolveVector(tr.anchorType, tr.anchor, frame, [0, 0]);
          pose.ax += (a[0] / k) * m;
          pose.ay += (a[1] / k) * m;
          const s = resolveVector(tr.scaleType, tr.scale, frame, [100, 100]);
          pose.sx *= 1 - (1 - s[0] / 100) * m;
          pose.sy *= 1 - (1 - s[1] / 100) * m;
          pose.rot += resolveScalar(tr.rotationType, tr.rotation, frame, 0) * m;
          if (tr.opacityType !== ScalarValue.NONE) {
            const o = resolveScalar(tr.opacityType, tr.opacity, frame, 100);
            pose.opacity += (o * m - pose.opacity) * m; // lottie-web's blend, quirk included
          }
          pose.skew += resolveScalar(tr.skewType, tr.skew, frame, 0) * m;
          pose.skewAxis = resolveScalar(tr.skewAxisType, tr.skewAxis, frame, 0);
        }
        if (an.fillColorType !== ColorValue.NONE) {
          const c0 = resolveColor(an.fillColorType, an.fillColor, frame);
          const base = fill ?? rgbOf(doc.fill);
          if (base.length >= 3) fill = [0, 1, 2].map((q) => base[q] + (c0[q] - base[q]) * m);
        }
        if (an.strokeColorType !== ColorValue.NONE) {
          const c0 = resolveColor(an.strokeColorType, an.strokeColor, frame);
          const base = stroke ?? rgbOf(doc.stroke);
          stroke = base.length >= 3 ? [0, 1, 2].map((q) => base[q] + (c0[q] - base[q]) * m) : c0.slice(0, 3);
        }
        if (an.strokeWidthType !== ScalarValue.NONE) {
          const base = sw ?? doc.strokeWidth;
          sw = base + (resolveScalar(an.strokeWidthType, an.strokeWidth, frame, 0) - base) * m;
        }
      });
      if (follow) {
        // Force alignment spreads the character centres between the margins.
        const at = follow.force && line.length > 1
          ? follow.start + adv * 0.5 + ((follow.length - follow.start - (line[0].glyph?.advance ?? 0) * k * 0.5 - (line[line.length - 1].glyph?.advance ?? 0) * k * 0.5) * i) / (line.length - 1)
          : pose.x;
        const spot = follow.at(at);
        const angle = follow.perpendicular ? spot.angle : 0;
        // What an animator moved the character sideways travels along the path.
        const dy = pose.y;
        pose.x = spot.x - Math.sin(angle) * dy;
        pose.y = spot.y + Math.cos(angle) * dy;
        pose.rot += (angle * 180) / Math.PI;
      }
      if (c.body.length && pose.opacity > 0) {
        const items = [...c.body, ...(basePaint ?? paint(doc, fill, stroke, sw))];
        groups.push(new ShapeT(ShapeItem.GroupShape, new GroupShapeT(items, transformOf(pose))));
      }
      x += adv + track;
    });
  });
  return groups;
}

interface TextPathFrame {
  start: number;
  length: number;
  perpendicular: boolean;
  force: boolean;
  /** Position and direction at a distance along the path. */
  at(distance: number): { x: number; y: number; angle: number };
}

/** The mask a text layer follows, measured at `frame`; null when it follows none. */
function textPathOf(layer: LayerT, frame: number): TextPathFrame | null {
  const spec = textOf(layer)?.path;
  const mask = spec ? layer.masks[spec.mask] : undefined;
  const source = mask ? resolvePath(mask.pathType, mask.path, frame) : null;
  if (!spec || !source || segmentCount(source) < 1) return null;
  const path: SubPath = spec.reverse
    ? { closed: source.closed, v: [...source.v].reverse(), o: [...source.i].reverse(), i: [...source.o].reverse() }
    : source;
  const segments = Array.from({ length: segmentCount(path) }, (_, i) => segmentOf(path, i));
  const lengths = segments.map((s) => cubicLength(s));
  const total = lengths.reduce((a, b) => a + b, 0);
  return {
    start: resolveScalar(spec.firstMarginType, spec.firstMargin, frame, 0),
    length: total,
    perpendicular: spec.perpendicular,
    force: spec.forceAlignment,
    at(distance) {
      // A closed path wraps; an open one carries straight on past either end.
      let d = path.closed && total > 0 ? ((distance % total) + total) % total : distance;
      let i = 0;
      while (i < segments.length - 1 && d > lengths[i]) d -= lengths[i++];
      const seg = segments[i];
      const inside = Math.max(0, Math.min(lengths[i], d));
      const t = lengths[i] ? cubicTAtLength(seg, inside, lengths[i]) : 0;
      const [x, y] = cubicPoint(seg, t);
      const a = cubicPoint(seg, Math.max(0, t - 0.001));
      const b = cubicPoint(seg, Math.min(1, t + 0.001));
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const past = d - inside;
      return { x: x + Math.cos(angle) * past, y: y + Math.sin(angle) * past, angle };
    },
  };
}

/**
 * The shapes a text layer draws at `frame` (empty when its glyphs aren't in the file). `version` is the bindings':
 * an override of the path text follows, say, changes the layout without changing the document.
 */
export function textShapes(anim: AnimationT, layer: LayerT, frame: number, version = 0): ShapeT[] {
  if (!docsOf(layer).length) return [];
  const doc = docsOf(layer)[documentAt(layer, frame)];
  if (!animatorsOf(layer).length && !textOf(layer)?.path) {
    let shapes = staticLayouts.get(doc);
    if (!shapes) staticLayouts.set(doc, (shapes = compose(anim, layer, doc, frame)));
    return shapes;
  }
  let cached = frameLayouts.get(doc);
  if (!cached || cached.frame !== frame || cached.version !== version) frameLayouts.set(doc, (cached = { frame, version, shapes: compose(anim, layer, doc, frame) }));
  return cached.shapes;
}

// ─── Fonts the file doesn't carry outlines for ───────────────────────────

/** True when the document's font has no glyph outlines in the file, so the browser's font draws it. */
export function usesSystemFont(anim: AnimationT, layer: LayerT, frame: number): boolean {
  if (!docsOf(layer).length) return false;
  const doc = docsOf(layer)[documentAt(layer, frame)];
  if (!doc.text) return false;
  const lib = library(anim);
  const font = lib.fonts.get(String(doc.font));
  if (!font) return false;
  const prefix = `${font.family}|${font.style}|`;
  for (const key of lib.glyphs.keys()) if (key.startsWith(prefix)) return false;
  return true;
}

/** The document as the browser's font will set it: `ctx` gets the font, and every row comes with its place. */
function setSystemText(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, anim: AnimationT, layer: LayerT, frame: number) {
  const doc = docsOf(layer)[documentAt(layer, frame)];
  const font = library(anim).fonts.get(String(doc.font));
  if (!font) return null;
  const weight = /bold/i.test(font.style) ? 'bold ' : '';
  const italic = /italic|oblique/i.test(font.style) ? 'italic ' : '';
  ctx.font = `${italic}${weight}${doc.size}px "${font.family}"`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = doc.justify === 1 ? 'right' : doc.justify === 2 ? 'center' : 'left';
  const tracking = (doc.tracking / 1000) * doc.size;
  (ctx as CanvasRenderingContext2D).letterSpacing = `${tracking}px`;
  let rows = String(doc.text).split(NEWLINES);
  let left = 0;
  let top = 0;
  if (doc.boxSize.length) {
    // The browser's font measures; the same wrapping rule as for outline glyphs.
    (ctx as CanvasRenderingContext2D).letterSpacing = '0px';
    rows = rows.flatMap((row) => wrapLine(row, doc.boxSize[0], (ch) => ctx.measureText(ch).width, tracking));
    (ctx as CanvasRenderingContext2D).letterSpacing = `${tracking}px`;
    left = (doc.boxPosition[0] ?? 0) + doc.boxSize[0] * (doc.justify === 1 ? 1 : doc.justify === 2 ? 0.5 : 0);
    top = (doc.boxPosition[1] ?? 0) + (font.ascent * doc.size) / 100;
  }
  const lineHeight = doc.lineHeight || doc.size * 1.2;
  return { doc, rows: rows.map((text, row) => ({ text, x: left, y: top + row * lineHeight - doc.baselineShift })) };
}

let ruler: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;

/** Where `drawSystemText` puts ink, in the layer's own space; null when there is none or nothing to measure with. */
export function systemTextBounds(anim: AnimationT, layer: LayerT, frame: number): { x: number; y: number; w: number; h: number } | null {
  if (ruler === undefined) ruler = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1).getContext('2d') : typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const set = ruler && setSystemText(ruler, anim, layer, frame);
  if (!set) return null;
  const pad = set.doc.size * 0.1 + set.doc.strokeWidth;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { text, x, y } of set.rows) {
    const m = ruler!.measureText(text);
    x0 = Math.min(x0, x - m.actualBoundingBoxLeft);
    x1 = Math.max(x1, x + m.actualBoundingBoxRight);
    y0 = Math.min(y0, y - m.actualBoundingBoxAscent);
    y1 = Math.max(y1, y + m.actualBoundingBoxDescent);
  }
  return x1 > x0 && y1 > y0 ? { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad } : null;
}

/** Draws the document with `fillText`; `ctx` already has the layer's transform. No animators. */
export function drawSystemText(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, anim: AnimationT, layer: LayerT, frame: number, alpha: number) {
  const set = setSystemText(ctx, anim, layer, frame);
  if (!set) return;
  const { doc } = set;
  const css = (c: number[]) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
  ctx.globalAlpha = alpha;
  for (const { text, x, y } of set.rows) {
    if (rgbOf(doc.stroke).length >= 3 && doc.strokeWidth > 0 && !doc.strokeOverFill) {
      ctx.lineWidth = doc.strokeWidth;
      ctx.strokeStyle = css(rgbOf(doc.stroke));
      ctx.lineJoin = 'round';
      ctx.strokeText(text, x, y);
    }
    if (rgbOf(doc.fill).length >= 3) {
      ctx.fillStyle = css(rgbOf(doc.fill));
      ctx.fillText(text, x, y);
    }
    if (rgbOf(doc.stroke).length >= 3 && doc.strokeWidth > 0 && doc.strokeOverFill) {
      ctx.lineWidth = doc.strokeWidth;
      ctx.strokeStyle = css(rgbOf(doc.stroke));
      ctx.lineJoin = 'round';
      ctx.strokeText(text, x, y);
    }
  }
  ctx.globalAlpha = 1;
}
