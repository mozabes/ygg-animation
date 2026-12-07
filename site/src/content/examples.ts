/** Every .ygga example, by file name (without extension). Lessons and the agents catalog read these. */
const files = import.meta.glob('./examples/*.ygga', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export const examples: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, text]) => [path.replace(/^.*\//, '').replace(/\.ygga$/, ''), text]),
);

export function example(name: string): string {
  const t = examples[name];
  if (!t) throw new Error(`No example "${name}"`);
  return t;
}
