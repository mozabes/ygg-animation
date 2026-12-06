/**
 * Size comparison against Lottie, like for like:
 *   text:    Lottie JSON (minified)        vs  .yggab decoded to JSON (flatc --json, defaults omitted)
 *   binary:  dotLottie (.lottie = zip)     vs  .yggab (raw FlatBuffers)
 *   packed:  gzip -9 / brotli -11 of each
 *
 *   npx tsx bench/size.ts <dir-with-lottie-json> [--csv=out.csv]
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { convertLottieToYgganim } from '../src/convert/lottie-converter.js';

const dir = process.argv[2];
const csv = process.argv.find((a) => a.startsWith('--csv='))?.slice(6);
const schema = new URL('../schema/animation.fbs', import.meta.url).pathname;
const work = mkdtempSync(join(tmpdir(), 'yggbench-'));

const gz = (b: Uint8Array) => gzipSync(b, { level: 9 }).length;
const br = (b: Uint8Array) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }).length;

function dotLottie(json: string, name: string): number {
  const d = join(work, name + '-dl');
  mkdirSync(join(d, 'animations'), { recursive: true });
  writeFileSync(join(d, 'manifest.json'), JSON.stringify({ version: '1', author: 'bench', generator: 'bench', animations: [{ id: 'a' }] }));
  writeFileSync(join(d, 'animations', 'a.json'), json);
  const out = join(work, name + '.lottie');
  spawnSync('zip', ['-9rq', out, 'manifest.json', 'animations'], { cwd: d });
  return statSync(out).size;
}

function yggText(bin: Uint8Array, name: string): number {
  const p = join(work, name + '.yggab');
  writeFileSync(p, bin);
  const r = spawnSync('flatc', ['--json', '--raw-binary', '--strict-json', '-o', work, schema, '--', p]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  // flatc pretty-prints; minify so the comparison is like for like.
  return Buffer.byteLength(JSON.stringify(JSON.parse(readFileSync(join(work, name + '.json'), 'utf-8'))));
}

const kb = (n: number) => (n / 1024).toFixed(1).padStart(9);
const x = (a: number, b: number) => (b / a).toFixed(2).padStart(6) + 'x';
const rows: (string | number)[][] = [];
const hdr = (s: string) => s.padStart(10);
console.log('file'.padEnd(12) + ' |' + ['.json', '.ygga', 'ratio'].map(hdr).join('') + ' |' + ['.lottie', '.yggabz', 'ratio', '(.yggab)'].map(hdr).join('') + ' |' + ['json.br', 'yggab.br', 'ratio'].map(hdr).join(''));
const tot = new Array(7).fill(0);
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'list.json').sort()) {
  const name = basename(f, '.json');
  const raw = readFileSync(join(dir, f), 'utf-8');
  const min = JSON.stringify(JSON.parse(raw)); // minified, so we never win on whitespace
  const minB = Buffer.from(min);
  let bin: Uint8Array;
  try { bin = convertLottieToYgganim(JSON.parse(raw), {}); } catch (e) { console.log(name, 'convert failed', (e as Error).message); continue; }
  // [json, ygga, lottie, yggabz, yggab, json.br, yggab.br]
  const v = [minB.length, yggText(bin, name), dotLottie(min, name), gz(bin), bin.length, br(minB), br(bin)];
  v.forEach((n, i) => (tot[i] += n));
  rows.push([name, ...v]);
  console.log(name.padEnd(12) + ' |' + [kb(v[0]), kb(v[1]), x(v[0], v[1])].join(' ') + ' |' + [kb(v[2]), kb(v[3]), x(v[2], v[3]), kb(v[4])].join(' ') + ' |' + [kb(v[5]), kb(v[6]), x(v[5], v[6])].join(' '));
}
if (rows.length) console.log('TOTAL'.padEnd(12) + ' |' + [kb(tot[0]), kb(tot[1]), x(tot[0], tot[1])].join(' ') + ' |' + [kb(tot[2]), kb(tot[3]), x(tot[2], tot[3]), kb(tot[4])].join(' ') + ' |' + [kb(tot[5]), kb(tot[6]), x(tot[5], tot[6])].join(' '));
if (csv) writeFileSync(csv, 'name,lottie_json,ygga,dotlottie,yggabz,yggab,json_br,yggab_br\n' + rows.map((r) => r.join(',')).join('\n'));
rmSync(work, { recursive: true, force: true });
