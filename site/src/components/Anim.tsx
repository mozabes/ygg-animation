import { useEffect, useRef, useState } from 'react';
import { createPlayerFromAnimation, decode, type AnimationT, type Overrides, type YggPlayer } from 'ygg-animation';

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Props {
  /** A .yggab file URL (from `import x from '...yggab?url'`). */
  src?: string;
  /** Or an animation already in memory (a parsed .ygga). */
  anim?: AnimationT | null;
  controls?: boolean;
  loop?: boolean | number;
  /** Show this frame first and wait for play (default: autoplay, unless the visitor prefers less motion). */
  paused?: boolean;
  overrides?: Overrides;
  className?: string;
  /** Accessible description of what the animation shows. */
  label: string;
  onPlayer?: (p: YggPlayer | null) => void;
}

/** A canvas playing one animation, with an optional timeline scrubber. Pauses itself off-screen. */
export function Anim({ src, anim, controls = true, loop = true, paused, overrides, className = '', label, onPlayer }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scrub = useRef<HTMLInputElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const player = useRef<YggPlayer | null>(null);
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const [playing, setPlaying] = useState(false);
  const [max, setMax] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || (!src && !anim)) return;
    let dead = false;
    let p: YggPlayer | null = null;
    const startPaused = paused ?? reduceMotion();
    const opts = { autoplay: !startPaused, loop, overrides: overridesRef.current };
    const attach = (made: YggPlayer) => {
      p = made;
      player.current = made;
      onPlayer?.(made);
      setMax(Math.max(1, made.outPoint - made.inPoint));
      setPlaying(made.playing);
      made.onFrame = (f) => {
        if (scrub.current) scrub.current.value = String(f - made.inPoint);
        if (readout.current) readout.current.textContent = `f ${String(Math.round(f)).padStart(3, '0')}`;
      };
      if (startPaused) made.seek(made.inPoint + (made.outPoint - made.inPoint) * 0.35);
    };
    setError(null);
    // The player sizes a bare canvas to the composition's pixels; size it to its box instead.
    const start = (a: AnimationT) => {
      cv.style.width = '100%';
      cv.style.height = 'auto';
      cv.style.aspectRatio = `${a.width} / ${a.height}`;
      attach(createPlayerFromAnimation(cv, a, opts));
    };
    try {
      if (anim) start(anim);
      else {
        fetch(src!)
          .then((r) => r.arrayBuffer())
          .then((buf) => decode(new Uint8Array(buf)))
          .then((a) => {
            if (!dead) start(a);
          })
          .catch((e) => !dead && setError(String(e)));
      }
    } catch (e) {
      setError(String(e));
    }
    // Play only while on screen.
    const io = new IntersectionObserver(([entry]) => {
      const q = player.current;
      if (!q) return;
      if (!entry.isIntersecting) q.pause();
      else if (!startPaused && !userPaused.current) q.play();
      setPlaying(q.playing);
    });
    if (wrap.current) io.observe(wrap.current);
    return () => {
      dead = true;
      io.disconnect();
      p?.destroy();
      player.current = null;
      onPlayer?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, anim, loop, paused]);

  useEffect(() => {
    player.current?.setOverrides(overrides ?? null);
  }, [overrides]);

  const userPaused = useRef(false);
  const toggle = () => {
    const p = player.current;
    if (!p) return;
    if (p.playing) {
      p.pause();
      userPaused.current = true;
    } else {
      p.play();
      userPaused.current = false;
    }
    setPlaying(p.playing);
  };

  return (
    <div ref={wrap} className={`anim ${className}`}>
      <canvas ref={canvas} role="img" aria-label={label} className="anim-canvas" />
      {error && <p className="anim-error">Could not load: {error}</p>}
      {controls && (
        <div className="anim-controls">
          <button type="button" className="icon-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? '❚❚' : '▶'}
          </button>
          <input
            ref={scrub}
            type="range"
            min={0}
            max={max}
            step={0.01}
            defaultValue={0}
            aria-label="Scrub through frames"
            onChange={(e) => {
              const p = player.current;
              if (!p) return;
              p.pause();
              userPaused.current = true;
              setPlaying(false);
              p.seek(p.inPoint + Number(e.target.value));
            }}
          />
          <span ref={readout} className="mono readout">f 000</span>
        </div>
      )}
    </div>
  );
}
