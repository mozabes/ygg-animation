import '../src/element.ts';
import { parseYgga } from '../src/index.ts';
import type { YggAnimationElement } from '../src/element.ts';

const $ = (id: string) => document.getElementById(id) as YggAnimationElement;
(window as any).__el = {
  parseYgga,
  $,
  /** Number of pixels with any ink in the element's canvas. */
  ink(id: string): number {
    const c = $(id).shadowRoot!.querySelector('canvas')!;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  },
};
