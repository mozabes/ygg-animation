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
 */
import { defineComponent, h, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue';
import type { PropType } from 'vue';
import { createController } from './controller.js';
import type { YggController, YggControllerOptions, YggOptions } from './controller.js';

export type { YggController, YggOptions } from './controller.js';

export const YggAnimation = defineComponent({
  name: 'YggAnimation',
  props: {
    src: { type: String, default: undefined },
    animation: { type: Object as PropType<NonNullable<YggOptions['animation']>>, default: undefined },
    autoplay: { type: Boolean, default: false },
    loop: { type: [Number, Boolean] as PropType<number | boolean>, default: false },
    speed: { type: Number, default: undefined },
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
    /** The canvas's accessible name. */
    label: { type: String, default: undefined },
  },
  emits: ['ready', 'loop', 'complete', 'frame', 'error'],
  setup(props, { emit, expose }) {
    const canvas = ref<HTMLCanvasElement>();
    let controller: YggController | null = null;

    // toRaw: a reactive proxy around an animation would be slow to read on every frame.
    const options = (): YggControllerOptions => ({
      src: props.src,
      animation: props.animation ? toRaw(props.animation) : undefined,
      autoplay: props.autoplay,
      loop: props.loop,
      speed: props.speed,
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
      onReady: (player) => emit('ready', player),
      onLoop: () => emit('loop'),
      onComplete: () => emit('complete'),
      onFrame: (frame) => emit('frame', frame),
      onError: (error) => emit('error', error),
    });

    onMounted(() => {
      controller = createController(canvas.value!, options());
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

    return () => h('canvas', { ref: canvas, role: 'img', 'aria-label': props.label, style: { display: 'block', width: '100%' } });
  },
});
