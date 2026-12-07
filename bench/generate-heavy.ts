/**
 * Heavy benchmark scenes, scaled by node count, each stressing something different. Deterministic;
 * not committed. Run: npx tsx bench/generate-heavy.ts <out-dir>
 * Writes <name>.json (for lottie-web) and <name>.yggab (for the players) at 1280x720 and 1920x1080.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { snapPaths } from '../src/testdata/grid.js';
import { convertLottieToYgganim } from '../src/convert/lottie-converter.js';

type Json = Record<string, unknown>;
const OP = 120;
const st = (k: unknown) => ({ a: 0, k });
const an = (k: unknown[]) => ({ a: 1, k });
const lin = { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } };
const loop = (a: number[] | number, b: number[] | number) => an([
  { t: 0, s: [a].flat(), ...lin }, { t: OP / 2, s: [b].flat(), ...lin }, { t: OP, s: [a].flat() },
]);
const tr = (o: Json = {}): Json => ({ ty: 'tr', p: st([0, 0]), a: st([0, 0]), s: st([100, 100]), r: st(0), o: st(100), sk: st(0), sa: st(0), ...o });
const layer = (ind: number, shapes: Json[], ks: Json): Json => {
  const t = tr(ks);
  delete t.ty;
  return { ddd: 0, ind, ty: 4, nm: `l${ind}`, ip: 0, op: OP, st: 0, sr: 1, ks: t, shapes };
};
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const color = (r: () => number) => [0.25 + r() * 0.75, 0.25 + r() * 0.75, 0.25 + r() * 0.75, 1];
const fill = (c: number[], o = 90): Json => ({ ty: 'fl', c: st(c), o: st(o), r: 1 });

type Kind = 'swarm' | 'morph' | 'gradient' | 'overlap';
function make(kind: Kind, n: number, w: number, h: number): Json {
  const r = rng(11);
  const u = h / 720;
  const layers: Json[] = [];
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h;
    const move = { p: loop([x, y], [x + (r() - 0.5) * 200 * u, y + (r() - 0.5) * 200 * u]), r: loop(0, 180) };
    const size = (10 + r() * 24) * u;
    let shapes: Json[];
    if (kind === 'swarm') {
      const body = i % 2 ? { ty: 'el', d: 1, p: st([0, 0]), s: st([size, size]) } : { ty: 'rc', d: 1, p: st([0, 0]), s: st([size, size]), r: st(4 * u) };
      shapes = [{ ty: 'gr', it: [body, fill(color(r)), tr()] }];
    } else if (kind === 'morph') {
      const blob = (k: number) => {
        const v: number[][] = [], ti: number[][] = [], to: number[][] = [];
        for (let j = 0; j < 8; j++) {
          const a = (j / 8) * Math.PI * 2, rad = size * 1.6 * (j % 2 ? 1 : 0.55 + 0.4 * k);
          v.push([Math.cos(a) * rad, Math.sin(a) * rad]);
          const hx = -Math.sin(a) * rad * 0.3, hy = Math.cos(a) * rad * 0.3;
          ti.push([-hx, -hy]); to.push([hx, hy]);
        }
        return { v, i: ti, o: to, c: true };
      };
      const ks = an([{ t: 0, s: [blob(0)], ...lin }, { t: OP / 2, s: [blob(1)], ...lin }, { t: OP, s: [blob(0)] }]);
      shapes = [{ ty: 'gr', it: [{ ty: 'sh', ks }, fill(color(r), 80), tr()] }];
    } else if (kind === 'gradient') {
      const [c1, c2] = [color(r), color(r)];
      shapes = [{ ty: 'gr', it: [
        { ty: 'el', d: 1, p: st([0, 0]), s: st([size * 3, size * 2]) },
        { ty: 'gf', o: st(100), r: 1, t: 1, s: st([-size, 0]), e: st([size, 0]), g: { p: 2, k: st([0, ...c1.slice(0, 3), 1, ...c2.slice(0, 3)]) } },
        { ty: 'st', c: st([1, 1, 1, 1]), o: st(60), w: st(2 * u), lc: 2, lj: 2 },
        tr(),
      ] }];
    } else {
      shapes = [{ ty: 'gr', it: [{ ty: 'el', d: 1, p: st([0, 0]), s: st([size * 12, size * 12]) }, fill(color(r), 25), tr()] }];
    }
    layers.push(layer(i + 1, shapes, move));
  }
  return { v: '5.7.0', nm: kind, fr: 30, ip: 0, op: OP, w, h, ddd: 0, assets: [], layers };
}

const out = process.argv[2];
if (!out) throw new Error('usage: generate-heavy.ts <out-dir>');
const sets: [Kind, number[]][] = [['swarm', [500, 2000, 8000]], ['morph', [200, 1000]], ['gradient', [200, 1000]], ['overlap', [100, 400]]];
for (const [res, w, h] of [['720', 1280, 720], ['1080', 1920, 1080]] as const) {
  fs.mkdirSync(path.join(out, res), { recursive: true });
  for (const [kind, counts] of sets) {
    for (const n of counts) {
      const json = snapPaths(make(kind, n, w, h));
      const name = `${kind}-${String(n).padStart(4, '0')}`;
      fs.writeFileSync(path.join(out, res, `${name}.json`), JSON.stringify(json));
      fs.writeFileSync(path.join(out, res, `${name}.yggab`), convertLottieToYgganim(json as never, { onUnsupported: (f) => { throw new Error(`${name}: dropped ${f}`); } }));
    }
  }
}
