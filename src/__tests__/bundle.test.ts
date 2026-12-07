/**
 * Bundles the library the way a production build does (minified, the package's `sideEffects: false`
 * honoured) and decodes a real file with it. A bare side-effect import is dropped by such a build:
 * the path codec's hooks went missing that way and every path in the live site's aurora vanished
 * while the dev server and every other test looked fine.
 */
import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('a production bundle', () => {
  it('still decodes packed paths', async () => {
    const out = (await build({
      configFile: false,
      root,
      logLevel: 'silent',
      build: { write: false, minify: true, lib: { entry: path.join(root, 'src/__tests__/fixtures/bundle-entry.ts'), formats: ['iife'], name: 'Bundled', fileName: 'b' } },
    })) as { output: { code?: string }[] }[] | { output: { code?: string }[] };
    const code = (Array.isArray(out) ? out[0] : out).output.find((o) => o.code)!.code!;
    const bundled = new Function(`${code}; return Bundled;`)() as { decode(b: Uint8Array): Promise<unknown> };

    const bytes = new Uint8Array(fs.readFileSync(path.join(root, 'samples/showcase/aurora.yggab')));
    const anim = await bundled.decode(bytes);

    let paths = 0;
    let empty = 0;
    const seen = new Set<object>();
    const walk = (o: unknown) => {
      if (!o || typeof o !== 'object' || ArrayBuffer.isView(o) || seen.has(o)) return;
      seen.add(o);
      if (Array.isArray(o)) return void (typeof o[0] !== 'number' && o.forEach(walk));
      const v = (o as { vertices?: unknown }).vertices;
      if (Array.isArray(v)) {
        paths++;
        if (v.length === 0) empty++;
      }
      Object.values(o).forEach(walk);
    };
    walk(anim);
    expect(paths).toBeGreaterThan(0);
    expect(empty).toBe(0);
  }, 30000);
});
