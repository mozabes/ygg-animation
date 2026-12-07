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

function inline(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return v.length ? `[${v.map(inline).join(', ')}]` : '[]';
  const entries = Object.entries(v);
  return entries.length ? `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(', ')} }` : '{}';
}

function fmt(v: unknown, indent: string): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  const flat = inline(v);
  if (depth(v) <= 3 && !flat.includes('\\n') && indent.length + flat.length <= WIDTH && !hasLongString(v)) return flat;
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
