import { Badge, Container, Hero, SimpleTable, Stack, Text } from '@mozabes/ygg-ui';
import { Ruler } from '../components/Ruler';

const NOW = [
  ['.ygga text format', 'Friendly JSON with a validator that names the path and the fix. Round-trips every file. Layers are typed, assets are referenced by id, and files carry a format version.'],
  ['Binary formats', '.yggab (FlatBuffers) and .yggabz (gzip). Compressed, about half the size of a .lottie file on real files.'],
  ['Canvas 2D player', 'Layers, shapes, masks, mattes, blend modes, precomps, gradients, trim, repeater, text, images, markers.'],
  ['Slots', 'Your own components inside the layer stack, at any precomp depth, in React, Vue, Svelte, Solid, the custom element and plain JavaScript.'],
  ['GPU slots', 'Your WebGPU shader or scene as a layer. Tried in Chromium on Linux; other browsers and phones are untested.'],
  ['3D layers and cameras', 'Depth, tilt and a camera shared by vector art, your elements and GPU slots. Camera maths checked against lottie-web. No depth of field, lights or intersecting layers.'],
  ['Expressions', 'After Effects expressions, run compiled; or baked into keyframes so a file ships no code.'],
  ['Property overrides', 'Drive any property from code, live.'],
  ['Quick first frame', 'The first frame is drawn once, and again only when an image or a font arrives. Scenes with thousands of layers now start sooner than in lottie-web.'],
  ['JavaScript and React', 'createPlayer on any canvas, and React bindings: PlayerProvider, YggCanvas, controls.'],
  ['Vue, Svelte and Solid', 'A Vue 3 component, a Svelte action and a Solid 2 component, behaving the same way as the element.'],
  ['Custom element', 'One <ygg-animation> tag for Astro, plain HTML and any other framework.'],
  ['Rattle runtime', 'A second player for the web, written in Rattle, compiled to WebAssembly and drawn with WebGPU. It has the same API and plays everything in the format: text, expressions, slots, 3D and sound. Faster than the Canvas 2D player on most heavy scenes; it needs WebGPU and about 0.8 MB of gzipped wasm, so the Canvas 2D player is still the one for small icons. The code that reads a file\'s bytes is proved never to read outside the file. Tried in Chromium. The code is at github.com/mozabes/ygg-animation-rattle.'],
  ['Command line', 'ygga checks, previews, builds and converts. Lottie files come in through the same command.'],
  ['Shaping and text layout', 'Zig zag, offset path, pucker & bloat, twist, merge paths, mask feather, box text and text on a path. Twist, merge paths and mask feather are not yet verified.'],
  ['Skill for agents', 'Ships in the package: how to write a .ygga, check it, look at a picture of it, and build it.'],
  ['Checked on every commit', 'Samples compared pixel by pixel against a reference renderer wherever it draws the feature, with known differences listed; plus golden frames and a written rendering spec.'],
  ['For agents', 'llms.txt, a generated reference, and a live playground.'],
  ['Cache marks', 'ygga --optimize marks still art worth drawing once; the player caches marked layers only and decides nothing at run time.'],
];
const NEXT = [
  ['Rust runtime', 'Reads .yggab, evaluates any frame, and draws it on the CPU (tiny-skia) or the GPU (wgpu: Vulkan, Metal, DX12). Its golden frames are compared with the player\'s: the CPU backend matches all 105 it can draw; the GPU backend matches 101 and the other four differ only in edge anti-aliasing. It draws 3D layers and cameras, and a host can fill GPU slots. Text layers, running expressions and the newer shaping and text layout features are still to do (it refuses files that use those features rather than drawing them wrong). The code is at github.com/mozabes/ygg-animation-rs.', 'in progress'],
  ['Rust in the browser', 'The same runtime compiled to WebAssembly, drawing with WebGPU from the same shaders. It builds and matches the same golden frames in Chromium; experimental, not packaged, and not yet tried in other browsers.', 'experimental'],
  ['Mask-heavy files', 'Masked solid layers are now painted with one offscreen surface or none. Large masked and matted groups still take a surface the size of the frame; shrinking those to what they hold is next.'],
  ['Merged static layers', 'Marking still art is done. Next: bake it into the file as a picture, and cache runs of neighbouring still layers as one.'],
  ['After Effects exporter', 'Export straight to .ygga from the tool motion designers use.'],
  ['Check against After Effects', 'Twist, merge paths and mask feather have no reference renderer to compare with, so they have not been verified.'],
];
const LATER = [
  ['Swift runtime', 'For iOS and macOS, reading the same .yggab. The schema is FlatBuffers and the shaders are WGSL, both portable, so the Rust runtime is the model for it.'],
  ['Kotlin runtime', 'For Android and the JVM, reading the same .yggab.'],
  ['Video', 'Video layers. Parked until the rest is solid.'],
];

function StatusList({ items, badge }: { items: string[][]; badge: 'live' | 'soon' | '' }) {
  return (
    <SimpleTable><tbody>
      {items.map(([t, d, label]) => (
        <tr key={t}>
          <td className="item"><Stack gap="xSmall" align="start">{t}{badge && <Badge variant={badge === 'live' ? 'primary' : 'neutral'}>{label ?? (badge === 'live' ? 'shipped' : 'planned')}</Badge>}</Stack></td>
          <td>{d}</td>
        </tr>
      ))}
    </tbody></SimpleTable>
  );
}

export function Roadmap() {
  return (
    <Container size="custom">
      <Hero className="hero" title="What's here, what's next." lede="Where the project is, and where it is going." />
      <Ruler label="Now" />
      <StatusList items={NOW} badge="live" />
      <Ruler label="Next" from={12} />
      <StatusList items={NEXT} badge="soon" />
      <Ruler label="Later: runtimes everywhere" from={24} />
      <StatusList items={LATER} badge="soon" />
      <Text size="small" tone="faint" className="note">The goal behind all of it: a format and a runtime that an agent can pick up and use well, on any platform, with documentation and examples that are tested rather than aspirational.</Text>
    </Container>
  );
}
