# ygg-animation — agent guide

Vector animation format (`.yggab`, FlatBuffers), Lottie → ygga converter, Canvas 2D
player, UI framework bindings. Read `README.md` for what's supported and how to run things.

## The reference is lottie-web

Behavior is defined by lottie-web (in `node_modules/lottie-web/build/player/lottie.js`), with
After Effects semantics where lottie-web is wrong. When changing rendering or conversion:

1. Find the matching code in lottie-web and follow it (shape outlines, keyframe rules,
   transform order, trim / round corners / repeater, style stacking, mattes).
2. Add or extend a sample in `src/testdata/generate-feature-samples.ts`.
3. `npm run dev`, then `npm run compare` must exit 0. A new difference is a bug until proven
   otherwise: bisect it (`scripts/bisect.mjs`, `scripts/try-json.mjs`) and compare numbers
   (`scripts/lottie-pos.mjs`). Edge anti-aliasing (< ~1% of pixels) is noise; anything else
   was a real bug every time so far (e.g. motion-path tangents).
4. `npm run golden` must pass too; if a change to the picture is intended, `--update` and review the PNG diff.
5. Only add to `KNOWN` in `scripts/compare.mjs` with lottie-web's source as evidence.

Lottie JSON quirks worth knowing: a keyframe's `to` and `ti` both belong to the segment that
starts at that keyframe; lottie-web needs `nm` and `ix` on stroke dash entries or it silently
builds nothing; lottie-web bakes the page URL into mask references (the harness uses a query
string, never a hash, and sets it before loading).

## Rules

- **`schema/animation.fbs` is the source of truth.** `src/schema/` is `flatc` output
  (`npm run generate:schema`). Never hand-edit it.
- **The schema may change freely until it is announced as frozen** (nothing outside this repo reads
  it). Any change that moves bytes means regenerating every binary: `npm run generate:samples`,
  `npx tsx src/convert/cli.ts samples/real/*.json samples/gradients.json samples/masks.json
  samples/precomps.json samples/shapes.json samples/trim-path.json`, then `npm run golden` (pictures must
  not change). A schema change is described for other runtimes as a prompt, not a migrator.
  The Rust reader is generated from the same file: after a schema change run `scripts/generate.sh` in
  `../ygg-animation-rs` and `cargo test --release` there.
  Exception, on purpose (2026-12-09): `samples/real/` adrock, bacon, banner, bm_ronda and bodymovin `.yggab` are
  older conversions. Converting them again keeps their merge paths, so they need `Feature.Shaping`: the Rust runtime
  would refuse them and the bench numbers would move. Leave those five until that is a decision. (None of them uses
  mask expressions, which need the mask names newer conversions carry.)
- **Portable names.** The format and concept names stay 1:1 with the Rust port, `ygg-animation-rs` (see
  `../ygg-games/CLAUDE.md`). No TS-only encodings.
- Library entry points are `src/index.ts`, `react.ts`, `element.ts`, `vue.ts`, `svelte.ts` and `solid.ts` (Solid 2).
  The element, Vue, Svelte and Solid share `src/controller.ts`: put behavior there, then `npm run build &&
  npm run check:bindings`. lottie-web is a dev dependency:
  never import it outside `src/player/story-helpers.tsx` and `harness/`.

## Layout

- `src/convert/lottie-converter.ts`: Lottie JSON → object tree (`convertLottie`) → bytes
  (`packAnimation`). Resolves keyframe values (including the legacy `s` / `e` format), holds,
  per-axis easing, motion-path tangents, raw gradient stops, embedded images. Stores
  default-valued static transform props as absent.
- `src/layers.ts`: a layer's content is a union (`shapeLayer`, `solidLayer`, `imageLayer`, `precompLayer`,
  `textLayer`, `nullLayer`, `slotLayer`); `shapesOf`, `precompOf`... read it, `drawnMasks` skips masks set to none. Precomp
  and image layers refer to `Animation.precomps` / `images` by index; `.ygga` writes the id (`refId`).
- `src/format.ts`: `finalizeAnimation` (format version, required features), `checkSupported`, `quantizePaths`
  (path coordinates to 1/64, done on import and bake) and `assignUids` (not called by producers: uids cost ~10% of a
  compressed file and nothing reads them).
- `src/pathcodec.ts`: the binary stores a path as 16-bit steps in 1/64 units (`packed`, `originX/Y`) when that is
  lossless, else as float32 `vertices`; the object tree always has `vertices`. Size changes are judged on
  *compressed* bytes (`npm run bench:size`), never raw: float32 noise doesn't compress.
- `src/ygga/`: the `.ygga` text format. `spec.ts` is a table of the schema's tables (also the source of the
  site's reference), `ygga.ts` reads and writes it, `validate.ts` checks references and keyframes.
- `src/player/properties.ts`: keyframe evaluation (lottie-web's interpolateValue semantics).
- `src/player/modifiers.ts`: zig zag, offset path, pucker & bloat (ported from lottie-web, quirks included) and
  twist. `boolean.ts`: merge paths on flattened polygons. Twist, merge paths and mask feather have no reference.
- `skills/ygga/SKILL.md` ships in the package; keep it true when the format or `ygga` changes.
  `src/convert/preview.ts` is `ygga --preview` (needs `npm run build` and an installed Chrome); `video.ts` is
  `ygga --video` (the same, plus ffmpeg): the page seeks each frame and posts it as PNG, piped to ffmpeg in order.
- `src/player/geometry.ts`: Lottie's rect / ellipse / star outlines, exact bezier arc length
  and splitting (Gauss-Legendre), trim paths, round corners.
- `src/player/render.ts`: the frame renderer. Shapes: bottom-up walk; styles collect the shapes
  above them; modifiers apply top-down; styles draw bottom-up in their own group's space.
  Layers: parenting, timing, masks, mattes, isolation, precomps, solids, images.
- `src/player/player.ts`: playback (DPR, fit, loop, segments, direction, events). It puts expression and override values
  in the animation only while drawing or reading (`Bindings.use`), because players may share one; don't read driven values outside it.
- `src/player/stage.ts`: slot layers. Given an element, the player cuts compositions at each slot into canvases
  and boxes, with a group for each precomp that has a slot inside. `npm run build && npm run check:slots` after
  touching it or `YggStage`; `check:bindings` fills slots from the element, React, Vue, Solid and Svelte.
- `src/player/audio.ts`: sound. Audio layers become cues on the root timeline; `AudioTrack` keeps them in step with the
  playhead, `mixAudio` renders them for `--video`. `npm run build && npm run build:cli && npm run check:audio`.
- `src/player/gpu.ts`: GPU slots (the app's WebGPU drawing) and `shaderSlot`. `npm run build && npm run check:gpu`.
  The library has no WebGPU type dependency: public types borrow the app's.
- `src/player/space.ts`: 3D layers and cameras (lottie-web's HTML renderer's maths). `warp.ts`: WebGL2 perspective
  warp for tilted layers. `npm run build && npm run check:3d` after touching either.
- `src/player/text.ts`: text layers (layout, animators). `bindings.ts`: property slots, overrides.
  `expressions.ts`: AE expression runtime. `bake.ts`: expressions to keyframes.
  `analysis.ts`: static-layer analysis; `render.ts` `drawCached` uses it to check a `cache` mark still holds.
  `render.ts` `shapesAt` keeps the built shapes (outlines, `Path2D`s, paints) of a layer whose shapes hold still, from
  its second draw on, until that layer's own bindings change (`Bindings.versionOf`). That is geometry, not pictures.
  The player caches pictures only of layers marked by `ygga --optimize` (`src/ygga/optimize.ts`, which holds the cost model).
  `images.ts`: image assets (embedded, external, replaced at run time, shrunk copies).
- `src/player/filters.ts`: layer filters (Gaussian blur, drop shadow), applied by `flatten` in render.ts after masks and
  before the matte. Reference is lottie-web's svg renderer (the harness widens its filter region, whose default cuts
  shadows off at the layer's box). The Rust runtime draws them too (CPU and GPU).
- `src/player/matrix.ts`: canvas-convention 2D matrix.
- `samples/showcase/`: our own scenes (loader, orbits, aurora, skyline, swarm), generated by
  `src/testdata/generate-showcase.ts`. They are the home page's gallery and the `bench:render` corpus; the site's
  numbers (`site/src/content/bench.ts`) are medians of three runs of it. `samples/real/` is the corpus for size and parse benches.
- `samples/motion/`: motion-graphics pieces (success, tiles, toggle, morph) from `src/testdata/generate-motion.ts`: plain shape,
  trim and colour animation whose quality is in the timing. Not part of the bench corpus. Check one against lottie-web
  with `node scripts/try-json.mjs motion/<name> <frame> ""` (dev server running).
- Benchmark traps: `getImageData` on the canvas being timed moves Chromium to its CPU canvas (use `FLUSH=gpu`);
  never set JSON parsing against binary decode; Rust numbers live only in the Rust README.
- Nothing is measured or decided at run time. What to cache is a `cache` mark written by `ygga --optimize`; its cost
  constants (`COST` in `src/ygga/optimize.ts`) are numbers committed after `npm run bench:calibrate` (offline, on the
  hardware that matters).
- `harness/` + `index.html`: the comparison page `npm run dev` serves (port 5186). `view.html` (`harness/view.ts`) is a
  viewer: drop or open a .ygga / .yggab / .yggabz / Lottie .json; with a file handle (Chromium) it reloads on save.

## Commands

```bash
npm install
npx vitest run
npx tsc --noEmit
npm run build && npm run build:cli
npm run dev          # harness :5186; viewer at :5186/view.html
npm run compare      # with dev running
npm run golden       # with dev running: player output vs golden/*.png; `node scripts/golden.mjs --update` after an intended change
npm run storybook    # :6006
npm run check:player     # after npm run build and build:cli: playback, pixels, React mounting and the ygga command
npm run check:audio      # after npm run build and build:cli: what is heard, live and in the MP4 (needs ffmpeg)
npm run check:bindings   # after npm run build: element, React, Vue, Svelte, Solid in a real browser (NO_GPU=1 without WebGPU)
npm run check:slots      # after npm run build: slot placement, order, clicks and React state in a real browser
npm run check:gpu        # after npm run build: GPU slots in a browser with WebGPU
npm run check:3d         # after npm run build: cameras against lottie-web, 3D slots, depth order
npm run generate:samples
npm run bench:calibrate  # with dev running: the blit numbers for COST in src/ygga/optimize.ts
FLUSH=gpu npm run bench:render   # with dev running: against lottie-web on the GPU canvas (the site's numbers)
npx tsx bench/generate-heavy.ts <dir>   # heavy scenes; then FLUSH=gpu node bench/render.mjs <dir>/720
```

`npm run lint` is oxlint. Uses npm (not Yarn). Storybook packages are pinned to one exact version; keep them in step.
