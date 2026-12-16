/**
 * What every UI binding does with a canvas: load, make the player, keep it in step with changing
 * options, pause out of view, respect reduced motion, and clean up. `<ygg-animation>` and the Vue,
 * Solid and Svelte bindings are thin layers over this, so they behave the same way.
 */
import { createPlayerFromAnimation, decode } from './player/player.js';
import type { Fit, PlayerOptions, PlayerSlot, YggPlayer } from './player/player.js';
import type { AnimationT } from './schema/ygg-animation.js';
import type { Overrides } from './player/bindings.js';
import { parseYgga } from './ygga/index.js';

export interface YggOptions extends Omit<PlayerOptions, 'overrides' | 'autoplay' | 'loop'> {
  /** A .yggab, .yggabz or .ygga URL. */
  src?: string | null;
  /** An animation already in memory (used instead of `src`). */
  animation?: AnimationT | null;
  /** Play once loaded. Ignored for people who prefer reduced motion. Default false. */
  autoplay?: boolean;
  /** true loops forever, a number plays that many times. Default false: play once. */
  loop?: boolean | number;
  /** The named range to play, instead of the whole animation. It starts with `autoplay` or `play()`, like the rest. */
  marker?: string | null;
  overrides?: Overrides | null;
}

export interface YggEvents {
  /** The animation is loaded and its images decoded. */
  onReady?: (player: YggPlayer) => void;
  onLoop?: () => void;
  onComplete?: () => void;
  onFrame?: (frame: number) => void;
  /** The slot boxes of a new player, to put content in; empty just before a player is thrown away. */
  onSlots?: (slots: readonly PlayerSlot[]) => void;
  /** Loading or setting up failed. Without a handler the error is logged. */
  onError?: (error: unknown) => void;
}

export type YggControllerOptions = YggOptions & YggEvents;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const FITS = new Set<string>(['contain', 'cover', 'fill', 'none']);

/** Bytes of a .yggab / .yggabz, or the text of a .ygga, to an animation. */
async function load(url: string, signal: AbortSignal): Promise<AnimationT> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Could not load ${url}: ${res.status} ${res.statusText}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // JSON text (.ygga) starts with { after any whitespace; the binary formats never do.
  let i = 0;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x09 || bytes[i] === 0xef || bytes[i] === 0xbb || bytes[i] === 0xbf)) i++;
  if (bytes[i] === 0x7b) return parseYgga(new TextDecoder().decode(bytes));
  return decode(bytes);
}

const fitOf = (o: YggOptions): Fit => (o.fit && FITS.has(o.fit) ? o.fit : 'contain');
const sameSegment = (a?: [number, number] | null, b?: [number, number] | null) => a?.[0] === b?.[0] && a?.[1] === b?.[1];

/** Do these two need different players, or can the running one be adjusted? */
const needsRebuild = (a: YggOptions, b: YggOptions) =>
  (a.src ?? null) !== (b.src ?? null) ||
  (a.animation ?? null) !== (b.animation ?? null) ||
  fitOf(a) !== fitOf(b) ||
  (a.expressions ?? true) !== (b.expressions ?? true) ||
  (a.cache ?? 'exact') !== (b.cache ?? 'exact') ||
  (a.subframes ?? true) !== (b.subframes ?? true) ||
  a.dpr !== b.dpr ||
  a.imageBase !== b.imageBase ||
  a.gpuDevice !== b.gpuDevice;

const sameFile = (a: YggOptions, b: YggOptions) => (a.src ?? null) === (b.src ?? null) && (a.animation ?? null) === (b.animation ?? null);

/** The frames to play: the marker's, else the segment, else all (null). */
function rangeOf(o: YggOptions, player: YggPlayer): [number, number] | null {
  const m = o.marker ? player.markers.find((x) => x.name === o.marker) : undefined;
  if (m) return [m.time, m.duration > 0 ? m.time + m.duration : player.outPoint];
  return o.segment ?? null;
}

export interface YggController {
  /** The underlying player, once the animation has loaded. */
  readonly player: YggPlayer | null;
  /** Resolves when the current animation is loaded (also when it failed; see `onError`). */
  readonly ready: Promise<void>;
  /** Load and begin watching the canvas. */
  start(): void;
  /** Give the whole new set of options; only what changed is applied. */
  update(options: YggControllerOptions): void;
  play(): void;
  pause(): void;
  stop(): void;
  seek(frame: number): void;
  playMarker(name: string): boolean;
  setOverrides(overrides: Overrides | null): void;
  setGpuSlots(content: YggOptions['gpu']): void;
  read(layer: string, path: string, frame?: number): unknown;
  /** Release the player and observers. `start()` may be called again. */
  destroy(): void;
}

/**
 * What to play into: a canvas; an element, for a file with slots; or a choice between them made once the
 * animation is known, with the element to watch for being on screen.
 */
export type YggTarget = HTMLElement | { watch: Element; pick: (animation: AnimationT) => HTMLElement };

export function createController(target: YggTarget, initial: YggControllerOptions = {}): YggController {
  let options: YggControllerOptions = { ...initial };
  let player: YggPlayer | null = null;
  let abort: AbortController | null = null;
  let observer: IntersectionObserver | null = null;
  let ready: Promise<void> = Promise.resolve();
  let generation = 0;
  let visible = true;
  /** What was last asked for by play() or pause(); null when neither, and `autoplay` decides. */
  let wantsPlay: boolean | null = null;
  /** A frame asked for before there was a player to show it. */
  let wantsFrame: number | null = null;
  let running = false;

  const play = () => {
    wantsPlay = true;
    if (visible) player?.play();
  };

  const autoplays = () => !!options.autoplay && !reducedMotion();

  /** Waiting to play: show a frame that has something in it. Playing still starts at the beginning. */
  const rest = (p: YggPlayer) => {
    const [from, to] = rangeOf(options, p) ?? [p.inPoint, p.outPoint];
    p.showPoster(from + (to - from) * 0.35);
  };

  const teardown = () => {
    abort?.abort();
    abort = null;
    generation++;
    // Content comes out of the boxes before they are removed.
    if (player?.slots.length) options.onSlots?.([]);
    player?.destroy();
    player = null;
  };

  const fail = (e: unknown) => {
    if (options.onError) options.onError(e);
    else console.error('ygg-animation:', e);
  };

  /** (Re)create the player from `animation`, or from `src`. */
  const build = () => {
    teardown();
    const mine = generation;
    const controller = (abort = new AbortController());
    const finish = (anim: AnimationT) => {
      if (mine !== generation) return Promise.resolve();
      const surface = 'pick' in target ? target.pick(anim) : target;
      surface.style.aspectRatio = `${anim.width} / ${anim.height}`;
      const made = createPlayerFromAnimation(surface, anim, {
        autoplay: false,
        loop: options.loop ?? false,
        speed: options.speed,
        volume: options.volume,
        muted: options.muted,
        direction: options.direction,
        segment: options.segment,
        dpr: options.dpr,
        fit: fitOf(options),
        subframes: options.subframes,
        expressions: options.expressions ?? true,
        cache: options.cache ?? 'exact',
        overrides: options.overrides ?? undefined,
        images: options.images,
        imageBase: options.imageBase,
        imageLoader: options.imageLoader,
        gpu: options.gpu,
        gpuDevice: options.gpuDevice,
        onGpuError: options.onGpuError ?? ((e) => fail(e)),
      });
      player = made;
      if (made.slots.length) options.onSlots?.(made.slots);
      made.onFrame = (frame) => options.onFrame?.(frame);
      made.onLoop = () => options.onLoop?.();
      made.onComplete = () => {
        wantsPlay = null;
        options.onComplete?.();
      };
      const range = rangeOf(options, made);
      if (range) made.setSegment(range);
      if (made.direction < 0) made.stop(); // to the end it plays back from
      const go = wantsPlay ?? autoplays();
      if (wantsFrame !== null) made.seek(wantsFrame);
      else if (!go || !visible) rest(made);
      wantsFrame = null;
      if (go) play();
      return made.ready.then(() => {
        if (mine === generation) options.onReady?.(made);
      });
    };
    const failed = (e: unknown) => {
      if ((e as Error)?.name === 'AbortError' || mine !== generation) return;
      fail(e);
    };
    const { animation, src } = options;
    if (animation) ready = Promise.resolve().then(() => finish(animation)).catch(failed);
    else if (src) ready = load(src, controller.signal).then(finish).catch(failed);
    else ready = Promise.resolve();
  };

  return {
    get player() {
      return player;
    },
    get ready() {
      return ready;
    },
    start() {
      if (running) return;
      running = true;
      if (typeof IntersectionObserver === 'function') {
        observer = new IntersectionObserver((entries) => {
          visible = entries[entries.length - 1].isIntersecting;
          if (!player) return;
          if (!visible) player.pause();
          else if (wantsPlay) player.play();
        });
        observer.observe('pick' in target ? target.watch : target);
      }
      build();
    },
    update(next) {
      const prev = options;
      options = { ...next };
      if (!running) return;
      if (!sameFile(prev, options)) wantsPlay = wantsFrame = null; // what was asked of the old file
      if (needsRebuild(prev, options)) return build();
      if (options.autoplay && !prev.autoplay && autoplays()) play();
      const p = player;
      if (!p) return; // still loading: the player is made with the new options
      if ((options.loop ?? false) !== (prev.loop ?? false)) p.loop = options.loop ?? false;
      if ((options.speed ?? 1) !== (prev.speed ?? 1)) p.speed = options.speed ?? 1;
      if ((options.volume ?? 1) !== (prev.volume ?? 1)) p.volume = options.volume ?? 1;
      if ((options.muted ?? false) !== (prev.muted ?? false)) p.muted = options.muted ?? false;
      if ((options.direction ?? 1) !== (prev.direction ?? 1)) p.direction = options.direction ?? 1;
      if ((options.overrides ?? null) !== (prev.overrides ?? null)) p.setOverrides(options.overrides ?? null);
      for (const id of new Set([...Object.keys(prev.images ?? {}), ...Object.keys(options.images ?? {})])) {
        if (options.images?.[id] !== prev.images?.[id]) void p.setImage(id, options.images?.[id] ?? null);
      }
      if ((options.gpu ?? null) !== (prev.gpu ?? null)) void p.setGpuSlots(options.gpu ?? null);
      const range = rangeOf(options, p);
      if (!sameSegment(range, rangeOf(prev, p))) {
        const go = p.playing || (wantsPlay ?? autoplays());
        if ((options.marker ?? null) === (prev.marker ?? null) || !options.marker) p.setSegment(range);
        else {
          // Another named range: from its beginning.
          p.pause();
          p.setSegment(range);
          p.stop();
          if (go) play();
          else rest(p);
        }
      }
    },
    play,
    pause() {
      wantsPlay = false;
      player?.pause();
    },
    stop() {
      wantsPlay = false;
      player?.stop();
    },
    seek(frame) {
      if (player) player.seek(frame);
      else wantsFrame = frame;
    },
    playMarker(name) {
      const ok = player?.playMarker(name) ?? false;
      if (ok) wantsPlay = true;
      return ok;
    },
    setOverrides(overrides) {
      options = { ...options, overrides };
      player?.setOverrides(overrides);
    },
    setGpuSlots(gpu) {
      options = { ...options, gpu };
      void player?.setGpuSlots(gpu ?? null);
    },
    read(layer, path, frame) {
      return player?.read(layer, path, frame);
    },
    destroy() {
      running = false;
      observer?.disconnect();
      observer = null;
      wantsPlay = wantsFrame = null;
      teardown();
    },
  };
}
