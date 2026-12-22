import React, { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { PlayerControls, PlayerProvider, YggCanvas } from './PlayerContext.js';
import { useSampleData } from './story-helpers.js';
import type { ImageInput } from './images.js';

const meta: Meta = { title: 'Player/Images', parameters: { layout: 'centered' } };
export default meta;

const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'monospace', fontSize: 12, color: '#aaa' };

/** A 256x256 picture drawn on the spot, to stand in for something a user would supply. */
function swatch(kind: 'sunset' | 'grid'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  if (kind === 'sunset') {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#2b1055');
    grad.addColorStop(0.55, '#d4418e');
    grad.addColorStop(1, '#ffb347');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#ffe9a8';
    g.beginPath();
    g.arc(128, 150, 50, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillStyle = '#10161f';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#4fd1c5';
    for (let i = 0; i <= 256; i += 16) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
  }
  return c;
}

/**
 * `images` on the provider: image asset id -> a picture (URL, Blob, ImageBitmap, <img>, canvas).
 * Changing an entry swaps just that picture; the player is not rebuilt. The picture is drawn into
 * the asset's own width x height, so keep the aspect ratio. Here the big rotating, masked and
 * matted pictures all share one asset, `img_detail`, and so change together.
 */
function ImagesDemo() {
  const data = useSampleData('f-images.yggab');
  const [choice, setChoice] = useState<'original' | 'sunset' | 'grid' | 'file'>('original');
  const [file, setFile] = useState<Blob | null>(null);
  const sunset = useMemo(() => swatch('sunset'), []);
  const grid = useMemo(() => swatch('grid'), []);

  const images = useMemo<Record<string, ImageInput | null>>(() => {
    const pick = choice === 'sunset' ? sunset : choice === 'grid' ? grid : choice === 'file' ? file : null;
    return { img_detail: pick };
  }, [choice, sunset, grid, file]);

  if (!data) return <div style={{ color: '#888', fontFamily: 'monospace' }}>Loading...</div>;
  return (
    <PlayerProvider data={data} images={images}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <YggCanvas style={{ width: 450, height: 450, border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8 }} />
        <PlayerControls />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={row}>
            {(['original', 'sunset', 'grid'] as const).map((k) => (
              <label key={k}><input type="radio" checked={choice === k} onChange={() => setChoice(k)} /> {k}</label>
            ))}
            <label>
              <input type="radio" checked={choice === 'file'} onChange={() => setChoice('file')} disabled={!file} /> your file
            </label>
          </div>
          <label style={row}>
            Pick an image
            <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setChoice('file'); } }} />
          </label>
        </div>
      </div>
    </PlayerProvider>
  );
}

export const SwapPicture: StoryObj = { render: () => <ImagesDemo /> };
