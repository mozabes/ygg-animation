/** React bindings for the ygg-animation player. */
export { PlayerProvider, AnimPlayerProvider, YggCanvas, YggStage, PlayerControls, usePlayerContext } from './player/PlayerContext.js';
export type { PlayerContextValue } from './player/PlayerContext.js';
export type { PlayerSlot } from './player/player.js';
export { shaderSlot, sharedGpuDevice } from './player/gpu.js';
export type { GpuSlotContent, GpuSlotFrame, GpuDraw } from './player/gpu.js';
