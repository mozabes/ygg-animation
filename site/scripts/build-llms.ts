/**
 * Writes public/llms.txt (a short index) and public/llms-full.txt (everything an agent needs to
 * write .ygga: rules, value forms, the generated field reference, and every tested example).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { catalog } from '../src/content/catalog';
import { rules, tables, valueForms } from '../src/content/reference';

const BASE = process.env.SITE_ORIGIN ?? 'https://mozabes.github.io/ygg-animation';
mkdirSync('public', { recursive: true });

const example = (name: string) => readFileSync(`src/content/examples/${name}.ygga`, 'utf8').trim();

const short = `# ygg-animation

> A vector animation format: readable text (.ygga, JSON) for authoring, a compact binary (.yggab) for shipping, fast players, and a converter for Lottie files. Written to be easy for agents to author: precise validation errors, one example per feature.

- [Full reference for agents](${BASE}/llms-full.txt): the rules, every field, and ${catalog.length} tested examples in one file
- [Reference page](${BASE}/agents/reference)
- [Learn](${BASE}/learn): the concepts, one lesson each, with live examples
- [Source](https://github.com/mozabes/ygg-animation)
- [Skill](https://github.com/mozabes/ygg-animation/blob/main/skills/ygga/SKILL.md): a packaged skill for writing, checking and previewing .ygga

Workflow: write anim.ygga, run \`npx ygga --check anim.ygga\` (every problem with its path and a "did you mean"), \`npx ygga --preview anim.ygga\` and look at anim.preview.png, \`npx ygga anim.ygga\` to build anim.yggab, play it with createPlayer().
`;

const out: string[] = [];
out.push('# Writing .ygga (ygg-animation)\n');
out.push('A .ygga file is JSON describing an animation. Write it, check it with `npx ygga --check file.ygga`, look at it with `npx ygga --preview file.ygga`, build it with `npx ygga file.ygga` (makes file.yggab), play it with `createPlayer(canvas, bytes)` or `createPlayerFromAnimation(canvas, parseYgga(text))`.\n');
out.push('## Rules\n');
for (const r of rules) out.push(`- ${r}`);
out.push('\n## Value forms\n');
for (const [name, form] of valueForms) out.push(`- ${name}: ${form}`);
out.push('\n## Fields\n');
out.push('Every field is optional unless marked required. Names are camelCase.\n');
for (const t of tables()) {
  out.push(`### ${t.title}${t.typeValue ? ` ("type": "${t.typeValue}")` : ''}`);
  if (t.summary) out.push(t.summary);
  if (t.inlineTransform) out.push('Transform fields (position, anchor, scale, rotation, opacity, skew) are written directly on it.');
  for (const f of [...t.fields, ...t.extra]) out.push(`- ${f.name}${f.required ? ' (required)' : ''}: ${f.type}${f.default ? ` = ${f.default}` : ''}`);
  out.push('');
}
out.push('## Examples (all valid; each plays as written)\n');
for (const c of catalog) {
  out.push(`### ${c.title}: ${c.shows}\n`);
  out.push('```json\n' + example(c.name) + '\n```\n');
}
out.push('## Errors\n');
out.push('`npx ygga --check` and `parseYgga` report every problem at once as `path: message`, for example:\n');
out.push('```\nlayers[0].shapes[0].type: unknown shape type "elipse"; did you mean "ellipse"?\nlayers[0].shapes[1].color: expected a color like "#3373f2" or [r, g, b], got "blue-ish"\nlayers[1].parent: layer "ball" has parent "nobody", but no layer has that name. "parent" is optional: a layer with none sits at the composition\'s origin; with one, the layer moves, rotates and scales with it. Other layers here: "mover". Use one of those, or remove "parent".\n```\n');

writeFileSync('public/llms.txt', short);
writeFileSync('public/llms-full.txt', out.join('\n'));
console.log(`llms.txt, llms-full.txt (${out.join('\n').length} chars)`);
