import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createController } from '../controller.js';
import type { YggController, YggControllerOptions } from '../controller.js';
import type { PlayerSlot } from './player.js';

/** What a ref on `YggAnimation` gives. `player` is null until the file has loaded. */
export type YggAnimationHandle = Pick<YggController, 'play' | 'pause' | 'stop' | 'seek' | 'playMarker' | 'read' | 'player'>;

export interface YggAnimationProps extends Omit<YggControllerOptions, 'onSlots'>, Omit<HTMLAttributes<HTMLElement>, keyof YggControllerOptions | 'children'> {
  /** The accessible name. */
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** Content for the file's slots, by name (or "precomp/name"). Whether it is given at all is decided on mount. */
  slots?: Record<string, ReactNode>;
}

const NONE: readonly PlayerSlot[] = [];

/**
 * An animation in one line:
 *
 *   <YggAnimation src="/anim.yggab" autoplay loop label="A spinning loader" />
 *
 * Every prop may change at any time. It renders a canvas, or a `div` when given `slots` or `gpu`; other props
 * (`className`, `style`, `onClick`, `data-*`) go to that element. Define `gpu` outside the render: a new object
 * sets its slots up again. To share one player between components, use `PlayerProvider`.
 */
export const YggAnimation = forwardRef<YggAnimationHandle, YggAnimationProps>(function YggAnimation(props, ref) {
  const {
    src, animation, autoplay, loop, speed, volume, muted, direction, segment, marker, fit, subframes, expressions, cache, dpr,
    overrides, images, imageBase, imageLoader, gpu, gpuDevice, onGpuError,
    onReady, onLoop, onComplete, onFrame, onError,
    label, style, slots, ...rest
  } = props;
  const surface = useRef<HTMLElement | null>(null);
  const controller = useRef<YggController | null>(null);
  const [boxes, setBoxes] = useState(NONE);
  // Decided once: a canvas cannot turn into an element under a running player.
  const [slotted] = useState(() => slots !== undefined || gpu != null);

  const options: YggControllerOptions = {
    src, animation, autoplay, loop, speed, volume, muted, direction, segment, marker, fit, subframes, expressions, cache, dpr,
    overrides, images, imageBase, imageLoader, gpu, gpuDevice, onGpuError,
    onReady, onLoop, onComplete, onFrame, onError, onSlots: setBoxes,
  };
  const latest = useRef(options);

  // After every render; the controller applies only what changed.
  useEffect(() => {
    latest.current = options;
    controller.current?.update(options);
  });
  useEffect(() => {
    const made = createController(surface.current!, latest.current);
    controller.current = made;
    made.start();
    return () => {
      controller.current = null;
      made.destroy();
    };
  }, []);

  useImperativeHandle(ref, () => ({
    play: () => controller.current?.play(),
    pause: () => controller.current?.pause(),
    stop: () => controller.current?.stop(),
    seek: (frame) => controller.current?.seek(frame),
    playMarker: (name) => controller.current?.playMarker(name) ?? false,
    read: (layer, path, frame) => controller.current?.read(layer, path, frame),
    get player() {
      return controller.current?.player ?? null;
    },
  }), []);

  const look = { display: 'block', width: '100%', ...style };
  const keep = (el: HTMLElement | null) => {
    surface.current = el;
  };
  // A canvas with no label is decorative and hidden from assistive tech; with one, a named image.
  if (!slotted) return <canvas role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} {...rest} ref={keep} style={look} />;
  return (
    <>
      <div role="group" aria-label={label} {...rest} ref={keep} style={look} />
      {boxes.map((box, i) => {
        const content = slots?.[box.path] ?? slots?.[box.name];
        return box.element && content != null ? createPortal(content, box.element, `${i}:${box.path}`) : null;
      })}
    </>
  );
});
