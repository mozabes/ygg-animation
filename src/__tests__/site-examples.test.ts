import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { packAnimation } from '../convert/lottie-converter.js';
import { checkYgga, parseYgga } from '../ygga/index.js';

// Every example the site shows (lessons, the agents catalog) must be valid .ygga that packs.
const dir = 'site/src/content/examples';
describe('site examples', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ygga'))) {
    it(f, () => {
      const text = readFileSync(`${dir}/${f}`, 'utf8');
      expect(checkYgga(text)).toEqual([]);
      expect(() => packAnimation(parseYgga(text))).not.toThrow();
    });
  }
});
