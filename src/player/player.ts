import { checkSupported } from '../format.js';
import { installPathCodec } from '../pathcodec.js';
import * as flatbuffers from 'flatbuffers';
import { inflate, isGzip } from '../codec.js';
import { Animation } from '../schema/ygg-animation/animation.js';
import { ImageAsset, ImageAssetT } from '../schema/ygg-animation/image-asset.js';
import type { AnimationT } from '../schema/ygg-animation.js';
import { Mat2D } from './matrix.js';
import { Bindings, type Overrides } from './bindings.js';
import { installExpressions } from './expressions.js';
import { ImageStore, type ImageInput, type ImageSources } from './images.js';
export type { ImageInput } from './images.js';
import { embeddedFonts } from './text.js';
import { createLayerCache, clearLayerCache, renderFrame, SurfacePool, type Ctx2D, type RenderEnv } from './render.js';

// ─── Types ───────────────────────────────────────────────────────────────

export type Fit = 'contain' | 'cover' | 'fill' | 'none';

export interface PlayerOptions extends ImageSources {
  /** Start playing as soon as the player is created. Default false. */
  autoplay?: boolean;
  /** true loops forever, false plays once, a number plays that many times. Default true. */
  loop?: boolean | number;
  /** Playback rate multiplier. Default 1. */
  speed?: number;
  /** 1 forwards, -1 backwards. Default 1. */
  direction?: 1 | -1;
  /** Play only frames [start, end). Default: the whole animation. */
  segment?: [number, number] | null;
  /** Device pixel ratio for the backing store. Default: window.devicePixelRatio. */
  dpr?: number;
  /** How the composition fits the canvas's displayed size. Default 'contain'. */
  fit?: Fit;
  /**
   * Render between frames for smooth motion at any display rate (true), or snap to whole
   * frames like the source's frame rate (false). Default true.
   */
  subframes?: boolean;
  /**
   * Property overrides: layer id (or name) -> property path -> value, or a function of the value
   * the property would have had. See `Bindings` for the paths.
   */
  overrides?: Overrides;
  /**
   * Run the expressions a file carries (they are JavaScript: only for files you trust). Default
   * true. With false the keyframed values play, which is what `bakeExpressions` output wants.
   */
  expressions?: boolean;
  /**
   * Draw static layers once and reuse the picture. 'exact' (default) only reuses it while the
   * layer's matrix is unchanged (the picture is the same; anti-aliased edge pixels where paints
   * overlap can differ slightly); 'fast' also reuses it while the layer only moves, resampling it
   * (slightly softer); false turns caching off.
   */
  cache?: 'exact' | 'fast' | false;
}

export interface YggPlayer {
  canvas: HTMLCanvasElement;
  /** Resolves once images and embedded fonts have loaded (the first frames draw without them). */
  ready: Promise<void>;
  play(): void;
  pause(): void;
  /** Pause and return to the start of the segment. */
  stop(): void;
  /** Jump to a frame (composition frames, fractional allowed). */
  seek(frame: number): void;
  setSegment(segment: [number, number] | null): void;
  /** The file's named ranges (Lottie markers), in composition frames. */
  readonly markers: { name: string; time: number; duration: number }[];
  /**
   * Play a named range: sets the segment to the marker (a zero-length marker plays to the end of the
   * animation), restarts at its first frame and plays. Returns false if there's no such marker.
   */
  playMarker(name: string): boolean;
  /**
   * The value of a property now (or at `frame`), with expressions and overrides applied: numbers,
   * `[x, y]` for vectors, `[r, g, b, a]` for colors. Returns undefined if the layer or path doesn't exist.
   */
  read(layer: string, path: string, frame?: number): unknown;
  /** What the layer cache holds right now (for tuning and tests). */
  stats(): { cachedLayers: number; cacheBytes: number; builds: number; hits: number; gaveUp: number };
  /** Replace the property overrides (pass null to clear) and redraw. */
  setOverrides(overrides: Overrides | null): void;
  /**
   * Show `source` for the image asset `id` (null: back to the file's own picture) and redraw.
   * Resolves once it has loaded. It is drawn into the asset's own width x height.
   */
  setImage(id: string, source: ImageInput | null): Promise<void>;
  /** Ids of the file's image assets. */
  readonly imageIds: string[];
  /** Re-measure the canvas and redraw (called automatically when its size changes). */
  resize(): void;
  destroy(): void;
  speed: number;
  direction: 1 | -1;
  loop: boolean | number;
  currentFrame: number;
  /** Frames in the active segment. */
  totalFrames: number;
  frameRate: number;
  /** Seconds in the active segment. */
  duration: number;
  playing: boolean;
  /** Composition in / out frames. */
  readonly inPoint: number;
  readonly outPoint: number;
  onFrame?: (frame: number) => void;
  /** Each time playback wraps around. */
  onLoop?: () => void;
  /** When playback reaches the end and stops. */
  onComplete?: () => void;
}

// ─── Deserialization ─────────────────────────────────────────────────────

// The generated `unpack` copies a [ubyte] vector into a JS array one number at a time: 14 MB of
// picture becomes a 110 MB array and 300 ms. Hand out a view of the buffer instead (src/schema is
// generated output, so this is done here rather than there).
ImageAsset.prototype.unpack = function unpackImage(this: ImageAsset): ImageAssetT {
  return new ImageAssetT(this.id(), this.width(), this.height(), this.mime(), this.dataArray() as unknown as number[], this.uri());
};

/** Decode .yggab bytes. For .yggabz (gzip) bytes, `await inflate(data)` first, or use `decode`. */
export function deserialize(data: Uint8Array): AnimationT {
  if (isGzip(data)) throw new Error('These bytes are gzip (.yggabz): await inflate(bytes) first, or use decode(bytes)');
  installPathCodec();
  const buf = new flatbuffers.ByteBuffer(data);
  if (!Animation.bufferHasIdentifier(buf)) throw new Error('These bytes are not a ygg-animation file (.yggab): they do not start with the YGGA tag. Is the URL right, and is it served as a binary file?');
  return Animation.getRootAsAnimation(buf).unpack();
}

/** Decode either .yggab or .yggabz bytes. */
export async function decode(data: Uint8Array): Promise<AnimationT> {
  return deserialize(await inflate(data));
}

function hasExpressions(anim: AnimationT): boolean {
  return anim.layers.some((l) => l.expressions.length > 0) || anim.precomps.some((p) => p.layers.some((l) => l.expressions.length > 0));
}

// ─── Player factory ──────────────────────────────────────────────────────

export function createPlayer(canvas: HTMLCanvasElement, data: Uint8Array, options: PlayerOptions = {}): YggPlayer {
  return createPlayerFromAnimation(canvas, deserialize(data), options);
}

export function createPlayerFromAnimation(canvas: HTMLCanvasElement, anim: AnimationT, options: PlayerOptions = {}): YggPlayer {
  checkSupported(anim);
  const ctx = canvas.getContext('2d') as Ctx2D;
  const env: RenderEnv = {
    anim,
    width: 1,
    height: 1,
    precomps: new Map(anim.precomps.map((p) => [String(p.id), p])),
    images: new Map(),
    pool: new SurfacePool(),
    cache: options.cache === false ? undefined : createLayerCache(options.cache ?? 'exact'),
  };
  const store = new ImageStore(anim, { images: { ...options.images }, imageBase: options.imageBase, imageLoader: options.imageLoader }, () => {
    if (!destroyed) draw();
  });
  env.images = store.loaded;
  const ensureBindings = () => (env.bindings ??= new Bindings(() => [...anim.layers, ...anim.precomps.flatMap((p) => p.layers)], anim.frameRate));
  if (options.expressions !== false && hasExpressions(anim)) {
    installExpressions(ensureBindings(), anim, { onError: (e, layer, path) => console.warn(`ygg-animation: expression on "${layer.name}" ${path}:`, e) });
  }
  if (options.overrides) ensureBindings().setOverrides(options.overrides);
  const fit = options.fit ?? 'contain';
  const subframes = options.subframes ?? true;
  let base = new Mat2D();
  let segment: [number, number] = options.segment ?? [anim.inPoint, anim.outPoint];
  let rafId = 0;
  let lastTime = 0;
  let playsLeft = 0;
  let destroyed = false;

  // If the page hasn't sized the canvas, show it at the composition's own size.
  if (typeof window !== 'undefined' && !canvas.style.width && !canvas.style.height && !canvas.getAttribute('width')) {
    canvas.style.width = `${anim.width}px`;
    canvas.style.height = `${anim.height}px`;
  }

  // The first frame is drawn below, at once. Draw it again only if something it lacked has arrived:
  // on a scene with thousands of layers an unneeded redraw costs more than the first one.
  const fonts = embeddedFonts(anim);
  const ready = Promise.all([store.loadAll(), fonts]).then(() => {
    if (!destroyed && (fonts || store.loaded.size > 0)) draw();
  });

  const player: YggPlayer = {
    canvas,
    ready,
    speed: options.speed ?? 1,
    direction: options.direction ?? 1,
    loop: options.loop ?? true,
    currentFrame: segment[0],
    totalFrames: segment[1] - segment[0],
    frameRate: anim.frameRate,
    duration: (segment[1] - segment[0]) / anim.frameRate,
    playing: false,
    inPoint: anim.inPoint,
    outPoint: anim.outPoint,

    play() {
      if (player.playing || destroyed) return;
      // Restart from the beginning if playback had finished.
      const [a, b] = segment;
      if (player.direction > 0 && player.currentFrame >= b - 1e-6) player.currentFrame = a;
      if (player.direction < 0 && player.currentFrame <= a + 1e-6) player.currentFrame = b;
      playsLeft = typeof player.loop === 'number' ? Math.max(1, player.loop) : player.loop ? Infinity : 1;
      player.playing = true;
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    },

    pause() {
      player.playing = false;
      cancelAnimationFrame(rafId);
      rafId = 0;
    },

    stop() {
      player.pause();
      player.currentFrame = player.direction > 0 ? segment[0] : segment[1];
      draw();
    },

    seek(frame: number) {
      player.currentFrame = Math.max(segment[0], Math.min(segment[1], frame));
      draw();
      player.onFrame?.(player.currentFrame);
    },

    stats() {
      let cachedLayers = 0;
      for (const e of env.cache?.entries.values() ?? []) if (e.surface) cachedLayers++;
      let builds = 0, hits = 0, gaveUp = 0;
      for (const e of env.cache?.entries.values() ?? []) { builds += e.builds; hits += e.hits; if (e.gaveUp) gaveUp++; }
      return { cachedLayers, cacheBytes: env.cache?.bytes ?? 0, builds, hits, gaveUp };
    },

    read(layerKey, path, frame) {
      const all = [...anim.layers, ...anim.precomps.flatMap((p) => p.layers)];
      const layer = all.find((l) => l.id === layerKey) ?? all.find((l) => l.name === layerKey);
      if (!layer) return undefined;
      return ensureBindings().read(layer, path, frame ?? player.currentFrame);
    },

    setImage: (id, source) => store.set(id, source),
    imageIds: store.ids,

    setOverrides(overrides) {
      if (!overrides && !env.bindings) return;
      ensureBindings().setOverrides(overrides);
      draw();
    },

    setSegment(next) {
      segment = next ?? [anim.inPoint, anim.outPoint];
      player.totalFrames = segment[1] - segment[0];
      player.duration = player.totalFrames / anim.frameRate;
      player.currentFrame = Math.max(segment[0], Math.min(segment[1], player.currentFrame));
      draw();
    },

    markers: anim.markers.map((m) => ({ name: String(m.name ?? ''), time: m.time, duration: m.duration })),

    playMarker(name) {
      const m = player.markers.find((x) => x.name === name);
      if (!m) return false;
      player.pause();
      player.setSegment([m.time, m.duration > 0 ? m.time + m.duration : anim.outPoint]);
      player.seek(player.direction > 0 ? segment[0] : segment[1]);
      player.play();
      return true;
    },

    resize() {
      measure();
      draw();
    },

    destroy() {
      destroyed = true;
      player.pause();
      observer?.disconnect();
      env.bindings?.dispose();
      clearLayerCache(env);
      store.destroy();
    },
  };

  /** Size the backing store to the canvas; true if the picture would now be different. */
  function measure(): boolean {
    const dpr = options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const cssW = canvas.clientWidth || anim.width;
    const cssH = canvas.clientHeight || anim.height;
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    // Only touch the backing store when it changes; assigning width clears and resets the context.
    const resized = canvas.width !== w || canvas.height !== h || w !== env.width || h !== env.height;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    env.width = w;
    env.height = h;
    let sx = w / anim.width;
    let sy = h / anim.height;
    if (fit === 'contain') sx = sy = Math.min(sx, sy);
    else if (fit === 'cover') sx = sy = Math.max(sx, sy);
    else if (fit === 'none') sx = sy = dpr;
    const next = new Mat2D().translate((w - anim.width * sx) / 2, (h - anim.height * sy) / 2).scale(sx, sy);
    const moved = next.a !== base.a || next.d !== base.d || next.e !== base.e || next.f !== base.f;
    base = next;
    return resized || moved;
  }

  function draw() {
    if (destroyed) return;
    const f = subframes ? player.currentFrame : Math.floor(player.currentFrame);
    // The out point is exclusive; showing the end of the segment shows its last frame.
    const frame = Math.min(f, anim.outPoint - 1e-4);
    renderFrame(ctx, env, base, frame);
  }

  function tick(now: number) {
    if (!player.playing) return;
    const dt = Math.min(0.25, (now - lastTime) / 1000);
    lastTime = now;
    const [a, b] = segment;
    const len = b - a;
    let f = player.currentFrame + dt * anim.frameRate * player.speed * player.direction;
    let finished = false;
    if (len > 0 && (f >= b || f < a)) {
      playsLeft -= 1;
      if (playsLeft > 0) {
        f = a + ((((f - a) % len) + len) % len);
        player.onLoop?.();
      } else {
        f = player.direction > 0 ? b : a;
        finished = true;
      }
    }
    player.currentFrame = f;
    draw();
    player.onFrame?.(f);
    if (finished) {
      player.pause();
      player.onComplete?.();
    } else {
      rafId = requestAnimationFrame(tick);
    }
  }

  // The observer also reports when it starts watching: draw only if the size really changed.
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure() && draw()) : null;
  observer?.observe(canvas);

  measure();
  draw();
  if (options.autoplay) player.play();
  return player;
}

