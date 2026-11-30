# ygg-animation

A compact binary format for vector animation (`.ygganim`, FlatBuffers), a converter from
Lottie JSON, and a Canvas 2D player with React bindings. Converted files are typically 40–60%
of the size of the Lottie JSON, and the schema can be read unchanged by a planned Rust port.

The player is checked frame by frame against lottie-web, the reference Lottie player
(`npm run compare`). Every sample matches it to within edge anti-aliasing, except three
cases where lottie-web itself is wrong (see [Reference differences](#reference-differences)).

Lives at `~/Yggdrasil/Projects/ygg-animation`, private repo
[mozabes/ygg-animation](https://github.com/mozabes/ygg-animation).

## Install and use

```bash
npm install
npm run build        # dist/ (library + types)
npm run build:cli    # dist-cli/ (the ygga converter)
```

Convert Lottie JSON (writes `<name>.ygganim` next to each file; images that aren't embedded
are read from beside the JSON):

```bash
node bin/ygga.js path/to/anim.json [more.json ...]
```

Play it:

```ts
import { createPlayer } from 'ygg-animation';

const bytes = new Uint8Array(await (await fetch('/anim.ygganim')).arrayBuffer());
const player = createPlayer(canvas, bytes, { autoplay: true, loop: true });
player.onComplete = () => console.log('done');
player.setSegment([30, 90]);
player.seek(45);
```

Options: `autoplay`, `loop` (true, false or a play count), `speed`, `direction` (1 / -1),
`segment`, `fit` (`contain` / `cover` / `fill` / `none`), `dpr`, `subframes`. The canvas is
drawn at the display's pixel ratio and redrawn when its size changes. `player.ready` resolves
once embedded images have decoded.

React:

```tsx
import { PlayerProvider, YggCanvas, PlayerControls } from 'ygg-animation/react';

<PlayerProvider data={bytes} options={{ loop: true }}>
  <YggCanvas style={{ width: 400, height: 400 }} />
  <PlayerControls />
</PlayerProvider>;
```

Convert in code (works in the browser too):

```ts
import { convertLottieToYgganim } from 'ygg-animation';
const bytes = convertLottieToYgganim(json, { onUnsupported: (f) => console.warn('dropped', f) });
```

## What it plays

| Area | Supported |
|---|---|
| Layers | shape, solid, image (embedded), null, precomp (nested), with parenting, in / out points, hidden layers as parents |
| Time | precomp time remap, time stretch, start offset |
| Transforms | anchor, position (including separated x / y), scale, rotation, skew + skew axis, opacity, auto-orient along the motion path |
| Keyframes | bezier easing, per-axis easing, hold keyframes, motion paths (constant speed along the curve), the legacy `s` / `e` keyframe format |
| Shapes | rectangle (with roundness and direction), ellipse, path, star, polygon |
| Styles | fill, stroke (caps, joins, miter, dashes with animated offset), linear and radial gradients (opacity stops, radial highlight, animated stops), fill rules |
| Modifiers | trim paths (exact, simultaneous or individually, with offset), round corners, repeater (copies, offset, transform, opacity, above / below) |
| Masks | add, subtract, intersect, difference; inverted; opacity; expansion |
| Mattes | alpha, inverted alpha, luma, inverted luma; matte source by index (`tp`) or the layer above |
| Compositing | blend modes; layers with masks, mattes or partial opacity are composited in isolation, as After Effects does |

Fills and strokes follow Lottie's stacking rules: a style applies to every shape above it in
its group (and nested groups), styles draw bottom-up, and a stroke keeps its group's scale
rather than the scale of nested groups.

Not supported (the converter drops them and reports each through `onUnsupported`): text
layers (kept for timing and parenting, not drawn), layer effects, expressions, merge paths,
pucker & bloat, zig zag, offset path, twist, mask feather, and 3D (3D layers play flattened).

## Development

```bash
npx vitest run           # converter, geometry and keyframe tests (64)
npx tsc --noEmit         # typecheck
npm run dev              # comparison harness at http://localhost:5186
npm run compare          # needs `npm run dev`: pixel-compare every sample with lottie-web
npm run storybook        # side-by-side stories at :6006
npm run generate:samples # regenerate samples/ (JSON + .ygganim)
```

The harness (`index.html`, `harness/main.ts`) plays any sample next to lottie-web's SVG
renderer and shows the per-pixel difference. `scripts/` has helpers for chasing a
difference: `compare.mjs` (all samples), `shot.mjs` (screenshot one frame), `bisect.mjs`
(each layer on its own), `shot-layer.mjs` (screenshot one layer), `try-json.mjs` (an edited
copy of a sample), `lottie-error.mjs` (lottie-web's swallowed exceptions), `lottie-dom.mjs`
(lottie-web's SVG) and `lottie-pos.mjs` (lottie-web's layer matrices).

`samples/f-*` are the feature samples (one per feature, from
`src/testdata/generate-feature-samples.ts`); the rest are the original set, five of them real
After Effects exports.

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
- The schema only grows by appending fields and enum values, so older `.ygganim` files keep
  decoding (`src/__tests__/fixtures/legacy-*.ygganim` checks this).
- Gradients are stored in Lottie's raw stop layout (`raw_stops`, `color_stop_count`); files
  from before that store pre-merged `stops`, which the player still reads.
- Static transform values equal to their defaults are stored as absent.
