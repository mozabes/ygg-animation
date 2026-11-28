import React, { useRef, useEffect, useState, useMemo, useContext, createContext, useCallback } from 'react';
import type { AnimationItem } from 'lottie-web';
import lottie from 'lottie-web';
import { createPlayer, createPlayerFromAnimation, type YggPlayer } from './player.js';
import type { AnimationT } from '../schema/ygg-animation.js';

// ─── Player context ──────────────────────────────────────────────────────

interface PlayerState {
  playing: boolean;
  frame: number;
  totalFrames: number;
  frameRate: number;
}

type FrameCallback = (frame: number) => void;

interface PlayerContextValue {
  /** Register a callback that fires every frame. Returns unsubscribe fn. */
  subscribe(cb: FrameCallback): () => void;
  /** Register the YGGA canvas element for the player to render into. */
  registerCanvas(el: HTMLCanvasElement | null): void;
  play(): void;
  pause(): void;
  stop(): void;
  seek(frame: number): void;
  /** Read current state (ref-based, no re-render). */
  getState(): PlayerState;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function usePlayerContext(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayerContext must be used within PlayerProvider');
  return ctx;
}

// ─── PlayerProvider ──────────────────────────────────────────────────────

interface PlayerProviderProps {
  data: Uint8Array | null;
  autoplay?: boolean;
  children: React.ReactNode;
}

export function PlayerProvider({ data, autoplay = true, children }: PlayerProviderProps) {
  const playerRef = useRef<YggPlayer | null>(null);
  const subscribersRef = useRef<Set<FrameCallback>>(new Set());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<PlayerState>({ playing: false, frame: 0, totalFrames: 0, frameRate: 0 });

  // Stable context value — methods close over refs, never changes identity
  const ctx = useMemo<PlayerContextValue>(() => ({
    registerCanvas(el: HTMLCanvasElement | null) {
      canvasRef.current = el;
    },
    subscribe(cb: FrameCallback) {
      subscribersRef.current.add(cb);
      return () => { subscribersRef.current.delete(cb); };
    },
    play() {
      playerRef.current?.play();
      stateRef.current.playing = true;
    },
    pause() {
      playerRef.current?.pause();
      stateRef.current.playing = false;
    },
    stop() {
      playerRef.current?.stop();
      stateRef.current.playing = false;
      stateRef.current.frame = 0;
      for (const cb of subscribersRef.current) cb(0);
    },
    seek(frame: number) {
      playerRef.current?.seek(frame);
      stateRef.current.frame = frame;
      for (const cb of subscribersRef.current) cb(frame);
    },
    getState() {
      return stateRef.current;
    },
  }), []);

  // Create/destroy player when data or canvas changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;

    const player = createPlayer(canvas, data);
    playerRef.current = player;
    stateRef.current = {
      playing: false,
      frame: player.currentFrame,
      totalFrames: player.totalFrames,
      frameRate: player.frameRate,
    };

    player.onFrame = (f) => {
      stateRef.current.frame = f;
      for (const cb of subscribersRef.current) cb(f);
    };

    if (autoplay) {
      player.play();
      stateRef.current.playing = true;
    }

    return () => {
      player.destroy();
      playerRef.current = null;
    };
  }, [data, autoplay]);

  return <PlayerContext.Provider value={ctx}>{children}</PlayerContext.Provider>;
}

// ─── AnimPlayerProvider ──────────────────────────────────────────────────
// Like PlayerProvider but takes a deserialized AnimationT directly

interface AnimPlayerProviderProps {
  anim: AnimationT | null;
  autoplay?: boolean;
  children: React.ReactNode;
}

export function AnimPlayerProvider({ anim, autoplay = true, children }: AnimPlayerProviderProps) {
  const playerRef = useRef<YggPlayer | null>(null);
  const subscribersRef = useRef<Set<FrameCallback>>(new Set());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<PlayerState>({ playing: false, frame: 0, totalFrames: 0, frameRate: 0 });

  const ctx = useMemo<PlayerContextValue>(() => ({
    registerCanvas(el: HTMLCanvasElement | null) {
      canvasRef.current = el;
    },
    subscribe(cb: FrameCallback) {
      subscribersRef.current.add(cb);
      return () => { subscribersRef.current.delete(cb); };
    },
    play() {
      playerRef.current?.play();
      stateRef.current.playing = true;
    },
    pause() {
      playerRef.current?.pause();
      stateRef.current.playing = false;
    },
    stop() {
      playerRef.current?.stop();
      stateRef.current.playing = false;
      stateRef.current.frame = 0;
      for (const cb of subscribersRef.current) cb(0);
    },
    seek(frame: number) {
      playerRef.current?.seek(frame);
      stateRef.current.frame = frame;
      for (const cb of subscribersRef.current) cb(frame);
    },
    getState() {
      return stateRef.current;
    },
  }), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !anim) return;

    const player = createPlayerFromAnimation(canvas, anim);
    playerRef.current = player;
    stateRef.current = {
      playing: false,
      frame: player.currentFrame,
      totalFrames: player.totalFrames,
      frameRate: player.frameRate,
    };

    player.onFrame = (f) => {
      stateRef.current.frame = f;
      for (const cb of subscribersRef.current) cb(f);
    };

    if (autoplay) {
      player.play();
      stateRef.current.playing = true;
    }

    return () => {
      player.destroy();
      playerRef.current = null;
    };
  }, [anim, autoplay]);

  return <PlayerContext.Provider value={ctx}>{children}</PlayerContext.Provider>;
}

// ─── YggCanvas ───────────────────────────────────────────────────────────

export function YggCanvas({ style }: { style?: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ctx = usePlayerContext();

  useEffect(() => {
    ctx.registerCanvas(ref.current);
    return () => ctx.registerCanvas(null);
  }, [ctx]);

  return <canvas ref={ref} style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, ...style }} />;
}

// ─── LottieCanvas ────────────────────────────────────────────────────────

export function LottieCanvas({ jsonUrl, style }: { jsonUrl: string; style?: React.CSSProperties }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const ctx = usePlayerContext();

  useEffect(() => {
    if (!containerRef.current) return;

    const anim: AnimationItem = lottie.loadAnimation({
      container: containerRef.current,
      renderer: 'canvas',
      loop: false,
      autoplay: false,
      path: jsonUrl,
    });

    // Sync lottie-web to YGGA player's frame clock
    const unsub = ctx.subscribe((frame) => {
      anim.goToAndStop(frame, true);
    });

    return () => {
      unsub();
      anim.destroy();
    };
  }, [jsonUrl, ctx]);

  return (
    <div
      ref={containerRef}
      style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, overflow: 'hidden', ...style }}
    />
  );
}

// ─── PlayerControls ──────────────────────────────────────────────────────

export function PlayerControls() {
  const ctx = usePlayerContext();
  const sliderRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLSpanElement>(null);

  // One-time read for structural values that don't change per frame
  const { totalFrames, frameRate } = ctx.getState();

  // Subscribe to frame updates — write directly to DOM via refs
  useEffect(() => {
    return ctx.subscribe((frame) => {
      if (sliderRef.current) sliderRef.current.value = String(frame);
      if (frameRef.current) {
        frameRef.current.textContent = `${Math.round(frame)} / ${Math.round(totalFrames)} @ ${frameRate.toFixed(1)}fps`;
      }
    });
  }, [ctx, totalFrames, frameRate]);

  // Play/pause needs a single re-render for the button label
  const [playing, setPlaying] = useState(true);

  const handlePlayPause = useCallback(() => {
    if (ctx.getState().playing) {
      ctx.pause();
      setPlaying(false);
    } else {
      ctx.play();
      setPlaying(true);
    }
  }, [ctx]);

  const handleStop = useCallback(() => {
    ctx.stop();
    setPlaying(false);
  }, [ctx]);

  const handleSeek = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    ctx.seek(parseFloat(e.target.value));
  }, [ctx]);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#ccc', fontFamily: 'monospace', fontSize: 12 }}>
      <button onClick={handlePlayPause} style={btnStyle}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <button onClick={handleStop} style={btnStyle}>Stop</button>
      <input
        ref={sliderRef}
        type="range"
        min={0}
        max={totalFrames}
        step={1}
        defaultValue={0}
        onChange={handleSeek}
        style={{ width: 200 }}
      />
      <span ref={frameRef}>
        0 / {Math.round(totalFrames)} @ {frameRate.toFixed(1)}fps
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

// ─── Sample loader ───────────────────────────────────────────────────────

export function useSampleData(name: string): Uint8Array | null {
  const [data, setData] = useState<Uint8Array | null>(null);

  useEffect(() => {
    fetch(new URL(`../../samples/${name}`, import.meta.url).href)
      .then((r) => r.arrayBuffer())
      .then((buf) => setData(new Uint8Array(buf)))
      .catch((err) => console.error(`Failed to load ${name}:`, err));
  }, [name]);

  return data;
}

// ─── Comparison wrapper ──────────────────────────────────────────────────

const labelStyle: React.CSSProperties = {
  color: '#888',
  fontFamily: 'monospace',
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

export function ComparisonStory({ filename }: { filename: string }) {
  const data = useSampleData(`${filename}.ygganim`);
  const jsonUrl = new URL(`../../samples/${filename}.json`, import.meta.url).href;

  if (!data) {
    return <div style={{ color: '#888', fontFamily: 'monospace' }}>Loading {filename}...</div>;
  }

  return (
    <PlayerProvider data={data}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>YGGA Player</span>
            <YggCanvas />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>lottie-web Reference</span>
            <LottieCanvas jsonUrl={jsonUrl} />
          </div>
        </div>
        <PlayerControls />
      </div>
    </PlayerProvider>
  );
}
