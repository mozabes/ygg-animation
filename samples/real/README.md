# Real-world samples

Eleven After Effects exports, copied unmodified from the `test/animations` folder of
[airbnb/lottie-web](https://github.com/airbnb/lottie-web) (MIT licensed), plus the `.yggab` each one
converts to (`npx tsx src/convert/cli.ts samples/real/*.json`).

They are the corpus for `npm run bench:size`, `bench:parse` and `bench:render`, and the stories under
"Player / Real-world" in Storybook. They are kept in this folder, not in `samples/`, so the pixel
comparison harness (which reads `samples/*.json`) does not load them.

To check one against lottie-web's SVG renderer: `node scripts/compare-file.mjs samples/real/<name>.json`
(needs `npm run dev`). `starfish`, `lights` and `ripple` use expressions, which ygg does not evaluate yet. `banner` uses
text layers and matches except two randomized ones (lottie-web uses `Math.random` there).
