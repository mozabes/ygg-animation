/**
 * Render time against lottie-web's canvas renderer (npm run bench:render), copied from a run.
 * Headless Chromium 158, one Linux machine, 24 frames x 3 passes, 1x DPR. Rerun and update when
 * the player changes.
 */
export const bench = {
  note:
    'One machine, headless Chromium 158, 24 frames x 3 passes; run-to-run noise is around 15%. Banner and navidad are not like for like (the pictures differ at the sampled frames), so read them as informational. Median over the other nine files: frames 1.07×, load 1.9×.',
  rows: [
    { file: 'adrock', loadLw: 26.3, loadYgga: 7.2, frameLw: 0.32, frameYgga: 0.3 },
    { file: 'bacon', loadLw: 31.5, loadYgga: 41.1, frameLw: 1.25, frameYgga: 1.01 },
    { file: 'banner', loadLw: 25.9, loadYgga: 7.2, frameLw: 0.75, frameYgga: 1.45, note: 'randomized text: pictures differ' },
    { file: 'bm_ronda', loadLw: 128.4, loadYgga: 15.3, frameLw: 60.94, frameYgga: 4.11 },
    { file: 'bodymovin', loadLw: 40.2, loadYgga: 14.5, frameLw: 2.19, frameYgga: 3.18 },
    { file: 'dalek', loadLw: 8.1, loadYgga: 3.3, frameLw: 0.8, frameYgga: 0.83 },
    { file: 'lights', loadLw: 5.7, loadYgga: 5.0, frameLw: 0.23, frameYgga: 0.22, note: 'expressions, live' },
    { file: 'monster', loadLw: 77.1, loadYgga: 40.5, frameLw: 64.8, frameYgga: 41.11 },
    { file: 'navidad', loadLw: 62.8, loadYgga: 39.8, frameLw: 93.88, frameYgga: 71.44, note: 'pictures differ at the sampled frames' },
    { file: 'ripple', loadLw: 27.4, loadYgga: 27.0, frameLw: 2.23, frameYgga: 2.67, note: 'expressions, live' },
    { file: 'starfish', loadLw: 5.5, loadYgga: 3.0, frameLw: 0.28, frameYgga: 0.23, note: 'expressions, live' },
  ],
};
