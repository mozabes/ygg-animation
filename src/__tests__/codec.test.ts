import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import { deflate, inflate, isGzip } from '../codec.js';
import { decode, deserialize } from '../player/player.js';

const bytes = new Uint8Array(fs.readFileSync(new URL('../../samples/f-masks.yggab', import.meta.url)));

describe('.yggabz', () => {
  it('round-trips a .yggab through gzip', async () => {
    const z = await deflate(bytes);
    expect(isGzip(z)).toBe(true);
    expect(z.length).toBeLessThan(bytes.length);
    expect(await inflate(z)).toEqual(bytes);
  });
  it('decode reads both forms to the same animation', async () => {
    expect(await decode(await deflate(bytes))).toEqual(deserialize(bytes));
    expect(await decode(bytes)).toEqual(deserialize(bytes));
  });
  it('deserialize says what to do when given gzip', async () => {
    await expect(Promise.resolve().then(async () => deserialize(await deflate(bytes)))).rejects.toThrow(/inflate/);
  });
});

describe('bytes that are not an animation', () => {
  it('are refused with a message, not read as an empty animation', async () => {
    const html = new TextEncoder().encode('<!doctype html><html><body>404 page</body></html>');
    expect(() => deserialize(html)).toThrow(/not a ygg-animation file/);
    await expect(decode(html)).rejects.toThrow(/YGGA/);
    expect(() => deserialize(new Uint8Array(0))).toThrow();
  });
});
