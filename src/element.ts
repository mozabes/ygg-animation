/**
 * `<ygg-animation>`: the player as a custom element, for every framework that can write a tag
 * (Svelte, Solid, Vue, Astro, Angular, plain HTML). Importing this module defines the element.
 *
 *   <ygg-animation src="/anim.yggab" autoplay loop></ygg-animation>
 *
 * Attributes: `src` (a .yggab, .yggabz or .ygga URL), `autoplay`, `loop` (or `loop="3"`), `speed`,
 * `fit`, `expressions="false"`, `cache`, `marker` (the named range to play, when it plays), `label` (the accessible
 * name), `direction="-1"`, `volume="0.5"`, `muted`, `segment="30 90"`, `image-base`, `subframes="false"`, `dpr`. Properties: all of
 * those, plus `animation` (an AnimationT in memory), `overrides`, `images`, `imageLoader`, `gpuDevice` and
 * `player` (the underlying YggPlayer, once ready). Methods: `play`, `pause`, `stop`, `seek`,
 * `playMarker`, `read`. Events: `ready`, `loop`, `complete`, `error`. Style it like an `<img>`: it is
 * a block that takes the animation's aspect ratio; the canvas is `::part(canvas)`.
 *
 * GPU slots are filled through the `gpu` property.
 *
 * For a file with slots, a child with `slot="card"` fills the slot called card:
 *
 *   <ygg-animation src="/anim.yggab" autoplay><my-chart slot="card"></my-chart></ygg-animation>
 *
 * It pauses when scrolled out of view, and does not autoplay for people who prefer reduced motion.
 */
import { createController } from './controller.js';
import type { YggController, YggControllerOptions } from './controller.js';
import type { Fit, YggPlayer } from './player/player.js';
import { Feature, type AnimationT } from './schema/ygg-animation.js';
import type { Overrides } from './player/bindings.js';

// On a server there is no HTMLElement; the class must still be definable so importing is safe.
const Base: typeof HTMLElement = typeof HTMLElement === 'undefined' ? (class {} as never) : HTMLElement;

export class YggAnimationElement extends Base {
  static get observedAttributes() {
    return ['src', 'autoplay', 'loop', 'speed', 'fit', 'expressions', 'cache', 'marker', 'label', 'direction', 'volume', 'muted', 'segment', 'image-base', 'subframes', 'dpr'];
  }

  private canvas!: HTMLCanvasElement;
  /** Used in place of the canvas for a file with slots. */
  private stage!: HTMLElement;
  private controller!: YggController;
  private _animation: AnimationT | null = null;
  private _overrides: Overrides | null = null;
  private _gpu: YggControllerOptions['gpu'] = null;
  private _images: YggControllerOptions['images'];
  private _imageLoader: YggControllerOptions['imageLoader'];
  private _gpuDevice: YggControllerOptions['gpuDevice'];

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>:host{display:block;position:relative}canvas{display:block;width:100%;height:auto}.stage{width:100%}[hidden]{display:none!important}</style><canvas part="canvas" aria-hidden="true"></canvas><div part="stage" class="stage" role="group" hidden></div>';
    this.canvas = root.querySelector('canvas')!;
    this.stage = root.querySelector('.stage')!;
    this.controller = createController({
      watch: this,
      pick: (anim) => {
        const slotted = anim.requiredFeatures.includes(Feature.Slots);
        this.canvas.hidden = slotted;
        this.stage.hidden = !slotted;
        return slotted ? this.stage : this.canvas;
      },
    });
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
    this.sync();
  }

  get overrides(): Overrides | null {
    return this._overrides;
  }
  set overrides(o: Overrides | null) {
    this._overrides = o;
    this.controller.setOverrides(o);
  }

  /** WebGPU drawing for the file's GPU slots, by name or path. */
  get gpu(): YggControllerOptions['gpu'] {
    return this._gpu;
  }
  set gpu(content: YggControllerOptions['gpu']) {
    this._gpu = content;
    this.controller.setGpuSlots(content);
  }

  /** The app's own WebGPU device for GPU slots, instead of the page's shared one. */
  get gpuDevice(): YggControllerOptions['gpuDevice'] {
    return this._gpuDevice;
  }
  set gpuDevice(d: YggControllerOptions['gpuDevice']) {
    this._gpuDevice = d;
    this.sync();
  }

  /** Pictures to use for the file's image assets, by id. Give a new object to change one. */
  get images(): YggControllerOptions['images'] {
    return this._images;
  }
  set images(images: YggControllerOptions['images']) {
    this._images = images;
    this.sync();
  }

  /** Fetches the file's external images. Set it before `src`. */
  get imageLoader(): YggControllerOptions['imageLoader'] {
    return this._imageLoader;
  }
  set imageLoader(f: YggControllerOptions['imageLoader']) {
    this._imageLoader = f;
    this.sync();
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

  /** Loudness of the file's sound, 0 to 1. */
  get volume(): number {
    const v = Number(this.getAttribute('volume') ?? 1);
    return Number.isFinite(v) ? v : 1;
  }
  set volume(v: number) {
    this.setAttribute('volume', String(v));
  }
  get muted(): boolean {
    return this.hasAttribute('muted');
  }
  set muted(v: boolean) {
    this.toggleAttribute('muted', !!v);
  }

  get direction(): 1 | -1 {
    return Number(this.getAttribute('direction')) < 0 ? -1 : 1;
  }
  set direction(v: 1 | -1) {
    this.setAttribute('direction', String(v));
  }

  /** Frames to play, [from, to]; `segment="30 90"` as an attribute. */
  get segment(): [number, number] | null {
    const [from, to] = (this.getAttribute('segment') ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
    return Number.isFinite(from) && Number.isFinite(to) ? [from, to] : null;
  }
  set segment(v: [number, number] | null) {
    this.setOrRemove('segment', v && v.join(' '));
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

  /** Where the file's external images are. Default: the page. */
  get imageBase(): string | null {
    return this.getAttribute('image-base');
  }
  set imageBase(v: string | null) {
    this.setOrRemove('image-base', v);
  }
  /** false shows whole frames only. Default true. */
  get subframes(): boolean {
    return this.getAttribute('subframes') !== 'false';
  }
  set subframes(v: boolean) {
    this.setOrRemove('subframes', v ? null : 'false');
  }
  /** Canvas pixels per CSS pixel. Default: the display's. */
  get dpr(): number | null {
    return Number(this.getAttribute('dpr')) || null;
  }
  set dpr(v: number | null) {
    this.setOrRemove('dpr', v == null ? null : String(v));
  }

  private setOrRemove(name: string, v: string | null | undefined) {
    if (v == null) this.removeAttribute(name);
    else this.setAttribute(name, v);
  }

  /** The underlying player, once the animation has loaded. */
  get player(): YggPlayer | null {
    return this.controller.player;
  }

  /** Resolves when the current animation is loaded and its images decoded. */
  get ready(): Promise<void> {
    return this.controller.ready;
  }

  // ─── Methods ───

  play() {
    this.controller.play();
  }
  pause() {
    this.controller.pause();
  }
  stop() {
    this.controller.stop();
  }
  seek(frame: number) {
    this.controller.seek(frame);
  }
  playMarker(name: string): boolean {
    return this.controller.playMarker(name);
  }
  read(layer: string, path: string, frame?: number): unknown {
    return this.controller.read(layer, path, frame);
  }

  // ─── Lifecycle ───

  connectedCallback() {
    this.syncLabel();
    this.controller.update(this.options());
    this.controller.start();
  }

  disconnectedCallback() {
    this.controller.destroy();
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null) {
    if (old === value || !this.isConnected) return;
    if (name === 'label') this.syncLabel();
    else this.sync();
  }

  private sync() {
    if (this.isConnected) this.controller.update(this.options());
  }

  private syncLabel() {
    const label = this.getAttribute('label');
    for (const el of [this.canvas, this.stage]) {
      if (label) el.setAttribute('aria-label', label);
      else el.removeAttribute('aria-label');
    }
    // A canvas with no label is decorative: hidden from assistive tech rather than an unnamed image.
    if (label) {
      this.canvas.setAttribute('role', 'img');
      this.canvas.removeAttribute('aria-hidden');
    } else {
      this.canvas.removeAttribute('role');
      this.canvas.setAttribute('aria-hidden', 'true');
    }
  }

  /** The attributes and properties as controller options; events become DOM events. */
  private options(): YggControllerOptions {
    const cache = this.getAttribute('cache');
    const emit = (type: string, detail?: unknown) => this.dispatchEvent(new CustomEvent(type, { detail }));
    return {
      src: this.src,
      animation: this._animation,
      autoplay: this.autoplay,
      loop: this.loop,
      speed: this.speed,
      fit: (this.getAttribute('fit') as Fit | null) ?? undefined,
      marker: this.getAttribute('marker'),
      expressions: this.expressions,
      cache: cache === 'false' ? false : cache === 'fast' ? 'fast' : 'exact',
      direction: this.direction,
      volume: this.volume,
      muted: this.muted,
      segment: this.segment ?? undefined,
      subframes: this.subframes,
      dpr: this.dpr ?? undefined,
      imageBase: this.imageBase ?? undefined,
      images: this._images,
      imageLoader: this._imageLoader,
      gpuDevice: this._gpuDevice,
      overrides: this._overrides,
      gpu: this._gpu,
      onSlots: (slots) => {
        // A child with slot="name" (or slot="precomp/name") is shown in that box, by the browser's own slotting.
        for (const s of slots) {
          if (!s.element) continue;
          const byPath = Object.assign(document.createElement('slot'), { name: s.path });
          if (s.path !== s.name) byPath.append(Object.assign(document.createElement('slot'), { name: s.name }));
          s.element.append(byPath);
        }
      },
      onReady: () => emit('ready'),
      onLoop: () => emit('loop'),
      onComplete: () => emit('complete'),
      onError: (e) => emit('error', e),
    };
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
