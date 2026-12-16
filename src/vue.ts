/**
 * Vue 3 binding.
 *
 *   <script setup lang="ts">
 *   import { YggAnimation } from 'ygg-animation/vue';
 *   </script>
 *   <template>
 *     <YggAnimation src="/anim.yggab" autoplay loop label="A flower" @complete="done" />
 *   </template>
 *
 * Events: `ready` (player), `loop`, `complete`, `frame` (number), `error`. A template ref gives
 * `play`, `pause`, `stop`, `seek`, `playMarker`, `read` and `player`. `overrides` is watched
 * deeply. Other attributes (class, style) go to the canvas.
 *
 * For a file with slots, give a named slot for each one to fill (its name, or "precomp/name"). Each gets
 * the slot's `name`, `path`, `width` and `height`. With any of these the component renders a `div` rather
 * than a canvas.
 *
 *   <YggAnimation src="/anim.yggab" autoplay>
 *     <template #card><Chart /></template>
 *   </YggAnimation>
 */
import { defineComponent, h, mergeProps, onBeforeUnmount, onMounted, ref, shallowRef, Teleport, toRaw, watch } from 'vue';
import type { PropType } from 'vue';
import { createController } from './controller.js';
import type { YggController, YggControllerOptions, YggOptions } from './controller.js';
import type { PlayerSlot } from './player/player.js';

export type { YggController, YggOptions } from './controller.js';

export const YggAnimation = defineComponent({
  name: 'YggAnimation',
  // With slots there is more than one root, so class and style are passed on by hand.
  inheritAttrs: false,
  props: {
    src: { type: String, default: undefined },
    animation: { type: Object as PropType<NonNullable<YggOptions['animation']>>, default: undefined },
    autoplay: { type: Boolean, default: false },
    loop: { type: [Number, Boolean] as PropType<number | boolean>, default: false },
    speed: { type: Number, default: undefined },
    volume: { type: Number, default: undefined },
    muted: { type: Boolean, default: false },
    direction: { type: Number as PropType<1 | -1>, default: undefined },
    segment: { type: Array as unknown as PropType<[number, number]>, default: undefined },
    marker: { type: String, default: undefined },
    fit: { type: String as PropType<NonNullable<YggOptions['fit']>>, default: undefined },
    subframes: { type: Boolean, default: true },
    expressions: { type: Boolean, default: true },
    cache: { type: [String, Boolean] as PropType<NonNullable<YggOptions['cache']>>, default: undefined },
    dpr: { type: Number, default: undefined },
    overrides: { type: Object as PropType<NonNullable<YggOptions['overrides']>>, default: undefined },
    images: { type: Object as PropType<NonNullable<YggOptions['images']>>, default: undefined },
    imageBase: { type: String, default: undefined },
    imageLoader: { type: Function as PropType<NonNullable<YggOptions['imageLoader']>>, default: undefined },
    /** WebGPU drawing for the file's GPU slots (see `shaderSlot`). */
    gpu: { type: Object as PropType<NonNullable<YggOptions['gpu']>>, default: undefined },
    gpuDevice: { type: Object as PropType<NonNullable<YggOptions['gpuDevice']>>, default: undefined },
    /** The canvas's accessible name. */
    label: { type: String, default: undefined },
  },
  emits: ['ready', 'loop', 'complete', 'frame', 'error'],
  setup(props, { emit, expose, slots, attrs }) {
    const surface = ref<HTMLElement>();
    const boxes = shallowRef<readonly PlayerSlot[]>([]);
    // Decided once: a canvas cannot turn into an element under a running player.
    const slotted = Object.keys(slots).length > 0 || !!props.gpu;
    let controller: YggController | null = null;

    // toRaw: a reactive proxy around an animation would be slow to read on every frame.
    const options = (): YggControllerOptions => ({
      src: props.src,
      animation: props.animation ? toRaw(props.animation) : undefined,
      autoplay: props.autoplay,
      loop: props.loop,
      speed: props.speed,
      volume: props.volume,
      muted: props.muted,
      direction: props.direction,
      segment: props.segment,
      marker: props.marker,
      fit: props.fit,
      subframes: props.subframes,
      expressions: props.expressions,
      cache: props.cache,
      dpr: props.dpr,
      overrides: props.overrides ? toRaw(props.overrides) : undefined,
      images: props.images ? { ...props.images } : undefined,
      imageBase: props.imageBase,
      imageLoader: props.imageLoader,
      gpu: props.gpu ? toRaw(props.gpu) : undefined,
      gpuDevice: props.gpuDevice ? toRaw(props.gpuDevice) : undefined,
      onSlots: (next) => (boxes.value = next),
      onReady: (player) => emit('ready', player),
      onLoop: () => emit('loop'),
      onComplete: () => emit('complete'),
      onFrame: (frame) => emit('frame', frame),
      onError: (error) => emit('error', error),
    });

    onMounted(() => {
      controller = createController(surface.value!, options());
      controller.start();
    });
    // Registered before the general watcher, so a changed key inside the same object is applied.
    watch(() => props.overrides, (o) => controller?.setOverrides(o ? { ...toRaw(o) } : null), { deep: true });
    watch(options, (next) => controller?.update({ ...next, overrides: props.overrides ? toRaw(props.overrides) : undefined }));
    onBeforeUnmount(() => controller?.destroy());

    expose({
      play: () => controller?.play(),
      pause: () => controller?.pause(),
      stop: () => controller?.stop(),
      seek: (frame: number) => controller?.seek(frame),
      playMarker: (name: string) => controller?.playMarker(name) ?? false,
      read: (layer: string, path: string, frame?: number) => controller?.read(layer, path, frame),
      get player() {
        return controller?.player ?? null;
      },
    });

    // A canvas with no label is decorative and hidden from assistive tech; with one, a named image.
    const root = (tag: string, role: string) =>
      h(tag, mergeProps({ ref: surface, role: role === 'img' && !props.label ? undefined : role, 'aria-label': props.label, 'aria-hidden': role === 'img' && !props.label ? 'true' : undefined, style: { display: 'block', width: '100%' } }, attrs));
    if (!slotted) return () => root('canvas', 'img');
    return () => [
      root('div', 'group'),
      ...boxes.value.map((box, i) => {
        const content = slots[box.path] ?? slots[box.name];
        const { element, ...info } = box;
        return content && element ? h(Teleport, { to: element, key: `${i}:${box.path}` }, content(info)) : null;
      }),
    ];
  },
});
