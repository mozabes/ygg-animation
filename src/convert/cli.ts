import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { basename, dirname, join, resolve } from 'node:path';
import { convertLottie, packAnimation } from './lottie-converter.js';
import { bakeExpressions } from '../player/bake.js';

const args = process.argv.slice(2);
const z = args.includes('--z');
const bake = args.includes('--bake');
const files = args.filter((a) => !a.startsWith('--'));

if (files.length === 0) {
  console.error('Usage: ygga [--z] [--bake] <lottie.json> [...]   (writes <name>.yggab next to each file; --z also writes <name>.yggabz, gzip; --bake samples expressions into keyframes so the file runs no code)');
  process.exit(1);
}

interface Result {
  file: string;
  jsonBytes: number;
  yggabBytes: number;
  ratio: number;
  savings: string;
}

const results: Result[] = [];

for (const file of files) {
  const raw = readFileSync(file, 'utf-8');
  const json = JSON.parse(raw);
  const tree = convertLottie(json, {
    // Images that aren't embedded are looked up next to the JSON (u = folder, p = file).
    resolveImage: (folder, name) => {
      const p = resolve(dirname(file), folder, name);
      return existsSync(p) ? new Uint8Array(readFileSync(p)) : null;
    },
    onUnsupported: (feature) => console.warn(`${basename(file)}: dropped ${feature}`),
  });
  if (bake) {
    const n = bakeExpressions(tree, { onError: (e, layer, path) => console.warn(`${basename(file)}: expression on "${layer.name}" ${path} failed: ${(e as Error).message}`) });
    if (n) console.log(`${basename(file)}: baked ${n} expressions`);
  }
  const binary = packAnimation(tree);

  const outName = basename(file, '.json') + '.yggab';
  const outPath = join(dirname(file), outName);
  writeFileSync(outPath, binary);
  if (z) writeFileSync(outPath + 'z', gzipSync(binary, { level: 9 }));

  const jsonBytes = Buffer.byteLength(raw, 'utf-8');
  const yggabBytes = binary.byteLength;
  const ratio = yggabBytes / jsonBytes;
  const savings = ((1 - ratio) * 100).toFixed(1);

  results.push({ file: basename(file), jsonBytes, yggabBytes, ratio, savings: savings + '%' });
}

// Print table
const pad = (s: string, n: number) => s.padEnd(n);
const rpad = (s: string, n: number) => s.padStart(n);

const nameW = Math.max(6, ...results.map((r) => r.file.length));
const jsonW = 10;
const binW = 12;
const ratioW = 7;
const saveW = 8;

console.log();
console.log(
  pad('File', nameW) + '  ' +
  rpad('JSON', jsonW) + '  ' +
  rpad('YGGAB', binW) + '  ' +
  rpad('Ratio', ratioW) + '  ' +
  rpad('Savings', saveW)
);
console.log('─'.repeat(nameW + jsonW + binW + ratioW + saveW + 8));

for (const r of results) {
  console.log(
    pad(r.file, nameW) + '  ' +
    rpad(formatBytes(r.jsonBytes), jsonW) + '  ' +
    rpad(formatBytes(r.yggabBytes), binW) + '  ' +
    rpad(r.ratio.toFixed(2) + 'x', ratioW) + '  ' +
    rpad(r.savings, saveW)
  );
}
console.log();

function formatBytes(b: number): string {
  if (b < 1024) return b + ' B';
  return (b / 1024).toFixed(1) + ' KB';
}
