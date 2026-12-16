/**
 * Sound. Audio layers are flattened into cues (which recording, from which frame, how fast), and the cues are
 * either kept in step with the playhead through Web Audio, or mixed to one buffer for a video.
 *
 * Browsers refuse sound until the person has clicked or pressed something. Nothing waits for that: the picture
 * plays, and sound joins it in step once `play()`, `muted = false` or a volume change is called from a click.
 */
import { audioOf, precompOf } from '../layers.js';
import { ScalarValue, type AnimationT, type AudioAssetT, type LayerT } from '../schema/ygg-animation.js';
import { Bindings, type Overrides } from './bindings.js';
import { installExpressions } from './expressions.js';
import { resolveScalar } from './properties.js';

/** One audio layer, placed on the root timeline. */
export interface Cue {
  layer: LayerT;
  asset: number;
  /** Root frame at which the recording's first sample would play. */
  start: number;
  /** Seconds of recording per second of animation. */
  rate: number;
  /** Root frames between which it is heard. */
  from: number;
  to: number;
  /** The layer's own time at a root frame, for its volume. */
  inner: (frame: number) => number;
}

export const hasAudio = (anim: AnimationT): boolean => [anim, ...anim.precomps].some((c) => c.layers.some((l) => audioOf(l)));

/** Every audio layer of the file, through its precomps. `warn` hears of sound that cannot be placed. */
export function audioCues(anim: AnimationT, warn: (message: string) => void = () => {}): Cue[] {
  const cues: Cue[] = [];
  // Inside a composition, its frame is (root - offset) * speed.
  const walk = (layers: LayerT[], offset: number, speed: number, from: number, to: number) => {
    for (const layer of layers) {
      if (layer.hidden) continue;
      const lo = Math.max(from, offset + layer.inPoint / speed);
      const hi = Math.min(to, offset + layer.outPoint / speed);
      if (hi <= lo) continue;
      const stretch = layer.timeStretch || 1;
      const audio = audioOf(layer);
      if (audio && anim.audio[audio.audio]) {
        if (stretch < 0) warn(`the sound of layer "${layer.name}" is skipped: it plays backwards`);
        else cues.push({ layer, asset: audio.audio, start: offset + layer.startTime / speed, rate: speed / stretch, from: lo, to: hi, inner: (f) => (f - offset) * speed });
      }
      const pc = precompOf(layer);
      const inside = pc && anim.precomps[pc.precomp];
      if (!pc || !inside) continue;
      if (pc.timeRemapType !== ScalarValue.NONE || stretch < 0) {
        if (inside.layers.some((l) => audioOf(l))) warn(`the sound inside "${layer.name}" is skipped: its time is remapped`);
        continue;
      }
      walk(inside.layers, offset + layer.startTime / speed, speed / stretch, lo, hi);
    }
  };
  walk(anim.layers, 0, 1, anim.inPoint, anim.outPoint);
  return cues;
}

/** A cue's volume, 0 to 1 and up, at a root frame. */
const gainAt = (cue: Cue, frame: number, bindings?: Bindings) => {
  bindings?.prepare(cue.layer, cue.inner(frame));
  const a = audioOf(cue.layer)!;
  const v = resolveScalar(a.volumeType, a.volume, cue.inner(frame), 100) / 100;
  return Number.isFinite(v) ? Math.max(0, v) : 0;
};

async function bytesOf(asset: AudioAssetT, base?: string): Promise<ArrayBuffer> {
  // A copy: decoding takes the buffer away.
  if (asset.data.length) return new Uint8Array(asset.data).buffer;
  if (!asset.uri) throw new Error('it has neither data nor a uri');
  const from = base ?? (typeof location !== 'undefined' ? location.href : undefined);
  const res = await fetch(from ? new URL(String(asset.uri), from) : String(asset.uri));
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.arrayBuffer();
}

/** Decode the recordings the cues use. One that can't be read is reported and stays silent. */
async function decodeAll(anim: AnimationT, cues: Cue[], rate: number, base: string | undefined, warn: (message: string) => void): Promise<Map<number, AudioBuffer>> {
  const out = new Map<number, AudioBuffer>();
  if (typeof OfflineAudioContext === 'undefined') return out;
  // Decoding needs no permission, unlike playing.
  const decoder = new OfflineAudioContext(1, 1, rate);
  await Promise.all([...new Set(cues.map((c) => c.asset))].map(async (i) => {
    try {
      out.set(i, await decoder.decodeAudioData(await bytesOf(anim.audio[i], base)));
    } catch (e) {
      warn(`audio "${anim.audio[i].id}" could not be loaded: ${(e as Error)?.message || e}`);
    }
  }));
  return out;
}

// ─── Playing ─────────────────────────────────────────────────────────────

/** One context for the page (browsers allow only a few), asleep while nothing plays. */
let shared: AudioContext | null = null;
let users = 0;

interface Voice { source: AudioBufferSourceNode; gain: GainNode; at: number; offset: number; rate: number }

/** Seconds the sound may be off before it is started again in the right place. */
const DRIFT = 0.08;
const FADE = 0.012;

export class AudioTrack {
  readonly ready: Promise<void>;
  private cues: Cue[];
  private buffers = new Map<number, AudioBuffer>();
  private voices = new Map<Cue, Voice>();
  private master: GainNode | null = null;
  private awake = false;
  private _volume = 1;
  private _muted = false;

  constructor(private anim: AnimationT, base: string | undefined) {
    const said = new Set<string>();
    const warn = (m: string) => void (said.has(m) || (said.add(m), console.warn(`ygg-animation: ${m}`)));
    this.cues = audioCues(anim, warn);
    this.ready = decodeAll(anim, this.cues, 48000, base, warn).then((b) => void (this.buffers = b));
  }

  get volume() {
    return this._volume;
  }
  set volume(v: number) {
    this._volume = Math.max(0, Number.isFinite(v) ? v : 1);
    this.level();
  }
  get muted() {
    return this._muted;
  }
  set muted(m: boolean) {
    this._muted = m;
    this.level();
  }
  /** Is the browser letting sound through? */
  get allowed() {
    return shared?.state === 'running';
  }

  private level() {
    if (shared && this.master) this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, shared.currentTime, 0.01);
  }

  /** Playback starts. Called inside `play()`, so a click that led there counts as permission. */
  wake() {
    if (!this.cues.length || typeof AudioContext === 'undefined') return;
    shared ??= new AudioContext({ sampleRate: 48000 });
    if (!this.master) {
      this.master = shared.createGain();
      this.master.gain.value = this._muted ? 0 : this._volume;
      this.master.connect(shared.destination);
    }
    if (!this.awake) {
      this.awake = true;
      users++;
    }
    shared.resume().catch(() => {});
  }

  /** Everything stops now; `sync` picks up again from wherever the playhead is. */
  silence() {
    for (const cue of [...this.voices.keys()]) this.drop(cue);
  }

  /** Playback stopped. */
  sleep() {
    this.silence();
    if (!this.awake) return;
    this.awake = false;
    if (--users === 0) setTimeout(() => void (users === 0 && shared?.suspend().catch(() => {})), 100);
  }

  private drop(cue: Cue) {
    const v = this.voices.get(cue);
    if (!v || !shared) return;
    this.voices.delete(cue);
    // A short fade: cutting a wave off in the middle clicks.
    v.gain.gain.setTargetAtTime(0, shared.currentTime, FADE / 4);
    v.source.stop(shared.currentTime + FADE);
    v.source.onended = () => v.gain.disconnect();
  }

  /**
   * Called for every frame played, inside `bindings.use` when there are bindings. `speed` is negative when
   * playing backwards, which is silent.
   */
  sync(frame: number, speed: number, bindings?: Bindings) {
    if (!this.awake || !shared || shared.state !== 'running' || !this.master) return;
    const now = shared.currentTime;
    for (const cue of this.cues) {
      const buffer = this.buffers.get(cue.asset);
      const rate = cue.rate * speed;
      const want = ((frame - cue.start) / this.anim.frameRate) * cue.rate;
      const heard = buffer && speed > 0 && frame >= cue.from && frame < cue.to && want >= 0 && want < buffer.duration;
      const v = this.voices.get(cue);
      if (!heard) {
        if (v) this.drop(cue);
        continue;
      }
      if (v && v.rate === rate && Math.abs(v.offset + (now - v.at) * rate - want) < DRIFT * Math.max(1, rate)) {
        v.gain.gain.setTargetAtTime(gainAt(cue, frame, bindings), now, 0.015);
        continue;
      }
      if (v) this.drop(cue);
      const source = new AudioBufferSourceNode(shared, { buffer, playbackRate: rate });
      const gain = new GainNode(shared, { gain: gainAt(cue, frame, bindings) });
      source.connect(gain).connect(this.master);
      source.start(now, want);
      this.voices.set(cue, { source, gain, at: now, offset: want, rate });
    }
  }

  destroy() {
    this.sleep();
    const master = this.master;
    this.master = null;
    if (master) setTimeout(() => master.disconnect(), 50);
    this.buffers.clear();
  }
}

// ─── Mixing ──────────────────────────────────────────────────────────────

export interface MixOptions {
  /** Base URL for external recordings. Default: the page. */
  base?: string;
  sampleRate?: number;
  onWarning?: (message: string) => void;
  overrides?: Overrides | null;
  /** Run the file's expressions. Default true. */
  expressions?: boolean;
}

/** The whole animation's sound as one stereo buffer, or null if it has none. */
export async function mixAudio(anim: AnimationT, options: MixOptions = {}): Promise<AudioBuffer | null> {
  const warn = options.onWarning ?? ((m: string) => console.warn(`ygg-animation: ${m}`));
  const cues = audioCues(anim, warn);
  if (!cues.length) return null;
  const rate = options.sampleRate ?? 48000;
  const fps = anim.frameRate;
  const buffers = await decodeAll(anim, cues, rate, options.base, warn);
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(((anim.outPoint - anim.inPoint) / fps) * rate)), rate);
  const bindings = new Bindings(() => [...anim.layers, ...anim.precomps.flatMap((p) => p.layers)], fps);
  if (options.expressions !== false) installExpressions(bindings, anim, { onError: (e, layer, path) => warn(`expression on "${layer.name}" ${path}: ${(e as Error).message}`) });
  if (options.overrides) bindings.setOverrides(options.overrides);
  bindings.release();
  bindings.use(() => {
    for (const cue of cues) {
      const buffer = buffers.get(cue.asset);
      if (!buffer) continue;
      const first = Math.max(cue.from, cue.start);
      const offset = ((first - cue.start) / fps) * cue.rate;
      if (offset >= buffer.duration || first >= cue.to) continue;
      const when = (first - anim.inPoint) / fps;
      const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: cue.rate });
      const gain = new GainNode(ctx, { gain: gainAt(cue, first, bindings) });
      let last = gain.gain.value;
      for (let f = first + 1; f < cue.to; f++) {
        const v = gainAt(cue, f, bindings);
        if (v === last) continue;
        gain.gain.setValueAtTime(last, (f - 1 - anim.inPoint) / fps);
        gain.gain.linearRampToValueAtTime(v, (f - anim.inPoint) / fps);
        last = v;
      }
      source.connect(gain).connect(ctx.destination);
      source.start(when, offset);
      source.stop((cue.to - anim.inPoint) / fps);
    }
  });
  bindings.dispose();
  return ctx.startRendering();
}

/** A buffer as a 16-bit WAV file. */
export function toWav(buffer: AudioBuffer): Uint8Array<ArrayBuffer> {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const out = new DataView(new ArrayBuffer(44 + frames * channels * 2));
  const tag = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  out.setUint32(4, 36 + frames * channels * 2, true);
  tag(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, channels, true);
  out.setUint32(24, buffer.sampleRate, true);
  out.setUint32(28, buffer.sampleRate * channels * 2, true);
  out.setUint16(32, channels * 2, true);
  out.setUint16(34, 16, true);
  tag(36, 'data');
  out.setUint32(40, frames * channels * 2, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  for (let i = 0, at = 44; i < frames; i++) for (let c = 0; c < channels; c++, at += 2) out.setInt16(at, Math.max(-1, Math.min(1, data[c][i])) * 32767, true);
  return new Uint8Array(out.buffer);
}
