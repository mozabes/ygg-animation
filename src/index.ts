/**
 * ygg-animation: a compact binary vector-animation format (.yggab), a Lottie converter and a
 * Canvas 2D player. React bindings live in 'ygg-animation/react'.
 */
export { createPlayer, createPlayerFromAnimation, decode, deserialize } from './player/player.js';
export type { YggPlayer, PlayerOptions, PlayerSlot, Fit, ImageInput } from './player/player.js';
export { shaderSlot, sharedGpuDevice, SHADER_PRELUDE } from './player/gpu.js';
export type { GpuSlotContent, GpuSlotSetup, GpuSlotFrame, GpuDraw, ShaderSlotOptions, GpuDevice } from './player/gpu.js';
export { renderFrame, SurfacePool, transformMatrix } from './player/render.js';
export type { RenderEnv, Ctx2D } from './player/render.js';
export { Mat2D } from './player/matrix.js';
export { convertLottie, convertLottieToYgganim, packAnimation } from './convert/lottie-converter.js';
export type { ConvertOptions, LottieAnimation } from './convert/lottie-converter.js';
/** Generated schema types and enums (AnimationT, LayerT, ShapeItem, ...). */
export * from './schema/ygg-animation.js';
export { deflate, inflate, isGzip } from './codec.js';
export { Bindings } from './player/bindings.js';
export type { Overrides, LayerOverrides, OverrideValue } from './player/bindings.js';
export { installExpressions, compileExpression } from './player/expressions.js';
export { bakeExpressions } from './player/bake.js';
export type { BakeOptions } from './player/bake.js';
export { parseYgga, checkYgga, stringifyYgga, writeYgga, YggaError } from './ygga/index.js';
export type { YggaIssue } from './ygga/index.js';
export { optimizeAnimation } from './ygga/optimize.js';
export type { LayerChoice, OptimizeOptions } from './ygga/optimize.js';
export { mixAudio, toWav } from './player/audio.js';
export type { MixOptions } from './player/audio.js';
