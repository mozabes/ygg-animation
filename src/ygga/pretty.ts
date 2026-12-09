/**
 * JSON that reads well: short things (a keyframe, a point, a fill) stay on one line, anything
 * bigger breaks across lines, two-space indent.
 */
const WIDTH = 100;

function depth(v: unknown): number {
  if (v === null || typeof v !== 'object') return 0;
  const kids = Array.isArray(v) ? v : Object.values(v);
  return 1 + kids.reduce<number>((d, k) => Math.max(d, depth(k)), 0);
}

/**
 * `v` on one line, or null as soon as that line would pass `limit` characters. Building the whole
 * one-line form of every subtree only to compare its length made writing quadratic in file size.
 */
function inline(v: unknown, limit: number): string | null {
  if (v === null || typeof v !== 'object') {
    // String(): an undefined array entry prints as `undefined`, as it always has.
    const s = String(JSON.stringify(v));
    return s.length <= limit ? s : null;
  }
  const array = Array.isArray(v);
  const entries = array ? null : Object.entries(v);
  const count = array ? v.length : entries!.length;
  if (!count) return array ? '[]' : '{}';
  // Brackets and separators: `[` `]`, or `{ ` ` }`, and `, ` between items.
  let used = (array ? 2 : 4) + (count - 1) * 2;
  if (used > limit) return null;
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const key = array ? '' : `${JSON.stringify(entries![i][0])}: `;
    used += key.length;
    if (used > limit) return null;
    const part = inline(array ? v[i] : entries![i][1], limit - used);
    if (part === null) return null;
    used += part.length;
    parts.push(key + part);
  }
  return array ? `[${parts.join(', ')}]` : `{ ${parts.join(', ')} }`;
}

function fmt(v: unknown, indent: string): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  const flat = inline(v, WIDTH - indent.length);
  if (flat !== null && depth(v) <= 3 && !flat.includes('\\n') && !hasLongString(v)) return flat;
  const next = indent + '  ';
  if (Array.isArray(v)) return `[\n${v.map((x) => next + fmt(x, next)).join(',\n')}\n${indent}]`;
  const entries = Object.entries(v);
  return `{\n${entries.map(([k, x]) => `${next}${JSON.stringify(k)}: ${fmt(x, next)}`).join(',\n')}\n${indent}}`;
}

function hasLongString(v: unknown): boolean {
  if (typeof v === 'string') return v.length > 60;
  if (v && typeof v === 'object') return (Array.isArray(v) ? v : Object.values(v)).some(hasLongString);
  return false;
}

export function stringifyCompact(v: unknown): string {
  return fmt(v, '');
}
