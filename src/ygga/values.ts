/**
 * Small value helpers for the .ygga text format: short floats, colors, easing, base64.
 */

/** The shortest decimal that is the same float32 (so 0.2 comes back as 0.2, not 0.20000000298). */
export function shortFloat(x: number): number {
  if (!Number.isFinite(x) || Number.isInteger(x)) return x;
  const f = Math.fround(x);
  for (let digits = 1; digits <= 9; digits++) {
    const s = Number(f.toPrecision(digits));
    if (Math.fround(s) === f) return s;
  }
  return x;
}

const sf = shortFloat;
export const shorts = (a: ArrayLike<number>): number[] => Array.from(a, sf);

// ─── Colors ──────────────────────────────────────────────────────────────

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  cyan: '#00ffff', magenta: '#ff00ff', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080',
  grey: '#808080', transparent: '#00000000',
};

/** `#rgb`, `#rrggbb`, `#rrggbbaa`, a CSS name from a short list, or `[r, g, b]` / `[r, g, b, a]` in 0..1. */
export function parseColorValue(v: unknown): [number, number, number, number] | null {
  if (typeof v === 'string') {
    let s = v.trim().toLowerCase();
    if (NAMED[s]) s = NAMED[s];
    const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
    if (!m) return null;
    let h = m[1];
    if (h.length <= 4) h = h.replace(/./g, (c) => c + c);
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    return [n(0), n(2), n(4), h.length === 8 ? n(6) : 1];
  }
  if (Array.isArray(v) && (v.length === 3 || v.length === 4) && v.every((x) => typeof x === 'number' && Number.isFinite(x))) {
    return [v[0], v[1], v[2], v.length === 4 ? v[3] : 1];
  }
  return null;
}

const hex2 = (c: number) => Math.round(c * 255).toString(16).padStart(2, '0');
const exact255 = (c: number) => c >= 0 && c <= 1 && Math.fround(Math.round(c * 255) / 255) === Math.fround(c);

/** `#rrggbb` (or `#rrggbbaa`) when the channels are whole 0..255 steps, else `[r, g, b(, a)]`. */
export function formatColor(r: number, g: number, b: number, a = 1): string | number[] {
  if (exact255(r) && exact255(g) && exact255(b) && exact255(a)) return `#${hex2(r)}${hex2(g)}${hex2(b)}${a === 1 ? '' : hex2(a)}`;
  return a === 1 ? [sf(r), sf(g), sf(b)] : [sf(r), sf(g), sf(b), sf(a)];
}

// ─── Easing ──────────────────────────────────────────────────────────────

/** Cubic-bezier handles as CSS writes them: [outX, outY, inX, inY]. */
export const EASES: Record<string, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
};

export function parseEase(v: unknown): [number, number, number, number] | null {
  if (typeof v === 'string') {
    const key = Object.keys(EASES).find((k) => k.toLowerCase() === v.replace(/[-_ ]/g, '').toLowerCase());
    return key ? EASES[key] : null;
  }
  if (Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === 'number' && Number.isFinite(x))) return v as [number, number, number, number];
  return null;
}

export function formatEase(h: { outX: number; outY: number; inX: number; inY: number }): string | number[] {
  const a = [h.outX, h.outY, h.inX, h.inY].map(Math.fround);
  for (const [name, e] of Object.entries(EASES)) if (e.every((x, i) => Math.fround(x) === a[i])) return name;
  return shorts([h.outX, h.outY, h.inX, h.inY]);
}

// ─── Bytes ───────────────────────────────────────────────────────────────

export function toBase64(bytes: ArrayLike<number>): string {
  let s = '';
  const chunk = 0x8000;
  const arr = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  for (let i = 0; i < arr.length; i += chunk) s += String.fromCharCode(...arr.subarray(i, i + chunk));
  return btoa(s);
}

export function fromBase64(text: string): number[] {
  const s = atob(text.replace(/\s+/g, ''));
  const out = new Array<number>(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ─── Names ───────────────────────────────────────────────────────────────

export const norm = (s: string) => s.replace(/[-_ ]/g, '').toLowerCase();
export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The closest of `options` to `word` (edit distance <= 3), for "did you mean". */
export function closest(word: string, options: string[]): string | null {
  let best: string | null = null;
  let bestD = 4;
  const w = word.toLowerCase();
  for (const o of options) {
    const d = distance(w, o.toLowerCase());
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
