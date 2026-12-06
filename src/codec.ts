/**
 * .yggabz is a .yggab (FlatBuffers) wrapped in gzip. It uses the platform's CompressionStream,
 * so it needs no dependency and works in browsers, Node 18+ and workers.
 */

export function isGzip(data: Uint8Array): boolean {
  return data.length > 2 && data[0] === 0x1f && data[1] === 0x8b;
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** .yggab bytes -> .yggabz bytes. */
export function deflate(yggab: Uint8Array): Promise<Uint8Array> {
  return pipe(yggab, new CompressionStream('gzip'));
}

/** .yggabz bytes -> .yggab bytes. Bytes that aren't gzip are returned unchanged. */
export function inflate(yggabz: Uint8Array): Promise<Uint8Array> {
  return isGzip(yggabz) ? pipe(yggabz, new DecompressionStream('gzip')) : Promise.resolve(yggabz);
}
