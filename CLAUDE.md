# ygg-animation — Claude Code context

Vector animation format (`.ygganim`, FlatBuffers), Lottie → ygganim converter, Canvas 2D
player. Read `README.md` first: it lists what works and the open work (no `src/index.ts`
yet, Storybook deps out of sync).

## Rules

- **`schema/animation.fbs` is the source of truth.** `src/schema/` is `flatc` output
  (`npm run generate:schema`, needs `flatc` on PATH). Never edit it by hand; change the
  schema and regenerate.
- **Keep the format portable.** The ygg graphics packages are written for a planned Rust
  port (see `../ygg-games/CLAUDE.md`). The `.fbs` must stay readable by Rust `flatc`
  output, and TS concept names stay 1:1 with their eventual Rust equivalents (`Animation`,
  `Layer`, `Shape`, `ScalarValue`, …). Don't add TS-only encodings.
- **Schema evolution:** FlatBuffers rules apply. Only append fields to tables, never reorder
  or delete them (deprecate instead), and never renumber enums. Existing `.ygganim` files
  in `samples/` must keep decoding.
- After a schema change: `npm run generate:samples` (rewrites both the `.json` and `.ygganim`
  samples), then `npx vitest run`.

## Layout

- `src/convert/lottie-converter.ts`: Lottie JSON (`ty`-tagged shapes, `ks` transforms,
  keyframe arrays) → `AnimationT` object tree → packed bytes. Unsupported Lottie shape types
  return null and are dropped (see the `switch` near line 300).
- `src/player/player.ts`: unpacks to the object API once, then draws layers back to front
  (`renderLayers`, last to first) on a Canvas 2D context. A layer whose predecessor has a
  `matteType` is that layer's matte source, so the pair is drawn together through pooled
  offscreen canvases and the loop skips both.
- `src/player/interpolate.ts`: keyframe sampling; easing is cubic bezier solved by Newton
  steps with a bisection fallback.
- `src/player/PlayerContext.tsx`: React provider and controls; `LottieCanvas` and
  `ComparisonStory` exist only for the side-by-side stories.
- `src/__tests__/`: converter round-trip tests (vitest, node environment).

## Commands

```bash
npm install --legacy-peer-deps
npx vitest run
npx tsc --noEmit
npm run convert -- <lottie.json>...
npm run build:cli && node bin/ygga.js <lottie.json>...   # dist-cli/ is gitignored
```

`npm run build` and `npm run storybook` are currently broken (see README, Open work).
