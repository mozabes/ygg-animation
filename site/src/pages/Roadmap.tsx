import { Ruler } from '../components/Ruler';

const NOW = [
  ['.ygga text format', 'Friendly JSON with a validator that names the path and the fix. Round-trips every file. Layers are typed, assets are referenced by id, and files carry a format version.'],
  ['Binary formats', '.yggab (FlatBuffers) and .yggabz (gzip). Compressed, about half the size of a .lottie file on real files.'],
  ['Canvas 2D player', 'Layers, shapes, masks, mattes, blend modes, precomps, gradients, trim, repeater, text, images, markers.'],
  ['Expressions', 'After Effects expressions, run compiled; or baked into keyframes so a file ships no code.'],
  ['Property overrides', 'Drive any property from code, live.'],
  ['Layer caching', 'Static layers drawn once, chosen by a fixed cost model.'],
  ['JavaScript and React', 'createPlayer on any canvas, and React bindings: PlayerProvider, YggCanvas, controls.'],
  ['Vue, Svelte and Solid', 'A Vue 3 component, a Svelte action and a Solid 2 component, behaving the same way as the element.'],
  ['Custom element', 'One <ygg-animation> tag for Astro, plain HTML and any other framework.'],
  ['Command line', 'ygga checks, builds and converts. Lottie files come in through the same command.'],
  ['Checked on every commit', 'Every sample compared pixel by pixel against a reference renderer, plus golden frames and a written rendering spec.'],
  ['For agents', 'llms.txt, a generated reference, and a live playground.'],
];
const NEXT = [
  ['Rust runtime', 'Reads .yggab, evaluates any frame, and draws it on the CPU (tiny-skia) or the GPU (wgpu: Vulkan, Metal, DX12). Every golden frame is compared with the player\'s: the CPU backend matches all 99; the GPU backend matches 95 and the other four differ only in edge anti-aliasing. Text layers and running expressions are still to do, and the code is not published yet.', 'in progress'],
  ['Rust in the browser', 'The same runtime compiled to WebAssembly, drawing with WebGPU from the same shaders. It builds and matches the same golden frames in Chromium; experimental, not packaged, and not yet tried in other browsers.', 'experimental'],
  ['Faster first frame', 'On scenes with thousands of layers the player takes longer than lottie-web to draw its first frame.'],
  ['Mask-heavy files', 'Files with hundreds of masks spend most of a frame compositing them. Doing that with fewer, smaller surfaces is the next speed work on real files.'],
  ['Merged static layers', 'Draw a run of still layers as one cached surface, so large illustrations cost one blit.'],
  ['Skill for agents', 'A packaged skill that teaches an agent to write, check and preview .ygga.'],
  ['After Effects exporter', 'Export straight to .ygga from the tool motion designers use.'],
  ['More of the format', 'Text on a path, box text, mask feather, merge paths, zig zag, offset path, twist, pucker & bloat.'],
];
const LATER = [
  ['Swift runtime', 'For iOS and macOS, reading the same .yggab. The schema is FlatBuffers and the shaders are WGSL, both portable, so the Rust runtime is the model for it.'],
  ['Kotlin runtime', 'For Android and the JVM, reading the same .yggab.'],
  ['Video', 'Video layers. Parked until the rest is solid.'],
];

function List({ items, badge }: { items: string[][]; badge: 'live' | 'soon' | '' }) {
  return (
    <div className="table-wrap"><table><tbody>
      {items.map(([t, d, label]) => (
        <tr key={t}>
          <td style={{ width: 240, fontWeight: 600 }}>{t}{badge && <> <span className={`badge ${badge}`}>{label ?? (badge === 'live' ? 'shipped' : 'planned')}</span></>}</td>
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
      <p className="lede">Where the project is, and where it is going.</p>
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
