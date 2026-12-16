/**
 * Solid 2 binding. (Solid 1.x has a different API: use `<ygg-animation>` there.)
 *
 *   import { YggAnimation } from 'ygg-animation/solid';
 *
 *   <YggAnimation src="/anim.yggab" autoplay loop label="A flower" onComplete={done} />
 *
 * For a file with slots, `slots` maps a slot's name (or "precomp/name") to a function giving its content;
 * the component then renders a `div` rather than a canvas:
 *
 *   <YggAnimation src="/anim.yggab" autoplay slots={{ card: () => <Chart /> }} />
 *
 * Every prop is reactive. `onController` hands over `play`, `pause`, `stop`, `seek`, `playMarker`,
 * `read` and `player`. `class` and `style` go to the canvas. `overrides` is compared by identity.
 * Written without JSX, so it needs no Solid compiler step of its own; it renders on the server as
 * an empty canvas (or `div`).
 */
import { createComponent, createEffect, createMemo, createSignal, onSettled, untrack } from 'solid-js';
import { dynamic, Portal } from '@solidjs/web';
import type { JSX } from '@solidjs/web';
import { createController } from './controller.js';
import type { YggController, YggControllerOptions } from './controller.js';
import type { PlayerSlot } from './player/player.js';

export type { YggController, YggControllerOptions, YggOptions, YggEvents } from './controller.js';

export interface YggAnimationProps extends YggControllerOptions {
  /** The canvas's accessible name. */
  label?: string;
  class?: string;
  style?: JSX.CSSProperties;
  onController?: (controller: YggController) => void;
  /** Content for the file's slots. Whether it is given at all is decided when the component is made. */
  slots?: Record<string, (slot: PlayerSlot) => JSX.Element>;
}

const KEYS = [
  'src', 'animation', 'autoplay', 'loop', 'speed', 'volume', 'muted', 'direction', 'segment', 'marker', 'fit', 'subframes', 'expressions',
  'cache', 'dpr', 'overrides', 'images', 'gpu', 'gpuDevice', 'onGpuError', 'imageBase', 'imageLoader', 'onReady', 'onLoop', 'onComplete', 'onFrame', 'onError',
] as const;

const Canvas = /* @__PURE__ */ dynamic(() => 'canvas' as const);
const Div = /* @__PURE__ */ dynamic(() => 'div' as const);

export function YggAnimation(props: YggAnimationProps): JSX.Element {
  let surface: HTMLElement | undefined;
  const slotted = untrack(() => props.slots !== undefined || props.gpu != null);
  const [boxes, setBoxes] = createSignal<readonly PlayerSlot[]>([], { ownedWrite: true });
  let controller: YggController | undefined;
  // Reading each prop here is what makes the effect below follow it.
  const options = (): YggControllerOptions => ({
    ...(Object.fromEntries(KEYS.map((k) => [k, props[k]])) as YggControllerOptions),
    onSlots: (next) => setBoxes(() => next),
  });

  createEffect(options, (next) => controller?.update(next));
  onSettled(() => {
    const made = createController(surface!, untrack(options));
    controller = made;
    made.start();
    untrack(() => props.onController)?.(made);
    return () => made.destroy();
  });

  const root = createComponent((slotted ? Div : Canvas) as typeof Canvas, {
    // A canvas with no label is decorative and hidden from assistive tech; with one, a named image.
    get role() {
      return slotted ? 'group' : props.label ? 'img' : undefined;
    },
    get 'aria-hidden'() {
      return !slotted && !props.label ? 'true' : undefined;
    },
    ref: (el: HTMLElement) => (surface = el),
    get 'aria-label'() {
      return props.label;
    },
    get class() {
      return props.class;
    },
    get style() {
      return { display: 'block', width: '100%', ...props.style };
    },
  });
  if (!slotted) return root;

  // The boxes change only with the player.
  const portals = createMemo(() =>
    boxes().map((box) => {
      const content = untrack(() => props.slots?.[box.path] ?? props.slots?.[box.name]);
      if (!content || !box.element) return null;
      return createComponent(Portal, {
        mount: box.element,
        get children() {
          return untrack(() => content(box));
        },
      });
    }),
  );
  return [root, portals] as unknown as JSX.Element;
}
