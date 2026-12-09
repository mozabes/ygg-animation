import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { convertLottie, packAnimation } from './lottie-converter.js';
import { bakeExpressions } from '../player/bake.js';
import { decode } from '../player/player.js';
import { checkYgga, parseYgga, stringifyYgga } from '../ygga/index.js';
import { optimizeAnimation } from '../ygga/optimize.js';
import { preview } from './preview.js';
import { renderVideo } from './video.js';

const args = process.argv.slice(2);
const z = args.includes('--z');
const bake = args.includes('--bake');
const optimize = args.includes('--optimize');
const text = args.includes('--text');
const check = args.includes('--check');
const previewing = args.some((a) => a === '--preview' || a.startsWith('--preview='));
const video = args.find((a) => a === '--video' || a.startsWith('--video='));
const value = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const files = args.filter((a) => !a.startsWith('--'));

if (files.length === 0) {
  console.error(`Usage: ygga [options] <file> [...]

  <file>.ygga   ygga text (what you write)            -> <file>.yggab
  <file>.json   Lottie JSON                           -> <file>.yggab
  <file>.yggab  binary (or .yggabz, gzip)             -> <file>.ygga with --text; rewritten with --optimize

Options:
  --check   only validate .ygga files: print every problem with its path and exit 1 if any
  --preview draw 6 frames (or --preview=N) into <file>.preview.png, using an installed Chrome
  --video   render to <file>.mp4 (or --video=out.mp4) with an installed Chrome and ffmpeg, frame by frame;
            --scale=1.5 (1280x720 -> 1920x1080), --grain[=5] film grain, --crf=20 quality,
            --keep-grain when the file draws its own grain (tunes the encoder; try --crf=24)
  --text    also write <file>.ygga (human-readable text) from whatever was read
  --z       also write <file>.yggabz (gzip)
  --bake    sample expressions into keyframes so the file runs no code
  --optimize mark the layers worth drawing once and reusing (the player caches only marked layers)`);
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
let failed = false;

for (const file of files) {
  const ext = extname(file).toLowerCase();
  const stem = join(dirname(file), basename(file, extname(file)));
  const name = basename(file);

  if (check) {
    if (ext !== '.ygga') {
      console.error(`${name}: --check reads .ygga files`);
      failed = true;
      continue;
    }
    const issues = checkYgga(readFileSync(file, 'utf-8'));
    const errors = issues.filter((i) => i.severity !== 'warning');
    if (!errors.length) console.log(`${name}: ok${issues.length ? ` (${issues.length} warning${issues.length === 1 ? '' : 's'})` : ''}`);
    for (const i of issues) console.error(`${name}: ${i.severity === 'warning' ? 'warning: ' : ''}${i.path || '(root)'}: ${i.message}`);
    if (errors.length) failed = true;
    continue;
  }

  if (video) {
    if (!['.ygga', '.yggab', '.yggabz'].includes(ext)) {
      console.error(`${name}: --video reads .ygga, .yggab and .yggabz files`);
      failed = true;
      continue;
    }
    const out = video.includes('=') && files.length === 1 ? video.split('=')[1] : `${stem}.mp4`;
    const grainArg = args.find((a) => a === '--grain' || a.startsWith('--grain='));
    const started = Date.now();
    try {
      const problems = await renderVideo(file, out, {
        scale: Number(value('scale') ?? 1),
        grain: grainArg ? Number(grainArg.split('=')[1] ?? 5) : 0,
        crf: value('crf') === undefined ? undefined : Number(value('crf')),
        keepGrain: args.includes('--keep-grain'),
        progress: process.stderr.isTTY ? (n, total) => process.stderr.write(`\r${name}: frame ${n} / ${total}`) : undefined,
      });
      if (process.stderr.isTTY) process.stderr.write('\n');
      console.log(`${name}: ${out} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
      for (const p of problems) console.error(`${name}: ${p}`);
    } catch (e) {
      console.error(`${name}: ${(e as Error).message}`);
      failed = true;
    }
    continue;
  }

  if (previewing) {
    if (!['.ygga', '.yggab', '.yggabz'].includes(ext)) {
      console.error(`${name}: --preview reads .ygga, .yggab and .yggabz files`);
      failed = true;
      continue;
    }
    try {
      const bytes = readFileSync(file);
      const anim = ext === '.ygga' ? parseYgga(bytes.toString('utf-8')) : await decode(new Uint8Array(bytes));
      const count = Number(args.find((a) => a.startsWith('--preview='))?.split('=')[1]) || 6;
      const out = `${stem}.preview.png`;
      const problems = await preview(file, anim.width, anim.height, out, { frames: count });
      console.log(`${name}: ${out}`);
      for (const p of problems) console.error(`${name}: ${p}`);
      if (problems.length) failed = true;
    } catch (e) {
      console.error(`${name}: ${(e as Error).message}`);
      failed = true;
    }
    continue;
  }

  let tree;
  let inputBytes: number;
  if (ext === '.ygga') {
    const raw = readFileSync(file, 'utf-8');
    inputBytes = Buffer.byteLength(raw, 'utf-8');
    try {
      tree = parseYgga(raw);
      for (const i of checkYgga(raw)) console.warn(`${name}: warning: ${i.path || '(root)'}: ${i.message}`);
    } catch (e) {
      console.error(`${name}: ${(e as Error).message}`);
      failed = true;
      continue;
    }
  } else if (ext === '.yggab' || ext === '.yggabz') {
    const bytes = new Uint8Array(readFileSync(file));
    inputBytes = bytes.byteLength;
    tree = await decode(bytes);
    if (!text && !optimize) console.warn(`${name}: already binary; use --text to write the .ygga text`);
  } else {
    const raw = readFileSync(file, 'utf-8');
    inputBytes = Buffer.byteLength(raw, 'utf-8');
    tree = convertLottie(JSON.parse(raw), {
      // Images that aren't embedded are looked up next to the JSON (u = folder, p = file).
      resolveImage: (folder, imageName) => {
        const p = resolve(dirname(file), folder, imageName);
        return existsSync(p) ? new Uint8Array(readFileSync(p)) : null;
      },
      onUnsupported: (feature) => console.warn(`${name}: dropped ${feature}`),
    });
  }
  if (bake) {
    const n = bakeExpressions(tree, { onError: (e, layer, path) => console.warn(`${name}: expression on "${layer.name}" ${path} failed: ${(e as Error).message}`) });
    if (n) console.log(`${name}: baked ${n} expressions`);
  }
  if (optimize) {
    const choices = optimizeAnimation(tree);
    const marked = choices.filter((c) => c.marked);
    console.log(`${name}: marked ${marked.length} of ${choices.length} layers to cache`);
    for (const c of marked) console.log(`  ${c.path}: ${c.reason}`);
  }
  if (text) writeFileSync(stem + '.ygga', stringifyYgga(tree));
  if (ext === '.yggab' || ext === '.yggabz') {
    if (optimize) writeFileSync(file, ext === '.yggabz' ? gzipSync(packAnimation(tree), { level: 9 }) : packAnimation(tree));
    continue;
  }

  const binary = packAnimation(tree);
  const outPath = stem + '.yggab';
  writeFileSync(outPath, binary);
  if (z) writeFileSync(outPath + 'z', gzipSync(binary, { level: 9 }));

  const yggabBytes = binary.byteLength;
  const ratio = yggabBytes / inputBytes;
  // Text to binary isn't a saving worth reporting; Lottie JSON to binary is.
  results.push({ file: name, jsonBytes: inputBytes, yggabBytes, ratio, savings: ext === '.ygga' ? '' : ((1 - ratio) * 100).toFixed(1) + '%' });
}

// Print table
if (results.length) {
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
  rpad('Input', jsonW) + '  ' +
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
    rpad(r.savings ? r.ratio.toFixed(2) + 'x' : '', ratioW) + '  ' +
    rpad(r.savings, saveW)
  );
}
console.log();

}

function formatBytes(b: number): string {
  if (b < 1024) return b + ' B';
  return (b / 1024).toFixed(1) + ' KB';
}
if (failed) process.exit(1);
