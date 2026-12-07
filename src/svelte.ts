/**
 * Svelte binding: an action for a `<canvas>` you write yourself. It needs nothing from Svelte at
 * run time, and works with Svelte 4 and 5.
 *
 *   <script lang="ts">
 *     import { ygg } from 'ygg-animation/svelte';
 *   </script>
 *   <canvas use:ygg={{ src: '/anim.yggab', autoplay: true, loop: true }}></canvas>
 *
 * Pass a new options object to change anything; only what changed is applied. `overrides` is
 * compared by identity, so give a new object rather than mutating one.
 */
import { createController } from './controller.js';
import type { YggController, YggControllerOptions } from './controller.js';

export type { YggController, YggControllerOptions, YggOptions, YggEvents } from './controller.js';

export interface YggActionOptions extends YggControllerOptions {
  /** Called once with the handle for play, pause, seek and the rest. */
  onController?: (controller: YggController) => void;
}

export interface YggActionReturn {
  update: (options: YggActionOptions) => void;
  destroy: () => void;
}

export function ygg(node: HTMLCanvasElement, options: YggActionOptions): YggActionReturn {
  node.style.display ||= 'block';
  const controller = createController(node, options);
  controller.start();
  options.onController?.(controller);
  return {
    update: (next) => controller.update(next),
    destroy: () => controller.destroy(),
  };
}
