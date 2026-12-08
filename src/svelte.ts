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
 *
 * For a file with slots, put the action on an element instead, with a child marked `data-slot` for each
 * slot to fill (its name, or "precomp/name"). The action moves each child into its box:
 *
 *   <div use:ygg={{ src: '/anim.yggab', autoplay: true }}>
 *     <div data-slot="card"><Chart /></div>
 *   </div>
 *
 * Keep `{#if}` and `{#each}` inside those children rather than around them, since they are moved.
 */
import { createController } from './controller.js';
import type { YggController, YggControllerOptions } from './controller.js';
import type { PlayerSlot } from './player/player.js';

export type { YggController, YggControllerOptions, YggOptions, YggEvents } from './controller.js';

export interface YggActionOptions extends YggControllerOptions {
  /** Called once with the handle for play, pause, seek and the rest. */
  onController?: (controller: YggController) => void;
}

export interface YggActionReturn {
  update: (options: YggActionOptions) => void;
  destroy: () => void;
}

export function ygg(node: HTMLElement, options: YggActionOptions): YggActionReturn {
  node.style.display ||= 'block';
  // The children to place, kept by reference: once moved they are no longer under `node`.
  const content = 'getContext' in node ? [] : [...node.querySelectorAll<HTMLElement>(':scope > [data-slot]')];
  for (const el of content) el.hidden = true;
  const place = (slots: readonly PlayerSlot[]) => {
    for (const el of content) {
      el.hidden = true;
      node.append(el);
    }
    const left = new Set(content);
    for (const slot of slots) {
      const el = [...left].find((c) => c.dataset.slot === slot.path) ?? [...left].find((c) => c.dataset.slot === slot.name);
      if (!el || !slot.element) continue;
      left.delete(el);
      el.hidden = false;
      slot.element.append(el);
    }
  };
  const withSlots = (o: YggActionOptions): YggActionOptions => ({
    ...o,
    onSlots: (slots) => {
      place(slots);
      o.onSlots?.(slots);
    },
  });
  const controller = createController(node, withSlots(options));
  controller.start();
  options.onController?.(controller);
  return {
    update: (next) => controller.update(withSlots(next)),
    destroy: () => controller.destroy(),
  };
}
