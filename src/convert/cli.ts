import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { convertLottieToYgganim } from './lottie-converter.js';

const files = process.argv.slice(2);

if (files.length === 0) {
  console.error('Usage: ygga <lottie.json> [...]   (writes <name>.ygganim next to each file)');
  process.exit(1);
}

interface Result {
  file: string;
  jsonBytes: number;
  ygganimBytes: number;
  ratio: number;
  savings: string;
}

const results: Result[] = [];

for (const file of files) {
  const raw = readFileSync(file, 'utf-8');
  const json = JSON.parse(raw);
  const binary = convertLottieToYgganim(json, {
    // Images that aren't embedded are looked up next to the JSON (u = folder, p = file).
    resolveImage: (folder, name) => {
      const p = resolve(dirname(file), folder, name);
      return existsSync(p) ? new Uint8Array(readFileSync(p)) : null;
    },
    onUnsupported: (feature) => console.warn(`${basename(file)}: dropped ${feature}`),
  });

  const outName = basename(file, '.json') + '.ygganim';
  const outPath = join(dirname(file), outName);
  writeFileSync(outPath, binary);

  const jsonBytes = Buffer.byteLength(raw, 'utf-8');
  const ygganimBytes = binary.byteLength;
  const ratio = ygganimBytes / jsonBytes;
  const savings = ((1 - ratio) * 100).toFixed(1);

  results.push({ file: basename(file), jsonBytes, ygganimBytes, ratio, savings: savings + '%' });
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
  rpad('YGGANIM', binW) + '  ' +
  rpad('Ratio', ratioW) + '  ' +
  rpad('Savings', saveW)
);
console.log('─'.repeat(nameW + jsonW + binW + ratioW + saveW + 8));

for (const r of results) {
  console.log(
    pad(r.file, nameW) + '  ' +
    rpad(formatBytes(r.jsonBytes), jsonW) + '  ' +
    rpad(formatBytes(r.ygganimBytes), binW) + '  ' +
    rpad(r.ratio.toFixed(2) + 'x', ratioW) + '  ' +
    rpad(r.savings, saveW)
  );
}
console.log();

function formatBytes(b: number): string {
  if (b < 1024) return b + ' B';
  return (b / 1024).toFixed(1) + ' KB';
}
