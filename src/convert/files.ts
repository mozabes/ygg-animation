import { existsSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

/**
 * Where `path` points if that is an existing file inside `folder` (links followed): a Lottie names its own
 * images, and one that isn't yours must not be able to pull other files from the disk into the output.
 * `outside` when it exists but lies elsewhere, null when there is no such file.
 */
export function fileInside(folder: string, path: string): { file: string } | 'outside' | null {
  const full = resolve(folder, path);
  if (!existsSync(full)) return null;
  const root = realpathSync(folder);
  const real = realpathSync(full);
  return real.startsWith(root.endsWith(sep) ? root : root + sep) ? { file: real } : 'outside';
}
