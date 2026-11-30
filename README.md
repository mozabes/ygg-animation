# ygg-animation

A compact binary format for vector animation (`.ygganim`, FlatBuffers), a converter from
Lottie JSON, and a Canvas 2D player with a React wrapper. Roughly: Lottie's feature set in
about 40% of the bytes, with a schema that a planned Rust port can read unchanged.

Lives at `~/Yggdrasil/Projects/ygg-animation`, private repo [mozabes/ygg-animation](https://github.com/mozabes/ygg-animation). Status: paused, and
the library entry point isn't written yet (see [Open work](#open-work)).

## What's here

| Part | Path | Notes |
|---|---|---|
| Schema | `schema/animation.fbs` | Source of truth. Root `Animation`, file identifier `YGGA`, extension `.ygganim`. |
| Generated TS | `src/schema/` | `flatc` output, object API. Never hand-edit; regenerate. |
| Converter | `src/convert/lottie-converter.ts` | `convertLottieToYgganim(json): Uint8Array` |
| CLI | `src/convert/cli.ts`, `bin/ygga.js` | Converts Lottie files and prints a size table |
| Player | `src/player/player.ts` | `createPlayer(canvas, bytes)`: play / pause / stop / seek / speed, on Canvas 2D |
| Interpolation | `src/player/interpolate.ts` | Cubic-bezier easing, scalar / vector / colour keyframes |
| React | `src/player/PlayerContext.tsx` | `PlayerProvider`, `YggCanvas`, `PlayerControls`, plus story-only helpers |
| Samples | `samples/` | 15 Lottie files, each with its converted `.ygganim` |

Rendered: shape, solid, null and nested precomp layers (with per-layer in/out points); groups,
rect, ellipse, path, fill, stroke, linear and radial gradient fill/stroke, transforms; masks;
alpha and luma mattes; blend modes. Trim paths are approximated with a line dash.

Stored in the format but **not yet applied by the player**: layer parenting (`parent_index`),
layer start-time offsets (`start_time`) and precomp time remap (`time_remap`). The converter
also drops hold keyframes, per-axis easing (it keeps only the first axis), motion-path
tangents (positions move in straight lines), stroke dashes, repeaters, polystars, rounded
corners, merge paths, text, images, effects and expressions.

## Setup

```bash
npm install --legacy-peer-deps   # see Open work: the Storybook packages disagree on versions
npx vitest run                   # 38 converter tests
npx tsc --noEmit                 # typecheck
```

`flatc` (FlatBuffers compiler) must be on `PATH` to regenerate the schema bindings.

## Using it

Convert Lottie JSON to `.ygganim` (writes next to each input):

```bash
npm run convert -- path/to/anim.json [more.json ...]
# or, after npm run build:cli:
node bin/ygga.js path/to/anim.json
```

Play one:

```ts
import { createPlayer } from './src/player/player';

const bytes = new Uint8Array(await (await fetch('/anim.ygganim')).arrayBuffer());
const player = createPlayer(canvas, bytes);
player.play();
player.seek(30);
player.onFrame = (f) => console.log(f, '/', player.totalFrames);
```

Changing the format:

```bash
# edit schema/animation.fbs, then:
npm run generate:schema    # regenerate src/schema/
npm run generate:samples   # rebuild samples/*.json and *.ygganim from src/testdata/generate-samples.ts
npx vitest run
```

## Open work

- **No library entry.** `vite.config.ts` and `package.json` point at `src/index.ts`, which
  doesn't exist, so `npm run build` fails and the package can't be consumed yet.
  It should probably export the player, the converter and the schema types.
- **Storybook doesn't start.** `@storybook/experimental-addon-test` resolves to 8.6.14 against
  8.6.18 for the rest, so `npm install` fails on peer deps, and with `--legacy-peer-deps` the
  addon is missing its own dependencies. Pin all `@storybook/*` and `storybook` to one
  version and regenerate the lockfile. The stories (`src/player/*.stories.tsx`) render each
  sample beside lottie-web for comparison.
- **Stale peer dependency.** `canvaskit-wasm` is listed as a required peer, but the player
  draws with Canvas 2D and never imports it.
- **`npm run dev` has nothing to serve.** There's no `index.html`; Storybook is the dev surface.
- **Consumers.** mandelbulb lists it as a `file:` dependency but doesn't import it. It's a
  vector-animation format, not a general parameter-keyframe system, so mandelbulb's camera
  keyframes live in mandelbulb.
