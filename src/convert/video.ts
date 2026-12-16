/**
 * `ygga --video`: render a file to MP4, frame by frame, with the real player in an installed Chrome or
 * Chromium (headless) and ffmpeg. Each frame is drawn by seeking, never by playing, so the video is the
 * same however fast the machine is. Nothing is downloaded or installed.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser } from './preview.js';

export interface VideoOptions {
  /** Pixel scale: 1.5 turns 1280x720 into 1920x1080. Default 1. */
  scale?: number;
  /** Film grain strength (ffmpeg's noise filter); 0 for none. Grain lives in the video only. Default 0. */
  grain?: number;
  /** x264 quality: lower is better and bigger. Default 20. */
  crf?: number;
  /** Tune the encoder to keep grain the file itself draws (implied by `grain`). Grain at a low crf makes huge
   *  files; with this, crf 22-26 keeps it. */
  keepGrain?: boolean;
  /** Called after each frame is written, with how many are done and how many in all. */
  progress?: (done: number, total: number) => void;
}

const page = (scale: number) => `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; background: transparent; } canvas { display: block; }</style>
<script type="importmap">{ "imports": { "flatbuffers": "/flatbuffers/flatbuffers.js" } }</script>
<body><script type="module">
const problems = [];
console.warn = (...a) => problems.push(a.join(' '));
try {
  const { createPlayerFromAnimation, decode, mixAudio, parseYgga, toWav } = await import('/dist/index.js');
  const bytes = new Uint8Array(await (await fetch('/animation')).arrayBuffer());
  const anim = bytes[0] === 0x7b || bytes[0] === 0x20 || bytes[0] === 0x0a ? parseYgga(new TextDecoder().decode(bytes)) : await decode(bytes);
  const canvas = document.body.appendChild(document.createElement('canvas'));
  canvas.style.width = anim.width + 'px';
  canvas.style.height = anim.height + 'px';
  const player = createPlayerFromAnimation(canvas, anim, { dpr: ${scale}, cache: false, autoplay: false, imageBase: location.origin + '/file/' });
  await player.ready;
  const sound = await mixAudio(anim, { base: location.origin + '/file/', onWarning: (m) => problems.push(m) });
  if (sound) {
    let peak = 0;
    for (let c = 0; c < sound.numberOfChannels; c++) for (const v of sound.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
    if (peak > 1) problems.push('the sound is ' + (20 * Math.log10(peak)).toFixed(1) + ' dB too loud and will distort: lower the volume of its audio layers');
    await fetch('/audio', { method: 'POST', body: toWav(sound) });
  }
  await fetch('/start', { method: 'POST', body: JSON.stringify({ total: player.outPoint - player.inPoint, fps: anim.frameRate, width: canvas.width, height: canvas.height }) });
  for (let f = player.inPoint, k = 0; f < player.outPoint; f++, k++) {
    player.seek(f);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
    await fetch('/frame?k=' + k, { method: 'POST', body: blob });
  }
} catch (e) {
  problems.push(String(e && e.message || e));
}
await fetch('/done', { method: 'POST', body: JSON.stringify([...new Set(problems)]) });
</script>`;

/** Render `file` (.ygga, .yggab or .yggabz) to `out` (.mp4). Resolves with the player's warnings. */
export async function renderVideo(file: string, out: string, options: VideoOptions = {}): Promise<string[]> {
  if (!existsSync(file) || !statSync(file).isFile()) throw new Error(`${file}: no such file`);
  const browser = findBrowser();
  if (!browser) throw new Error('--video needs Chrome or Chromium installed; set CHROMIUM to its path');
  const here = dirname(fileURLToPath(import.meta.url));
  const dist = resolve(here, '../../dist');
  if (!existsSync(join(dist, 'index.js'))) throw new Error(`--video needs the built player in ${dist}; run npm run build`);
  const flatbuffers = dirname(createRequire(import.meta.url).resolve('flatbuffers/package.json'));
  const assets = dirname(resolve(file));
  const scale = Math.max(0.1, options.scale ?? 1);
  const grain = Math.max(0, Math.round(options.grain ?? 0));
  const crf = Math.max(0, Math.min(51, Math.round(options.crf ?? 20)));
  mkdirSync(dirname(resolve(out)), { recursive: true });

  let ffmpeg: ReturnType<typeof spawn> | null = null;
  let ffmpegDone: Promise<void> | null = null;
  /** A folder holding the mixed sound, if the file has any. */
  let soundDir: string | null = null;
  let total = 0;
  let written = 0;
  let finish!: (problems: string[]) => void;
  let fail!: (e: Error) => void;
  const finished = new Promise<string[]>((ok, no) => ((finish = ok), (fail = no)));

  const send = (res: ServerResponse, type: string, body: string | Buffer) => {
    res.writeHead(200, { 'content-type': type });
    res.end(body);
  };
  const within = (root: string, path: string) => {
    const full = resolve(root, `.${path}`);
    return full.startsWith(resolve(root) + sep) && existsSync(full) && statSync(full).isFile() ? readFileSync(full) : null;
  };
  const body = (req: import('node:http').IncomingMessage) =>
    new Promise<Buffer>((ok) => {
      const parts: Buffer[] = [];
      req.on('data', (d: Buffer) => parts.push(d));
      req.on('end', () => ok(Buffer.concat(parts)));
    });

  const server = createServer(async (req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    try {
      if (req.method === 'POST' && path === '/audio') {
        const wav = await body(req);
        soundDir = mkdtempSync(join(tmpdir(), 'ygga-'));
        writeFileSync(join(soundDir, 'sound.wav'), wav);
        return send(res, 'text/plain', 'ok');
      }
      if (req.method === 'POST' && path === '/start') {
        const info = JSON.parse((await body(req)).toString());
        total = info.total;
        const filters = [...(grain > 0 ? [`noise=c0s=${grain}:c0f=t+u`] : []), 'scale=trunc(iw/2)*2:trunc(ih/2)*2'];
        ffmpeg = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(info.fps), '-i', '-',
          ...(soundDir ? ['-i', join(soundDir, 'sound.wav'), '-c:a', 'aac', '-b:a', '256k'] : []),
          '-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), ...(grain > 0 || options.keepGrain ? ['-tune', 'grain'] : []),
          '-pix_fmt', 'yuv420p', '-movflags', '+faststart', resolve(out)], { stdio: ['pipe', 'ignore', 'inherit'] });
        ffmpegDone = new Promise<void>((ok, no) => {
          ffmpeg!.on('error', () => no(new Error('--video needs ffmpeg on the PATH')));
          ffmpeg!.on('exit', (code) => (code === 0 ? ok() : no(new Error(`ffmpeg exited with ${code}`))));
        });
        ffmpegDone.catch(fail);
        // If ffmpeg stops early, writing to it fails: that is reported by its exit, not thrown here.
        ffmpeg.stdin!.on('error', () => {});
        return send(res, 'text/plain', 'ok');
      }
      if (req.method === 'POST' && path === '/frame') {
        const png = await body(req);
        // Frames arrive one at a time, in order (the page waits for each reply).
        if (ffmpeg!.exitCode !== null) return send(res, 'text/plain', 'stop');
        if (!ffmpeg!.stdin!.write(png)) {
          const ff = ffmpeg!;
          await new Promise<void>((r) => {
            const done = () => (ff.stdin!.off('drain', done), ff.off('exit', done), r());
            ff.stdin!.once('drain', done);
            ff.once('exit', done);
          });
        }
        written++;
        options.progress?.(written, total);
        return send(res, 'text/plain', 'ok');
      }
      if (req.method === 'POST' && path === '/done') {
        const problems: string[] = JSON.parse((await body(req)).toString());
        send(res, 'text/plain', 'ok');
        if (!ffmpeg) return fail(new Error(problems[0] ?? 'the player drew nothing'));
        ffmpeg.stdin!.end();
        await ffmpegDone;
        if (written < total) return fail(new Error(`only ${written} of ${total} frames were drawn: ${problems.join('; ')}`));
        return finish(problems);
      }
      if (path === '/') return send(res, 'text/html', page(scale));
      if (path === '/animation') return send(res, 'application/octet-stream', readFileSync(file));
      const found = path.startsWith('/dist/') ? within(dist, path.slice(5))
        : path.startsWith('/flatbuffers/') ? within(join(flatbuffers, 'mjs'), path.slice(12))
        : path.startsWith('/file/') ? within(assets, path.slice(5))
        : null;
      if (found) return send(res, path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream', found);
      res.writeHead(404);
      res.end();
    } catch (e) {
      fail(e as Error);
    }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const child = spawn(browser, ['--headless', '--disable-gpu', '--hide-scrollbars', '--window-size=800,600', '--remote-debugging-port=0', url], { stdio: 'ignore' });
  child.on('error', (e) => fail(e));
  child.on('exit', (code) => written < total || !ffmpeg ? fail(new Error(`the browser exited with ${code} before the video was done`)) : undefined);
  try {
    return await finished;
  } finally {
    child.kill();
    server.close();
    server.closeAllConnections();
    if (soundDir) rmSync(soundDir, { recursive: true, force: true });
  }
}
