# ygg-animation

[![CI](https://github.com/mozabes/ygg-animation/actions/workflows/ci.yml/badge.svg)](https://github.com/mozabes/ygg-animation/actions/workflows/ci.yml)

A vector animation format: readable text (`.ygga`) for authoring, a compact binary (`.yggab`,
FlatBuffers) for shipping, a Canvas 2D player with React bindings, and a converter from Lottie JSON.
Gzipped (`.yggabz`) a file is about half the size of the equivalent `.lottie` (numbers below), and the schema is read unchanged by a Rust runtime (in progress, not yet published) that draws on the CPU and the GPU, natively
and, experimentally, in the browser through WebAssembly and WebGPU.

The player is checked frame by frame against lottie-web, the reference Lottie player
(`npm run compare`). Every sample matches it to within edge anti-aliasing, except three
cases where lottie-web itself is wrong (see [Reference differences](#reference-differences)). The
rules the renderer follows are written down in [docs/spec-rendering.md](docs/spec-rendering.md), and
`npm run golden` keeps the player's own output from changing by accident. Both run in CI.

**Site:** https://ygg-animation.mikeobrien.io/ · **Storybook:** https://ygg-animation.mikeobrien.io/storybook/

![An animation playing beside the text that describes it](.github/home.png)

## Install and use

```bash
npm install ygg-animation
```

Build a `.yggab` from `.ygga` text or from Lottie JSON (writes `<name>.yggab` next to each file;
images that aren't embedded are read from beside the JSON, and kept as references if they are not
there):

```bash
npx ygga anim.ygga                  # or: npx ygga path/to/anim.json [more.json ...]
```

Play it:

```ts
import { createPlayer } from 'ygg-animation';

const bytes = new Uint8Array(await (await fetch('/anim.yggab')).arrayBuffer());
const player = createPlayer(canvas, bytes, { autoplay: true, loop: true });
player.onComplete = () => console.log('done');
player.setSegment([30, 90]);
player.playMarker('intro');   // named ranges from the file (Lottie markers); player.markers lists them
player.seek(45);
```

Options: `autoplay`, `loop` (true, false or a play count), `speed`, `direction` (1 / -1),
`segment`, `fit` (`contain` / `cover` / `fill` / `none`), `dpr`, `subframes`. The canvas is
drawn at the display's pixel ratio and redrawn when its size changes. `player.ready` resolves
once embedded images have decoded.

React:

```tsx
import { YggAnimation } from 'ygg-animation/react';

<YggAnimation src="/anim.yggab" autoplay loop label="A spinning loader" />;
```

A `ref` gives `play`, `pause`, `stop`, `seek`, `playMarker`, `read` and `player`. For controls, or several
components around one player, use the parts instead:

```tsx
import { PlayerProvider, YggCanvas, PlayerControls } from 'ygg-animation/react';

<PlayerProvider data={bytes} options={{ loop: true }}>
  <YggCanvas style={{ width: 400, height: 400 }} />
  <PlayerControls />
</PlayerProvider>;
```

Vue 3 (`ygg-animation/vue`):

```vue
<script setup lang="ts">
import { YggAnimation } from 'ygg-animation/vue';
</script>
<template>
  <YggAnimation src="/anim.yggab" autoplay loop label="A spinning loader" />
</template>
```

Svelte 4 or 5 (`ygg-animation/svelte`), an action on a canvas:

```svelte
<script>
  import { ygg } from 'ygg-animation/svelte';
</script>
<canvas use:ygg={{ src: '/anim.yggab', autoplay: true, loop: true }} aria-label="A spinning loader"></canvas>
```

Solid 2 (`ygg-animation/solid`, needs `solid-js` and `@solidjs/web`):

```tsx
import { YggAnimation } from 'ygg-animation/solid';

<YggAnimation src="/anim.yggab" autoplay loop label="A spinning loader" />;
```

Astro, Solid 1.x or plain HTML: the custom element.

```html
<script type="module">import 'ygg-animation/element';</script>
<ygg-animation src="/anim.yggab" autoplay loop label="A spinning loader"></ygg-animation>
```

The element, React's `YggAnimation` and the Vue, Svelte and Solid bindings share one controller, so they behave alike: `src` or
`animation`, `autoplay` (not for people who prefer reduced motion), `loop` (off unless asked), `marker` (the named
range to play; it starts with `autoplay` or `play()`, like the rest), `overrides`, pause while out of view. `npm run check:bindings` runs all five in a browser.

`label` names the animation for assistive tech (a named image). Without one the canvas is treated as
decorative and hidden from it, rather than announced as an unnamed image. React's `YggCanvas` and `YggStage`
take `label` too, and `PlayerProvider` skips autoplay under reduced motion and pauses out of view like the rest. Its
events are the props `onReady`, `onLoop`, `onComplete` and `onError`. A stage with slots is
a group: its slots hold real content, so it is never hidden.

Convert in code (works in the browser too):

```ts
import { convertLottieToYgganim } from 'ygg-animation';
const bytes = convertLottieToYgganim(json, { onUnsupported: (f) => console.warn('dropped', f) });
```

## What it plays

| Area | Supported |
|---|---|
| Layers | shape, solid, image (embedded), null, precomp (nested), [slot](#slots) (your own content), with parenting, in / out points, hidden layers as parents |
| Time | precomp time remap, time stretch, start offset |
| Transforms | anchor, position (including separated x / y), scale, rotation, skew + skew axis, opacity, auto-orient along the motion path |
| Keyframes | bezier easing, per-axis easing, hold keyframes, motion paths (constant speed along the curve), the legacy `s` / `e` keyframe format |
| Shapes | rectangle (with roundness and direction), ellipse, path, star, polygon |
| Styles | fill, stroke (caps, joins, miter, dashes with animated offset), linear and radial gradients (opacity stops, radial highlight, animated stops), fill rules |
| Modifiers | trim paths (exact, simultaneous or individually, with offset), round corners, repeater (copies, offset, transform, opacity, above / below), zig zag, offset path, pucker & bloat, twist\*, merge paths\* |
| Masks | add, subtract, intersect, difference; inverted; opacity; expansion; feather\* |
| Mattes | alpha, inverted alpha, luma, inverted luma; matte source by index (`tp`) or the layer above |
| Compositing | blend modes; layers with masks, mattes or partial opacity are composited in isolation, as After Effects does |
| Filters | Gaussian blur (both ways, horizontal or vertical) and drop shadow, animatable, in the layer's own space; applied after masks and before the matte, in order. Checked against lottie-web's svg renderer |

\* Not checked against After Effects, and lottie-web does not draw them, so there is no reference. Feather blurs
the edge with one radius (x and y are averaged) and needs canvas `filter` (older Safari draws a hard edge). Merge
paths turns curves into fine polygons. The Rust runtime refuses files that use any of zig zag, offset path, pucker &
bloat, twist, merge paths, feather, box text or text on a path.

Fills and strokes follow Lottie's stacking rules: a style applies to every shape above it in
its group (and nested groups), styles draw bottom-up, and a stroke keeps its group's scale
rather than the scale of nested groups.

Text layers draw from the glyph outlines Lottie exports (`chars`), laid out at render time:
fonts, size, justification, tracking, line height, fill and stroke, and per-character animators
(range selector with all six shapes, easing and smoothness; position, anchor, scale, rotation, skew,
opacity, fill and stroke color, stroke width, tracking). A font the file has no outlines for is drawn
with the browser's font through `fillText`, without animators. Randomized range selectors use a
fixed shuffle (lottie-web uses `Math.random`, so its own output differs run to run). Box text wraps at spaces, and a
text layer can follow one of its masks (no wrapping then; the browser-font fallback does not follow paths).
Not done: anchor grouping other than characters, hue/saturation/brightness animators.

## Expressions

After Effects expressions run (they are what bodymovin exports: plain JavaScript with `$bm_rt`,
`div()`, `sum()`, ...). The model covers `value`, `time`, `index`, `thisComp.layer(name | index)`,
`thisLayer`, `thisProperty` (`numKeys`, `key()`, `nearestKey()`, `valueAtTime()`,
`velocityAtTime()`, `loopOut` / `loopIn` with cycle, pingpong, offset and continue, `propertyGroup()`,
`wiggle()`), `effect(name)(control)` for sliders, colors, points, checkboxes and layer controls,
`mask(name).maskPath`, shape contents by index, name or match name, path points and tangents,
`pointOnPath()` / `tangentOnPath()`, `createPath()`, `toComp()` / `fromComp()` /
`fromCompToSurface()`, and the usual math helpers (`clamp`, `linear`, `ease`, `length`, ...).
`random` and `wiggle` use their own noise, so those won't match After Effects or lottie-web exactly. They are
repeatable: the same frame gets the same numbers every time, and `seedRandom` works as in After Effects.

Expressions are JavaScript run with `new Function`. They are on by default, like lottie-web; turn them
off with `expressions: false`, and don't run files you don't trust. To ship a file that runs no code,
bake it: `npx ygga --bake file.json` (or `bakeExpressions(anim)`) samples every expression into keyframes
(every frame, then thinned to within 0.01). A baked file is larger than the expressions it replaced
(starfish: 24 KB of JSON becomes about 116 KB) but plays at full speed and cannot read live input.

## Images

Image layers draw from image assets. An asset is either embedded in the file (`ygga` embeds the
files a Lottie references, and data URIs always) or a reference (`ImageAsset.uri`, from Lottie's
`u` + `p`) that the player loads when it starts. For each asset the player uses, in order: your
own picture, the embedded bytes, `imageLoader(uri, id)`, then a fetch of the `uri` relative to
`imageBase` (default: the page).

```ts
createPlayer(canvas, bytes, {
  imageBase: '/assets/animations/',                 // where external `uri`s live
  imageLoader: (uri, id) => fetchWithAuth(uri),     // or fetch them yourself (URL, Blob, bytes...)
  images: { avatar: userPhotoUrl },                 // or supply / replace by asset id
});
player.setImage('avatar', newBlob);                 // swap later; null goes back to the file's own
player.imageIds;                                    // the file's image asset ids
```

In React, `<PlayerProvider images={{ avatar: photo }} />` swaps just the entries that change. A picture
is drawn into the asset's own width x height (as lottie-web does), so give replacements the same
aspect ratio. An image that can't be loaded draws nothing and logs one warning; the rest plays on.

Big pictures shown small are drawn from a copy shrunk once in the background, so a 2048x2048 photo at
10% costs what a small one does (about 3 ms a frame for three of them, the same as lottie-web), and
the bytes are never copied into arrays when a file loads. `npm run check:images` runs the loading
paths in a browser; `f-images` in the comparison suite covers scaling, rotation, blending, masks,
mattes, precomps and an asset whose size differs from its pixels.

## Sound

An audio layer plays a recording. It starts at the layer's `startTime` and is heard between its in and out points;
`volume` is in percent and can be animated.

```json
"audio": [{ "id": "voice", "mime": "audio/mpeg", "uri": "voice.mp3" }],
"layers": [{ "type": "audio", "name": "narration", "refId": "voice", "startTime": 30, "volume": 80 }]
```

A recording is a file (`uri`, found like an external image: beside the page, or from `imageBase`) or embedded
(`data`, base64 in text). Lottie audio layers convert. `ygga --video` puts the sound in the MP4.

Sound follows the playhead, through jumps, loops and markers. It is silent while paused or playing backwards, and
changing `speed` changes its pitch. The player and every binding take `volume` (0 to 1) and `muted`; the override
`audio.volume` sets one layer.

**Browsers block sound until the person clicks.** The picture plays anyway, and `player.soundAllowed` is false. Call
`player.play()` or set `muted` to false from a click, and the sound joins in step.

`mixAudio(animation)` gives the whole soundtrack as an `AudioBuffer`, and `toWav` makes a file of it. Sound inside a
precomp with a time remap is skipped with a warning. The Rust runtime plays these files silently.

## Layer caching

What to cache is decided before the file ships, not while it plays. `npx ygga --optimize file.yggab` (or `.json`,
`.ygga`) marks the layers worth drawing once and reusing, and the player caches those and nothing else. It never
decides by cost on its own, so an unmarked file pays nothing for a cache it can't use.

The tool marks a layer when its contents never change (no animated property, expression or function override
inside it), neither it nor a parent moves, it isn't matted, and its estimated drawing cost (paints, points,
repeater copies, masks) clearly beats a blit of its estimated size. The costs are fixed numbers measured offline
(`COST` in `src/ygga/optimize.ts`, blit figures from `npm run bench:calibrate`) on headless Chromium's software
canvas, which errs towards drawing. Check the result on the GPU canvas and on a phone. A precomp layer with the
mark caches everything inside it. Each mark is reported with its reason.

At run time the player still checks that a marked layer is static under the current overrides: overriding,
expressions or replacing an image inside it makes it draw the layer directly. A scale or DPR change redraws the
picture. Measured on the GPU canvas against lottie-web, `skyline` goes from about 1.0x unmarked to about 1.5x
marked; files where nothing is worth marking play as with no cache at all.

`cache: 'exact'` (default) reuses a marked layer's surface only while its matrix is unchanged. The picture is the
same, but anti-aliased edge pixels where paints overlap can differ slightly, because a cached layer is composited
once (`npm run check:cache` marks every eligible layer in the samples and compares). `'fast'` also reuses it while
the layer only moves, resampling it. `false` ignores the marks. `player.stats()` reports what is cached.

## Slots

A `slot` layer is a place in the stack for your own UI: with layers A, slot, C, your content paints over A and
under C, and moves, turns and fades with the slot layer.

```json
{ "type": "slot", "name": "card", "width": 320, "height": 200, "position": [480, 260] }
```

React: map slot names to content. It is ordinary React: state,
events and context work, and it stays mounted (hidden) while its layer is out of sight.

```tsx
import { YggAnimation } from 'ygg-animation/react';

<YggAnimation src="/anim.yggab" autoplay slots={{ card: <Chart /> }} style={{ width: 640 }} />;
```

Inside a `PlayerProvider`, `YggStage` takes the same `slots`.

The other bindings do the same in their own way:

```vue
<YggAnimation src="/anim.yggab" autoplay>
  <template #card><Chart /></template>
</YggAnimation>
```

```tsx
// Solid
<YggAnimation src="/anim.yggab" autoplay slots={{ card: () => <Chart /> }} />
```

```svelte
<!-- Svelte: the action goes on an element, and moves each marked child into its box -->
<div use:ygg={{ src: '/anim.yggab', autoplay: true }}>
  <div data-slot="card"><Chart /></div>
</div>
```

```html
<ygg-animation src="/anim.yggab" autoplay><my-chart slot="card"></my-chart></ygg-animation>
```

Vue and Solid render a `div` instead of a canvas when you give them slot content. In Svelte keep `{#if}` and
`{#each}` inside the `data-slot` children, since the children are moved. The element shows each child once, so
for a precomp used twice, give a child per path.

Without a framework, give the player an empty element instead of a canvas and put content in each slot's box:

```ts
const player = createPlayer(document.querySelector('#stage'), bytes);
for (const slot of player.slots) if (slot.name === 'card') slot.element.append(myChart);
```

The player puts one canvas for each run of layers and one box for each slot inside that element.

Slots can be in precomps, at any depth. A precomp used more than once gives a box each time: they share a
`name`, and each has its own `path` through the precomp layers (`left/card`, `right/card`). Content given for a
path wins over content given for a name. The precomp layers' transforms, timing, opacity, blend mode and clip
rectangle all apply to your content.

- A box is `width` x `height` CSS pixels before the layer's transform, so lay content out in composition units.
- Canvases ignore the pointer, so content stays clickable even where a layer above covers it.
- A blend mode on a layer above a slot only blends with the layers drawn since that slot. Nothing the player
  draws can read or filter the pixels of your content.
- A slot has no masks, matte or blend mode and cannot be a matte source. A precomp with a slot inside has no
  masks or matte either, since neither can cut your content.
- On a canvas (`YggCanvas`, `createPlayer(canvas, ...)`, or a Vue, Solid or Svelte binding given no content)
  the file plays with its slots empty.
- The Rust runtime plays these files with slots empty; its scene lists where each one is (`Scene::slots`), and a
  host can draw GPU slots through `ygg-wgpu`'s `set_slot_painter`.

### GPU slots

With `"kind": "gpu"` the slot is drawn with WebGPU, by the app. Fill its box with a fragment shader:

```ts
import { shaderSlot } from 'ygg-animation';

// Define it once, outside any render function: a new one starts over.
const glow = shaderSlot(`@fragment fn fs(in: VertexOut) -> @location(0) vec4f {
  let a = 0.5 + 0.5 * sin(slot.time * 3.0 + in.uv.x * 6.0);
  return vec4f(in.uv * a, a, a);   // premultiplied alpha
}`);
```

The shader gets `in.uv` across the box and the uniform `slot`: `time` (seconds), `frame`, `size`, `resolution`,
`model`, `view`, `projection` and `params` (16 numbers from the `params` option, read each frame).

For your own geometry, passes or compute, write the content yourself. It is called once per slot to set up, and
returns what draws a frame:

```ts
const scene: GpuSlotContent = ({ device, format }) => {
  const pipeline = makePipeline(device, format);
  return ({ encoder, target, projection, view, model, time }) => {
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }] });
    // projection * view * model puts layer-space points where the slot layer is
    pass.end();
  };
};
```

Hand it over by slot name or path: `<YggStage gpu={{ glow }} />`, the `gpu` prop in Vue and Solid, the `gpu`
option of the Svelte action and of `createPlayer(element, ...)`, or the element's `gpu` property.

- Each GPU slot has a canvas over the whole picture. The box places it and does not clip it.
- The layer's opacity and timing, and the opacity, blend mode and clip of precomps around it, are applied for you.
- `time` is that of the composition the slot is in. Draw from it, not from the clock, so seeking works.
- Players share one device (`sharedGpuDevice()`), or take yours (`gpuDevice`).
- Without WebGPU, or if a shader does not compile or a draw throws, the slot stays empty, `onGpuError` says why
  and the rest plays on.
- A slot cannot read the layers under it.
- `npm run check:gpu` checks this in a browser. Only Chromium on Linux has been tried.

## 3D layers and cameras

A layer with `"threeD": true` is placed in depth, and a `camera` layer says where it is seen from:

```json
{ "type": "camera", "name": "cam", "zoom": 600, "position": [400, 300], "positionZ": -600, "lookAt": [400, 300] },
{ "type": "shape", "name": "card", "threeD": true, "position": [400, 300], "positionZ": 80, "rotationY": 30, ... }
```

- **Transform:** `positionZ`, `anchorZ`, `scaleZ`, `rotationX`, `rotationY`, `rotation` (about z) and
  `orientationX/Y/Z`. +z runs away from the viewer, as in After Effects.
- **Camera:** it sits at its position and turns with its rotations; with `lookAt` (and `lookAtZ`) it also faces that
  point. A layer at distance `zoom` draws at its own size. Parent it to a null to orbit. The first camera showing in
  the list is used, so two with different in and out points make a cut. Each composition has its own.
- **Without a camera**, 3D layers are seen straight on, from the composition's diagonal away (as lottie-web does).
- **Only 3D layers move** with the camera. Others stay on the screen: titles and controls.
- **Order:** neighbouring 3D layers paint farthest first. A 2D layer between them breaks the run. Planes that cross
  are not cut into each other.
- **Precomps** are flat: what is inside lies on the precomp layer's plane, unless the precomp has its own camera.
- **Slots** work in 3D: element boxes get CSS `matrix3d`, and GPU slots get the camera as `view` and `projection`.
  A precomp with a camera cannot have a slot inside.
- Apps can drive the camera with overrides, like any layer: `{ cam: { 'transform.position': [x, y],
  'transform.positionZ': -500, 'camera.zoom': 700 } }`.
- Lottie 3D layers and cameras import. Check older conversions: they dropped the depth.
- A tilted layer is drawn flat and warped with WebGL2; without it, perspective is lost (a console warning says so).
  [`ygg-animation-rs`](https://github.com/mozabes/ygg-animation-rs) draws 3D too.
- **Cost:** a tilted layer is drawn flat, uploaded and warped. While its content holds still (it may move, turn and
  fade) the picture is kept on the GPU and only warped again; content that animates is redrawn every frame, as is
  everything vector in a tilted precomp that holds a slot if any of it animates or moves. Kept pictures take up to 96–384 MB of GPU memory, by display
  size; layers that don't fit are redrawn. `cache: false` turns keeping off. A redrawn
  layer is drawn only where it is on screen, so it stays sharp however large it is. A kept picture is capped at six times
  the frame's pixels, so a very large still plane can soften up close. With n slots in a composition the player uses at most n + 1
  canvases for its vector layers, dealing them out again as the camera reorders them.
- Not there: depth of field, motion blur in live playback (`--video` has it), lights, 3D motion paths (z eases on its own), orthographic cameras,
  layers that turn to face the camera.
- `npm run check:3d` compares the camera maths with lottie-web's HTML renderer and checks slot placement.

## Property overrides

Drive any property from outside, for example from a slider:

```tsx
<PlayerProvider data={bytes} overrides={{
  'Orbiter 1': {                                   // layer id, or name
    'transform.opacity': opacity,                   // a value...
    'shapes/#0/#1.color': '#ff8a3d',                // a color string or [r, g, b]
  },
  'Parent Null': {
    'transform.rotation': (base, { frame, time }) => base + spin,   // ...or a function of what it would have been
  },
}}>
```

Paths: `transform.position | anchor | scale | rotation | opacity | skew`, `timeRemap`,
`shapes/<segment>/<segment>.<field>` (`color`, `opacity`, `size`, `position`, `path`, `width`, ...),
`shapes/<segment>.transform.<field>`, `shapes/<segment>.dashes/#n.value`, `masks/<segment>.<field>`, `effects/<segment>/<segment>.scalar`,
`filters/#n.<field>` (`blurriness`, `distance`, ...) and `text.text | size | fill | stroke | ...`. A segment is `#n` or a name. The same prop exists on
the core player (`createPlayer(canvas, bytes, { overrides })`, `player.setOverrides(...)`,
`player.read(layer, path)`). The value a property has is: keyframes, then its expression, then its
override. Changing `overrides` redraws without rebuilding anything.

Not supported (the converter drops them and reports each through `onUnsupported`): layer effects other than Gaussian Blur and Drop Shadow (their controls are kept for expressions), layer styles, video layers, and expressions on source text, gradient colors and zig zag point type. Lights and depth of field are dropped; 3D layers and cameras import (see 3D layers and cameras).

## Formats and numbers

| Extension | What | Lottie equivalent |
|---|---|---|
| `.ygga` | text you write and read: JSON with friendly values (`parseYgga`, `stringifyYgga`, `npx ygga --text`) | `.json` |
| `.yggab` | FlatBuffers binary | none (zero-copy, uncompressed) |
| `.yggabz` | `.yggab` in gzip (`deflate` / `inflate` / `decode` in the library, `npx ygga --z`) | `.lottie` (dotLottie, zipped JSON) |

Compared like for like (`bench/size.ts`, `bench/parse.ts`; corpus: the 11 real After Effects
exports in lottie-web's `test/animations`, 10 MB of JSON, up to 96 layers; Lottie JSON minified):

- **Text:** `.ygga` is 0.56x the size of the Lottie `.json` in total (0.47x to 1.15x per file).
- **Binary:** `.yggabz` is 0.56x the size of `.lottie` in total, and 0.45x to 0.55x on the three
  largest files. It is smaller on 5 of 11 files and larger on the small ones (1.05x to 1.27x, a few KB
  each). Raw `.yggab` is about 1.7x `.lottie`; compare it after gzip or brotli, not as stored.
- **Player:** the files are smaller, the player isn't. `createPlayer` with FlatBuffers is 70 KB minified and gzipped.
  lottie-web's canvas build is 66 KB, and its light build (svg only, no expressions) 46 KB.
- **Brotli at transfer:** `.yggab` compresses to 0.79x of the brotli'd Lottie JSON in total (smaller on
  4 of 11 files, 0.65x on the largest).
- **How paths are stored:** path coordinates are rounded to 1/64 of a unit on import (an error of at
  most 0.008) and written as 16-bit steps from the previous vertex; float32 coordinates carry noise that
  no compressor can remove, and this one change took the whole corpus from 0.88x to 0.56x of `.lottie`.
  Paths that don't fit stay float32. Ids (`uid`) are not written unless a tool assigns them.

Render time against lottie-web's canvas renderer (`bench/render.mjs`; headless Chromium, 1x, each
composition at its own size; the file with randomized text is left out of the totals because
lottie-web draws things we do not). **The result depends on where the canvas draws**, so both are given.

On the GPU canvas (`FLUSH=gpu`, what browsers normally use; AMD RX 5700 XT, three runs):

Medians of three runs, measured 2026-12-07.

- **Real files, load (bytes to first frame):** 2.6x faster in total (2.0x on the seven below).
- **Real files, frame time: level where the comparison is fair.** The total is 0.97x of lottie-web's speed, but on
  two files its canvas renderer does not draw the same picture as its own SVG renderer: `monster` (wrong on all 36
  frames checked, much of the character missing) and `navidad` (30 of 36). Skipping that work makes it faster. On
  the seven files where both players match the SVG renderer on every frame (`adrock`, `bacon`, `bodymovin`,
  `dalek`, `lights`, `ripple`, `starfish`) the total is level (1.03x). `monster` is still the slowest for us
  (about 0.7x).
- **Generated heavy scenes** (`bench/generate-heavy.ts`): up to 2.3x faster per frame on morphing paths, 1.3x to
  1.4x on moving shapes, level on gradients and large fills. First frame 3.5x faster in total, 4x on thousands of
  moving shapes. The home page of the site has the table.

The CPU canvas numbers below are older (before the change that draws the first frame once).

On the CPU canvas (the default of the script, which reads a pixel from the canvas under test):

- **Load (bytes to first frame):** 2.2x faster in total (349 ms against 157 ms for the 7 comparable files).
- **Frame time:** 1.9x faster in total (216 ms against 113 ms). `bm_ronda` 9x, `monster` 2x, `navidad`
  1.3x, `dalek` 1.3x, `bacon` 1.2x; `adrock` is level; `bodymovin` is still slower (2.9 ms against 1.9 ms).
- Pixels: every file above matches lottie-web's SVG renderer (`scripts/compare-file.mjs`), except where noted below.

What the renderer spends its time on is canvas raster work, not JavaScript (about 0.4 ms of a 5 ms
frame). Chromium copies a whole canvas when it is written to after being drawn from, so a surface
costs its full size however little of it is used: compositing a 100x100 box from a 1920x1080 surface
took 6.9 ms, from a 100x100 surface 0.5 ms. So offscreen surfaces (masks, mattes, partial opacity) are
as small as the layer's bounds, and avoided when a layer makes one paint (clip to the outline or use the
alpha directly).

Expression files (`starfish`, `lights`, `ripple`) match lottie-web. Run live, starfish and lights
take about the same frame time as lottie-web and ripple (the heaviest, with `toComp`, path
tracing and trim paths) about 1.1 times; baked, they run at full speed. Expressions compile to functions with
real local variables (no `with`), over layer, comp and property objects built once and read by
frame, so an expression allocates little per frame. `banner` matches except two
randomized text layers. `monster` differs on a few frames near its end (an existing layer-timing
difference, not an expression). `.ygga` parse time is not measured.

## The .ygga format

`.ygga` is the format to write by hand (or have an agent write): JSON, with the schema's own names,
but values written the way you would say them.

```json
{
  "name": "ball", "width": 200, "height": 200, "frameRate": 30, "outPoint": 60,
  "layers": [
    { "type": "null", "name": "mover", "position": [100, 100] },
    {
      "type": "shape", "name": "ball", "parent": "mover", "outPoint": 60,
      "rotation": { "keys": [{ "t": 0, "v": 0, "ease": "easeInOut" }, { "t": 59, "v": 360 }] },
      "shapes": [{ "type": "ellipse", "size": [16, 16] }, { "type": "fill", "color": "#3373f2" }]
    }
  ]
}
```

| Value | Written as |
|---|---|
| scalar | `5`, or `{ "keys": [{ "t": 0, "v": 0, "ease": "easeOut" }, ...] }` |
| vector | `[x, y]`, or `{ "keys": [{ "t": 0, "v": [x, y] }, ...] }` |
| color | `"#3373f2"` (`#rgb`, `#rrggbbaa`), or `[r, g, b, a?]` in 0..1 |
| path | `{ "closed": true, "points": [[x, y], { "p": [x, y], "in": [dx, dy], "out": [dx, dy] }] }`; handles are offsets from the point |
| easing | `linear`, `ease`, `easeIn`, `easeOut`, `easeInOut` or `[outX, outY, inX, inY]` (CSS `cubic-bezier`) |
| shape | `{ "type": "ellipse" \| "rect" \| "path" \| "fill" \| "stroke" \| "group" \| ..., ...fields }` |
| gradient | `"colorStops": [[0, "#f00"], [1, "#00f"]]`, optional `"alphaStops"`, or `"keys"` to animate |

A layer's (and group's, repeater's) transform fields (`position`, `anchor`, `scale`, `rotation`,
`opacity`, `skew`) are written directly on it. Layers are listed top first; `index` defaults to the
position (1-based); `parent` and `matteParent` take an index or a layer name. Everything else is the
schema's camelCase field name (`inPoint`, `blendMode`, `isMatteSource`, ...) and enum values are
their names (`"multiply"`, `"alpha"`).

```bash
npx ygga ball.ygga          # -> ball.yggab
npx ygga --preview ball.ygga  # ball.preview.png: six frames side by side (needs Chrome or Chromium)
npx ygga --video ball.ygga    # ball.mp4, frame by frame (needs Chrome or Chromium and ffmpeg);
                              # --scale=1.5 for 1080p from 720p, --grain for film grain, --crf=20,
                              # --gpu to draw with the graphics card (much faster with 3D layers),
                              # --motion-blur for a 180° shutter (--motion-blur=90 for less),
                              # --keep-grain when the file draws its own grain
npx ygga --check ball.ygga  # every problem, with its path and a "did you mean"; also broken parents,
                            # missing precomps, precomp loops and keyframes out of order
npx ygga --text anim.json   # Lottie (or .yggab) -> readable anim.ygga
```

Agents: the package ships a skill, `skills/ygga/SKILL.md`, that teaches writing, checking, previewing and
building `.ygga`. For Claude Code, copy that folder into `.claude/skills/`.

```ts
import { parseYgga, stringifyYgga, createPlayerFromAnimation } from 'ygg-animation';
const anim = parseYgga(text);                    // throws YggaError: error.issues = [{ path, message }]
createPlayerFromAnimation(canvas, anim, { loop: true });
```

Every sample in `samples/` round-trips (`.yggab` to text to `.yggab`) without loss; that test is what
keeps the syntax complete.

## Development

```bash
npm install              # also builds dist/ and dist-cli/ (the `prepare` script)
npx vitest run           # converter, geometry, keyframe and .ygga tests
npx tsc --noEmit         # typecheck
npm run dev              # comparison harness at http://localhost:5186; drop-a-file viewer at /view.html
npm run compare          # needs `npm run dev`: pixel-compare every sample with lottie-web
npm run storybook        # side-by-side stories at :6006
npm run generate:samples # regenerate samples/ (JSON + .yggab)
```

The harness (`index.html`, `harness/main.ts`) plays any sample next to lottie-web's SVG
renderer and shows the per-pixel difference. `scripts/` has helpers for chasing a
difference: `compare.mjs` (all samples), `shot.mjs` (screenshot one frame), `bisect.mjs`
(each layer on its own), `shot-layer.mjs` (screenshot one layer), `try-json.mjs` (an edited
copy of a sample), `lottie-error.mjs` (lottie-web's swallowed exceptions), `lottie-dom.mjs`
(lottie-web's SVG) and `lottie-pos.mjs` (lottie-web's layer matrices).

`samples/f-*` are the feature samples (one per feature, from
`src/testdata/generate-feature-samples.ts`); the rest are the original set, five of them real
After Effects exports. `samples/showcase/` holds the home page's scenes, which are also the render benchmark.
`samples/motion/` holds motion-graphics pieces (`success`, a confirmation mark; `tiles`, a grid on a staggered
wave) from `src/testdata/generate-motion.ts`: plain shape, trim and colour animation. Drop one on `/view.html`
to watch it, or check a frame against lottie-web with `node scripts/try-json.mjs motion/tiles 60 ""`.

## Reference differences

Three samples differ from lottie-web on purpose; the player follows After Effects:

- `masks`: lottie-web builds an inverted mask from a rectangle in the layer's coordinates
  rather than the composition's, so inversion silently fails for layers placed at negative
  coordinates.
- `f-masks`: lottie-web draws mask expansion as a full-strength stroke, ignoring the mask's
  opacity.
- `f-mattes`: lottie-web's SVG renderer has no inverted luma matte (matte type 4) and draws
  the layer unmatted.

## Format notes

- `schema/animation.fbs` is the source of truth; `src/schema/` is generated (`npm run
  generate:schema`, needs `flatc`).
- The schema only grows by appending fields and enum values, so older `.yggab` files keep
  decoding (`src/__tests__/fixtures/legacy-*.yggab` checks this).
- Gradients are stored in Lottie's raw stop layout (`raw_stops`, `color_stop_count`); files
  from before that store pre-merged `stops`, which the player still reads.
- Static transform values equal to their defaults are stored as absent.
