import { Ruler } from '../components/Ruler';

const NOW = [
  ['.ygga text format', 'Friendly JSON; reader, writer and validator; round-trips every sample.'],
  ['Canvas 2D player', 'Layers, shapes, masks, mattes, blend modes, precomps, gradients, trim, repeater, text, images.'],
  ['Expressions', 'After Effects expressions, run compiled; or baked into keyframes.'],
  ['Property overrides', 'Drive any property from code; React bindings.'],
  ['Layer caching', 'Static layers drawn once, using a measured cost model.'],
  ['Lottie converter', 'Lottie JSON to .yggab, 40-60% of the size.'],
];
const NEXT = [
  ['Publish to npm', 'Today it installs from GitHub.'],
  ['Skill for agents', 'A packaged skill that teaches an agent to write, check and preview .ygga.'],
  ['After Effects exporter', 'Export straight to .ygga from the tool motion designers use.'],
  ['More of the format', 'Text on a path, box text, mask feather, merge paths, zig zag, offset path, twist, pucker & bloat.'],
];
const LATER = [
  ['Rust runtime', 'First of the native runtimes. The schema is FlatBuffers and the shaders are WGSL, both portable; TypeScript names mirror the Rust ones.'],
  ['Swift runtime', 'For iOS and macOS, reading the same .yggab.'],
  ['Kotlin runtime', 'For Android and the JVM, reading the same .yggab.'],
  ['Video', 'Video layers. Parked until the rest is solid.'],
];

function List({ items, badge }: { items: string[][]; badge: 'live' | 'soon' | '' }) {
  return (
    <div className="table-wrap"><table><tbody>
      {items.map(([t, d]) => (
        <tr key={t}>
          <td style={{ width: 240, fontWeight: 600 }}>{t}{badge && <> <span className={`badge ${badge}`}>{badge === 'live' ? 'shipped' : 'planned'}</span></>}</td>
          <td>{d}</td>
        </tr>
      ))}
    </tbody></table></div>
  );
}

export function Roadmap() {
  return (
    <div className="container prose" style={{ maxWidth: 900, paddingTop: 64 }}>
      <p className="eyebrow"><i /> Roadmap</p>
      <h1>What's here, what's next.</h1>
      <p className="lede">Honest about the state of things. Nothing under "later" has been started.</p>
      <Ruler label="Now" />
      <List items={NOW} badge="live" />
      <Ruler label="Next" from={12} />
      <List items={NEXT} badge="soon" />
      <Ruler label="Later: runtimes everywhere" from={24} />
      <List items={LATER} badge="soon" />
      <p className="note">The goal behind all of it: a format and a runtime that an agent can pick up and use well, on any platform, with documentation and examples that are tested rather than aspirational.</p>
    </div>
  );
}
