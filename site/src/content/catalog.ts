/** The tested example files, with what each one demonstrates. */
export const catalog: { name: string; title: string; shows: string }[] = [
  { name: 'first-ball', title: 'First ball', shows: 'The minimum: one shape layer, position keyframes with easing, an ellipse and a fill.' },
  { name: 'shapes', title: 'Shapes', shows: 'rect (roundness), ellipse, polystar, path; fill and stroke; groups with their own position.' },
  { name: 'anchor', title: 'Anchor', shows: 'The anchor point: rotating around the middle vs. around an end.' },
  { name: 'easing', title: 'Easing', shows: 'linear, a named ease, and a custom cubic-bezier curve that overshoots.' },
  { name: 'parenting', title: 'Parenting', shows: 'parent by layer name, a null layer as an invisible pivot, a chain of three.' },
  { name: 'paths', title: 'Paths', shows: 'Points with in/out handles; morphing a path between keyframes.' },
  { name: 'precomps', title: 'Precomps', shows: 'precomps: [...] defined once, three precomp layers using it (scale, timeStretch).' },
  { name: 'masks', title: 'Masks', shows: 'A path mask on a layer with animated expansion.' },
  { name: 'mattes', title: 'Mattes', shows: 'isMatteSource and matteType: "alpha" using the layer above as a stencil.' },
  { name: 'blend', title: 'Blend modes', shows: 'blendMode: "multiply" between two overlapping layers.' },
  { name: 'trim', title: 'Trim paths', shows: 'A path with a trim whose end is animated 0 to 100, with a round-capped stroke.' },
  { name: 'gradients', title: 'Gradients', shows: 'linear and radial gradientFill with colorStops.' },
  { name: 'repeater', title: 'Repeater', shows: 'One petal, repeated 12 times with a cumulative rotation.' },
  { name: 'expressions', title: 'Expressions', shows: 'A position computed by a JavaScript expression ($bm_rt, value, time).' },
];
