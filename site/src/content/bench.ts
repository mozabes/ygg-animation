/**
 * Render time against lottie-web's canvas renderer, on the GPU canvas, medians of three runs.
 *   rows:  FLUSH=gpu node bench/render.mjs samples/showcase --frames=36 --passes=9
 *   heavy: npx tsx bench/generate-heavy.ts <dir>; FLUSH=gpu node bench/render.mjs <dir>/720 --frames=24 --passes=4
 * (needs `npm run dev`). Rerun and update when the player changes.
 */
export interface BenchRow {
  file: string;
  layers: number;
  what: string;
  loadLw: number;
  loadYgga: number;
  frameLw: number;
  frameYgga: number;
}

export const bench = {
  note: 'Headless Chromium 158 drawing its canvas on an AMD RX 5700 XT, 1x DPR, median of three runs, same machine, same pictures. Heavy scenes are 1280x720; the others run at their own size. Differences of 20% or less can be run-to-run noise. Your hardware will differ.',
  /** The home page gallery's scenes. */
  rows: [
    { file: 'loader', layers: 4, what: 'trim path ring, eight pulsing dots', loadLw: 8.8, loadYgga: 14.6, frameLw: 0.76, frameYgga: 0.68 },
    { file: 'orbits', layers: 13, what: 'planets and moons on nested parents', loadLw: 5.4, loadYgga: 17.3, frameLw: 0.98, frameYgga: 0.95 },
    { file: 'aurora', layers: 5, what: 'morphing gradient ribbons, blend modes, starfield', loadLw: 20.4, loadYgga: 6.3, frameLw: 1.12, frameYgga: 1.43 },
    { file: 'skyline', layers: 118, what: 'gradients and repeater grids, a few things moving', loadLw: 84.4, loadYgga: 47.0, frameLw: 8.55, frameYgga: 5.28 },
    { file: 'swarm', layers: 361, what: '360 shapes, all moving', loadLw: 39.8, loadYgga: 19.4, frameLw: 6.31, frameYgga: 3.24 },
  ] satisfies BenchRow[],
  /** Generated to be heavy, each stressing one thing. */
  heavy: [
    { file: 'moving shapes', layers: 500, what: 'squares and circles drifting and spinning', loadLw: 48.0, loadYgga: 70.7, frameLw: 9.31, frameYgga: 7.57 },
    { file: 'moving shapes', layers: 2000, what: 'squares and circles drifting and spinning', loadLw: 237.0, loadYgga: 286.3, frameLw: 27.15, frameYgga: 20.07 },
    { file: 'moving shapes', layers: 8000, what: 'squares and circles drifting and spinning', loadLw: 786.9, loadYgga: 1029.1, frameLw: 104.76, frameYgga: 76.45 },
    { file: 'morphing paths', layers: 200, what: 'curved outlines changing shape', loadLw: 30.2, loadYgga: 15.7, frameLw: 7.32, frameYgga: 5.34 },
    { file: 'morphing paths', layers: 1000, what: 'curved outlines changing shape', loadLw: 131.2, loadYgga: 55.4, frameLw: 24.09, frameYgga: 12.17 },
    { file: 'gradients', layers: 200, what: 'gradient fills with strokes', loadLw: 56.0, loadYgga: 128.1, frameLw: 10.81, frameYgga: 11.35 },
    { file: 'gradients', layers: 1000, what: 'gradient fills with strokes', loadLw: 178.2, loadYgga: 235.6, frameLw: 50.2, frameYgga: 49.13 },
    { file: 'large overlaps', layers: 100, what: 'big translucent circles', loadLw: 10.5, loadYgga: 17.7, frameLw: 4.39, frameYgga: 4.32 },
    { file: 'large overlaps', layers: 400, what: 'big translucent circles', loadLw: 40.4, loadYgga: 75.8, frameLw: 9.29, frameYgga: 8.24 },
  ] satisfies BenchRow[],
};

const all = [...bench.rows, ...bench.heavy];

export const stats = {
  maxFrame: Math.max(...all.map((r) => r.frameLw / r.frameYgga)),
};
