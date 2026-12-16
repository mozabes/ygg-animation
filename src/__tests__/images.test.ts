import { describe, it, expect } from 'vitest';
import { convertLottie, packAnimation, type LottieAnimation } from '../convert/lottie-converter.js';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileInside } from '../convert/files.js';
import { deserialize } from '../player/player.js';

// 1x1 transparent PNG.
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const file = (assets: unknown[]) =>
  ({
    v: '5.7.0', fr: 30, ip: 0, op: 10, w: 10, h: 10, assets,
    layers: [{ ty: 2, ind: 1, nm: 'pic', refId: 'a', ip: 0, op: 10, st: 0, ks: {} }],
  }) as unknown as LottieAnimation;

const roundTrip = (j: LottieAnimation, opts = {}) => deserialize(packAnimation(convertLottie(j, opts)));

describe('image assets', () => {
  it('embeds a data URI and keeps its bytes through the file format', () => {
    const a = roundTrip(file([{ id: 'a', w: 1, h: 1, u: '', p: `data:image/png;base64,${PNG_B64}`, e: 1 }]));
    expect(a.images).toHaveLength(1);
    expect(a.images[0].mime).toBe('image/png');
    expect(Array.from(a.images[0].data.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(a.images[0].uri).toBeNull();
  });

  it('keeps the reference to an external file when nobody supplies its bytes', () => {
    const warned: string[] = [];
    const a = roundTrip(file([{ id: 'a', w: 64, h: 32, u: 'images/', p: 'photo.jpg', e: 0 }]), { onUnsupported: (f: string) => warned.push(f) });
    expect(a.images[0].uri).toBe('images/photo.jpg');
    expect(a.images[0].mime).toBe('image/jpeg');
    expect(a.images[0].data).toHaveLength(0);
    expect([a.images[0].width, a.images[0].height]).toEqual([64, 32]);
    expect(warned).toEqual([]); // not a loss: the player loads it
  });

  it('embeds an external file when the converter is given a resolver, and falls back to the reference when it finds nothing', () => {
    const png = Uint8Array.from(Buffer.from(PNG_B64, 'base64'));
    const found = roundTrip(file([{ id: 'a', w: 1, h: 1, u: 'i/', p: 'x.png', e: 0 }]), { resolveImage: (dir: string, name: string) => (dir === 'i/' && name === 'x.png' ? png : null) });
    expect(found.images[0].data).toHaveLength(png.length);
    expect(found.images[0].uri).toBeNull();
    const empty = roundTrip(file([{ id: 'a', w: 1, h: 1, u: 'i/', p: 'x.png', e: 0 }]), { resolveImage: () => new Uint8Array(0) });
    expect(empty.images[0].uri).toBe('i/x.png');
  });

  it('does not treat a precomp as an image', () => {
    const a = roundTrip(file([{ id: 'comp_0', layers: [] }, { id: 'a', w: 1, h: 1, u: '', p: `data:image/png;base64,${PNG_B64}`, e: 1 }]));
    expect(a.images.map((i) => String(i.id))).toEqual(['a']);
  });

  it('reads big pictures without copying them into arrays', () => {
    const big = new Uint8Array(3_000_000).fill(7);
    const a = roundTrip(file([{ id: 'a', w: 1, h: 1, u: 'i/', p: 'x.png', e: 0 }]), { resolveImage: () => big });
    expect(a.images[0].data).toBeInstanceOf(Uint8Array);
    expect(a.images[0].data[2_999_999]).toBe(7);
  });
});

describe('files a Lottie names', () => {
  it('are found only inside its own folder, links followed', () => {
    const top = mkdtempSync(join(tmpdir(), 'ygga-'));
    mkdirSync(join(top, 'in/images'), { recursive: true });
    writeFileSync(join(top, 'secret.txt'), 'x');
    writeFileSync(join(top, 'in/images/a.png'), 'x');
    symlinkSync(join(top, 'secret.txt'), join(top, 'in/link.png'));
    const folder = join(top, 'in');
    expect(fileInside(folder, 'images/a.png')).toEqual({ file: expect.stringContaining('a.png') });
    expect(fileInside(folder, 'images/../images/a.png')).not.toBe('outside');
    expect(fileInside(folder, '../secret.txt')).toBe('outside');
    expect(fileInside(folder, join(top, 'secret.txt'))).toBe('outside');
    expect(fileInside(folder, 'link.png')).toBe('outside');
    expect(fileInside(folder, 'nothing.png')).toBeNull();
    rmSync(top, { recursive: true });
  });
  it('layers with nothing to draw them are reported', () => {
    const seen: string[] = [];
    const a = convertLottie({ v: '5.7.0', fr: 30, ip: 0, op: 10, w: 10, h: 10, layers: [
      { ty: 9, ind: 1, nm: 'clip', ip: 0, op: 10, ks: {} }, { ty: 6, ind: 2, nm: 'song', ip: 0, op: 10, ks: {} }, { ty: 3, ind: 3, nm: 'null', ip: 0, op: 10, ks: {} },
    ] } as unknown as LottieAnimation, { onUnsupported: (f) => seen.push(f) });
    expect(a.layers).toHaveLength(3);
    expect(seen).toEqual(['video layer "clip"', 'audio layer "song" (the file does not have its recording)']);
  });
});
