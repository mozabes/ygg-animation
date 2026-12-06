/**
 * CPU-profile our renderer on one Lottie file (self time by function, from V8's sampling profiler).
 *   node bench/profile.mjs file.json [frames=120]
 */
import puppeteer from 'puppeteer-core';
import { readFileSync } from 'node:fs';
const [file, n = '120'] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/chromium', headless: true, args: ['--no-sandbox'], protocolTimeout: 600000 });
const p = await b.newPage();
await p.goto('http://localhost:5186/bench/render.html' + (process.env.CACHE ? '?cache=' + process.env.CACHE : ''), { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__bench);
await p.evaluate((t) => window.__bench.prepare(t), JSON.stringify(JSON.parse(readFileSync(file, 'utf8'))));
await p.evaluate(() => window.__spin(24)); // warm up
const c = await p.createCDPSession();
await c.send('Profiler.enable');
await c.send('Profiler.setSamplingInterval', { interval: 200 });
await c.send('Profiler.start');
const t0 = Date.now();
await p.evaluate((k) => window.__spin(k), Number(n));
const ms = Date.now() - t0;
const { profile } = await c.send('Profiler.stop');
const self = new Map();
const dt = profile.timeDeltas;
const byId = new Map(profile.nodes.map((nd) => [nd.id, nd]));
profile.samples.forEach((id, i) => {
  const f = byId.get(id).callFrame;
  const key = `${f.functionName || '(anon)'}  ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`;
  self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0));
});
const total = [...self.values()].reduce((a, v) => a + v, 0);
console.log(`${n} frames in ${ms} ms (${(ms / n).toFixed(2)} ms/frame)\n`);
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP ?? 14))) console.log(`${((v / total) * 100).toFixed(1).padStart(5)}%  ${(v / 1000 / n).toFixed(2).padStart(7)} ms/f  ${k}`);
await b.close();
