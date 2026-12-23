import { checkSupported } from '../format.js';
import { installPathCodec } from '../pathcodec.js';
import * as flatbuffers from 'flatbuffers';
import { inflate, isGzip } from '../codec.js';
import { Animation } from '../schema/ygg-animation/animation.js';
import { AudioAsset, AudioAssetT } from '../schema/ygg-animation/audio-asset.js';
import { ImageAsset, ImageAssetT } from '../schema/ygg-animation/image-asset.js';
import { LayerContent, type AnimationT } from '../schema/ygg-animation.js';
import { Mat2D } from './matrix.js';
import { Bindings, type Overrides } from './bindings.js';
import { installExpressions } from './expressions.js';
import { ImageStore, type ImageInput, type ImageSources } from './images.js';
export type { ImageInput } from './images.js';
import { AudioTrack, hasAudio } from './audio.js';
import { embeddedFonts } from './text.js';
import { createLayerCache, clearLayerCache, clearPlanes, openFrame, renderFrame, SurfacePool, type Ctx2D, type RenderEnv } from './render.js';
import { createStage, unhostedSlots, type PlayerSlot, type Stage } from './stage.js';
export type { PlayerSlot } from './stage.js';
import { sharedGpuDevice, type GpuDevice, type GpuErrorHandler, type GpuSlotContent } from './gpu.js';

// ─── Types ───────────────────────────────────────────────────────────────

export type Fit = 'contain' | 'cover' | 'fill' | 'none';

export interface PlayerOptions extends ImageSources {
  /** Start playing as soon as the player is created. Default false. */
  autoplay?: boolean;
  /** true loops forever, false plays once, a number plays that many times. Default true. */
  loop?: boolean | number;
  /** Loudness of the file's sound, 0 to 1. Default 1. */
  volume?: number;
  /** Play without sound. Default false. A browser may block sound until the person clicks: see `soundAllowed`. */
  muted?: boolean;
  /** Playback rate multiplier (it changes the pitch of sound). Default 1. */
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
  /**
   * WebGPU drawing for the file's GPU slots, by slot path or name (see `shaderSlot`). Needs the player to
   * have been given an element rather than a canvas.
   */
  gpu?: Record<string, GpuSlotContent> | null;
  /** Draw GPU slots with this device instead of the page's shared one. */
  gpuDevice?: GpuDevice;
  /** A GPU slot cannot be drawn (no WebGPU, a shader that does not compile, an exception). Default: logged. */
  onGpuError?: GpuErrorHandler;
}

export interface YggPlayer {
  /** The canvas drawn to. When the player was given an element instead, the bottom canvas it made there. */
  canvas: HTMLCanvasElement;
  /** The file's slots, including those inside precomps, bottom first. Fill one by putting content in its `element`. */
  readonly slots: readonly PlayerSlot[];
  /** Does the file have any sound? */
  readonly hasAudio: boolean;
  volume: number;
  muted: boolean;
  /**
   * False while the browser is blocking sound (the picture plays on). Calling `play()` or setting `muted` to false
   * from a click lets it through, in step with the picture.
   */
  readonly soundAllowed: boolean;
  /** Resolves once images, sound and embedded fonts have loaded (the first frames draw without them). */
  ready: Promise<void>;
  play(): void;
  pause(): void;
  /** Pause and return to the start of the segment. */
  stop(): void;
  /** Jump to a frame (composition frames, fractional allowed). */
  seek(frame: number): void;
  /** While paused, show `frame` without moving the playhead: `play()` still starts where it was. */
  showPoster(frame: number): void;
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
  /** Replace what draws the GPU slots (null: nothing) and redraw. Resolves once they can draw. */
  setGpuSlots(content: Record<string, GpuSlotContent> | null): Promise<void>;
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

AudioAsset.prototype.unpack = function unpackAudio(this: AudioAsset): AudioAssetT {
  return new AudioAssetT(this.id(), this.mime(), this.dataArray() as unknown as number[] ?? [], this.uri());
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

function hasText(anim: AnimationT): boolean {
  return [anim, ...anim.precomps].some((c) => c.layers.some((l) => l.contentType === LayerContent.TextLayer));
}

// ─── Player factory ──────────────────────────────────────────────────────

/**
 * `target` is a canvas, or an empty element to hold a file with slots: the player then makes its own
 * canvases and slot boxes inside it (see `YggPlayer.slots`). On a canvas, slots draw nothing.
 */
export function createPlayer(target: HTMLCanvasElement | HTMLElement, data: Uint8Array, options: PlayerOptions = {}): YggPlayer {
  return createPlayerFromAnimation(target, deserialize(data), options);
}

export function createPlayerFromAnimation(target: HTMLCanvasElement | HTMLElement, anim: AnimationT, options: PlayerOptions = {}): YggPlayer {
  checkSupported(anim);
  const onGpuError: GpuErrorHandler =
    options.onGpuError ?? ((e, slot) => console.warn(`ygg-animation: GPU slot${slot ? ` "${slot.path}"` : ''}: ${e.message}`));
  const stage: Stage | null = 'getContext' in target ? null : createStage(target, anim, onGpuError);
  let gpuContent = options.gpu ?? null;
  let device: GpuDevice | null = null;
  const canvas = stage ? stage.canvases[0] : (target as HTMLCanvasElement);
  const ctx = canvas.getContext('2d') as Ctx2D;
  // Device pixels to CSS pixels, for the slot boxes.
  let cssX = 1;
  let cssY = 1;
  const env: RenderEnv = {
    anim,
    width: 1,
    height: 1,
    precomps: new Map(anim.precomps.map((p) => [String(p.id), p])),
    images: new Map(),
    pool: new SurfacePool(),
    cache: options.cache === false ? undefined : createLayerCache(options.cache ?? 'exact'),
    kept: typeof Path2D === 'undefined' ? undefined : new WeakMap(),
  };
  const store = new ImageStore(anim, { images: { ...options.images }, imageBase: options.imageBase, imageLoader: options.imageLoader }, () => {
    if (destroyed) return;
    clearPlanes(env); // pictures kept for tilted layers may show the old image
    draw();
  });
  env.images = store.loaded;
  const ensureBindings = () => (env.bindings ??= new Bindings(() => [...anim.layers, ...anim.precomps.flatMap((p) => p.layers)], anim.frameRate));
  if (options.expressions !== false && hasExpressions(anim)) {
    installExpressions(ensureBindings(), anim, { onError: (e, layer, path) => console.warn(`ygg-animation: expression on "${layer.name}" ${path}:`, e) });
  }
  // An override that names nothing does nothing, which is hard to see: say so, once each.
  const said = new Set<string>();
  const applyOverrides = (b: Bindings, overrides: Overrides | null) => {
    for (const miss of b.setOverrides(overrides)) {
      if (said.has(miss)) continue;
      said.add(miss);
      console.warn(`ygg-animation: the override "${miss}" matches nothing in this animation`);
    }
  };
  if (options.overrides) applyOverrides(ensureBindings(), options.overrides);
  // The animation may be shared with other players: driven values are in it only while this one draws.
  env.bindings?.release();
  const bound = <T>(fn: (b: Bindings) => T): T => {
    const b = ensureBindings();
    b.release();
    return b.use(() => fn(b));
  };
  const fit = options.fit ?? 'contain';
  const subframes = options.subframes ?? true;
  let base = new Mat2D();
  let segment: [number, number] = options.segment ?? [anim.inPoint, anim.outPoint];
  let rafId = 0;
  let lastTime = 0;
  /** Times through so far; kept over a pause, so `loop: 3` is three whatever interrupts it. */
  let plays = 0;
  /** The frame shown instead of the playhead's, until something plays or seeks. */
  let poster: number | null = null;
  let destroyed = false;

  // If the page hasn't sized the canvas, show it at the composition's own size. An element the page
  // gave no size to (its canvases don't size it) takes the composition's shape, and its width if it has none.
  if (stage) {
    if (!target.clientHeight && !target.style.height) target.style.aspectRatio = `${anim.width} / ${anim.height}`;
    if (!target.clientWidth && !target.style.width) target.style.width = `${anim.width}px`;
  } else if (typeof window !== 'undefined' && !canvas.style.width && !canvas.style.height && !canvas.getAttribute('width')) {
    canvas.style.width = `${anim.width}px`;
    canvas.style.height = `${anim.height}px`;
  }

  // The first frame is drawn below, at once. Draw it again only if something it lacked has arrived:
  // on a scene with thousands of layers an unneeded redraw costs more than the first one.
  const fonts = embeddedFonts(anim);
  const loaded = Promise.all([store.loadAll(), fonts]).then(() => {
    if (destroyed || !(fonts || store.loaded.size > 0)) return;
    if (fonts) clearLayerCache(env); // cached text was drawn in a fallback font
    else clearPlanes(env);
    draw();
  });

  const audio = hasAudio(anim) ? new AudioTrack(anim, options.imageBase) : null;
  if (audio) {
    audio.volume = options.volume ?? 1;
    audio.muted = options.muted ?? false;
  }
  let volume = options.volume ?? 1;
  let muted = options.muted ?? false;
  // No frames are drawn in a hidden tab, so the sound would run on without the picture.
  const tabHidden = () => document.hidden && audio?.silence();
  if (audio && typeof document !== 'undefined') document.addEventListener('visibilitychange', tabHidden);
  const hear = (frame: number) => {
    if (!audio) return;
    const b = env.bindings;
    const speed = player.speed * player.direction;
    if (b) b.use(() => audio.sync(frame, speed, b));
    else audio.sync(frame, speed);
  };

  // A font the page loads changes text the file has no outlines for, cached or not.
  const pageFonts = typeof document !== 'undefined' && hasText(anim) ? (document.fonts as FontFaceSet & { readonly size: number }) : undefined;
  let fontCount = pageFonts?.size ?? 0;
  const fontsArrived = () => {
    clearLayerCache(env);
    draw();
  };
  pageFonts?.addEventListener?.('loadingdone', fontsArrived);

  // A browser short of graphics memory, or whose GPU process restarted, empties its canvases and says so.
  // The layer cache may be gone too. A stage's canvases each say it, so draw once for all of them. The event
  // doesn't bubble, so catch it on the way down.
  let restoring = 0;
  const contextRestored = () => {
    restoring ||= requestAnimationFrame(() => {
      restoring = 0;
      clearLayerCache(env);
      draw();
    });
  };
  target.addEventListener?.('contextrestored', contextRestored, true);

  /** Hand the GPU slots their content, getting a device first if any has some. */
  async function connectGpu(): Promise<void> {
    if (!stage || destroyed) return;
    const content = gpuContent;
    if (!stage.setGpu(content, device) || device) return;
    try {
      const got = await (options.gpuDevice ?? sharedGpuDevice());
      if (destroyed || device) return;
      device = got;
      // A lost device takes its pipelines with it: start again on a new one, unless it was destroyed on purpose.
      void (got as { lost?: Promise<{ reason: string }> }).lost?.then((info) => {
        if (destroyed || device !== got) return;
        device = null;
        stage.setGpu(gpuContent, null);
        if (info.reason !== 'destroyed' && !options.gpuDevice) void connectGpu();
      });
      stage.setGpu(gpuContent, device);
      draw();
    } catch (e) {
      if (!destroyed) onGpuError(e as Error, null);
    }
  }

  const player: YggPlayer = {
    canvas,
    slots: stage?.slots ?? unhostedSlots(anim),
    ready: audio ? Promise.all([loaded, audio.ready]).then(() => {}) : loaded,
    hasAudio: !!audio,
    get volume() {
      return volume;
    },
    set volume(v) {
      volume = v;
      if (!audio) return;
      audio.volume = v;
      if (player.playing) audio.wake();
    },
    get muted() {
      return muted;
    },
    set muted(m) {
      muted = m;
      if (!audio) return;
      audio.muted = m;
      if (!m && player.playing) audio.wake();
    },
    get soundAllowed() {
      return audio?.allowed ?? false;
    },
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
      player.playing = true;
      poster = null;
      audio?.wake();
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    },

    pause() {
      player.playing = false;
      cancelAnimationFrame(rafId);
      rafId = 0;
      audio?.sleep();
    },

    stop() {
      player.pause();
      poster = null;
      plays = 0;
      player.currentFrame = player.direction > 0 ? segment[0] : segment[1];
      draw();
    },

    showPoster(frame) {
      if (player.playing) return;
      poster = Math.max(segment[0], Math.min(segment[1], frame));
      draw();
    },

    seek(frame: number) {
      poster = null;
      player.currentFrame = Math.max(segment[0], Math.min(segment[1], frame));
      draw();
      player.onFrame?.(player.currentFrame);
    },

    stats() {
      let cachedLayers = 0;
      for (const e of env.cache?.entries.values() ?? []) if (e.surface) cachedLayers++;
      cachedLayers += env.cache?.planes.size ?? 0;
      let builds = 0, hits = 0, gaveUp = 0;
      for (const e of env.cache?.entries.values() ?? []) { builds += e.builds; hits += e.hits; if (e.gaveUp) gaveUp++; }
      return { cachedLayers, cacheBytes: env.cache?.bytes ?? 0, builds, hits, gaveUp };
    },

    read(layerKey, path, frame) {
      const all = [...anim.layers, ...anim.precomps.flatMap((p) => p.layers)];
      const layer = all.find((l) => l.id === layerKey) ?? all.find((l) => l.name === layerKey);
      if (!layer) return undefined;
      return bound((b) => b.read(layer, path, frame ?? player.currentFrame));
    },

    setImage: (id, source) => store.set(id, source),
    imageIds: store.ids,

    async setGpuSlots(content) {
      gpuContent = content;
      const connected = connectGpu();
      draw();
      await connected;
    },

    setOverrides(overrides) {
      if (!overrides && !env.bindings) return;
      bound((b) => applyOverrides(b, overrides));
      draw();
    },

    setSegment(next) {
      segment = next ?? [anim.inPoint, anim.outPoint];
      poster = null;
      plays = 0;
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
      pageFonts?.removeEventListener?.('loadingdone', fontsArrived);
      target.removeEventListener?.('contextrestored', contextRestored, true);
      if (restoring) cancelAnimationFrame(restoring);
      if (audio && typeof document !== 'undefined') document.removeEventListener('visibilitychange', tabHidden);
      audio?.destroy();
      env.bindings?.dispose();
      clearLayerCache(env);
      store.destroy();
      stage?.destroy();
    },
  };

  /** Size the backing store to the canvas; true if the picture would now be different. */
  function measure(): boolean {
    const dpr = options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const cssW = target.clientWidth || anim.width;
    const cssH = target.clientHeight || anim.height;
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    // Only touch the backing store when it changes; assigning width clears and resets the context.
    let resized = w !== env.width || h !== env.height;
    for (const c of stage?.surfaces ?? [canvas]) {
      if (c.width !== w) resized = !!(c.width = w);
      if (c.height !== h) resized = !!(c.height = h);
    }
    const x = cssW / w;
    const y = cssH / h;
    if (x !== cssX || y !== cssY) resized = true;
    cssX = x;
    cssY = y;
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
    // The end of a segment is exclusive, as the out point is: showing it shows the last frame before it.
    const end = anim.outPoint - 1e-4;
    const f = Math.max(Math.min(segment[0], end), Math.min(poster ?? player.currentFrame, segment[1] - 1e-4, end));
    const frame = subframes ? f : Math.floor(f);
    // A font face added already loaded fires no event.
    if (pageFonts && pageFonts.size !== fontCount) {
      fontCount = pageFonts.size;
      clearLayerCache(env);
    }
    if (env.bindings) env.bindings.use(() => paint(frame));
    else paint(frame);
  }

  function paint(frame: number) {
    if (!stage) return renderFrame(ctx, env, base, frame);
    // Every surface and slot box is updated here, in one task, so they stay in step.
    stage.draw(openFrame(env, base, frame), { x: cssX, y: cssY, base, width: env.width, height: env.height, frameRate: anim.frameRate });
  }

  function tick(now: number) {
    if (!player.playing) return;
    // A frame's timestamp is when the frame began, which can be before `play()` was called.
    const dt = Math.max(0, Math.min(0.25, (now - lastTime) / 1000));
    lastTime = now;
    const [a, b] = segment;
    const len = b - a;
    let f = player.currentFrame + dt * anim.frameRate * player.speed * player.direction;
    let finished = false;
    if (len > 0 && (f >= b || f < a)) {
      plays += 1;
      // Read now, so changing `loop` while it plays counts.
      if (plays < (typeof player.loop === 'number' ? player.loop : player.loop ? Infinity : 1)) {
        f = a + ((((f - a) % len) + len) % len);
        player.onLoop?.();
      } else {
        f = player.direction > 0 ? b : a;
        finished = true;
        plays = 0;
      }
    }
    player.currentFrame = f;
    draw();
    if (!finished) hear(f);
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
  observer?.observe(target);

  measure();
  if (gpuContent) {
    player.ready = Promise.all([player.ready, connectGpu()]).then(() => {});
  }
  draw();
  if (options.autoplay) player.play();
  return player;
}

