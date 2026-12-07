/**
 * Image assets: decoding what a file embeds, loading what it references, and swapping any of them
 * at run time.
 *
 * For each asset the picture comes from, in order:
 *   1. `PlayerOptions.images[id]` / `player.setImage(id, ...)`  (your own source)
 *   2. the bytes embedded in the file (`ImageAsset.data`)
 *   3. `PlayerOptions.imageLoader(uri, id)`
 *   4. fetching `ImageAsset.uri`, relative to `PlayerOptions.imageBase` (or the page)
 * An asset that can't be loaded draws nothing and logs one warning; the rest keeps playing.
 *
 * A replacement is drawn into the asset's own width x height, as lottie-web does for the original,
 * so a swapped-in picture keeps the layer's layout: give it the same aspect ratio.
 */
import type { AnimationT, ImageAssetT } from '../schema/ygg-animation.js';

/** Anything an image can be given as. A string is a URL (data: URLs included). */
export type ImageInput =
  | string
  | Blob
  | ArrayBuffer
  | Uint8Array
  | ImageBitmap
  | HTMLImageElement
  | HTMLCanvasElement
  | OffscreenCanvas;

export interface ImageSources {
  /** Asset id -> picture to use instead of the file's. */
  images?: Record<string, ImageInput | null | undefined>;
  /** Base URL that `uri`s of external images are resolved against. Default: the page. */
  imageBase?: string;
  /** Fetch an external image yourself (auth, caching, a bundler's asset map...). */
  imageLoader?: (uri: string, id: string) => ImageInput | Promise<ImageInput>;
}

export interface LoadedImage {
  image: CanvasImageSource;
  /** Size to draw it at (the asset's own, or the picture's). */
  width: number;
  height: number;
  /** The picture's own width in pixels. */
  naturalWidth?: number;
  /**
   * A copy shrunk by 2^level, when one is ready (null while it is being made, which starts the
   * first time it is asked for). Drawing a big picture small from a pre-shrunk copy is many times
   * cheaper than resampling all of it every frame.
   */
  mip?: (level: number) => { image: CanvasImageSource; width: number; height: number } | null;
}

interface Drawable {
  image: CanvasImageSource;
  naturalWidth: number;
  naturalHeight: number;
  /** We made it (so we close it): not one the caller handed in. */
  owned: boolean;
}

function naturalSize(img: CanvasImageSource): [number, number] {
  const a = img as { naturalWidth?: number; naturalHeight?: number; videoWidth?: number; width?: number; height?: number };
  return [a.naturalWidth || a.videoWidth || (a.width as number) || 0, a.naturalHeight || (a.height as number) || 0];
}

async function fromUrl(url: string): Promise<Drawable> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const bitmap = await createImageBitmap(await res.blob());
    return { image: bitmap, naturalWidth: bitmap.width, naturalHeight: bitmap.height, owned: true };
  } catch (e) {
    // A cross-origin image without CORS headers can't be fetched, but an <img> can still show it.
    if (typeof Image === 'undefined') throw e;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    return { image: img, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, owned: false };
  }
}

async function toDrawable(input: ImageInput, mime?: string): Promise<Drawable> {
  if (typeof input === 'string') return fromUrl(input);
  if (input instanceof Blob) {
    const bitmap = await createImageBitmap(input);
    return { image: bitmap, naturalWidth: bitmap.width, naturalHeight: bitmap.height, owned: true };
  }
  if (input instanceof ArrayBuffer || ArrayBuffer.isView(input)) {
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime || 'image/png' }));
    return { image: bitmap, naturalWidth: bitmap.width, naturalHeight: bitmap.height, owned: true };
  }
  const [w, h] = naturalSize(input);
  return { image: input, naturalWidth: w, naturalHeight: h, owned: false };
}

/** Holds the decoded picture of every image asset of one player. */
export class ImageStore {
  /** What the renderer reads. */
  readonly loaded = new Map<string, LoadedImage>();
  private owned = new Set<CanvasImageSource>();
  private assets = new Map<string, ImageAssetT>();
  private warned = new Set<string>();
  private generation = new Map<string, number>();
  private destroyed = false;

  constructor(
    private anim: AnimationT,
    private sources: ImageSources,
    private onChange: () => void,
  ) {
    for (const a of anim.images ?? []) this.assets.set(String(a.id), a);
  }

  /** Ids of the file's image assets. */
  get ids(): string[] {
    return [...this.assets.keys()];
  }

  private put(id: string, d: Drawable) {
    const asset = this.assets.get(id);
    const old = this.loaded.get(id);
    if (old) this.dropMips(old);
    if (old && this.owned.delete(old.image)) (old.image as ImageBitmap).close?.();
    if (d.owned) this.owned.add(d.image);
    const entry: LoadedImage = {
      image: d.image,
      width: asset?.width || d.naturalWidth,
      height: asset?.height || d.naturalHeight,
      naturalWidth: d.naturalWidth,
    };
    entry.mip = this.mipper(entry, d);
    this.loaded.set(id, entry);
  }

  /** Lazily built, half-size-and-smaller copies of one picture. */
  private mipper(entry: LoadedImage, d: Drawable): NonNullable<LoadedImage['mip']> {
    const levels = new Map<number, { image: ImageBitmap; width: number; height: number } | 'pending' | 'failed'>();
    return (level) => {
      const have = levels.get(level);
      if (have && have !== 'pending' && have !== 'failed') return have;
      if (have || level < 1 || d.naturalWidth < 2 || d.naturalHeight < 2 || typeof createImageBitmap === 'undefined') return null;
      const w = Math.max(1, Math.round(d.naturalWidth / 2 ** level));
      const h = Math.max(1, Math.round(d.naturalHeight / 2 ** level));
      levels.set(level, 'pending');
      createImageBitmap(d.image as ImageBitmap, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }).then(
        (bitmap) => {
          // Dropped, or replaced by another picture, while it was being made.
          if (this.destroyed || this.loaded.get(this.idOf(entry)) !== entry) return bitmap.close();
          levels.set(level, { image: bitmap, width: w, height: h });
          this.owned.add(bitmap);
          this.mipOwners.set(bitmap, entry);
          this.onChange();
        },
        () => levels.set(level, 'failed'),
      );
      return null;
    };
  }

  private mipOwners = new Map<CanvasImageSource, LoadedImage>();
  private idOf(entry: LoadedImage): string {
    for (const [id, e] of this.loaded) if (e === entry) return id;
    return '';
  }

  /** Close the shrunk copies that belong to `entry`. */
  private dropMips(entry: LoadedImage) {
    for (const [img, owner] of this.mipOwners) {
      if (owner !== entry) continue;
      this.mipOwners.delete(img);
      if (this.owned.delete(img)) (img as ImageBitmap).close?.();
    }
  }

  private warn(id: string, why: unknown) {
    if (this.warned.has(id)) return;
    this.warned.add(id);
    console.warn(`ygg-animation: image "${id}" could not be loaded: ${(why as Error)?.message ?? why}`);
  }

  private async resolve(id: string): Promise<Drawable | null> {
    const asset = this.assets.get(id);
    const mine = this.sources.images?.[id];
    if (mine) return toDrawable(mine, asset ? String(asset.mime ?? '') : undefined);
    if (!asset) return null;
    if (asset.data && asset.data.length > 0) return toDrawable(asset.data instanceof Uint8Array ? asset.data : new Uint8Array(asset.data), String(asset.mime ?? ''));
    const uri = asset.uri ? String(asset.uri) : '';
    if (!uri) return null;
    if (this.sources.imageLoader) return toDrawable(await this.sources.imageLoader(uri, id), String(asset.mime ?? ''));
    const base = this.sources.imageBase ?? (typeof location !== 'undefined' ? location.href : undefined);
    return fromUrl(base ? new URL(uri, base).href : uri);
  }

  /** Load one asset (again): the file's picture, or the caller's replacement. */
  async load(id: string): Promise<void> {
    const gen = (this.generation.get(id) ?? 0) + 1;
    this.generation.set(id, gen);
    try {
      const d = await this.resolve(id);
      if (this.destroyed || this.generation.get(id) !== gen) {
        if (d?.owned) (d.image as ImageBitmap).close?.();
        return; // a newer load of the same asset superseded this one
      }
      if (d) this.put(id, d);
    } catch (e) {
      if (!this.destroyed && this.generation.get(id) === gen) this.warn(id, e);
    }
  }

  /** Load every asset, plus any replacement for an id the file doesn't have. */
  async loadAll(): Promise<void> {
    const ids = new Set([...this.assets.keys(), ...Object.keys(this.sources.images ?? {})]);
    await Promise.all([...ids].map((id) => this.load(id)));
  }

  /** Use `input` for `id` (null: go back to the file's own picture), then redraw. */
  async set(id: string, input: ImageInput | null): Promise<void> {
    this.sources.images = { ...(this.sources.images ?? {}), [id]: input };
    if (input === null) {
      const old = this.loaded.get(id);
      if (old) this.dropMips(old);
      if (old && this.owned.delete(old.image)) (old.image as ImageBitmap).close?.();
      this.loaded.delete(id);
    }
    this.warned.delete(id);
    await this.load(id);
    this.onChange();
  }

  destroy() {
    this.destroyed = true;
    for (const img of this.owned) (img as ImageBitmap).close?.();
    this.owned.clear();
    this.mipOwners.clear();
    this.loaded.clear();
  }
}
