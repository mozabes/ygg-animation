/**
 * `<ygg-animation>`: the player as a custom element, for every framework that can write a tag
 * (Svelte, Solid, Vue, Astro, Angular, plain HTML). Importing this module defines the element.
 *
 *   <ygg-animation src="/anim.yggab" autoplay loop></ygg-animation>
 *
 * Attributes: `src` (a .yggab, .yggabz or .ygga URL), `autoplay`, `loop` (or `loop="3"`), `speed`,
 * `fit`, `expressions="false"`, `cache`, `marker` (a named range to play), `label` (the accessible
 * name). Properties: all of those, plus `animation` (an AnimationT in memory), `overrides` and
 * `player` (the underlying YggPlayer, once ready). Methods: `play`, `pause`, `stop`, `seek`,
 * `playMarker`, `read`. Events: `ready`, `loop`, `complete`, `error`. Style it like an `<img>`: it is
 * a block that takes the animation's aspect ratio; the canvas is `::part(canvas)`.
 *
 * It pauses when scrolled out of view, and does not autoplay for people who prefer reduced motion.
 */
import { createPlayerFromAnimation, decode } from './player/player.js';
import type { Fit, PlayerOptions, YggPlayer } from './player/player.js';
import type { AnimationT } from './schema/ygg-animation.js';
import type { Overrides } from './player/bindings.js';
import { parseYgga } from './ygga/index.js';

// On a server there is no HTMLElement; the class must still be definable so importing is safe.
const Base: typeof HTMLElement = typeof HTMLElement === 'undefined' ? (class {} as never) : HTMLElement;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const FITS = new Set<string>(['contain', 'cover', 'fill', 'none']);

/** Bytes of a .yggab / .yggabz, or the text of a .ygga, to an animation. */
async function load(url: string, signal: AbortSignal): Promise<AnimationT> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Could not load ${url}: ${res.status} ${res.statusText}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // JSON text (.ygga) starts with { after any whitespace; the binary formats never do.
  let i = 0;
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x09 || bytes[i] === 0xef || bytes[i] === 0xbb || bytes[i] === 0xbf)) i++;
  if (bytes[i] === 0x7b) return parseYgga(new TextDecoder().decode(bytes));
  return decode(bytes);
}

export class YggAnimationElement extends Base {
  static get observedAttributes() {
    return ['src', 'autoplay', 'loop', 'speed', 'fit', 'expressions', 'cache', 'marker', 'label'];
  }

  private canvas!: HTMLCanvasElement;
  private _player: YggPlayer | null = null;
  private _animation: AnimationT | null = null;
  private _overrides: Overrides | null = null;
  private abort: AbortController | null = null;
  private visible = true;
  private wantsPlay = false;
  private observer: IntersectionObserver | null = null;
  private generation = 0;
  private _ready: Promise<void> = Promise.resolve();

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>:host{display:block;position:relative}canvas{display:block;width:100%;height:auto}</style><canvas part="canvas" role="img"></canvas>';
    this.canvas = root.querySelector('canvas')!;
  }

  // ─── Properties ───

  get src(): string | null {
    return this.getAttribute('src');
  }
  set src(v: string | null) {
    this.setOrRemove('src', v);
  }

  /** An animation already in memory (instead of `src`). */
  get animation(): AnimationT | null {
    return this._animation;
  }
  set animation(a: AnimationT | null) {
    this._animation = a;
    if (this.isConnected) this.build();
  }

  get overrides(): Overrides | null {
    return this._overrides;
  }
  set overrides(o: Overrides | null) {
    this._overrides = o;
    this._player?.setOverrides(o);
  }

  get autoplay(): boolean {
    return this.hasAttribute('autoplay');
  }
  set autoplay(v: boolean) {
    this.toggleAttribute('autoplay', !!v);
  }

  get loop(): boolean | number {
    const a = this.getAttribute('loop');
    if (a === null) return false;
    const n = Number(a);
    return a === '' || a === 'true' || Number.isNaN(n) ? true : n;
  }
  set loop(v: boolean | number) {
    if (v === false) this.removeAttribute('loop');
    else this.setAttribute('loop', v === true ? '' : String(v));
  }

  get speed(): number {
    return Number(this.getAttribute('speed') ?? 1) || 1;
  }
  set speed(v: number) {
    this.setAttribute('speed', String(v));
  }

  // The remaining attributes, as properties too: frameworks such as Solid assign dynamic values as
  // properties, and an assignment with no setter would quietly do nothing.
  get label(): string | null {
    return this.getAttribute('label');
  }
  set label(v: string | null) {
    this.setOrRemove('label', v);
  }
  get fit(): Fit | null {
    return this.getAttribute('fit') as Fit | null;
  }
  set fit(v: Fit | null) {
    this.setOrRemove('fit', v);
  }
  get marker(): string | null {
    return this.getAttribute('marker');
  }
  set marker(v: string | null) {
    this.setOrRemove('marker', v);
  }
  get cache(): 'exact' | 'fast' | 'false' | null {
    return this.getAttribute('cache') as 'exact' | 'fast' | 'false' | null;
  }
  set cache(v: 'exact' | 'fast' | 'false' | false | null) {
    this.setOrRemove('cache', v === false ? 'false' : v);
  }
  /** false plays the keyframed values and runs no expressions. Default true. */
  get expressions(): boolean {
    return this.getAttribute('expressions') !== 'false';
  }
  set expressions(v: boolean) {
    this.setOrRemove('expressions', v ? null : 'false');
  }

  private setOrRemove(name: string, v: string | null | undefined) {
    if (v == null) this.removeAttribute(name);
    else this.setAttribute(name, v);
  }

  /** The underlying player, once the animation has loaded. */
  get player(): YggPlayer | null {
    return this._player;
  }

  /** Resolves when the current animation is loaded and its images decoded. */
  get ready(): Promise<void> {
    return this._ready;
  }

  // ─── Methods ───

  play() {
    this.wantsPlay = true;
    if (this.visible) this._player?.play();
  }
  pause() {
    this.wantsPlay = false;
    this._player?.pause();
  }
  stop() {
    this.wantsPlay = false;
    this._player?.stop();
  }
  seek(frame: number) {
    this._player?.seek(frame);
  }
  playMarker(name: string): boolean {
    const ok = this._player?.playMarker(name) ?? false;
    if (ok) this.wantsPlay = true;
    return ok;
  }
  read(layer: string, path: string, frame?: number): unknown {
    return this._player?.read(layer, path, frame);
  }

  // ─── Lifecycle ───

  connectedCallback() {
    if (typeof IntersectionObserver === 'function') {
      this.observer = new IntersectionObserver((entries) => {
        this.visible = entries[entries.length - 1].isIntersecting;
        if (!this._player) return;
        if (!this.visible) this._player.pause();
        else if (this.wantsPlay) this._player.play();
      });
      this.observer.observe(this);
    }
    this.syncLabel();
    this.build();
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    this.observer = null;
    this.teardown();
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null) {
    if (old === value || !this.isConnected) return;
    const p = this._player;
    switch (name) {
      case 'src':
        this.build();
        break;
      case 'autoplay':
        if (value !== null && p && !reducedMotion()) this.play();
        break;
      case 'loop':
        if (p) p.loop = this.loop;
        break;
      case 'speed':
        if (p) p.speed = this.speed;
        break;
      case 'marker':
        if (value && p) this.playMarker(value);
        break;
      case 'label':
        this.syncLabel();
        break;
      default:
        this.build(); // fit, expressions, cache: options the player is made with
    }
  }

  private syncLabel() {
    const label = this.getAttribute('label');
    if (label) this.canvas.setAttribute('aria-label', label);
    else this.canvas.removeAttribute('aria-label');
  }

  private teardown() {
    this.abort?.abort();
    this.abort = null;
    this.generation++;
    this._player?.destroy();
    this._player = null;
  }

  private options(): PlayerOptions {
    const fit = this.getAttribute('fit');
    const cache = this.getAttribute('cache');
    return {
      autoplay: false,
      loop: this.loop,
      speed: this.speed,
      fit: fit && FITS.has(fit) ? (fit as Fit) : undefined,
      expressions: this.getAttribute('expressions') !== 'false',
      cache: cache === 'false' ? false : cache === 'fast' ? 'fast' : 'exact',
      overrides: this._overrides ?? undefined,
    };
  }

  /** (Re)create the player from `animation`, or from `src`. */
  private build() {
    this.teardown();
    const generation = this.generation;
    const abort = (this.abort = new AbortController());
    const finish = (anim: AnimationT) => {
      if (generation !== this.generation) return Promise.resolve();
      const cv = this.canvas;
      cv.style.aspectRatio = `${anim.width} / ${anim.height}`;
      const player = createPlayerFromAnimation(cv, anim, this.options());
      this._player = player;
      player.onLoop = () => this.dispatchEvent(new CustomEvent('loop'));
      player.onComplete = () => {
        this.wantsPlay = false;
        this.dispatchEvent(new CustomEvent('complete'));
      };
      const marker = this.getAttribute('marker');
      const start = this.autoplay && !reducedMotion();
      if (marker && player.playMarker(marker)) this.wantsPlay = true;
      else if (start) this.play();
      else {
        // Paused: show a frame that has something in it, as the site's examples do.
        player.seek(player.inPoint + (player.outPoint - player.inPoint) * 0.35);
      }
      if (!this.visible) player.pause();
      return player.ready.then(() => {
        if (generation === this.generation) this.dispatchEvent(new CustomEvent('ready'));
      });
    };
    const fail = (e: unknown) => {
      if ((e as Error)?.name === 'AbortError' || generation !== this.generation) return;
      this.dispatchEvent(new CustomEvent('error', { detail: e }));
    };
    if (this._animation) this._ready = Promise.resolve().then(() => finish(this._animation!)).catch(fail);
    else if (this.src) this._ready = load(this.src, abort.signal).then(finish).catch(fail);
    else this._ready = Promise.resolve();
  }
}

/** Define the element under another tag name (it is defined as `ygg-animation` on import). */
export function defineYggAnimation(tag = 'ygg-animation'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tag)) customElements.define(tag, YggAnimationElement as unknown as CustomElementConstructor);
}

defineYggAnimation();

declare global {
  interface HTMLElementTagNameMap {
    'ygg-animation': YggAnimationElement;
  }
}
