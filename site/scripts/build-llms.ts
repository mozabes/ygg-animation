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

> A vector animation format: readable text (.ygga, JSON) for authoring, a compact binary (.yggab) for shipping, fast players, and a converter for Lottie files. Animations can hold 3D layers and a camera, and slots for the app's own UI and WebGPU shaders. Written to be easy for agents to author: precise validation errors, one example per feature.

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
out.push('## 3D layers and cameras\n');
out.push([
  '- `{ "type": "camera", "zoom": 800, "position": [320, 180], "positionZ": -800, "lookAt": [320, 180] }`. With `position` at the centre of a composition and `positionZ` = -`zoom`, layers at z 0 look as they would in 2D.',
  '- `zoom` is the distance at which a layer draws at its own size. `lookAt` (with `lookAtZ`) turns the camera to face a point; without it, it looks forward and turns with its rotations.',
  '- To orbit, give a null `"threeD": true` at the centre, parent the camera to it (with only `positionZ`), and animate the null\'s `rotationY`.',
  '- The first camera showing in the list is used. With none, 3D layers are seen straight on. Each composition has its own.',
  '- Neighbouring 3D layers paint farthest first; a 2D layer between them breaks the group. Layers are flat: crossing ones are not cut, and none turns to face the camera.',
  '- What is inside a precomp lies on the precomp layer\'s plane, unless the precomp has its own camera (and then it can hold no slot).',
  '- No depth of field, motion blur, lights or orthographic camera.',
  '- Overrides: `transform.position`, `transform.positionZ`, `transform.rotationY`, `camera.zoom`, `camera.lookAt`.',
  '- A tilted layer whose content holds still is cheap to move the camera around; one whose content animates is redrawn every frame.',
].join('\n') + '\n');
out.push('## Slots: the app\'s UI and shaders\n');
out.push('A slot only shows content when the player is given an element, not a canvas. Slots work inside precomps; a precomp used twice gives two boxes with the same name and different paths (`left/card`).\n');
out.push('```ts\n' + [
  "// React",
  "<YggAnimation src=\"/anim.yggab\" autoplay slots={{ card: <Chart /> }} gpu={{ glow }} />",
  "",
  "// Plain JavaScript",
  "const player = createPlayer(element, bytes, { gpu: { glow } });",
  "for (const slot of player.slots) if (slot.name === 'card') slot.element.append(myChart);",
  "",
  "// A fragment shader for a gpu slot. in.uv spans the box; slot.time, slot.size, slot.params ... are uniforms.",
  "const glow = shaderSlot(`@fragment fn fs(in: VertexOut) -> @location(0) vec4f {",
  "  return vec4f(in.uv, 0.5 + 0.5 * sin(slot.time), 1.0);   // premultiplied alpha",
  "}`);",
].join('\n') + '\n```\n');
out.push('Vue: a template per slot name (`<template #card>`). Solid: `slots={{ card: () => <Chart /> }}`. Svelte: `use:ygg` on an element, with children marked `data-slot="card"`. Element: `<ygg-animation><my-chart slot="card"></my-chart></ygg-animation>`, and set its `gpu` property for shaders.\n');
out.push('Art paints over or under slot content but never filters or samples it, and never blocks the pointer. Without WebGPU a gpu slot stays empty.\n');
out.push('## Sound\n');
out.push('An audio layer plays a recording from the file\'s `audio` list, starting at the layer\'s `startTime` (frames) and cut by its in and out points. `volume` is percent and can have keys; override it with `audio.volume`. Browsers block sound until a click: the picture plays on, and calling `player.play()` or setting `player.muted = false` from a click lets the sound join in step. `npx ygga --video` includes it.\n');
out.push('```json\n"audio": [{ "id": "voice", "mime": "audio/mpeg", "uri": "voice.mp3" }],\n"layers": [{ "type": "audio", "name": "narration", "refId": "voice", "startTime": 30, "volume": 80 }]\n```\n');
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
