import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Range, Text } from '@mozabes/ygg-ui';
import { createPlayerFromAnimation, parseYgga, shaderSlot, type YggPlayer } from 'ygg-animation';
import { example } from '../content/examples';

const glow = shaderSlot(`@fragment fn fs(in: VertexOut) -> @location(0) vec4f {
  let p = in.uv * 2.0 - 1.0;
  let r = length(p);
  let wave = sin(r * 18.0 - slot.time * 4.0 + atan2(p.y, p.x) * 3.0);
  let a = smoothstep(1.0, 0.55, r) * (0.65 + 0.35 * wave);
  let color = 0.55 + 0.45 * cos(vec3f(0.0, 2.1, 4.2) + slot.time * 0.6 + r * 3.0);
  return vec4f(color * a, a);   // premultiplied alpha
}`);

/** Vector layers, a real component and a shader in one animation, under one camera. */
export function MixDemo() {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<YggPlayer | null>(null);
  const [card, setCard] = useState<HTMLElement | null>(null);
  const [turn, setTurn] = useState(0);
  const [clicks, setClicks] = useState(0);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const p = createPlayerFromAnimation(box.current!, parseYgga(example('mix')), {
      loop: true,
      autoplay: !still,
      gpu: { glow },
      onGpuError: (e) => setProblem(e.message),
    });
    player.current = p;
    setCard(p.slots.find((s) => s.name === 'card')?.element ?? null);
    const seen = new IntersectionObserver(([entry]) => (entry.isIntersecting && !still ? p.play() : p.pause()));
    seen.observe(box.current!);
    return () => {
      seen.disconnect();
      p.destroy();
      player.current = null;
    };
  }, []);

  const swing = (degrees: number) => {
    setTurn(degrees);
    const p = player.current;
    if (!p) return;
    p.setOverrides({ rig: { 'transform.rotationY': (base: number) => base + degrees } });
    if (!p.playing) p.seek(p.currentFrame);
  };

  return (
    <div style={{ margin: '1.5em 0' }}>
      <div ref={box} style={{ width: '100%', borderRadius: 12 }} />
      {card &&
        createPortal(
          <div style={{ width: '100%', height: '100%', boxSizing: 'border-box', padding: 14, borderRadius: 12, background: '#fff', color: '#1b1b1f', fontSize: 13, lineHeight: 1.35, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <b>A real component</b>
            <span>Select this text. Press the button.</span>
            <Button size="small" onClick={() => setClicks((n) => n + 1)}>
              Pressed {clicks} {clicks === 1 ? 'time' : 'times'}
            </Button>
          </div>,
          card,
        )}
      <Range label="Swing the camera" showValue min={-40} max={40} value={turn} format={(v) => `${v}°`} onChange={(e) => swing(+e.target.value)} />
      {problem && <Text size="small" tone="faint" className="note">The shader needs WebGPU, which isn't available here, so its slot is empty.</Text>}
    </div>
  );
}
