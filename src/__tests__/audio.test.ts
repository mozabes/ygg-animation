import { describe, expect, it } from 'vitest';
import { convertLottie, packAnimation, type LottieAnimation } from '../convert/lottie-converter.js';
import { audioOf } from '../layers.js';
import { audioCues } from '../player/audio.js';
import { deserialize } from '../player/player.js';
import { checkYgga, parseYgga, stringifyYgga } from '../ygga/index.js';

const file = (layers: object[], more: object = {}) =>
  parseYgga({ width: 10, height: 10, frameRate: 30, outPoint: 100, audio: [{ id: 'talk', mime: 'audio/wav', uri: 'talk.wav' }], layers, ...more });
const at = (c: { start: number; rate: number; from: number; to: number }) => [c.start, c.rate, c.from, c.to];

describe('audio layers', () => {
  it('survive text and binary', () => {
    const anim = file([{ type: 'audio', name: 'voice', refId: 'talk', startTime: 12, volume: { keys: [{ t: 0, v: 0 }, { t: 10, v: 80 }] } }]);
    const again = deserialize(packAnimation(parseYgga(stringifyYgga(deserialize(packAnimation(anim))))));
    expect(String(again.audio[0].uri)).toBe('talk.wav');
    expect(audioOf(again.layers[0])!.audio).toBe(0);
    expect(stringifyYgga(again)).toBe(stringifyYgga(anim));
    expect(again.requiredFeatures).toEqual([]); // a runtime without sound may still play it
  });
  it('a file without sound has no trace of it', () => {
    const silent = parseYgga({ width: 10, height: 10, outPoint: 9, layers: [{ type: 'null', name: 'a' }] });
    const bytes = packAnimation(silent);
    packAnimation(file([{ type: 'audio', refId: 'talk' }]));
    expect(packAnimation(silent)).toEqual(bytes);
    expect(deserialize(bytes).audio).toEqual([]);
  });
  it('name a recording the file has', () => {
    const issues = checkYgga(JSON.stringify({ width: 1, height: 1, outPoint: 9, audio: [{ id: 'talk' }], layers: [{ type: 'audio', refId: 'tlak' }] }));
    expect(issues[0].message).toContain('did you mean "talk"');
  });
  it('become cues on the root timeline, through precomps', () => {
    const anim = file([
      { type: 'audio', name: 'plain', refId: 'talk', startTime: 20, inPoint: 20, outPoint: 60 },
      { type: 'audio', name: 'off', refId: 'talk', hidden: true },
      { type: 'precomp', name: 'twice', refId: 'scene', startTime: 10, inPoint: 10, outPoint: 40, timeStretch: 2 },
    ], { precomps: [{ id: 'scene', layers: [{ type: 'audio', name: 'in', refId: 'talk', startTime: 5, inPoint: 5, outPoint: 100 }] }] });
    const cues = audioCues(anim);
    expect(cues.map(at)).toEqual([[20, 1, 20, 60], [20, 0.5, 20, 40]]);
    expect(cues[1].inner(20)).toBe(5);
  });
  it('are reported when their time cannot be followed', () => {
    const said: string[] = [];
    const anim = file([{ type: 'precomp', name: 'bent', refId: 'scene', timeRemap: 1 }], { precomps: [{ id: 'scene', layers: [{ type: 'audio', refId: 'talk' }] }] });
    expect(audioCues(anim, (m) => said.push(m))).toEqual([]);
    expect(said[0]).toContain('"bent"');
  });
  it('come from Lottie, with their volume', () => {
    const dropped: string[] = [];
    const anim = convertLottie({
      v: '5.7.0', w: 9, h: 9, fr: 30, ip: 0, op: 90,
      assets: [{ id: 'a1', p: 'song.mp3', u: 'audio/', e: 0 }, { id: 'a2', p: 'pic.png', u: '', w: 1, h: 1, e: 0 }],
      layers: [{ ty: 6, nm: 'song', ind: 1, refId: 'a1', ip: 0, op: 90, st: 3, ks: {}, au: { lv: { a: 0, k: [40, 40] } } }],
    } as unknown as LottieAnimation, { onUnsupported: (f) => dropped.push(f) });
    expect(dropped).toEqual([]);
    expect([anim.audio.map((a) => [a.id, a.mime, a.uri]), anim.images.map((i) => i.id)]).toEqual([[['a1', 'audio/mpeg', 'audio/song.mp3']], ['a2']]);
    expect((audioOf(anim.layers[0])!.volume as { value: number }).value).toBe(40);
  });
});
