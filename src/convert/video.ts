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
import { availableParallelism, tmpdir } from 'node:os';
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
  /** Draw with the graphics card rather than the processor: much faster for 3D layers. Edges can differ by a shade. */
  gpu?: boolean;
  /** How far the shutter stays open, in degrees of a frame (film's usual is 180); 0 for no motion blur. Default 0. */
  motionBlur?: number;
  /** Browsers drawing at once, each every nth frame. Default: one for every four processor cores, up to 4. */
  jobs?: number;
  /** Called after each frame is written, with how many are done and how many in all. */
  progress?: (done: number, total: number) => void;
}

/** Moments drawn and averaged for one blurred frame. */
const EXPOSURES = 8;

/** One of `jobs` browsers: the first also mixes the sound. */
const page = (scale: number, shutter: number, job: number, jobs: number) => `<!doctype html><meta charset="utf-8">
<style>body { margin: 0; background: transparent; } canvas { display: block; }</style>
<script type="importmap">{ "imports": { "flatbuffers": "/flatbuffers/flatbuffers.js" } }</script>
<body><script type="module">
const problems = [];
let failed = false;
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
  const sound = ${job} === 0 && await mixAudio(anim, { base: location.origin + '/file/', onWarning: (m) => problems.push(m) });
  if (sound) {
    let peak = 0;
    for (let c = 0; c < sound.numberOfChannels; c++) for (const v of sound.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
    if (peak > 1) problems.push('the sound is ' + (20 * Math.log10(peak)).toFixed(1) + ' dB too loud and will distort: lower the volume of its audio layers');
    await fetch('/audio', { method: 'POST', body: toWav(sound) });
  }
  if (${job} === 0) await fetch('/start', { method: 'POST', body: JSON.stringify({ total: player.outPoint - player.inPoint, fps: anim.frameRate, width: canvas.width, height: canvas.height }) });
  // Motion blur: several moments of the open shutter, averaged. Half floats, or eight roundings would show as bands.
  const open = ${shutter} / 360;
  const film = document.createElement('canvas');
  film.width = canvas.width;
  film.height = canvas.height;
  const light = open > 0 && film.getContext('2d', { colorType: 'float16' });
  if (light && light.getContextAttributes().colorType !== 'float16') problems.push('this browser averages motion blur in 8 bits: smooth shades may show bands');
  const expose = (f) => {
    if (!light) return player.seek(f);
    for (let i = 0; i < ${EXPOSURES}; i++) {
      player.seek(f + (open * i) / ${EXPOSURES});
      light.globalCompositeOperation = i ? 'source-over' : 'copy';
      light.globalAlpha = 1 / (i + 1);
      light.drawImage(canvas, 0, 0);
    }
  };
  // The next frame is drawn while this one is packed and sent. The server puts them all in order.
  let sent = Promise.resolve();
  for (let k = ${job}; player.inPoint + k < player.outPoint; k += ${jobs}) {
    expose(player.inPoint + k);
    const blob = new Promise((done) => (light ? film : canvas).toBlob(done, 'image/png'));
    await sent;
    sent = blob.then((b) => fetch('/frame?k=' + k, { method: 'POST', body: b }));
    await blob;
  }
  await sent;
} catch (e) {
  problems.push(String(e && e.message || e));
  failed = true;
}
await fetch('/done', { method: 'POST', body: JSON.stringify({ failed, problems: [...new Set(problems)] }) });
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
  const shutter = Math.max(0, Math.min(360, options.motionBlur ?? 0));
  mkdirSync(dirname(resolve(out)), { recursive: true });

  let ffmpeg: ReturnType<typeof spawn> | null = null;
  let ffmpegDone: Promise<void> | null = null;
  /** A folder holding the mixed sound, if the file has any. */
  let soundDir: string | null = null;
  let total = 0;
  let written = 0;
  const jobs = Math.max(1, Math.round(options.jobs ?? Math.min(4, availableParallelism() / 4)));
  let working = jobs;
  const problems = new Set<string>();
  /** Frames drawn before their turn, and the reply each browser waits for: at most two a browser. */
  const early = new Map<number, { png: Buffer; done: () => void }>();
  let writing = false;
  let started!: () => void;
  const encoder = new Promise<void>((ok) => (started = ok));
  /** Give the encoder every frame whose turn it is. */
  const write = async () => {
    if (writing) return;
    writing = true;
    for (let next = early.get(written); next; next = early.get(written)) {
      early.delete(written);
      const ff = ffmpeg!;
      if (ff.exitCode === null && !ff.stdin!.write(next.png)) {
        await new Promise<void>((r) => {
          const done = () => (ff.stdin!.off('drain', done), ff.off('exit', done), r());
          ff.stdin!.once('drain', done);
          ff.once('exit', done);
        });
      }
      written++;
      options.progress?.(written, total);
      next.done();
    }
    writing = false;
  };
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
        started();
        return send(res, 'text/plain', 'ok');
      }
      if (req.method === 'POST' && path === '/frame') {
        const png = await body(req);
        const k = Number(new URL(req.url!, 'http://localhost').searchParams.get('k'));
        await encoder;
        await new Promise<void>((done) => {
          early.set(k, { png, done });
          void write();
        });
        return send(res, 'text/plain', 'ok');
      }
      if (req.method === 'POST' && path === '/done') {
        const said = JSON.parse((await body(req)).toString()) as { failed: boolean; problems: string[] };
        for (const p of said.problems) problems.add(p);
        send(res, 'text/plain', 'ok');
        // The others would wait for ever at the frames this one did not draw.
        if (said.failed) return fail(new Error(said.problems.at(-1)));
        if (--working) return;
        if (!ffmpeg) return fail(new Error('the player drew nothing'));
        ffmpeg.stdin!.end();
        await ffmpegDone;
        if (written < total) return fail(new Error(`only ${written} of ${total} frames were drawn: ${[...problems].join('; ')}`));
        return finish([...problems]);
      }
      if (path === '/') return send(res, 'text/html', page(scale, shutter, Number(new URL(req.url!, 'http://localhost').searchParams.get('job')), jobs));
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
  // Each browser needs a profile of its own, or the second would only open a tab in the first.
  const profiles = mkdtempSync(join(tmpdir(), 'ygga-browser-'));
  const children = Array.from({ length: jobs }, (_, job) => {
    const child = spawn(browser, ['--headless', ...(options.gpu ? ['--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'] : ['--disable-gpu']), '--hide-scrollbars', '--window-size=800,600', '--no-first-run', `--user-data-dir=${join(profiles, String(job))}`, '--remote-debugging-port=0', `${url}?job=${job}`], { stdio: 'ignore' });
    child.on('error', (e) => fail(e));
    child.on('exit', (code) => written < total || !ffmpeg ? fail(new Error(`the browser exited with ${code} before the video was done`)) : undefined);
    return child;
  });
  try {
    return await finished;
  } finally {
    await Promise.all(children.map((c) => c.exitCode !== null || c.signalCode !== null ? undefined : new Promise((gone) => (c.once('exit', gone), c.kill()))));
    if (ffmpeg && (ffmpeg as ReturnType<typeof spawn>).exitCode === null) (ffmpeg as ReturnType<typeof spawn>).kill();
    // The browser's helpers may still be writing as they go; a folder left in /tmp is no reason to lose the video.
    try {
      rmSync(profiles, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {}
    server.close();
    server.closeAllConnections();
    if (soundDir) rmSync(soundDir, { recursive: true, force: true });
  }
}
