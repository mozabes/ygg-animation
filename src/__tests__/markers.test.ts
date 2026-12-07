import { describe, expect, it } from 'vitest';
import { convertLottie, packAnimation } from '../convert/lottie-converter.js';
import { deserialize } from '../player/player.js';
import { parseYgga, stringifyYgga } from '../ygga/index.js';

const lottie = {
  v: '5.7.0', nm: 'm', w: 10, h: 10, fr: 30, ip: 0, op: 60, layers: [],
  markers: [{ tm: 0, cm: 'intro', dr: 20 }, { tm: 30, cm: 'hit', dr: 0 }],
};

describe('markers', () => {
  it('converts Lottie markers and keeps them through pack and decode', () => {
    const anim = deserialize(packAnimation(convertLottie(lottie)));
    expect(anim.markers.map((m) => [m.name, m.time, m.duration])).toEqual([['intro', 0, 20], ['hit', 30, 0]]);
  });

  it('round-trips through .ygga text', () => {
    const anim = convertLottie(lottie);
    const text = stringifyYgga(anim);
    expect(text).toContain('"markers"');
    const back = parseYgga(text);
    expect(back.markers.map((m) => [m.name, m.time, m.duration])).toEqual([['intro', 0, 20], ['hit', 30, 0]]);
  });

  it('reads markers written by hand', () => {
    const a = parseYgga('{ "width": 10, "height": 10, "outPoint": 60, "markers": [{ "name": "loop", "time": 10, "duration": 20 }] }');
    expect(a.markers[0].name).toBe('loop');
  });

  it('files without markers decode to an empty list', () => {
    expect(deserialize(packAnimation(convertLottie({ ...lottie, markers: undefined }))).markers).toEqual([]);
  });
});
