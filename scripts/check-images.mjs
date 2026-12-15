/**
 * Image loading end to end, in a real browser: external files, imageBase, imageLoader, replacing
 * an image at run time, and a missing file. Needs the harness (`npm run dev`). Exits 1 on failure.
 */
import puppeteer from 'puppeteer-core';

const b = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const p = await b.newPage();
const warnings = [];
p.on('console', (m) => { if ((m.type() === 'warning' || m.type() === 'warn') && /ygg-animation/.test(m.text())) warnings.push(m.text()); });
await p.goto('http://localhost:5186/', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__yggLib);

const results = await p.evaluate(async () => {
  const lib = window.__yggLib;
  const out = {};
  const json = (u, file) => ({
    v: '5.7.0', fr: 30, ip: 0, op: 30, w: 64, h: 64, nm: 'img', ddd: 0,
    assets: [{ id: 'img_0', w: 64, h: 64, u, p: file, e: 0 }],
    layers: [{ ddd: 0, ty: 2, ind: 1, nm: 'pic', refId: 'img_0', ip: 0, op: 30, st: 0, sr: 1, ks: { o: { a: 0, k: 100 }, p: { a: 0, k: [0, 0, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] }, r: { a: 0, k: 0 } } }],
  });
  const make = async (j, options = {}) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    canvas.style.width = canvas.style.height = '64px';
    document.body.append(canvas);
    const bytes = lib.convertLottieToYgganim(j);
    const player = lib.createPlayer(canvas, bytes, { dpr: 1, autoplay: false, ...options });
    await player.ready;
    player.seek(0);
    const px = (x, y) => Array.from(canvas.getContext('2d').getImageData(x, y, 1, 1).data);
    return { player, px, bytes, canvas };
  };
  const blue = (c) => c[2] > 200 && c[0] < 80 && c[3] === 255;
  const yellow = (c) => c[0] > 200 && c[1] > 150 && c[2] < 100 && c[3] === 255;
  const red = (c) => c[0] > 200 && c[1] < 60 && c[2] < 60 && c[3] === 255;
  const nothing = (c) => c[3] === 0;
  const dir = '/src/__tests__/fixtures/images/';

  // 1. A path relative to the page (u + p), nothing embedded.
  let t = await make(json(dir, 'checker.png'));
  out.externalFromPage = blue(t.px(10, 10)) && yellow(t.px(10, 50));
  out.externalNotEmbedded = t.bytes.length < 1500;
  out.imageIds = JSON.stringify(t.player.imageIds);

  // 2. imageBase
  t = await make(json('images/', 'checker.png'), { imageBase: location.origin + '/src/__tests__/fixtures/' });
  out.imageBase = blue(t.px(10, 10)) && yellow(t.px(10, 50));

  // 3. imageLoader (here: bytes from a fetch, as a bundler or an auth layer might supply)
  let asked;
  t = await make(json('x/', 'checker.png'), {
    imageLoader: async (uri, id) => { asked = [uri, id]; return new Uint8Array(await (await fetch(dir + 'checker.png')).arrayBuffer()); },
  });
  out.imageLoader = blue(t.px(10, 10)) && JSON.stringify(asked) === JSON.stringify(['x/checker.png', 'img_0']);

  // 4. replace at run time, then go back
  t = await make(json(dir, 'checker.png'));
  const redCanvas = Object.assign(document.createElement('canvas'), { width: 8, height: 8 });
  const rc = redCanvas.getContext('2d'); rc.fillStyle = '#ff0000'; rc.fillRect(0, 0, 8, 8);
  await t.player.setImage('img_0', redCanvas);
  out.setImageCanvas = red(t.px(10, 10)) && red(t.px(50, 50)); // an 8x8 picture fills the asset's 64x64
  await t.player.setImage('img_0', dir + 'checker.png');
  out.setImageUrl = blue(t.px(10, 10));
  await t.player.setImage('img_0', redCanvas);
  await t.player.setImage('img_0', null);
  out.setImageNullRestores = blue(t.px(10, 10));

  // 5. supplied up front, for an embedded-free file whose own image doesn't exist
  t = await make(json('nowhere/', 'missing.png'), { images: { img_0: redCanvas } });
  out.imagesOption = red(t.px(10, 10));

  // 6. a missing file: nothing drawn, ready still resolves, no throw
  t = await make(json('nowhere/', 'missing.png'));
  out.missingDrawsNothing = nothing(t.px(10, 10));

  // 7. embedded bytes win over the uri
  const embedded = lib.convertLottie(json(dir, 'checker.png'), { resolveImage: () => new Uint8Array(0) });
  out.emptyResolveKeepsUri = String(embedded.images[0].uri) === dir + 'checker.png';
  return out;
});

let bad = 0;
for (const [k, v] of Object.entries(results)) {
  const ok = v === true || (k === 'imageIds' && v === '["img_0"]');
  console.log((ok ? 'ok   ' : 'FAIL ') + k + (ok ? '' : `  (${v})`));
  if (!ok) bad++;
}
const miss = warnings.filter((w) => /missing\.png|img_0/.test(w)).length;
console.log(miss === 1 ? 'ok   one warning for the missing file' : `FAIL ${miss} warnings for the missing file (want 1): ${warnings.join(' | ')}`);
if (miss !== 1) bad++;
await b.close();
process.exit(bad ? 1 : 0);
