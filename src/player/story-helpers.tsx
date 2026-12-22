/**
 * Storybook-only helpers: the side-by-side comparison with lottie-web. Kept out of the library
 * entry because lottie-web is a dev dependency.
 */
import React, { useEffect, useRef, useState } from 'react';
import type { AnimationItem } from 'lottie-web';
import lottie from 'lottie-web';
import { PlayerControls, PlayerProvider, YggCanvas, usePlayerContext } from './PlayerContext.js';

export function LottieCanvas({ jsonUrl, style }: { jsonUrl: string; style?: React.CSSProperties }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const ctx = usePlayerContext();

  useEffect(() => {
    if (!containerRef.current) return;
    const anim: AnimationItem = lottie.loadAnimation({
      container: containerRef.current,
      renderer: 'svg',
      loop: false,
      autoplay: false,
      path: jsonUrl,
    });
    // Follow the ygga player's clock frame for frame.
    const unsub = ctx.subscribe((frame) => anim.goToAndStop(frame - (ctx.getState().inPoint ?? 0), true));
    return () => {
      unsub();
      anim.destroy();
    };
  }, [jsonUrl, ctx]);

  return <div ref={containerRef} style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, overflow: 'hidden', ...style }} />;
}

/** Every sample file (any depth under samples/) by its path relative to samples/. */
const sampleUrls = import.meta.glob('../../samples/**/*.{json,yggab}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
export const sampleUrl = (path: string) => sampleUrls[`../../samples/${path}`];

export function useSampleData(path: string): Uint8Array | null {
  const [loaded, setLoaded] = useState<{ path: string; data: Uint8Array } | null>(null);
  useEffect(() => {
    fetch(sampleUrl(path))
      .then((r) => r.arrayBuffer())
      .then((buf) => setLoaded({ path, data: new Uint8Array(buf) }))
      .catch((err) => console.error(`Failed to load ${path}:`, err));
  }, [path]);
  return loaded?.path === path ? loaded.data : null;
}

const labelStyle: React.CSSProperties = {
  color: '#888',
  fontFamily: 'monospace',
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

export interface ComparisonProps {
  /** Sample name without extension. */
  filename: string;
  /** Folder under samples/ (default: samples/ itself). */
  folder?: string;
  /** Composition size, to scale large ones down to `maxWidth` (CSS pixels per canvas). */
  size?: [number, number];
  maxWidth?: number;
  /** A line shown above the pair (what the file is, what it is known not to match). */
  note?: React.ReactNode;
}

export function ComparisonStory({ filename, folder, size, maxWidth = 520, note }: ComparisonProps) {
  const dir = folder ? `${folder}/` : '';
  const data = useSampleData(`${dir}${filename}.yggab`);
  const jsonUrl = sampleUrl(`${dir}${filename}.json`);
  if (!data) return <div style={{ color: '#888', fontFamily: 'monospace' }}>Loading {filename}...</div>;
  const scale = size ? Math.min(1, maxWidth / size[0]) : 1;
  const box: React.CSSProperties | undefined = size ? { width: Math.round(size[0] * scale), height: Math.round(size[1] * scale) } : undefined;
  return (
    <PlayerProvider data={data}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        {note && <div style={{ ...labelStyle, textTransform: 'none', maxWidth: maxWidth * 2 + 32, textAlign: 'center', lineHeight: 1.5 }}>{note}</div>}
        <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>ygga</span>
            <YggCanvas style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, ...box }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>lottie-web (reference)</span>
            <LottieCanvas jsonUrl={jsonUrl} style={box} />
          </div>
        </div>
        <PlayerControls />
      </div>
    </PlayerProvider>
  );
}
