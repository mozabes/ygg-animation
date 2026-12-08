/**
 * GPU slots: places in the layer stack the app draws with WebGPU. The player owns a canvas over the whole
 * picture for each one, and every frame hands the app a command encoder, that canvas's texture and the
 * matrices that put things where the slot layer is. The layer's opacity, timing and any precomp it is in
 * are applied by the player.
 */
import type { PlayerSlot } from './stage.js';

/** The WebGPU types of the app's own TypeScript setup (`lib.dom` or `@webgpu/types`), or `any` without them. */
type Web<Name extends string> = typeof globalThis extends Record<Name, { prototype: infer T }> ? T : any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type GpuDevice = Web<'GPUDevice'>;
export type GpuCommandEncoder = Web<'GPUCommandEncoder'>;
export type GpuTextureView = Web<'GPUTextureView'>;
/** A `GPUTextureFormat`: the format of the canvases the player gives out. */
export type GpuTextureFormat = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface GpuSlotSetup {
  device: GpuDevice;
  /** Render pipelines that draw into `target` use this. */
  format: GpuTextureFormat;
  slot: PlayerSlot;
}

export interface GpuSlotFrame {
  device: GpuDevice;
  /** Record into this; the player submits it. */
  encoder: GpuCommandEncoder;
  /** The slot's canvas this frame, transparent until something is drawn. It takes premultiplied alpha. */
  target: GpuTextureView;
  targetWidth: number;
  targetHeight: number;
  /** The slot's box, in layer units. */
  width: number;
  height: number;
  /** The time in seconds and the frame of the composition the slot is in: draw from these and seeking works. */
  time: number;
  frame: number;
  /**
   * 4x4, column-major (a WGSL `mat4x4f`). `projection * view * model * vec4f(x, y, 0, 1)` puts the layer-space
   * point (x, y) where the slot layer has it, so `(0, 0)` to `(width, height)` is the box. Nothing is clipped
   * to the box. For a 3D layer (or one inside a 3D precomp) `view` and `projection` are the root composition's
   * camera, or the default view when it has none; otherwise `view` is the identity and nothing is in perspective.
   */
  model: Float32Array;
  view: Float32Array;
  projection: Float32Array;
}

export type GpuDraw = (frame: GpuSlotFrame) => void;

/**
 * What fills a GPU slot: called once for each slot it fills (make pipelines and buffers here), returning
 * what draws a frame. Keep the function itself the same between renders: a new one starts over.
 */
export type GpuSlotContent = (setup: GpuSlotSetup) => GpuDraw | { draw: GpuDraw; destroy?: () => void };

export type GpuErrorHandler = (error: Error, slot: PlayerSlot | null) => void;

// ─── The device ──────────────────────────────────────────────────────────

let shared: Promise<GpuDevice> | null = null;

/**
 * The device every player on the page draws with unless given its own: ask for it to share textures or
 * buffers with the animation. Rejects where there is no WebGPU.
 */
export function sharedGpuDevice(): Promise<GpuDevice> {
  return (shared ??= (async () => {
    const gpu = (globalThis.navigator as { gpu?: any } | undefined)?.gpu; // eslint-disable-line @typescript-eslint/no-explicit-any
    const adapter = await gpu?.requestAdapter();
    if (!adapter) throw new Error('WebGPU is not available here, so GPU slots stay empty');
    const device = await adapter.requestDevice();
    void device.lost.then(() => (shared = null));
    return device;
  })().catch((e) => {
    shared = null;
    throw e;
  }));
}

const asError = (e: unknown) => (e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e)));

// ─── One slot's canvas ───────────────────────────────────────────────────

export interface GpuPlacement {
  time: number;
  frame: number;
  model: Float32Array;
  view: Float32Array;
  projection: Float32Array;
}

export class GpuSurface {
  private context: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  private content: GpuSlotContent | null = null;
  private device: GpuDevice | null = null;
  private draw: GpuDraw | null = null;
  private cleanup: (() => void) | undefined;
  /** Set once the content has thrown: it is left alone rather than failing every frame. */
  private broken = false;
  private checked = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly slot: PlayerSlot,
    private report: GpuErrorHandler,
  ) {}

  /** What fills the slot and what draws it; either may be missing. */
  set(content: GpuSlotContent | null, device: GpuDevice | null) {
    if (content === this.content && device === this.device) return;
    this.release();
    this.content = content;
    this.device = device;
  }

  get ready() {
    return !!(this.content && this.device && !this.broken);
  }

  render(place: GpuPlacement) {
    if (!this.ready) return;
    const device: any = this.device; // eslint-disable-line @typescript-eslint/no-explicit-any
    // The first frame's validation errors (a shader that does not compile) are reported, not thrown.
    const check = !this.checked;
    if (check) device.pushErrorScope('validation');
    try {
      const format = (globalThis.navigator as any).gpu.getPreferredCanvasFormat(); // eslint-disable-line @typescript-eslint/no-explicit-any
      if (!this.context) {
        this.context = this.canvas.getContext('webgpu' as '2d');
        this.context.configure({ device, format, alphaMode: 'premultiplied' });
      }
      if (!this.draw) {
        const made = this.content!({ device, format, slot: this.slot });
        this.draw = typeof made === 'function' ? made : made.draw;
        this.cleanup = typeof made === 'function' ? undefined : made.destroy;
      }
      const encoder = device.createCommandEncoder();
      this.draw({
        device,
        encoder,
        target: this.context.getCurrentTexture().createView(),
        targetWidth: this.canvas.width,
        targetHeight: this.canvas.height,
        width: this.slot.width,
        height: this.slot.height,
        ...place,
      });
      device.queue.submit([encoder.finish()]);
    } catch (e) {
      this.broken = true;
      this.report(asError(e), this.slot);
    } finally {
      if (check) {
        this.checked = true;
        void device.popErrorScope().then((e: unknown) => {
          if (!e || device !== this.device) return;
          this.broken = true;
          this.canvas.style.visibility = 'hidden';
          this.report(asError(e), this.slot);
        });
      }
    }
  }

  release() {
    try {
      this.cleanup?.();
    } catch (e) {
      this.report(asError(e), this.slot);
    }
    this.context?.unconfigure();
    this.context = null;
    this.draw = null;
    this.cleanup = undefined;
    this.content = null;
    this.device = null;
    this.broken = false;
    this.checked = false;
  }
}

// ─── A fragment shader as a slot's content ───────────────────────────────

/**
 * What `shaderSlot` puts before the app's shader: the uniforms, and a vertex shader that draws the slot's
 * box. Write `@fragment fn fs(in: VertexOut) -> @location(0) vec4f`, returning premultiplied alpha.
 */
export const SHADER_PRELUDE = /* wgsl */ `
struct Slot {
  model: mat4x4f,
  view: mat4x4f,
  projection: mat4x4f,
  size: vec2f,        // the box, in layer units
  resolution: vec2f,  // the canvas, in pixels
  time: f32,          // seconds
  frame: f32,
  params: array<vec4f, 4>,
}
@group(0) @binding(0) var<uniform> slot: Slot;

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,  // (0, 0) at the box's top left, (1, 1) at its bottom right
}

@vertex fn slot_vertex(@builtin(vertex_index) i: u32) -> VertexOut {
  let uv = vec2f(f32(i & 1u), f32(i >> 1u));
  return VertexOut(slot.projection * slot.view * slot.model * vec4f(uv * slot.size, 0.0, 1.0), uv);
}
`;

export interface ShaderSlotOptions {
  /** Up to 16 numbers for `slot.params`, read every frame. */
  params?: (frame: GpuSlotFrame) => ArrayLike<number>;
  /** Smooth the box's edges with 4x multisampling, at the cost of a second texture the size of the picture. Default true. */
  antialias?: boolean;
}

const UNIFORM_FLOATS = 72;

/**
 * Fill a GPU slot's box with a fragment shader:
 *
 *   const waves = shaderSlot(`@fragment fn fs(in: VertexOut) -> @location(0) vec4f {
 *     return vec4f(in.uv, 0.5 + 0.5 * sin(slot.time), 1.0);
 *   }`);
 */
export function shaderSlot(code: string, options: ShaderSlotOptions = {}): GpuSlotContent {
  return ({ device, format }) => {
    const d: any = device; // eslint-disable-line @typescript-eslint/no-explicit-any
    const module = d.createShaderModule({ code: SHADER_PRELUDE + code });
    const samples = options.antialias === false ? 1 : 4;
    let multisampled: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    const pipeline = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'slot_vertex' },
      fragment: { module, targets: [{ format }] },
      primitive: { topology: 'triangle-strip' },
      multisample: { count: samples },
    });
    // 0x40 | 0x08: GPUBufferUsage.UNIFORM | COPY_DST, as numbers so this loads where WebGPU does not exist.
    const buffer = d.createBuffer({ size: UNIFORM_FLOATS * 4, usage: 0x40 | 0x08 });
    const bindings = d.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }] });
    const data = new Float32Array(UNIFORM_FLOATS);
    return {
      draw(frame) {
        data.fill(0);
        data.set(frame.model, 0);
        data.set(frame.view, 16);
        data.set(frame.projection, 32);
        data.set([frame.width, frame.height, frame.targetWidth, frame.targetHeight, frame.time, frame.frame], 48);
        if (options.params) data.set(Array.from(options.params(frame)).slice(0, 16), 56);
        d.queue.writeBuffer(buffer, 0, data);
        if (samples > 1 && (multisampled?.width !== frame.targetWidth || multisampled.height !== frame.targetHeight)) {
          multisampled?.destroy();
          // 0x10: GPUTextureUsage.RENDER_ATTACHMENT.
          multisampled = d.createTexture({ size: [frame.targetWidth, frame.targetHeight], format, sampleCount: samples, usage: 0x10 });
        }
        const pass = (frame.encoder as any).beginRenderPass({ // eslint-disable-line @typescript-eslint/no-explicit-any
          colorAttachments: [multisampled
            ? { view: multisampled.createView(), resolveTarget: frame.target, loadOp: 'clear', storeOp: 'discard' }
            : { view: frame.target, loadOp: 'clear', storeOp: 'store' }],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindings);
        pass.draw(4);
        pass.end();
      },
      destroy: () => {
        buffer.destroy();
        multisampled?.destroy();
      },
    };
  };
}
