---
name: ygga
description: Write, check, preview and build vector animations in the .ygga text format (ygg-animation). Use when asked to create or edit an animation, loader, icon motion or illustration as a .ygga file, to fix a .ygga file that fails to check or looks wrong, or to turn a Lottie JSON file into .ygga.
---

# Writing .ygga animations

A `.ygga` file is JSON. The loop is: **write, check, preview, look at the picture, fix, build.** Do not
hand over a file you have not looked at: a file can pass the check and still draw the wrong thing.

```sh
npx ygga --check anim.ygga     # every problem, with its path and often a "did you mean"
npx ygga --preview anim.ygga   # writes anim.preview.png: 6 frames side by side (--preview=12 for more)
npx ygga --video anim.ygga     # writes anim.mp4 (--scale=1.5, --grain, --crf=20, --gpu for fast 3D, --motion-blur); needs ffmpeg too
npx ygga --optimize anim.yggab # marks still layers worth caching ("cache": true); run before shipping
npx ygga anim.ygga             # builds anim.yggab, the file to ship
```

After `--preview`, open `anim.preview.png` and read it. `--preview` needs Chrome or Chromium; if there
is none (set `CHROMIUM` to its path), say that you could not look at the result.

## A complete file

```json
{
  "name": "first ball",
  "width": 200, "height": 200, "frameRate": 30, "outPoint": 60,
  "layers": [
    {
      "type": "shape", "name": "ball",
      "position": { "keys": [
        { "t": 0, "v": [40, 100], "ease": "easeInOut" },
        { "t": 30, "v": [160, 100], "ease": "easeInOut" },
        { "t": 59, "v": [40, 100] }
      ] },
      "shapes": [
        { "type": "ellipse", "size": [44, 44] },
        { "type": "fill", "color": "#e8452c" }
      ]
    }
  ]
}
```

## Rules that are easy to get wrong

- Time is in **frames**, not seconds. `outPoint` is the length.
- Layers are listed **top first**: the first covers the rest. A background goes **last**.
- Inside `shapes`, a `fill`, `stroke` or gradient paints the shapes **above** it. Shapes with no paint
  below them are invisible. Modifiers also act on the shapes above them, so order is shape,
  modifier, paint.
- (0, 0) is the layer's origin, not the canvas centre. Place a layer with `position`; a shape is centred
  on its own origin. y grows downward, rotation is degrees clockwise, scale and opacity are percent.
- To rotate or scale something about its centre, centre its shapes on (0, 0) and move the layer.
- A loop is seamless only if the value at `outPoint - 1` leads back into the value at 0.
- Color: `"#rrggbb"` or `[r, g, b]` with parts from 0 to 1.
- Anything animated is `{ "keys": [{ "t", "v", "ease" }] }` in place of the plain value.

## Shapes and modifiers

| Kind | `type` |
|---|---|
| Geometry | `rect`, `ellipse`, `path`, `polystar` |
| Paint | `fill`, `stroke`, `gradientFill`, `gradientStroke` |
| Structure | `group` (has its own transform and `shapes`), `transform` |
| Modifiers | `trim`, `roundedCorners`, `repeater`, `zigZag`, `offsetPath`, `puckerBloat`, `twist`, `mergePaths` |

```json
{ "type": "zigZag", "size": 6, "ridges": 4, "point": "smooth" }
{ "type": "offsetPath", "amount": 8, "join": "round" }
{ "type": "puckerBloat", "amount": 40 }
{ "type": "twist", "angle": 90, "center": [0, 0] }
{ "type": "mergePaths", "mode": "subtract" }
```

`mergePaths` modes: `merge`, `add`, `subtract` (the first shape in the list minus the others),
`intersect`, `exclude`. Merged outlines are polygons.

Also: layer `masks` (with `feather: [x, y]`), box text (`boxSize`, `boxPosition` on a text document) and
text along a mask (`"path": { "mask": 0 }` on a text layer).

Layer `filters`, applied in order after masks and before the matte, in the layer's own units (they scale with it):

```json
"filters": [
  { "type": "gaussianBlur", "blurriness": 12 },
  { "type": "gaussianBlur", "blurriness": 8, "dimensions": "horizontal" },
  { "type": "dropShadow", "color": "#000000", "opacity": 40, "direction": 135, "distance": 6, "softness": 18 }
]
```

Blur's sigma is 0.3 x `blurriness`. A shadow's `direction` is degrees clockwise from up, `opacity` 0-100,
`softness` / 4 is its sigma. All are animatable (`{ "keys": [...] }`). Blur is the tool for soft light, depth and
glow: a blurred copy of a shape under the sharp one, often with a `screen` blend mode.

`twist`, `mergePaths` and mask `feather` have not been checked against After Effects: preview them.
The Rust runtime draws filters. It refuses files that use any of the modifiers from `zigZag` down, mask feather,
box text or text on a path, and plain text layers draw nothing there.

## Slots

A `slot` layer leaves a place in the stack for the app's own UI. Layers listed before it paint over that
content, layers after it paint under.

```json
{ "type": "slot", "name": "card", "width": 320, "height": 200, "anchor": [160, 100], "position": [480, 270] }
```

It animates like any layer (position, scale, rotation, opacity, parent, in and out points), and may be inside a
precomp at any depth. Rules the check enforces: an `id` or `name` unique within its composition, a width and
height, no masks, matte or blend mode; and no masks or matte on a precomp layer that has a slot inside.
`--preview` shows nothing where a slot is: to check the layout, temporarily change `"type": "slot"` to
`"type": "solid"` with a `"color"`, preview, and change it back. The app fills it by name (React `<YggAnimation slots>`,
Vue named slots, Solid `slots`, Svelte `data-slot` children, `<ygg-animation>` `slot="..."` children, or
`player.slots`); a slot nothing fills stays empty.

A GPU slot (`"kind": "gpu"`) is drawn by the app with WebGPU instead, usually a shader over the box. The file
only says where and when it is; the shader lives in the app (`shaderSlot` in `ygg-animation`).

## Sound

```json
"audio": [{ "id": "voice", "mime": "audio/mpeg", "uri": "voice.mp3" }],
"layers": [{ "type": "audio", "name": "narration", "refId": "voice", "startTime": 30, "volume": 80 }]
```

`startTime` is the frame the recording begins on; `inPoint` and `outPoint` cut it; `volume` is percent and can have
keys. `--video` includes the sound and warns if the mix is too loud. `--preview` is pictures only: you cannot hear the result, so say so.

## 3D and cameras

Set `"threeD": true` on a layer to give it depth (`positionZ`, `rotationX`, `rotationY`; +z is away from the
viewer), and add a camera:

```json
{ "type": "camera", "zoom": 600, "position": [400, 300], "positionZ": -600, "lookAt": [400, 300] }
```

With `position` at the centre and `positionZ` = -`zoom`, layers at z 0 look as they would in 2D. Animate the camera's
position, or parent it to a 3D null and turn the null to orbit. Layers without `threeD` do not move: use them for
titles. Keep neighbouring 3D layers together in the list so they sort by depth.

## Where the details are

- Every field, with defaults, and tested examples:
  <https://ygg-animation.mikeobrien.io/llms-full.txt>
- The schema ships with the package: `node_modules/ygg-animation/schema/animation.fbs`.
- From Lottie: `npx ygga --text animation.json` writes the `.ygga` beside the binary and reports
  anything it had to drop.
