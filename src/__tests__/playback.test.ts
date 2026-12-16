import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createController, type YggControllerOptions } from '../controller.js';
import { createPlayerFromAnimation, type PlayerOptions } from '../player/player.js';
import { resolveVector } from '../player/properties.js';
import type { AnimationT } from '../schema/ygg-animation.js';
import { parseYgga } from '../ygga/index.js';

// A clock, animation frames and a canvas, all driven by hand.
let now = 0;
let queue: ((t: number) => void)[] = [];
let reduce = false;
let seen: ((entries: { isIntersecting: boolean }[]) => void) | null = null;

/** Run one animation frame whose timestamp is `t`. */
function frameAt(t: number) {
  const due = queue;
  queue = [];
  for (const f of due) f(t);
}
function run(seconds: number) {
  for (let i = 0; i < seconds * 60; i++) frameAt((now += 1000 / 60));
}

beforeEach(() => {
  now = 1000;
  queue = [];
  reduce = false;
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => queue.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => (queue = []));
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
  vi.stubGlobal('IntersectionObserver', class { constructor(cb: typeof seen) { seen = cb; } observe() {} disconnect() {} });
});
afterEach(() => vi.unstubAllGlobals());

/** A canvas that notes where each thing was drawn. */
function canvas() {
  const at: number[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : k === 'setTransform' ? (...m: number[]) => at.push(m[4]) : () => undefined),
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  const el = { width: 100, height: 100, clientWidth: 100, clientHeight: 100, style: {}, getContext: () => ctx, getAttribute: () => '100' };
  return { el: el as unknown as HTMLCanvasElement, at };
}

/** One square moving a pixel a frame, so where it is drawn says which frame is shown. 60 frames at 30 a second. */
const file = (extra = {}) =>
  parseYgga(JSON.stringify({
    width: 100, height: 100, frameRate: 30, outPoint: 60,
    markers: [{ name: 'mid', time: 10, duration: 20 }, { name: 'end', time: 40, duration: 10 }],
    layers: [{ type: 'solid', name: 'box', width: 10, height: 10, color: '#ff0000', position: { keys: [{ t: 0, v: [0, 0] }, { t: 60, v: [60, 0] }] }, ...extra }],
  }));

function player(options: PlayerOptions = {}, anim: AnimationT = file()) {
  const { el, at } = canvas();
  const p = createPlayerFromAnimation(el, anim, { dpr: 1, loop: false, ...options });
  return { p, shown: () => Math.max(...at.splice(0)) };
}

describe('player', () => {
  it('does not end when the first frame began before play()', () => {
    const { p } = player();
    let done = 0;
    p.onComplete = () => done++;
    p.play();
    frameAt(now - 12);
    expect(done).toBe(0);
    expect(p.playing).toBe(true);
    expect(p.currentFrame).toBe(0);
  });

  it('plays once and stops, or the number of times asked', () => {
    for (const [loop, loops] of [[false, 0], [3, 2]] as const) {
      const { p } = player({ loop });
      let done = 0, looped = 0;
      p.onComplete = () => done++;
      p.onLoop = () => looped++;
      p.play();
      run(7);
      expect([done, looped, p.playing]).toEqual([1, loops, false]);
    }
  });

  it('follows loop as it changes, and counts plays across a pause', () => {
    const { p } = player({ loop: true });
    let done = 0;
    p.onComplete = () => done++;
    p.play();
    run(3);
    p.loop = false;
    run(2);
    expect([done, p.playing]).toEqual([1, false]);
    let looped = 0;
    p.onLoop = () => looped++;
    p.loop = 3;
    p.play();
    run(3);
    p.pause();
    p.play();
    run(4);
    expect([done, looped, p.playing]).toEqual([2, 2, false]);
  });

  it('says once when an override names nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { p } = player();
    for (let i = 0; i < 3; i++) p.setOverrides({ box: { 'transform.opactiy': i, 'transform.opacity': 50 }, gone: { x: 1 } });
    expect(warn.mock.calls.map((c) => /"(.*)"/.exec(String(c[0]))![1])).toEqual(['gone', 'box: transform.opactiy']);
    warn.mockRestore();
  });

  it('a finished range shows its own last frame, not the next range', () => {
    const { p, shown } = player();
    p.playMarker('mid');
    run(2);
    expect(p.playing).toBe(false);
    shown();
    p.resize();
    const x = shown();
    expect(x).toBeLessThan(30);
    expect(x).toBeGreaterThan(29.9);
  });

  it('a segment with no length shows its frame', () => {
    const { p, shown } = player();
    p.setSegment([5, 5]);
    shown();
    p.resize();
    expect(shown()).toBeCloseTo(5);
  });

  it('a poster is shown without moving the playhead', () => {
    const { p, shown } = player();
    shown();
    p.showPoster(21);
    expect(shown()).toBeCloseTo(21);
    expect(p.currentFrame).toBe(0);
    p.play();
    frameAt(now);
    expect(shown()).toBeCloseTo(0);
  });

  it('players sharing an animation keep their overrides and expressions to themselves', () => {
    const anim = file({ expressions: [{ path: 'transform.position', source: '$bm_rt = add(value, [100, 0]);' }] });
    const a = player({}, anim);
    const b = player({}, anim);
    const c = player({ expressions: false }, anim);
    a.p.setOverrides({ box: { 'transform.position': [77, 0] } });
    for (const one of [a, b, c]) { one.shown(); one.p.seek(10); }
    expect([a.shown(), b.shown(), c.shown()]).toEqual([77, 110, 10]);
    expect(b.p.read('box', 'transform.position', 20)).toEqual([120, 0]);
    const t = anim.layers[0].transform!;
    expect(resolveVector(t.positionType, t.position, 30)).toEqual([30, 0]);
  });
});

describe('controller', () => {
  async function control(options: YggControllerOptions = {}, before?: (c: ReturnType<typeof createController>) => void) {
    const { el, at } = canvas();
    const all = { animation: file(), dpr: 1, ...options };
    const c = createController(el, all);
    c.start();
    before?.(c);
    await c.ready;
    return { c, update: (o: YggControllerOptions) => c.update(Object.assign(all, o)), shown: () => Math.max(...at.splice(0)) };
  }

  it('waits on a frame with something in it, and play() starts from the beginning', async () => {
    const { c, shown } = await control();
    expect(c.player!.playing).toBe(false);
    expect(shown()).toBeCloseTo(21);
    c.play();
    expect(c.player!.currentFrame).toBe(0);
  });

  it('remembers play() and pause() given before the file has loaded', async () => {
    expect((await control({}, (c) => c.play())).c.player!.playing).toBe(true);
    expect((await control({ autoplay: true }, (c) => c.pause())).c.player!.playing).toBe(false);
  });

  it('remembers play() given before it starts (an element not yet on the page)', async () => {
    const c = createController(canvas().el);
    c.play();
    c.update({ animation: file(), dpr: 1 });
    c.start();
    await c.ready;
    expect(c.player!.playing).toBe(true);
  });

  it('remembers seek() given before the file has loaded', async () => {
    const { c } = await control({}, (c) => c.seek(12));
    expect([c.player!.playing, c.player!.currentFrame]).toEqual([false, 12]);
    const going = (await control({ autoplay: true }, (c) => c.seek(12))).c.player!;
    expect([going.playing, going.currentFrame]).toEqual([true, 12]);
  });

  it('volume and muted reach the player, and follow changes', async () => {
    const { c, update } = await control({ volume: 0.4, muted: true });
    expect([c.player!.volume, c.player!.muted, c.player!.hasAudio]).toEqual([0.4, true, false]);
    update({ volume: 0.9, muted: false });
    expect([c.player!.volume, c.player!.muted]).toEqual([0.9, false]);
  });

  it('a marker is the range to play, not a reason to play', async () => {
    const still = (await control({ marker: 'mid' })).c.player!;
    expect([still.playing, still.currentFrame, still.totalFrames]).toEqual([false, 10, 20]);
    const moving = (await control({ marker: 'mid', autoplay: true })).c.player!;
    expect([moving.playing, moving.currentFrame]).toEqual([true, 10]);
    reduce = true;
    expect((await control({ marker: 'mid', autoplay: true })).c.player!.playing).toBe(false);
  });

  it('changing the marker plays the new range if it would be playing, and removing it plays everything', async () => {
    const { c, update } = await control({ marker: 'mid', autoplay: true });
    update({ marker: 'end' });
    expect([c.player!.playing, c.player!.currentFrame]).toEqual([true, 40]);
    update({ marker: null });
    expect(c.player!.totalFrames).toBe(60);
    c.pause();
    update({ marker: 'mid' });
    expect([c.player!.playing, c.player!.currentFrame]).toEqual([false, 10]);
  });

  it('stops out of view and goes on in view, only if it was playing', async () => {
    const { c } = await control({ autoplay: true });
    seen!([{ isIntersecting: false }]);
    expect(c.player!.playing).toBe(false);
    seen!([{ isIntersecting: true }]);
    expect(c.player!.playing).toBe(true);
    c.pause();
    seen!([{ isIntersecting: false }]);
    seen!([{ isIntersecting: true }]);
    expect(c.player!.playing).toBe(false);
  });

  it('a new file does not inherit play() from the old one', async () => {
    const { c, update } = await control({}, (c) => c.play());
    update({ animation: file() });
    await c.ready;
    expect(c.player!.playing).toBe(false);
  });
});
