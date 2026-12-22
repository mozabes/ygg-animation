import React, { useRef, useEffect, useInsertionEffect, useState, useMemo, useContext, createContext, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { Overrides } from './bindings.js';
import type { ImageInput } from './images.js';
import type { GpuSlotContent } from './gpu.js';
import { createPlayer, createPlayerFromAnimation, type PlayerOptions, type PlayerSlot, type YggPlayer } from './player.js';
import type { AnimationT } from '../schema/ygg-animation.js';

// ─── Player context ──────────────────────────────────────────────────────

interface PlayerState {
  playing: boolean;
  frame: number;
  totalFrames: number;
  frameRate: number;
  inPoint: number;
}

type FrameCallback = (frame: number) => void;
type StateCallback = (state: PlayerState) => void;

export interface PlayerContextValue {
  /** Register a callback that fires every frame. Returns an unsubscribe function. */
  subscribe(cb: FrameCallback): () => void;
  /** Register a callback for play / pause / load changes. Returns an unsubscribe function. */
  subscribeState(cb: StateCallback): () => void;
  /** Register what the player renders into: a canvas (YggCanvas) or an element (YggStage). */
  registerCanvas(el: HTMLElement | null): void;
  play(): void;
  pause(): void;
  stop(): void;
  seek(frame: number): void;
  /** Current state, read from a ref (no re-render). */
  getState(): PlayerState;
  /** The underlying player, once created. */
  getPlayer(): YggPlayer | null;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayerContext(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayerContext must be used within PlayerProvider');
  return ctx;
}

// ─── PlayerProvider ──────────────────────────────────────────────────────

interface PlayerProviderProps {
  /** .yggab bytes. */
  data?: Uint8Array | null;
  /** Or an already-decoded animation. */
  anim?: AnimationT | null;
  autoplay?: boolean;
  /** Passed through to the player (loop, speed, segment, fit, ...). */
  options?: Omit<PlayerOptions, 'autoplay' | 'overrides' | 'images' | 'gpu'>;
  /**
   * Property overrides: layer id (or name) -> property path -> value or `(base, { frame, time }) => value`.
   * Changing this prop updates the picture without recreating the player, so it is cheap to drive
   * from a slider.
   */
  overrides?: Overrides | null;
  /**
   * Pictures to use for the file's image assets, by asset id (a URL, Blob, ImageBitmap, <img>,
   * canvas...). Changing an entry swaps just that image without recreating the player.
   */
  images?: Record<string, ImageInput | null> | null;
  /** The player is made and its images have loaded. */
  onReady?: (player: YggPlayer) => void;
  /** Each time playback wraps around. */
  onLoop?: () => void;
  /** When playback reaches the end and stops. */
  onComplete?: () => void;
  /** The file could not be read. Without this the error is thrown, for an error boundary to catch. */
  onError?: (error: unknown) => void;
  children: React.ReactNode;
}

export function PlayerProvider({ data = null, anim = null, autoplay = true, options, overrides = null, images = null, onReady, onLoop, onComplete, onError, children }: PlayerProviderProps) {
  // The latest handlers, so a new function each render does not start the player over.
  const events = useRef({ onReady, onLoop, onComplete, onError });
  // Out of view the player is paused, and goes on when it is back if it was playing.
  const hidden = useRef(false);
  const resume = useRef(false);
  const imagesRef = useRef<Record<string, ImageInput | null> | null>(images);
  const appliedImages = useRef<Record<string, ImageInput | null>>({});
  const overridesRef = useRef<Overrides | null>(overrides);
  useInsertionEffect(() => {
    events.current = { onReady, onLoop, onComplete, onError };
    imagesRef.current = images;
    overridesRef.current = overrides;
  });
  const playerRef = useRef<YggPlayer | null>(null);
  const frameSubs = useRef<Set<FrameCallback>>(new Set());
  const stateSubs = useRef<Set<StateCallback>>(new Set());
  const canvasRef = useRef<HTMLElement | null>(null);
  // A canvas that comes or goes after the provider has mounted (shown on a condition, say) needs a new player,
  // unless the effect below has already made one for it, for another change in the same render.
  const madeFor = useRef<HTMLElement | null>(null);
  const [canvasChange, setCanvasChange] = useState(0);
  const stateRef = useRef<PlayerState>({ playing: false, frame: 0, totalFrames: 0, frameRate: 0, inPoint: 0 });

  const ctx = useMemo<PlayerContextValue>(() => {
    const notifyState = () => {
      const p = playerRef.current;
      if (p) stateRef.current.playing = p.playing || resume.current;
      for (const cb of stateSubs.current) cb(stateRef.current);
    };
    const notifyFrame = (f: number) => {
      stateRef.current.frame = f;
      for (const cb of frameSubs.current) cb(f);
    };
    return {
      registerCanvas(el) {
        if (canvasRef.current === el) return;
        canvasRef.current = el;
        queueMicrotask(() => {
          if (canvasRef.current !== madeFor.current) setCanvasChange((n) => n + 1);
        });
      },
      subscribe(cb) {
        frameSubs.current.add(cb);
        return () => void frameSubs.current.delete(cb);
      },
      subscribeState(cb) {
        stateSubs.current.add(cb);
        return () => void stateSubs.current.delete(cb);
      },
      play() {
        if (hidden.current) resume.current = !!playerRef.current;
        else playerRef.current?.play();
        notifyState();
      },
      pause() {
        resume.current = false;
        playerRef.current?.pause();
        notifyState();
      },
      stop() {
        const p = playerRef.current;
        resume.current = false;
        p?.stop();
        notifyState();
        if (p) notifyFrame(p.currentFrame);
      },
      seek(frame) {
        playerRef.current?.seek(frame);
      },
      getState: () => stateRef.current,
      getPlayer: () => playerRef.current,
      _notifyState: notifyState,
      _notifyFrame: notifyFrame,
    } as PlayerContextValue & { _notifyState(): void; _notifyFrame(f: number): void };
  }, []);

  const optionsKey = JSON.stringify(options ?? {});
  useEffect(() => {
    const canvas = canvasRef.current;
    madeFor.current = canvas;
    if (!canvas || (!data && !anim)) return;
    const internal = ctx as PlayerContextValue & { _notifyState(): void; _notifyFrame(f: number): void };
    const opts = { ...options, overrides: overridesRef.current ?? undefined, images: { ...imagesRef.current } as Record<string, ImageInput> };
    appliedImages.current = { ...imagesRef.current };
    let player: YggPlayer;
    try {
      player = anim ? createPlayerFromAnimation(canvas, anim, opts) : createPlayer(canvas, data!, opts);
    } catch (e) {
      if (!events.current.onError) throw e;
      events.current.onError(e);
      return;
    }
    hidden.current = resume.current = false;
    playerRef.current = player;
    stateRef.current = {
      playing: false,
      frame: player.currentFrame,
      totalFrames: player.totalFrames,
      frameRate: player.frameRate,
      inPoint: player.inPoint,
    };
    player.onFrame = (f) => internal._notifyFrame(f);
    player.onLoop = () => events.current.onLoop?.();
    player.onComplete = () => {
      internal._notifyState();
      events.current.onComplete?.();
    };
    let live = true;
    void player.ready.then(() => live && events.current.onReady?.(player));
    const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
      hidden.current = !entries[entries.length - 1].isIntersecting;
      if (hidden.current && player.playing) {
        player.pause();
        resume.current = true;
      } else if (!hidden.current && resume.current) {
        resume.current = false;
        player.play();
      }
    }) : null;
    observer?.observe(canvas);
    // As the element and the other bindings do: no autoplay for people who asked for less motion.
    if (autoplay && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) player.play();
    internal._notifyState();
    internal._notifyFrame(player.currentFrame);
    return () => {
      live = false;
      observer?.disconnect();
      resume.current = false;
      player.destroy();
      playerRef.current = null;
      internal._notifyState();
    };
    // options are compared by value (optionsKey)
    // oxlint-disable-next-line react/exhaustive-deps
  }, [data, anim, autoplay, optionsKey, options?.gpuDevice, ctx, canvasChange]);

  useEffect(() => {
    playerRef.current?.setOverrides(overrides);
  }, [overrides]);

  useEffect(() => {
    const player = playerRef.current;
    if (!player) return;
    const next = images ?? {};
    const prev = appliedImages.current;
    for (const id of Object.keys(next)) if (next[id] !== prev[id]) void player.setImage(id, next[id]);
    for (const id of Object.keys(prev)) if (!(id in next)) void player.setImage(id, null);
    appliedImages.current = { ...next };
  }, [images]);

  return <PlayerContext.Provider value={ctx}>{children}</PlayerContext.Provider>;
}

/** PlayerProvider for an already-decoded animation (kept for existing callers). */
export function AnimPlayerProvider(props: Omit<PlayerProviderProps, 'data'> & { anim: AnimationT | null }) {
  return <PlayerProvider {...props} />;
}

// ─── YggCanvas ───────────────────────────────────────────────────────────

/** `label` names the animation for assistive tech; without one it is decorative and hidden from it. */
export function YggCanvas({ style, className, label }: { style?: React.CSSProperties; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ctx = usePlayerContext();

  useEffect(() => {
    ctx.registerCanvas(ref.current);
    return () => ctx.registerCanvas(null);
  }, [ctx]);

  return <canvas ref={ref} className={className} style={style} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

// ─── YggStage ────────────────────────────────────────────────────────────

const NO_SLOTS: readonly PlayerSlot[] = [];

/**
 * Use instead of YggCanvas for a file with slots: `slots` maps a slot's name (or its path, "left/card",
 * for one inside a precomp) to what goes in it, and
 * each is rendered into the animation's layer stack, moving and fading with its layer. The content stays
 * mounted while its layer is out of sight (hidden), and is yours: state, events and context work as usual.
 *
 *   <YggStage slots={{ card: <Chart /> }} style={{ width: 640 }} />
 */
export function YggStage({ slots, gpu, style, className, label }: {
  slots?: Record<string, React.ReactNode>;
  /** Names the stage (a group: its slots hold real content, so it is never hidden). */
  label?: string;
  /** WebGPU drawing for the file's GPU slots (see `shaderSlot`). Define each outside the render: a new one starts over. */
  gpu?: Record<string, GpuSlotContent> | null;
  style?: React.CSSProperties;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const ctx = usePlayerContext();
  const [hosted, setHosted] = useState(NO_SLOTS);

  useEffect(() => {
    ctx.registerCanvas(ref.current);
    // The provider makes the player after this runs, and says so.
    const sync = () => setHosted(ctx.getPlayer()?.slots ?? NO_SLOTS);
    const off = ctx.subscribeState(sync);
    sync();
    return () => {
      off();
      ctx.registerCanvas(null);
    };
  }, [ctx]);

  useEffect(() => {
    void ctx.getPlayer()?.setGpuSlots(gpu ?? null);
  }, [ctx, gpu, hosted]);

  return (
    <>
      <div ref={ref} className={className} style={style} role={label ? 'group' : undefined} aria-label={label} />
      {hosted.map((s, i) => {
        const content = slots?.[s.path] ?? slots?.[s.name];
        return s.element && content != null ? createPortal(content, s.element, `${i}:${s.path}`) : null;
      })}
    </>
  );
}

// ─── PlayerControls ──────────────────────────────────────────────────────

export function PlayerControls() {
  const ctx = usePlayerContext();
  const sliderRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState(() => ({ ...ctx.getState() }));

  useEffect(() => ctx.subscribeState((s) => setState({ ...s })), [ctx]);

  useEffect(() => {
    return ctx.subscribe((frame) => {
      const { totalFrames, frameRate, inPoint } = ctx.getState();
      if (sliderRef.current) sliderRef.current.value = String(frame);
      if (frameRef.current) {
        frameRef.current.textContent = `${Math.round(frame - inPoint)} / ${Math.round(totalFrames)} @ ${frameRate.toFixed(1)}fps`;
      }
    });
  }, [ctx]);

  const handlePlayPause = useCallback(() => {
    if (ctx.getState().playing) ctx.pause();
    else ctx.play();
  }, [ctx]);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#ccc', fontFamily: 'monospace', fontSize: 12 }}>
      <button onClick={handlePlayPause} style={btnStyle}>
        {state.playing ? 'Pause' : 'Play'}
      </button>
      <button onClick={() => ctx.stop()} style={btnStyle}>
        Stop
      </button>
      <input
        ref={sliderRef}
        type="range"
        min={state.inPoint}
        max={state.inPoint + state.totalFrames}
        step={0.01}
        defaultValue={state.inPoint}
        onChange={(e) => ctx.seek(parseFloat(e.target.value))}
        style={{ width: 200 }}
      />
      <span ref={frameRef}>
        0 / {Math.round(state.totalFrames)} @ {state.frameRate.toFixed(1)}fps
      </span>
    </div>
  );
}

export const btnStyle: React.CSSProperties = {
  padding: '4px 12px',
  borderRadius: 4,
  border: '1px solid rgba(255,255,255,0.2)',
  background: 'rgba(255,255,255,0.05)',
  color: '#ccc',
  cursor: 'pointer',
  fontFamily: 'monospace',
  fontSize: 12,
};
