/**
 * Render time against lottie-web's canvas renderer (npm run bench:render), copied from a run, for
 * the files that draw the same picture in both. Rerun and update when the player changes.
 */
export const bench = {
  note: 'Headless Chromium 158, 24 frames x 3 passes at 1x DPR, same machine, same pictures. Source files are After Effects exports from lottie-web\'s test animations.',
  rows: [
    { file: 'adrock', loadLw: 26.3, loadYgga: 7.2, frameLw: 0.32, frameYgga: 0.3 },
    { file: 'bacon', loadLw: 31.5, loadYgga: 41.1, frameLw: 1.25, frameYgga: 1.01 },
    { file: 'bm_ronda', loadLw: 128.4, loadYgga: 15.3, frameLw: 60.94, frameYgga: 4.11 },
    { file: 'bodymovin', loadLw: 40.2, loadYgga: 14.5, frameLw: 2.19, frameYgga: 3.18 },
    { file: 'dalek', loadLw: 8.1, loadYgga: 3.3, frameLw: 0.8, frameYgga: 0.83 },
    { file: 'lights', loadLw: 5.7, loadYgga: 5.0, frameLw: 0.23, frameYgga: 0.22, note: 'live expressions' },
    { file: 'monster', loadLw: 77.1, loadYgga: 40.5, frameLw: 64.8, frameYgga: 41.11 },
    { file: 'ripple', loadLw: 27.4, loadYgga: 27.0, frameLw: 2.23, frameYgga: 2.67, note: 'live expressions' },
    { file: 'starfish', loadLw: 5.5, loadYgga: 3.0, frameLw: 0.28, frameYgga: 0.23, note: 'live expressions' },
  ],
};

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

export const stats = {
  loadMedian: median(bench.rows.map((r) => r.loadLw / r.loadYgga)),
  frameMedian: median(bench.rows.map((r) => r.frameLw / r.frameYgga)),
  maxFrame: Math.max(...bench.rows.map((r) => r.frameLw / r.frameYgga)),
};
