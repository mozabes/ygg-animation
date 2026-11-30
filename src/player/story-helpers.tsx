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
    // Follow the ygganim player's clock frame for frame.
    const unsub = ctx.subscribe((frame) => anim.goToAndStop(frame - (ctx.getState().inPoint ?? 0), true));
    return () => {
      unsub();
      anim.destroy();
    };
  }, [jsonUrl, ctx]);

  return <div ref={containerRef} style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, overflow: 'hidden', ...style }} />;
}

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
  if (!data) return <div style={{ color: '#888', fontFamily: 'monospace' }}>Loading {filename}...</div>;
  return (
    <PlayerProvider data={data}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <div style={{ display: 'flex', gap: 32, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>ygganim</span>
            <YggCanvas style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span style={labelStyle}>lottie-web (reference)</span>
            <LottieCanvas jsonUrl={jsonUrl} />
          </div>
        </div>
        <PlayerControls />
      </div>
    </PlayerProvider>
  );
}
