# Rendering spec

How a frame is drawn. This is the contract a second renderer (a GPU backend, a port) has to meet.
Today the oracle is lottie-web, checked by `npm run compare`; where lottie-web is wrong the rule says
so and cites the sample. Each rule names the sample that exercises it (`samples/<name>`, built by
`src/testdata/generate-samples.ts` and `generate-feature-samples.ts`) and the code that implements it.

Terms: a **composition** is the top-level `layers` list or one precomp's `layers`. **Layer space** is
the layer's own coordinates. **Frame** is `frame` in composition frames (fractional allowed).

## 1. Composition order

1. Layers are listed top first and drawn bottom up: the last layer is drawn first.
2. A layer is drawn when `inPoint <= frame < outPoint` (out point exclusive), it is not `hidden`, and
   it is not a matte source drawn on its own (see 6).
3. A `Null` layer draws nothing but can be a parent.
4. A layer whose resolved opacity is 0 or less draws nothing.

`render.ts: renderComp, renderLayer`. Samples: `multi-layer`, `precomps`, `f-time-remap`.

## 2. Transforms

A layer's local matrix is `translate(position) · rotate · skew · scale · translate(-anchor)`, with
rotation and skew in degrees, scale in percent (100 = 1). `splitPosition` replaces `position` with
separate `positionX` and `positionY`. Skew is applied about `skewAxis`. With `autoOrient`, the layer is
also rotated by the direction of travel of its (non-split) position path.

The world matrix is `parent.world · local`, recursively, with the composition's base matrix at the
root. A parent loop or a chain deeper than 64 stops at the base. Parenting transforms only; opacity
and visibility are **not** inherited from a parent layer.

`render.ts: transformMatrix, layerWorld`. Samples: `animated-transform`, `f-parenting`,
`f-split-position-skew`, `f-motion-path`.

## 3. Opacity and isolation

A layer is drawn **isolated** (content at full opacity into its own surface, then masks, then matte,
then composited once with the layer's opacity and blend mode) when it has a mask or matte, or when its
opacity is below 1 and it makes more than one overlapping paint. Otherwise it is drawn straight onto
the frame at its opacity, which gives the same pixels. A layer's opacity multiplies down from a
precomp's own layer opacity; a shape group's opacity multiplies into every paint beneath it.

Everything in this section is an optimisation boundary, not a visible rule: isolated and direct
drawing must produce the same image. An implementation may isolate every layer.

`render.ts: renderLayer, flatten, paintCount`.

## 4. Blend modes

`blendMode` composites the finished layer onto what is below with the matching separable or
non-separable mode: Normal, Multiply, Screen, Overlay, Darken, Lighten, ColorDodge, ColorBurn,
HardLight, SoftLight, Difference, Exclusion, Hue, Saturation, Color, Luminosity (the CSS /
Canvas 2D definitions). An unknown value is Normal.

`render.ts: COMPOSITE_OPS`. Sample: `blend-modes`.

## 5. Masks

Masks belong to one layer and shape only that layer's alpha. Each mask has a path, a `mode`, `inverted`,
`opacity` (percent) and `expansion` (pixels).

- An **open or empty** path covers nothing: for Add that means nothing is added; for Intersect the result
  is empty. (As in lottie-web.)
- The accumulator starts empty, except that it starts **full** when the first mask is Subtract or
  Intersect.
- Per mask, in order, coverage (the filled path at `opacity`, optionally inverted) is combined:
  Add: source-over. Subtract: destination-out. Intersect: destination-in. Difference: xor.
- `inverted` flips coverage (a full-box rectangle xor the path).
- `expansion` grows coverage by stroking the outline `2 · |expansion|` wide (join round); a negative value
  erases that stroke instead.
- The layer's alpha is multiplied by the accumulator.
- A single non-inverted, full-opacity, unexpanded Add mask on a single-paint layer may be done as a clip.

Known lottie-web differences (it is wrong, the player follows After Effects): mask expansion drawn as a
full-strength stroke that ignores mask opacity; the inverted rectangle placed in layer space, so
inversion fails for layers at negative coordinates. Samples: `masks`, `f-masks` (both listed in
`KNOWN` in `scripts/compare.mjs`).

`render.ts: applyMasks, maskDirect, drawMaskCoverage`.

## 6. Mattes

A layer with `matteType` other than None is shown through another layer, its **matte source**: the layer
with index `matteParent` if that is set (≥ 0), otherwise the layer directly above it in the list. The
source is drawn into a surface of its own at full opacity, with its own transform and masks (its blend mode
is not used), and that picture is the matte.

| matteType | Result alpha of the target |
|---|---|
| Alpha | target alpha × source alpha |
| InvertedAlpha | target alpha × (1 − source alpha) |
| Luma | target alpha × (luminance × source alpha) |
| InvertedLuma | target alpha × (1 − luminance × source alpha) |

Luminance is `0.2125 R + 0.7154 G + 0.0721 B` on 0..1 values (the SVG luminance-mask coefficients).

A source with `isMatteSource: true` is not drawn on its own. Without the flag the source is **also**
drawn as an ordinary layer (a file that forgets the flag shows its source); `ygga --check` warns.
If the source is missing, hidden, out of range or a Null layer, a non-inverted matte hides the target.

Known lottie-web difference: its SVG renderer has no inverted luma matte; it draws the layer unmatted
(`f-mattes`, in `KNOWN`). Samples: `alpha-matte`, `luma-matte`, `f-mattes`.

`render.ts: matteSource, applyMatte`.

## 7. Precomps

A `Precomp` layer draws the composition `refId`. The precomp's frame is `(frame − startTime) / timeStretch`,
or, when `timeRemap` is set, its value (seconds) × frame rate; a remapped time exactly at the layer's out
point shows the frame before it. The layer's world matrix is the base matrix of the precomp's layers. When
`precompWidth` and `precompHeight` are positive the precomp is clipped to that rectangle in layer space.
The layer's opacity multiplies into the precomp's layers; a precomp layer with a mask, a matte, or opacity
below 1 is isolated (it counts as overlapping paints), so those apply to its finished picture. Precomps
that contain themselves are invalid (``ygga --check`` reports them).

Samples: `precomps`, `nested-precomps`, `f-time-remap`.

## 8. Shapes

A shape layer is a list of items, walked **bottom up** inside each group:

- **Groups** apply their transform (matrix and opacity) to everything below them in the walk.
- **Geometry** items (rect, ellipse, path, polystar) produce contours with the outlines of lottie-web
  (`geometry.ts`: Lottie's rectangle starts top-right and `direction` 3 runs counter-clockwise; ellipse
  is four arcs from the top; polystar follows `convertStarToPath`).
- A **style** (fill, stroke, gradient fill, gradient stroke) paints the geometry **above it** in the same group
  and in the groups above, until its own group ends. Styles draw bottom up, each in its own group's space.
- **Modifiers** (trim, round corners) apply to the geometry above them, top down, before the style draws.
- **Repeaters** replace the items above them with copies. Index 0 is drawn on top; each copy gets a
  cumulative transform (translation, rotation about the anchor, scale) and an opacity interpolated from
  `startOpacity` to `endOpacity`.

Samples: `shapes`, `f-style-order`, `f-polystar`, `f-repeater`, `f-round-corners`.
`render.ts: walk, geometry, applyModifier, repeaterCopies`.

## 9. Fills and strokes

- **Fill**: `rule` NonZero or EvenOdd. Colour channels are floored from 0..1 to 0..255.
  Alpha = layer alpha × group opacity × fill opacity.
- **Stroke**: `width` ≤ 0 draws nothing. `lineCap` Butt / Round / Square, `lineJoin` Miter / Round / Bevel
  with `miterLimit` when positive. Each contour is stroked separately, so overlapping strokes of one shape build
  up (it is not one merged outline).
- **Dashes**: `Dash` and `Gap` values alternate into the pattern; `Offset` sets the phase. If no value
  is positive there is no dash. Values are in layer units (before the stroke's matrix).
- Fills and strokes are drawn in the space of the group that holds the style, so a non-uniform group scale
  scales the stroke width with it.

Samples: `stroke-styles`, `f-dashes`. `render.ts: drawStyle, dashPattern`.

## 10. Gradients

Linear: from `startPoint` to `endPoint`. Radial: centred on `startPoint`, radius = distance to `endPoint`.
For a radial gradient the focal point is `startPoint` moved by `highlightLength` percent (clamped to
±99%) of the radius at the angle of the end point plus `highlightAngle`. Colour stops are
`[position, r, g, b]` and alpha stops `[position, a]`, merged by position; stop positions are clamped to
0..1. Animated stops interpolate the raw stop array and are merged each frame.

Samples: `gradients`, `f-gradients`. `render.ts: gradient, gradientStops`, `properties.ts: mergeGradientStops`.

## 11. Trim paths

`start` and `end` are percentages of total length, `offset` is degrees (360 = one full length) added to both.
`mode` Simultaneously trims every shape the same way; Individually runs the window through the shapes one after
another. A window that wraps past the end of a closed shape continues into its start without a seam. Lengths
are exact arc lengths of the cubic segments. Implemented as lottie-web's `TrimModifier.processShapes`.

Sample: `trim-path`, `f-trim-paths`. `geometry.ts: trimWindow, trimShapes`.

## 12. Round corners

Every sharp vertex (no tangents) of every contour above the modifier is replaced by a curve of `radius` using
Lottie's circle constant. The radius is limited to half the length of each adjoining segment. The end points
of an open contour are left alone (lottie-web `RoundCornersModifier.processPath`).

Sample: `f-round-corners`. `geometry.ts: roundCorners`.

## 13. Properties over time

- A property is a static value or a list of keyframes. Before the first keyframe the value is the first
  keyframe's; after the last it is the last's.
- Between two keyframes the value is interpolated with the easing stored on the **first** of them (a
  cubic bezier; vectors may use a separate easing per axis). A keyframe with `hold` keeps its value until
  the next keyframe.
- A position keyframe's tangents also belong to the segment that starts at it; the path between them is a
  cubic followed by arc length, so the easing sets the progress along the curve.
- Path keyframes morph by interpolating matching points; if the counts differ, the extra points are ignored.
- Precedence: an **override** wins over an **expression**, which wins over **keyframes**.

Samples: `easing-curves`, `f-hold-keyframes`, `f-axis-easing`, `f-motion-path`, `f-legacy-keyframes`.
`properties.ts`, `bindings.ts`, `expressions.ts`.

## 14. Images and solids

A **solid** fills `0 0 solidWidth solidHeight` in layer space. An **image** is drawn at `0 0 width height` of its
asset in layer space with bilinear filtering; when it is shown at under half its own size it is drawn from
a copy shrunk to about that size (an optimisation: the result is the filtered image). A missing image
draws nothing.

Samples: `f-solids-images`, `f-images`. `render.ts: drawContent`, `images.ts`.

## 15. Text

Text layers are drawn from glyph outlines the file carries (`glyphs`) through the shape pipeline, laid out
per `TextDocument` with animators applying per-character transform, colour and opacity by range. A text
layer whose font has no outlines in the file falls back to the browser's text drawing (this is the one part
of rendering that is not portable).

`text.ts`.

## 16. Slots

A slot layer is a box from `0 0` to `width height` in layer space that the host fills. The renderer draws
nothing for it. A host that fills slots cuts the composition at each one: the layers below and above go to
separate surfaces stacked around the host's content, which takes the layer's matrix (with parents), opacity,
timing and `hidden`. Parents and matte sources are found in the whole composition, whichever surface a layer is
on. Blend modes act only within one surface. A slot has no masks, matte or blend mode and is not a matte source.

A precomp layer with a slot anywhere inside is cut at too, and becomes a group of its own surfaces and boxes:
isolated, composited with the layer's opacity and blend mode, and clipped to its clip rectangle. It has no masks
or matte and is not a matte source. Each use of a precomp has its own boxes, told apart by the path of precomp
layers to them (`id`, else `name`, else `#index`, joined with `/`).

A slot's `kind` says what goes in it. `Element`: the host's UI, in the box. `Gpu`: the host's GPU drawing, on a
transparent surface the size of the picture; the layer's matrix places it (it is the model matrix) and does not
clip it. The surface is composited with the layer's opacity, premultiplied, normal blending. It gets the time of
the composition the slot is in.

A reader with nowhere to put host content leaves the slots empty.

## 17. 3D layers and cameras

The maths are lottie-web's (`TransformProperty` and `HCameraElement` of its HTML renderer), in a space with x
right, y down and z toward the viewer. The file's z runs the other way, so z values are negated on the way in.
Matrices below take column vectors; `X`, `Y`, `Z` are lottie-web's `rotateX/Y/Z`.

- **Layer** (`three_d`): `T(px, py, -pz) X(ox) Y(oy) Z(-oz) X(rx) Y(ry) Z(-rz) skew S T(-ax, -ay, az)`, then
  the parent's. `src/player/space.ts` has the three rotation matrices.
- **Camera:** `T(w/2, h/2, zoom) Z(oz) Y(-oy) X(-ox) Z(rz) Y(-ry) X(-rx) look T(-px, -py, pz) undo`, where `look`
  is `X(-tilt) Y(turn)` from the direction to the point looked at, and `undo` inverts each parent in turn. `w, h`
  is the size of the camera's composition (a precomp's clip size).
- **Projection:** about the composition's centre, a point at height z toward the viewer is scaled by
  `zoom / (zoom - z)`. With no camera layer showing: identity view, zoom = the composition's diagonal.
- **Order:** within each run of neighbouring 3D layers, ascending view-space z of the anchor point (farthest
  first), ties keeping list order. Hidden layers, matte sources, nulls and cameras do not break a run.
- A layer is flat, so it reaches the picture through one 3x3 perspective matrix. Masks are applied in layer space,
  mattes, opacity and blend mode in the picture.
- Content inside a precomp lies on the precomp layer's plane. A precomp with its own camera is a flat picture to
  its parent, and cannot contain slots.

`stage.ts`, `render.ts: openFrame`. Checked by `scripts/check-slots.mjs` against the same box drawn as a solid.

## What is not specified yet

Mask feather, layer effects (they are kept, and their controls can be read by expressions, but nothing is drawn for them), merge paths and the
zig zag / pucker / offset / twist modifiers. A file that needs one draws without it. These are tracked
as parity work, not as rendering rules.
