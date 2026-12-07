/**
 * Render time against lottie-web's canvas renderer (npm run bench:render), medians of three runs on
 * the scenes in samples/showcase (made for this site; `npx tsx src/testdata/generate-showcase.ts`).
 * Rerun and update when the player changes.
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
  note: 'Headless Chromium 158 with software rendering, 36 frames x 8 passes at 1x DPR, median of three runs, same machine, same pictures. Software rendering is the least favourable case for layer caching; on a GPU the cache costs less.',
  rows: [
    { file: 'loader', layers: 4, what: 'trim path ring, eight pulsing dots', loadLw: 6.9, loadYgga: 2.6, frameLw: 0.16, frameYgga: 0.16 },
    { file: 'orbits', layers: 13, what: 'planets and moons on nested parents', loadLw: 4.1, loadYgga: 5.1, frameLw: 0.3, frameYgga: 0.29 },
    { file: 'aurora', layers: 5, what: 'morphing gradient ribbons, blend modes, starfield', loadLw: 16.6, loadYgga: 6.2, frameLw: 1.33, frameYgga: 1.21 },
    { file: 'skyline', layers: 118, what: 'gradients and repeater grids, a few things moving', loadLw: 74.2, loadYgga: 64.2, frameLw: 6.55, frameYgga: 6.09 },
    { file: 'swarm', layers: 361, what: '360 shapes, all moving', loadLw: 37.6, loadYgga: 23.1, frameLw: 4.48, frameYgga: 2.24 },
  ] satisfies BenchRow[],
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export const stats = {
  loadMedian: median(bench.rows.map((r) => r.loadLw / r.loadYgga)),
  frameMedian: median(bench.rows.map((r) => r.frameLw / r.frameYgga)),
  maxFrame: Math.max(...bench.rows.map((r) => r.frameLw / r.frameYgga)),
  maxLoad: Math.max(...bench.rows.map((r) => r.loadLw / r.loadYgga)),
};
