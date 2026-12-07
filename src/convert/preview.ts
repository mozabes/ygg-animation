/**
 * `ygga --preview`: draw a few frames of a file into one PNG, so whoever wrote it (a person or an
 * agent) can look at it. It runs the real player in an installed Chrome or Chromium, headless,
 * served from this package on a local port; nothing else is downloaded or installed.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The browser to use: $CHROMIUM or $CHROME, else the usual names and places. */
export function findBrowser(env: NodeJS.ProcessEnv = process.env): string | null {
  const given = env.CHROMIUM ?? env.CHROME;
  if (given) return existsSync(given) ? given : null;
  const names = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'chrome.exe', 'msedge'];
  const folders = (env.PATH ?? '').split(delimiter);
  for (const name of names) for (const folder of folders) if (folder && existsSync(join(folder, name))) return join(folder, name);
  const places = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return places.find(existsSync) ?? null;
}

export interface PreviewOptions {
  /** How many frames, spread evenly from first to last. Default 6. */
  frames?: number;
  /** Width of each frame in the sheet. Default 320. */
  cell?: number;
}

const page = (frames: number, cell: number, columns: number) => `<!doctype html><meta charset="utf-8">
<style>
  body { margin: 0; background: #777; font: 12px monospace; color: #fff; display: grid; grid-template-columns: repeat(${columns}, ${cell}px); gap: 8px; padding: 8px; }
  figure { margin: 0; }
  canvas { display: block; width: ${cell}px; background: repeating-conic-gradient(#8a8a8a 0 25%, #9a9a9a 0 50%) 0 0 / 20px 20px; }
  pre { grid-column: 1 / -1; white-space: pre-wrap; background: #400; padding: 8px; }
</style>
<script type="importmap">{ "imports": { "flatbuffers": "/flatbuffers/flatbuffers.js" } }</script>
<body><script type="module">
const problems = [];
console.warn = (...a) => problems.push(a.join(' '));
try {
  const { createPlayerFromAnimation, decode, parseYgga } = await import('/dist/index.js');
  const bytes = new Uint8Array(await (await fetch('/animation')).arrayBuffer());
  const anim = bytes[0] === 0x7b || bytes[0] === 0x20 || bytes[0] === 0x0a ? parseYgga(new TextDecoder().decode(bytes)) : await decode(bytes);
  for (let k = 0; k < ${frames}; k++) {
    const frame = Math.round(anim.inPoint + (anim.outPoint - 1 - anim.inPoint) * k / ${Math.max(1, frames - 1)});
    const figure = document.body.appendChild(document.createElement('figure'));
    const canvas = figure.appendChild(document.createElement('canvas'));
    canvas.style.height = (${cell} * anim.height / anim.width) + 'px';
    figure.appendChild(document.createElement('figcaption')).textContent = 'frame ' + frame;
    const player = createPlayerFromAnimation(canvas, anim, { dpr: 1, cache: false, imageBase: location.origin + '/file/' });
    await player.ready;
    player.seek(frame);
  }
} catch (e) {
  problems.push(String(e && e.message || e));
}
if (problems.length) document.body.appendChild(document.createElement('pre')).textContent = [...new Set(problems)].join('\\n');
await fetch('/report', { method: 'POST', body: JSON.stringify([...new Set(problems)]) });
</script>`;

/**
 * Write the sheet to `out`. Resolves with the problems the player reported while drawing (empty
 * when all is well); rejects when no picture could be made at all.
 */
export async function preview(file: string, width: number, height: number, out: string, options: PreviewOptions = {}): Promise<string[]> {
  const browser = findBrowser();
  if (!browser) throw new Error('--preview needs Chrome or Chromium installed; set CHROMIUM to its path');
  const here = dirname(fileURLToPath(import.meta.url));
  const dist = resolve(here, '../../dist');
  if (!existsSync(join(dist, 'index.js'))) throw new Error(`--preview needs the built player in ${dist}; run npm run build`);
  const flatbuffers = dirname(createRequire(import.meta.url).resolve('flatbuffers/package.json'));
  const assets = dirname(resolve(file));

  const frames = Math.max(1, Math.round(options.frames ?? 6));
  const cell = Math.max(80, Math.round(options.cell ?? 320));
  const columns = Math.min(3, frames);
  const rows = Math.ceil(frames / columns);
  const sheet = { w: columns * (cell + 8) + 8, h: rows * (Math.ceil((cell * height) / width) + 22) + 8 };

  let report: string[] | null = null;
  const send = (res: import('node:http').ServerResponse, type: string, body: string | Buffer) => {
    res.writeHead(200, { 'content-type': type });
    res.end(body);
  };
  /** A file inside `root`, or nothing: requests must not climb out of the folder. */
  const within = (root: string, path: string) => {
    const full = resolve(root, `.${path}`);
    return full.startsWith(resolve(root) + sep) && existsSync(full) && statSync(full).isFile() ? readFileSync(full) : null;
  };
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (req.method === 'POST' && path === '/report') {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        report = JSON.parse(body);
        send(res, 'text/plain', 'ok');
      });
      return;
    }
    if (path === '/') return send(res, 'text/html', page(frames, cell, columns));
    if (path === '/animation') return send(res, 'application/octet-stream', readFileSync(file));
    const found = path.startsWith('/dist/') ? within(dist, path.slice(5))
      : path.startsWith('/flatbuffers/') ? within(join(flatbuffers, 'mjs'), path.slice(12))
      : path.startsWith('/file/') ? within(assets, path.slice(5))
      : null;
    if (found) return send(res, path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream', found);
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    await new Promise<void>((done, fail) => {
      const child = spawn(browser, ['--headless', '--disable-gpu', '--hide-scrollbars', `--window-size=${sheet.w},${sheet.h}`, '--virtual-time-budget=5000', `--screenshot=${resolve(out)}`, url], { stdio: 'ignore', timeout: 60_000 });
      child.on('error', fail);
      child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`the browser exited with ${code}`))));
    });
  } finally {
    server.close();
    server.closeAllConnections();
  }
  if (!report) throw new Error('the browser did not finish drawing');
  return report;
}
