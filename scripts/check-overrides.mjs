/**
 * Browser check for property overrides: each override changes the picture, and clearing puts it
 * back exactly. Needs the harness (`npm run dev`). Exits 1 on failure.
 */
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto('http://localhost:5186/?s=multi-layer', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__ygg?.player());
const r = await p.evaluate(async () => {
  const pl = window.__ygg.player();
  await pl.ready;
  pl.pause();
  // Chromium moves a canvas to software rendering after a few readbacks; settle that first.
  for (let i = 0; i < 4; i++) {
    pl.seek(20);
    window.__ygg.pixels();
  }
  const base = window.__ygg.pixels();
  const cases = {
    opacity: { 'Orbiter 1': { 'transform.opacity': 20 } },
    color: { 'Orbiter 1': { 'shapes/#0/#1.color': '#00ff00' } },
    fn: { 'Parent Null': { 'transform.rotation': (v) => v + 45 } },
  };
  const out = {};
  for (const [k, o] of Object.entries(cases)) {
    pl.setOverrides(o);
    const changed = window.__ygg.pixels() !== base;
    pl.setOverrides(null);
    out[k] = { changed, restored: window.__ygg.pixels() === base };
  }
  return out;
});
console.log(JSON.stringify(r));
const ok = Object.values(r).every((x) => x.changed && x.restored) && errs.length === 0;
if (errs.length) console.log(errs);
console.log(ok ? 'overrides ok' : 'overrides FAILED');
await b.close();
process.exit(ok ? 0 : 1);
