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
  note: 'Headless Chromium 158 drawing its canvas on an AMD RX 5700 XT, 1x DPR, median of three runs, same machine, same pictures. Heavy scenes are 1280x720; the others run at their own size. Differences of 20% or less can be run-to-run noise, and load times under 30 ms swing much more than that. Your hardware will differ.',
  /** The home page gallery's scenes. */
  rows: [
    { file: 'loader', layers: 4, what: 'trim path ring, eight pulsing dots', loadLw: 10.0, loadYgga: 14.1, frameLw: 1.26, frameYgga: 1.28 },
    { file: 'orbits', layers: 13, what: 'planets and moons on nested parents', loadLw: 7.9, loadYgga: 3.2, frameLw: 1.4, frameYgga: 1.42 },
    { file: 'aurora', layers: 5, what: 'morphing gradient ribbons, blend modes, starfield', loadLw: 29.0, loadYgga: 22.1, frameLw: 2.18, frameYgga: 2.03 },
    { file: 'skyline', layers: 118, what: 'gradients and repeater grids, a few things moving', loadLw: 94.6, loadYgga: 16.8, frameLw: 10.72, frameYgga: 6.31 },
    { file: 'swarm', layers: 361, what: '360 shapes, all moving', loadLw: 43.9, loadYgga: 12.2, frameLw: 8.17, frameYgga: 5.02 },
  ] satisfies BenchRow[],
  /** Generated to be heavy, each stressing one thing. */
  heavy: [
    { file: 'moving shapes', layers: 500, what: 'squares and circles drifting and spinning', loadLw: 44.3, loadYgga: 15.7, frameLw: 13.37, frameYgga: 9.84 },
    { file: 'moving shapes', layers: 2000, what: 'squares and circles drifting and spinning', loadLw: 225.2, loadYgga: 53.9, frameLw: 33.58, frameYgga: 23.24 },
    { file: 'moving shapes', layers: 8000, what: 'squares and circles drifting and spinning', loadLw: 844.4, loadYgga: 192.6, frameLw: 109.5, frameYgga: 82.44 },
    { file: 'morphing paths', layers: 200, what: 'curved outlines changing shape', loadLw: 32.8, loadYgga: 14.1, frameLw: 10.15, frameYgga: 7.64 },
    { file: 'morphing paths', layers: 1000, what: 'curved outlines changing shape', loadLw: 126.2, loadYgga: 39.9, frameLw: 32.25, frameYgga: 13.89 },
    { file: 'gradients', layers: 200, what: 'gradient fills with strokes', loadLw: 63.8, loadYgga: 20.5, frameLw: 13.39, frameYgga: 13.65 },
    { file: 'gradients', layers: 1000, what: 'gradient fills with strokes', loadLw: 206.4, loadYgga: 89.7, frameLw: 56.77, frameYgga: 45.89 },
    { file: 'large overlaps', layers: 100, what: 'big translucent circles', loadLw: 13.0, loadYgga: 7.1, frameLw: 5.55, frameYgga: 6.48 },
    { file: 'large overlaps', layers: 400, what: 'big translucent circles', loadLw: 31.2, loadYgga: 21.9, frameLw: 10.05, frameYgga: 8.67 },
  ] satisfies BenchRow[],
};

const all = [...bench.rows, ...bench.heavy];

export const stats = {
  maxFrame: Math.max(...all.map((r) => r.frameLw / r.frameYgga)),
};
