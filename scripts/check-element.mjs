/**
 * Checks `<ygg-animation>` in a real browser (needs `npm run dev`, :5186): it loads .yggab and .ygga,
 * takes an animation in memory, fires its events, reports errors, honours reduced motion and cleans up.
 */
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); if (!ok) failed++; };

async function run(reduce) {
  const p = await b.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }]);
  await p.goto('http://localhost:5186/harness/element.html', { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => window.__el);
  return { p, errors };
}

{
  const { p, errors } = await run(false);
  const r = await p.evaluate(async () => {
    const { $, ink, parseYgga } = window.__el;
    const out = {};
    out.defined = !!customElements.get('ygg-animation');
    await $('bin').ready; await $('txt').ready;
    out.binInk = ink('bin'); out.txtInk = ink('txt');
    out.binPlaying = $('bin').player.playing; out.txtPlaying = $('txt').player.playing;
    out.aspect = $('bin').shadowRoot.querySelector('canvas').style.aspectRatio;
    out.label = $('bin').shadowRoot.querySelector('canvas').getAttribute('aria-label');
    // an animation in memory
    const mem = $('mem');
    mem.animation = parseYgga({ width: 100, height: 50, outPoint: 30, layers: [{ type: 'shape', shapes: [{ type: 'rect', size: [60, 30] }, { type: 'fill', color: '#e8452c' }], position: [50, 25] }] });
    await mem.ready;
    out.memInk = ink('mem'); out.memAspect = mem.shadowRoot.querySelector('canvas').style.aspectRatio;
    // methods and properties
    $('txt').pause(); out.paused = !$('txt').player.playing;
    $('txt').play(); out.resumed = $('txt').player.playing;
    $('bin').speed = 2; out.speed = $('bin').player.speed;
    $('bin').loop = false; out.loopOff = $('bin').player.loop;
    $('bin').setAttribute('loop', '3'); out.loopN = $('bin').player.loop;
    // events: complete fires when a short, non-looping one ends
    mem.removeAttribute('loop');
    const done = new Promise((res) => mem.addEventListener('complete', () => res(true), { once: true }));
    mem.play();
    out.complete = await Promise.race([done, new Promise((r) => setTimeout(() => r(false), 3000))]);
    // every attribute also works as a property (Solid and others assign properties)
    const m = $('mem');
    m.label = 'dynamic label'; out.labelProp = m.shadowRoot.querySelector('canvas').getAttribute('aria-label');
    m.label = null; out.labelCleared = m.shadowRoot.querySelector('canvas').getAttribute('aria-label') === null;
    m.fit = 'cover'; m.cache = false; m.expressions = false; m.marker = 'nope';
    out.props = [m.getAttribute('fit'), m.getAttribute('cache'), m.getAttribute('expressions'), m.getAttribute('marker')].join(',');
    out.propsBack = [m.fit, m.cache, m.expressions, m.marker].join(',');
    m.marker = null; m.expressions = true; m.setAttribute('segment', '5, 20'); m.direction = -1; m.subframes = false; m.dpr = 2;
    await m.ready;
    const c = m.shadowRoot.querySelector('canvas');
    out.more = [m.player.totalFrames, m.player.direction, m.segment.join('-'), m.subframes, c.width / c.clientWidth].join(',');
    const pic = Object.assign(document.createElement('canvas'), { width: 4, height: 4 });
    const g = pic.getContext('2d'); g.fillStyle = '#00ff00'; g.fillRect(0, 0, 4, 4);
    const im = document.body.appendChild(document.createElement('ygg-animation'));
    im.images = { p: pic };
    im.animation = parseYgga({ width: 20, height: 20, outPoint: 9, images: [{ id: 'p', width: 20, height: 20, uri: 'none.png' }], layers: [{ type: 'image', refId: 'p' }] });
    await im.ready;
    const ic = im.shadowRoot.querySelector('canvas');
    out.images = [...ic.getContext('2d').getImageData(ic.width / 2, ic.height / 2, 1, 1).data].join();
    im.remove();
    // errors
    out.badError = await new Promise((res) => { const bad = $('bad'); if (bad.dispatchEvent) setTimeout(() => res('timeout'), 2500); bad.addEventListener('error', (e) => res(String(e.detail?.message ?? e.detail)), { once: true }); bad.src = '/nope2.yggab'; });
    // cleanup
    const el = $('txt'); const pl = el.player; el.remove();
    out.destroyed = el.player === null;
    return out;
  });
  check('element is defined on import', r.defined);
  check('loads a .yggab', r.binInk > 1000, `ink ${r.binInk}`);
  check('loads a .ygga text file', r.txtInk > 100, `ink ${r.txtInk}`);
  check('autoplay starts playing', r.binPlaying);
  check('without autoplay it shows a frame and waits', r.txtPlaying === false);
  check('canvas takes the animation aspect ratio', /400\s*\/\s*400/.test(r.aspect), r.aspect);
  check('label becomes the accessible name', r.label === 'orbits');
  check('an animation in memory draws', r.memInk > 100 && /100\s*\/\s*50/.test(r.memAspect), `ink ${r.memInk}, ${r.memAspect}`);
  check('pause and play', r.paused && r.resumed);
  check('speed and loop attributes reach the player', r.speed === 2 && r.loopOff === false && r.loopN === 3, `speed ${r.speed}, loop ${r.loopOff}/${r.loopN}`);
  check('complete event fires', r.complete === true);
  check('label works as a property, and clears', r.labelProp === 'dynamic label' && r.labelCleared);
  check('fit, cache, expressions and marker work as properties', r.props === 'cover,false,false,nope' && r.propsBack === 'cover,false,false,nope', `${r.props} | ${r.propsBack}`);
  check('segment, direction, subframes and dpr', r.more === '15,-1,5-20,false,2', r.more);
  check('images replaces a picture', r.images === '0,255,0,255', r.images);
  check('a bad src fires error with a message', /404|Could not load|not a ygg-animation/.test(r.badError), r.badError);
  check('removing the element destroys the player', r.destroyed);
  check('no page errors', errors.length === 0, errors.join('; '));
  await p.close();
}
{
  const { p } = await run(true);
  const r = await p.evaluate(async () => {
    const { $ } = window.__el;
    await $('bin').ready;
    return { playing: $('bin').player.playing };
  });
  check('reduced motion: autoplay does not start', r.playing === false);
  await p.close();
}
await b.close();
process.exit(failed ? 1 : 0);
