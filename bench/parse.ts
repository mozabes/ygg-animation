/**
 * Load-time comparison (node, median of N after warmup), time from bytes in memory to an object tree:
 *   .json    JSON.parse(text)                          vs  .yggab   deserialize(bytes)
 *   .lottie  inflate + JSON.parse                      vs  .yggabz  gunzip + deserialize
 * (zip directory parsing is left out of the .lottie side, so it is slightly flattered.)
 *
 *   npx tsx bench/parse.ts <dir-with-lottie-json> [runs=15]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { deflateRawSync, inflateRawSync, gzipSync, gunzipSync } from 'node:zlib';
import { convertLottieToYgganim } from '../src/convert/lottie-converter.js';
import { deserialize } from '../src/player/player.js';

const dir = process.argv[2];
const runs = Number(process.argv[3] ?? 15);
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
function time(fn: () => unknown): number {
  for (let i = 0; i < 3; i++) fn();
  const t: number[] = [];
  for (let i = 0; i < runs; i++) { const s = performance.now(); fn(); t.push(performance.now() - s); }
  return median(t);
}
const ms = (n: number) => n.toFixed(2).padStart(9);
const x = (a: number, b: number) => (a / b).toFixed(2).padStart(7) + 'x';
const h = (s: string) => s.padStart(10);
console.log('file'.padEnd(12) + ' |' + ['JSON.parse', 'yggab', 'speedup'].map(h).join('') + ' |' + ['.lottie', '.yggabz', 'speedup'].map(h).join(''));
let tj = 0, ty = 0, td = 0, tz = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'list.json').sort()) {
  const text = JSON.stringify(JSON.parse(readFileSync(join(dir, f), 'utf-8')));
  const bin = convertLottieToYgganim(JSON.parse(text), {});
  const lottie = deflateRawSync(Buffer.from(text), { level: 9 });
  const yggabz = gzipSync(bin, { level: 9 });
  const a = time(() => JSON.parse(text));
  const b = time(() => deserialize(bin));
  const c = time(() => JSON.parse(inflateRawSync(lottie).toString('utf-8')));
  const d = time(() => deserialize(new Uint8Array(gunzipSync(yggabz))));
  tj += a; ty += b; td += c; tz += d;
  console.log(basename(f, '.json').padEnd(12) + ' |' + [ms(a), ms(b), x(a, b)].join(' ') + ' |' + [ms(c), ms(d), x(c, d)].join(' '));
}
console.log('TOTAL'.padEnd(12) + ' |' + [ms(tj), ms(ty), x(tj, ty)].join(' ') + ' |' + [ms(td), ms(tz), x(td, tz)].join(' '));
