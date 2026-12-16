// Sound in a real browser, from the built package (`npm run build` and `build:cli` first): what is heard follows the
// playhead, stops when the picture does, obeys volume and overrides, and ends up in the MP4.
//   node scripts/check-audio.mjs        (the MP4 part needs ffmpeg)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(path.join(tmpdir(), 'ygga-audio-'));
let failed = 0;
const check = (what, ok, got) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: ${JSON.stringify(got)}`}`);
};

// Four seconds: a 400 Hz tone, then 800, 1200 and 1600 Hz, so what is heard says where it is.
const RATE = 48000;
const wav = Buffer.alloc(44 + RATE * 4 * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * 2, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(RATE * 8, 40);
for (let i = 0; i < RATE * 4; i++) wav.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 400 * (Math.floor(i / RATE) + 1) * i) / RATE) * 12000), 44 + i * 2);
writeFileSync(path.join(dir, 'tones.wav'), wav);
// The tones start one second in, and fade to a quarter over the last second.
const doc = {
  width: 64, height: 36, frameRate: 30, outPoint: 150,
  audio: [{ id: 'tones', mime: 'audio/wav', uri: 'tones.wav' }],
  layers: [
    { type: 'audio', name: 'voice', refId: 'tones', startTime: 30, volume: { keys: [{ t: 0, v: 100 }, { t: 120, v: 100, ease: 'linear' }, { t: 149, v: 25 }] } },
    { type: 'solid', width: 64, height: 36, color: '#224466' },
  ],
};
writeFileSync(path.join(dir, 'tones.ygga'), JSON.stringify(doc));

const html = `<!doctype html><link rel="icon" href="data:,"><script type="importmap">{"imports":{"flatbuffers":"/node_modules/flatbuffers/mjs/flatbuffers.js"}}</script><canvas id="c"></canvas><script type="module">
import { createPlayerFromAnimation, parseYgga } from '/dist/index.js';
// Listen in on whatever is sent to the speakers.
const connect = AudioNode.prototype.connect;
AudioNode.prototype.connect = function (to, ...rest) {
  if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
    window.ear = new AnalyserNode(this.context, { fftSize: 4096, smoothingTimeConstant: 0 });
    connect.call(this, window.ear);
  }
  return connect.call(this, to, ...rest);
};
window.hear = () => {
  if (!window.ear) return { hz: 0, level: 0 };
  const t = new Float32Array(4096); window.ear.getFloatTimeDomainData(t);
  const f = new Float32Array(2048); window.ear.getFloatFrequencyData(f);
  const level = Math.sqrt(t.reduce((a, x) => a + x * x, 0) / t.length);
  return { level: +level.toFixed(3), hz: level < 0.004 ? 0 : Math.round((f.indexOf(Math.max(...f)) * window.ear.context.sampleRate) / 4096 / 400) * 400, frame: Math.round(window.player.currentFrame) };
};
window.make = async (options) => {
  window.player?.destroy();
  window.player = createPlayerFromAnimation(document.getElementById('c'), parseYgga(await (await fetch('/file/tones.ygga')).text()), { imageBase: location.origin + '/file/', loop: false, ...options });
  await window.player.ready;
};
await window.make({ autoplay: location.search === '?autoplay' });
window.loaded = true;
</script><button id="go" onclick="window.player.muted = false">play</button>`;
const server = createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/') return res.setHeader('content-type', 'text/html').end(html);
  const file = url.startsWith('/file/') ? path.join(dir, url.slice(6)) : path.join(root, url);
  if (!existsSync(file)) return res.writeHead(404).end();
  res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream').end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const launch = (policy) => puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox', `--autoplay-policy=${policy}`] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  let browser = await launch('no-user-gesture-required');
  let page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warn') problems.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.loaded);
  /** What is heard `seconds` after doing `act` in the page. */
  const after = async (act, seconds = 0.4) => { await page.evaluate(act); await sleep(seconds * 1000); return page.evaluate(() => window.hear()); };
  const is = (h, hz) => h.hz === hz;

  check('the player knows it has sound', await page.evaluate(() => window.player.hasAudio));
  let h = await after(() => { window.player.seek(0); window.player.play(); });
  check('silent before the layer starts', is(h, 0), h);
  h = await after(() => {}, 1);
  check('the first tone a second in', is(h, 400), h);
  h = await after(() => {}, 1);
  check('the second tone a second later', is(h, 800), h);
  h = await after(() => window.player.seek(105));
  check('follows a jump while playing', is(h, 1200), h);
  h = await after(() => window.player.pause());
  check('silent when paused', is(h, 0), h);
  h = await after(() => window.player.seek(40));
  check('silent when scrubbed while paused', is(h, 0), h);
  h = await after(() => window.player.play());
  check('picks up where the playhead is', is(h, 400), h);
  const full = h.level;
  h = await after(() => { window.player.volume = 0.5; }, 0.2);
  check('half volume is half as loud', Math.abs(h.level / full - 0.5) < 0.08, [full, h]);
  h = await after(() => { window.player.muted = true; }, 0.2);
  check('muted', is(h, 0), h);
  h = await after(() => { window.player.muted = false; window.player.volume = 1; window.player.seek(40); window.player.setOverrides({ voice: { 'audio.volume': 25 } }); }, 0.3);
  check('an override sets a layer\'s volume', Math.abs(h.level / full - 0.25) < 0.05, [full, h]);
  h = await after(() => { window.player.setOverrides(null); window.player.speed = 2; window.player.seek(35); }, 0.3);
  check('double speed is an octave up', is(h, 800), h);
  h = await after(() => { window.player.speed = 1; window.player.direction = -1; window.player.seek(100); });
  check('silent backwards', is(h, 0), h);
  h = await after(() => { window.player.direction = 1; window.player.seek(147); });
  check('silent after the end', is(h, 0), h);
  h = await after(() => { window.player.loop = true; window.player.setSegment([60, 75]); window.player.seek(60); window.player.play(); }, 1.3);
  check('a looping range stays on its tone', is(h, 800), h);
  h = await after(() => { window.player.destroy(); });
  check('silent once destroyed', is(h, 0), h);
  check('no errors or warnings', problems.length === 0, problems);
  await browser.close();

  // A browser that wants a click first.
  browser = await launch('document-user-activation-required');
  page = await browser.newPage();
  // Watched from inside the page: anything run from here would count as a click.
  await page.evaluateOnNewDocument(() => setTimeout(() => (window.blocked = { ...window.hear(), allowed: window.player.soundAllowed }), 2500));
  await page.goto(`${url}?autoplay`);
  await sleep(2800);
  const blocked = await page.evaluate(() => window.blocked);
  check('blocked sound does not hold the picture up', blocked.hz === 0 && blocked.frame > 30 && !blocked.allowed, blocked);
  await page.click('#go');
  await sleep(400);
  const joined = await page.evaluate(() => ({ ...window.hear(), allowed: window.player.soundAllowed }));
  check('a click lets it join in step', joined.allowed && joined.hz === 400 * (Math.floor((joined.frame - 32) / 30) + 1), joined);
  await browser.close();

  // The video.
  execFileSync(process.execPath, [path.join(root, 'bin/ygga.js'), '--video', path.join(dir, 'tones.ygga')], { stdio: ['ignore', 'ignore', 'inherit'] });
  const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', path.join(dir, 'tones.mp4'), '-f', 'f32le', '-ac', '1', '-ar', String(RATE), '-'], { maxBuffer: 1 << 26 });
  const x = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  const listen = (s) => {
    const part = x.subarray(Math.round(s * RATE), Math.round((s + 0.1) * RATE));
    let turns = 0;
    let sum = 0;
    for (let i = 1; i < part.length; i++) { if (part[i - 1] < 0 !== part[i] < 0) turns++; sum += part[i] ** 2; }
    const level = Math.sqrt(sum / part.length);
    return [level < 0.004 ? 0 : Math.round(turns / 0.2 / 100) * 100, +level.toFixed(3)];
  };
  const heard = [0.5, 1.5, 2.5, 3.5].map(listen);
  check('the MP4 has the same sound at the same times', heard.map((v) => v[0]).join() === '0,400,800,1200', heard);
  check('and its volume', Math.abs(listen(4.85)[1] / heard[1][1] - 0.33) < 0.1, [listen(4.85), heard[1]]);
} finally {
  server.close();
  server.closeAllConnections();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed` : '\nsound passes');
process.exit(failed ? 1 : 0);
