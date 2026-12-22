import React, { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlayerControls, PlayerProvider, YggCanvas } from './PlayerContext.js';
import { useSampleData } from './story-helpers.js';
import type { Overrides } from './bindings.js';

const meta: Meta = { title: 'Player/Property Overrides', parameters: { layout: 'centered' } };
export default meta;

const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'monospace', fontSize: 12, color: '#aaa' };
const label: React.CSSProperties = { width: 150 };

/**
 * `overrides` on the provider: layer name (or id) -> property path -> value. A function gets the
 * value the property would have had (keyframes, then any expression) and the frame, so a slider
 * can scale an animated value instead of replacing it. Changing the prop redraws; nothing is rebuilt.
 */
function OverridesDemo() {
  const data = useSampleData('multi-layer.yggab');
  const [opacity, setOpacity] = useState(100);
  const [spin, setSpin] = useState(0);
  const [size, setSize] = useState(100);
  const [color, setColor] = useState('#ff8a3d');

  const overrides = useMemo<Overrides>(
    () => ({
      'Orbiter 1': {
        'transform.opacity': opacity,
        'shapes/#0/#1.color': color,
      },
      'Orbiter 2': {
        // scale what the animation already does, not replace it
        'transform.scale': (base: number[]) => [(base[0] * size) / 100, (base[1] * size) / 100],
      },
      'Parent Null': {
        'transform.rotation': (base: number) => base + spin,
      },
    }),
    [opacity, spin, size, color],
  );

  if (!data) return <div style={{ color: '#888', fontFamily: 'monospace' }}>Loading...</div>;
  return (
    <PlayerProvider data={data} overrides={overrides}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <YggCanvas style={{ border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }} />
        <PlayerControls />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={row}><span style={label}>Orbiter 1 opacity</span><input type="range" min={0} max={100} value={opacity} onChange={(e) => setOpacity(+e.target.value)} />{opacity}</label>
          <label style={row}><span style={label}>Orbiter 1 color</span><input type="color" value={color} onChange={(e) => setColor(e.target.value)} />{color}</label>
          <label style={row}><span style={label}>Orbiter 2 size %</span><input type="range" min={20} max={300} value={size} onChange={(e) => setSize(+e.target.value)} />{size}</label>
          <label style={row}><span style={label}>Parent rotation +</span><input type="range" min={-180} max={180} value={spin} onChange={(e) => setSpin(+e.target.value)} />{spin}°</label>
        </div>
      </div>
    </PlayerProvider>
  );
}

export const Sliders: StoryObj = { render: () => <OverridesDemo /> };
