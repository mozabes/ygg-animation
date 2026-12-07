import { PATH_STEPS } from '../format.js';

/**
 * Snap every Lottie path (`{ v, i, o, c }`) in a generated sample to the grid the importer rounds to
 * (1/64), so comparing a sample with lottie-web tests drawing rather than the importer's rounding
 * (which can flip a whole row of edge anti-aliasing on a tiny canvas).
 */
export function snapPaths<T>(json: T): T {
  const snap = (n: number) => Math.round(n * PATH_STEPS) / PATH_STEPS;
  const visit = (o: unknown) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return void o.forEach(visit);
    const p = o as { v?: unknown; i?: unknown; o?: unknown };
    if (Array.isArray(p.v) && Array.isArray(p.i) && Array.isArray(p.o)) {
      for (const list of [p.v, p.i, p.o] as number[][][]) for (const pt of list) for (let k = 0; k < pt.length; k++) pt[k] = snap(pt[k]);
    }
    Object.values(o).forEach(visit);
  };
  visit(json);
  return json;
}
