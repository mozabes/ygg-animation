import { createElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Grid, Heading, Link, Prose, Range, SimpleTable, Stack, Tabs, Text } from '@mozabes/ygg-ui';
import { parseYgga } from 'ygg-animation';
import { Anim } from '../components/Anim';
import { Callout } from '../components/Callout';
import { Code } from '../components/Code';
import { MixDemo } from '../components/MixDemo';
import { Playground } from '../components/Playground';
import { example } from './examples';
import orbitsUrl from '../../../samples/showcase/orbits.yggab?url';

export interface Lesson {
  slug: string;
  title: string;
  group: string;
  blurb: string;
  body: () => ReactNode;
}

const P = ({ name, label, rows }: { name: string; label: string; rows?: number }) => <Playground code={example(name)} label={label} rows={rows} />;

const FRAMEWORKS: Record<string, { lang: 'ts' | 'sh'; code: string }> = {
  HTML: {
    lang: 'ts',
    code: `<script type="module">import 'ygg-animation/element';</script>

<ygg-animation src="/anim.yggab" autoplay loop label="A spinning loader"
  style="width: 300px"></ygg-animation>`,
  },
  React: {
    lang: 'ts',
    code: `import 'ygg-animation/element';

// React 19 passes props through; on React 18 use attributes (strings).
<ygg-animation src="/anim.yggab" autoplay="" loop="" label="A spinning loader" />`,
  },
  Vue: {
    lang: 'ts',
    code: `<script setup lang="ts">
import { ref } from 'vue';
import { YggAnimation } from 'ygg-animation/vue';
const speed = ref(1);
</script>
<template>
  <YggAnimation src="/anim.yggab" autoplay loop :speed="speed" label="A spinning loader"
    @complete="done" />
</template>`,
  },
  Svelte: {
    lang: 'ts',
    code: `<script>
  import { ygg } from 'ygg-animation/svelte';
  let speed = $state(1);
</script>

<canvas use:ygg={{ src: '/anim.yggab', autoplay: true, loop: true, speed }}
  aria-label="A spinning loader"></canvas>`,
  },
  Solid: {
    lang: 'ts',
    code: `// Solid 2 (with @solidjs/web)
import { createSignal } from 'solid-js';
import { YggAnimation } from 'ygg-animation/solid';

const Loader = () => {
  const [speed] = createSignal(1);
  return <YggAnimation src="/anim.yggab" autoplay loop speed={speed()} label="A spinning loader" />;
};

// Solid 1.x: use the element instead
import 'ygg-animation/element';
<ygg-animation src="/anim.yggab" autoplay loop label="A spinning loader" />;`,
  },
  Astro: {
    lang: 'ts',
    code: `---
// src/pages/index.astro: nothing to import on the server
---
<ygg-animation src="/anim.yggab" autoplay loop label="A spinning loader"></ygg-animation>

<script>
  import 'ygg-animation/element';
</script>`,
  },
};

function FrameworkTabs() {
  return (
    <Tabs
      label="Framework"
      tabs={Object.entries(FRAMEWORKS).map(([name, { lang, code }]) => ({ value: name, label: name, content: <Code lang={lang} code={code} /> }))}
    />
  );
}

/** The element itself, live on this page . */
function ElementDemo() {
  const ref = useRef<HTMLElement>(null);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    void import('ygg-animation/element');
  }, []);
  useEffect(() => {
    ref.current?.setAttribute('speed', String(speed));
  }, [speed]);
  return (
    <Stack gap="small" className="demo">
      {createElement('ygg-animation', { ref, src: orbitsUrl, autoplay: true, loop: true, label: 'Planets and moons orbiting a sun', style: { width: 320 } })}
      <Range label="Speed" showValue min={0} max={3} step={0.1} value={speed} format={(v) => `${v.toFixed(1)}×`} onChange={(e) => setSpeed(Number(e.target.value))} />
    </Stack>
  );
}

/** The overrides lesson: a real slider driving real properties. */
function Knobs() {
  const [spin, setSpin] = useState(0);
  const [reach, setReach] = useState(62);
  const [hue, setHue] = useState(220);
  const anim = useMemo(() => parseYgga(example('parenting')), []);
  // Overrides take colors as hex or [r, g, b]: let a canvas turn hsl() into hex.
  const moon = useMemo(() => {
    const c = document.createElement('canvas').getContext('2d')!;
    c.fillStyle = `hsl(${hue} 80% 45%)`;
    return c.fillStyle as string;
  }, [hue]);
  const overrides = useMemo(
    () => ({
      'sun-pivot': { 'transform.rotation': spin },
      planet: { 'transform.position': [reach, 0] as number[] },
      moon: { 'shapes/#1.color': moon },
    }),
    [spin, reach, moon],
  );
  return (
    <Grid minColumnWidth="18rem" gap="xLarge" className="spaced">
      <>
        <Anim anim={anim} overrides={overrides} controls={false} paused label="Planet and moon orbiting a sun, driven by sliders" />
      </>
      <Stack gap="large">
        <Range label="Sun rotation" showValue min={0} max={360} value={spin} format={(v) => `${v}°`} onChange={(e) => setSpin(+e.target.value)} />
        <Range label="Planet reach" showValue min={20} max={80} value={reach} onChange={(e) => setReach(+e.target.value)} />
        <Range label="Moon hue" showValue min={0} max={360} value={hue} onChange={(e) => setHue(+e.target.value)} />
        <Text size="small" tone="faint" className="note">The planet and moon still follow the sun-pivot (parenting), so turning one slider moves everything attached to it.</Text>
      </Stack>
    </Grid>
  );
}

export const lessons: Lesson[] = [
  {
    slug: 'what-is-an-animation',
    title: 'What an animation file is',
    group: 'Basics',
    blurb: 'Frames, frame rate, the canvas, and layers. Start here.',
    body: () => (
      <Prose className="article">
        <p className="lede">An animation file is a recipe: a list of things to draw, and how each one changes over time. The player follows the recipe, one picture at a time.</p>
        <Heading level={2}>Pictures per second</Heading>
        <p>A film is a stack of still pictures shown quickly. Each picture is a <b>frame</b>. How many show per second is the <b>frame rate</b>: <code>frameRate: 30</code> means thirty a second, so <code>outPoint: 60</code> is a two-second animation.</p>
        <p>Frames are just counted from 0. Everything in the file that mentions time ("at frame 30, be over here") uses these counts, not seconds.</p>
        <Heading level={2}>The canvas</Heading>
        <p><code>width</code> and <code>height</code> are the size of the picture in pixels, <em>before</em> it is scaled to fit wherever it is shown. Drawing at 200×200 and showing at 800×800 stays sharp, because this is vector art: shapes described by math, not a grid of pixels.</p>
        <Heading level={2}>Layers</Heading>
        <p>A layer is one thing on the canvas: a shape, a picture, a solid color, a group of other layers. Layers stack like sheets of glass. <b>The first layer in the list is on top.</b></p>
        <p>Here is the smallest useful animation: one layer, holding one circle, with <b>position</b> changing between three moments. Edit anything. Break it on purpose; the error appears under the text and the last good version keeps playing.</p>
        <P name="first-ball" label="A red ball sliding right and back" />
        <Callout kind="idea">
          <p>Change <code>"color"</code> to <code>"#2748d6"</code>. Change the second keyframe's <code>t</code> from 30 to 15 and watch the ball speed up on the way out. Try deleting a comma.</p>
        </Callout>
        <Callout kind="agent">
          <p>A <code>.ygga</code> file is JSON. Required at the top level: <code>width</code>, <code>height</code>, <code>outPoint</code> (frames). <code>frameRate</code> defaults to 30. A layer with no <code>outPoint</code> lasts as long as the animation. See the <Link href="/agents/reference">reference</Link>.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'shapes',
    title: 'Shapes, fills and strokes',
    group: 'Basics',
    blurb: 'Rectangles, ellipses, stars and paths; how paint is applied.',
    body: () => (
      <Prose className="article">
        <p className="lede">A shape is an outline. On its own it draws nothing. To see it, you add paint: a <b>fill</b> colors the inside, a <b>stroke</b> draws along the edge.</p>
        <Heading level={2}>Outlines</Heading>
        <ul>
          <li><code>rect</code>: a rectangle with a <code>size</code> and optional <code>roundness</code> for soft corners.</li>
          <li><code>ellipse</code>: a circle or oval, by <code>size</code>.</li>
          <li><code>polystar</code>: a star (<code>starType: "star"</code>) or a regular polygon, with <code>points</code> and radii.</li>
          <li><code>path</code>: any outline, point by point. <Link href="/learn/paths">Its own lesson</Link>.</li>
        </ul>
        <Heading level={2}>Paint</Heading>
        <p>A <code>fill</code> and <code>stroke</code> apply to the shapes <b>above them</b> in the same list. That sounds backwards until you see it: the list reads "here is a circle, and here is how to paint it".</p>
        <Heading level={2}>Groups</Heading>
        <p>A <code>group</code> bundles shapes with their paint, and gives the bundle its own position, rotation and scale. Below, four groups on one layer: each sits in its own corner, and each is painted differently. Rounded corners, stroke joins and a star all come from a few fields.</p>
        <P name="shapes" label="A blue rounded square, a red oval, a yellow star and an outlined triangle" />
        <Callout kind="trap">
          <p>Shapes are positioned <em>relative to their layer or group</em>. A <code>position: [52, 52]</code> on a group puts that group's own origin at (52, 52) of the layer. The point (0, 0) of a shape is its center.</p>
        </Callout>
        <Callout kind="agent">
          <p>Shape types: <code>group rect ellipse path fill stroke gradientFill gradientStroke trim transform polystar roundedCorners repeater</code>. A <code>fill</code> and <code>stroke</code> style every shape above them in the same list, including shapes in nested groups. Colors: <code>"#rrggbb"</code> or <code>[r, g, b]</code> in 0..1.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'transforms',
    title: 'Position, anchor, scale, rotation',
    group: 'Basics',
    blurb: 'Moving, turning and sizing a layer, and the one concept everyone trips on: the anchor.',
    body: () => (
      <Prose className="article">
        <p className="lede">Every layer can be moved, scaled, rotated and faded. Those five controls are its <b>transform</b>.</p>
        <ul>
          <li><b>position</b> <code>[x, y]</code>: where the layer's anchor lands on the canvas. (0, 0) is the top-left corner; y grows downward.</li>
          <li><b>scale</b> <code>[x, y]</code>: in <em>percent</em>. <code>[100, 100]</code> is normal; <code>[200, 200]</code> twice as big.</li>
          <li><b>rotation</b>: degrees, clockwise.</li>
          <li><b>opacity</b>: 0 to 100.</li>
          <li><b>anchor</b> <code>[x, y]</code>: the point <em>on the layer</em> that rotation and scaling happen around, and that <code>position</code> places.</li>
        </ul>
        <Heading level={2}>The anchor</Heading>
        <p>A door swings around its hinge, not its middle. The anchor is the hinge. In the demo, both bars rotate by the same keyframes. The blue one has the default anchor (its own center). The red one has <code>anchor: [-40, 0]</code>, which is the left end of an 80-pixel bar.</p>
        <P name="anchor" label="Two bars rotating: one around its middle, one around its left end" />
        <Callout kind="trap">
          <p>Changing the anchor changes where the layer <em>appears</em>, because <code>position</code> places the anchor. Set the anchor first, then fix the position.</p>
        </Callout>
        <Callout kind="agent">
          <p>On a layer or group, write the transform fields directly: <code>position anchor scale rotation opacity skew</code>. All are scalar/vector values, so each can be a constant or <code>{'{ keys: [...] }'}</code>.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'keyframes',
    title: 'Keyframes and easing',
    group: 'Basics',
    blurb: 'How motion is described: a few moments, and the feel between them.',
    body: () => (
      <Prose className="article">
        <p className="lede">You never write every frame. You write a few <b>keyframes</b>: "at frame 0, be here. At frame 30, be there." The player fills in everything between.</p>
        <p>A keyframe is <code>{'{ "t": frame, "v": value }'}</code>. Any value can be animated: numbers, positions, colors, even paths.</p>
        <Heading level={2}>Easing: the feel between the keys</Heading>
        <p>Without help, the in-between is a straight line: constant speed, which looks robotic. <b>Easing</b> changes the speed. Put <code>ease</code> on a keyframe to shape the journey <em>to the next one</em>:</p>
        <ul>
          <li><code>linear</code>: constant speed.</li>
          <li><code>easeInOut</code>: slow start, fast middle, slow end. Natural for things that move and stop.</li>
          <li><code>easeOut</code>: fast start, slow landing. <code>easeIn</code>: the reverse.</li>
          <li><code>[0.34, 1.56, 0.64, 1]</code>: your own curve (the numbers CSS's <code>cubic-bezier()</code> takes). This one overshoots and settles back.</li>
        </ul>
        <P name="easing" label="Three balls crossing the screen with different easing" />
        <Callout kind="idea">
          <p>Make the middle ball's curve <code>[0.7, 0, 0.3, 1]</code>: a more dramatic ease. Then try <code>[0.2, -0.6, 0.8, 1.6]</code> for a wind-up.</p>
        </Callout>
        <Callout kind="agent">
          <p>Easing belongs to the keyframe it is written on and describes the segment leaving it. Add <code>"hold": true</code> to jump to the next value with no in-between. A vector key can also have <code>easeY</code> to ease the axes differently. Times are frame numbers, not seconds.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'parenting',
    title: 'Parenting',
    group: 'Structure',
    blurb: 'Make one layer follow another, so a single change moves a whole family.',
    body: () => (
      <Prose className="article">
        <p className="lede">A <b>parent</b> layer carries its <b>children</b> with it. Move the parent and the children come along; rotate it and they swing around it.</p>
        <p>This is how arms attach to bodies, wheels to cars, and moons to planets. A child's position is measured <em>from its parent</em>, not from the corner of the canvas.</p>
        <p>Below: a sun, a hidden <code>null</code> layer at its center that just spins (<b>a null layer is an invisible handle</b>), a planet parented to the null, and a moon parented to the planet. Only the null and the planet have rotation keyframes, yet the moon traces a loop within a loop.</p>
        <P name="parenting" label="A moon orbiting a planet orbiting a sun" />
        <Callout kind="idea">
          <p>Change the planet's <code>position</code> from <code>[62, 0]</code> to <code>[30, 0]</code> and the whole orbit shrinks, moon included. That's the point of parenting: one number, a whole family.</p>
        </Callout>
        <Callout kind="agent">
          <p><code>"parent": "name"</code> (or an index) takes the layer's name; the file stores the index. Names must be unique among layers that are referenced. <code>"type": "null"</code> layers have a transform and no content.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'paths',
    title: 'Paths and curves',
    group: 'Structure',
    blurb: 'Draw any outline with points and handles, then morph it.',
    body: () => (
      <Prose className="article">
        <p className="lede">A <b>path</b> is a connect-the-dots outline, but the lines between dots can curve.</p>
        <p>Each point can have two <b>handles</b>: <code>in</code> (how the curve arrives) and <code>out</code> (how it leaves). They are little levers. Longer handles make rounder, more committed curves; zero-length handles make a sharp corner. In <code>.ygga</code>, handles are offsets from their point.</p>
        <Code lang="json" code={`{ "closed": true, "points": [
  [0, -34],                                  // a corner: no handles
  { "p": [34, 0], "in": [0, -19], "out": [0, 19] }   // a smooth point
] }`} />
        <p>The demo morphs one path into another. That works because both have <b>the same number of points</b>: the player slides each point and each handle to its partner.</p>
        <P name="paths" label="A circle relaxing into a diamond and back" rows={14} />
        <Callout kind="trap">
          <p>To morph a path, both keyframes need the same number of points, listed in the same order. Otherwise there is no way to say which point goes where.</p>
        </Callout>
        <Callout kind="agent">
          <p>Points: <code>[x, y]</code> or <code>{'{ p, in, out }'}</code>; <code>in</code>/<code>out</code> are offsets, default <code>[0, 0]</code>. A circle of radius r from four smooth points uses handles of length <code>0.5523 * r</code>. <code>closed: true</code> joins the last point to the first.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'precomps',
    title: 'Precomps',
    group: 'Structure',
    blurb: 'A whole animation, used as one layer. Build once, reuse everywhere.',
    body: () => (
      <Prose className="article">
        <p className="lede">A <b>precomp</b> (short for "pre-composition") is a small animation stored once and placed as a layer, as many times as you like.</p>
        <p>It's a function call for animation. Define the spinner once under <code>precomps</code> with an <code>id</code>. Then any layer with <code>"type": "precomp"</code> and a matching <code>refId</code> plays it. Each use gets its own position, scale and timing.</p>
        <P name="precomps" label="The same spinner at three sizes and speeds" rows={20} />
        <p>The slow one has <code>timeStretch: 3</code>: its inner clock runs three times slower. Changing the spinner once, inside the precomp, changes all three.</p>
        <Callout kind="agent">
          <p>Layers in a precomp live in the precomp's own time, which starts at 0 and is mapped through the precomp layer's <code>startTime</code>, <code>timeStretch</code> and optional <code>timeRemap</code>. Set <code>precompWidth</code>/<code>precompHeight</code> to clip to a box; leave them out for no clipping.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'masks',
    title: 'Masks',
    group: 'Compositing',
    blurb: 'Cut a layer to a shape, like a stencil held against it.',
    body: () => (
      <Prose className="article">
        <p className="lede">A <b>mask</b> is a cut-out. Draw a path on a layer; only the part of the layer inside the path stays visible.</p>
        <p>The mask belongs to the layer it is on and affects only that layer. Below, a layer of three stripes is masked by a circle. The mask's <code>expansion</code> grows the cutout outward by that many pixels, so it breathes.</p>
        <P name="masks" label="Stripes seen through a breathing circular mask" rows={22} />
        <Heading level={3}>Mask modes</Heading>
        <ul>
          <li><code>add</code>: show what is inside this mask (the default).</li>
          <li><code>subtract</code>: hide what is inside, show the rest.</li>
          <li><code>intersect</code> and <code>difference</code>: combine with the masks before it.</li>
        </ul>
        <p>Set <code>"inverted": true</code> to flip any mask, and <code>opacity</code> to make it partial.</p>
        <Callout kind="agent">
          <p><code>masks: [{'{ path, mode, inverted, opacity, expansion }'}]</code>. <code>path</code> is a path value in the layer's own coordinates (the layer's anchor and transform apply). <code>feather: [x, y]</code> softens the edge.</p>
        </Callout>
        <Heading level={2}>Feather: a soft edge</Heading>
        <p><code>feather</code> blurs the mask's edge, in pixels, centred on the outline.</p>
        <P name="feather" label="A circle of blue whose edge softens and sharpens" rows={16} />
        <Callout kind="trap" title="How far to trust feather">
          <p>It has not been checked against After Effects, and lottie-web does not draw it, so there is nothing to compare with. The two numbers are averaged into one blur, and where a canvas has no <code>filter</code> (older Safari) the edge stays hard.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'mattes',
    title: 'Mattes (and how they differ from masks)',
    group: 'Compositing',
    blurb: 'Use one layer as the stencil for another.',
    body: () => (
      <Prose className="article">
        <p className="lede">A <b>matte</b> is a mask that comes from <em>another layer</em>. The layer above acts as the stencil; the layer below shows only through it.</p>
        <p>The difference, in one line: <b>a mask is a path drawn on a layer; a matte is a whole layer used as a mask.</b> Use a matte when the stencil is itself an animated shape, text, or a picture.</p>
        <p>Two pieces: the stencil layer says <code>"isMatteSource": true</code> (it is no longer drawn itself), and the layer below it says <code>"matteType": "alpha"</code>. Here the stripes slide while the star stays put:</p>
        <P name="mattes" label="Sliding stripes seen through a star-shaped matte" rows={22} />
        <Heading level={3}>Matte types</Heading>
        <ul>
          <li><code>alpha</code>: show where the stencil is opaque.</li>
          <li><code>invertedAlpha</code>: show where the stencil is <em>not</em>.</li>
          <li><code>luma</code> / <code>invertedLuma</code>: use the stencil's brightness instead of its opacity (white shows, black hides).</li>
        </ul>
        <Callout kind="agent">
          <p>The matte source is the layer directly above the matted layer unless <code>matteParent</code> (index or name) says otherwise. Layers are listed top first, so the source comes <em>before</em> the matted layer in <code>layers</code>.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'blend-modes',
    title: 'Blend modes',
    group: 'Compositing',
    blurb: 'How a layer mixes with what is beneath it.',
    body: () => (
      <Prose className="article">
        <p className="lede">Normally a layer just covers what is below it. A <b>blend mode</b> changes the arithmetic so it mixes instead.</p>
        <p><code>multiply</code> multiplies the colors: result is never lighter, like stacking two sheets of tinted glass. Where the yellow overlaps the blue, you get a dark green. <code>screen</code> does the opposite and only brightens.</p>
        <P name="blend" label="A yellow circle multiplying with a blue one" rows={20} />
        <p>The available modes: <code>normal multiply screen overlay darken lighten colorDodge colorBurn hardLight softLight difference exclusion hue saturation color luminosity</code>.</p>
        <Callout kind="agent">
          <p><code>blendMode</code> is per layer and blends that layer (with its masks, mattes and opacity applied) against everything composited beneath it.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'trim-paths',
    title: 'Trim paths',
    group: 'Effects',
    blurb: 'Draw a line on, or wipe it off. The most-used trick in motion graphics.',
    body: () => (
      <Prose className="article">
        <p className="lede"><b>Trim</b> shows only part of a path's length. Animate how much and the line draws itself.</p>
        <p><code>start</code> and <code>end</code> are percentages along the path: 0 is the beginning, 100 the end. <code>{'{ "type": "trim", "end": 40 }'}</code> shows the first 40%. Animate <code>end</code> from 0 to 100 and you get the classic "line draws on".</p>
        <P name="trim" label="A squiggle drawing itself on" rows={24} />
        <p>Animate <code>start</code> as well to make a short stretch travel along the path like a comet. <code>offset</code> slides the window around, and wraps for closed shapes like circles.</p>
        <Callout kind="trap">
          <p>Put the <code>trim</code> <em>below</em> the path and <em>above</em> the stroke: it trims the shapes above it, and the stroke paints whatever is left. Round line ends need <code>"lineCap": "round"</code> on the stroke.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'gradients',
    title: 'Gradients',
    group: 'Effects',
    blurb: 'Fades between colors, along a line or out from a point.',
    body: () => (
      <Prose className="article">
        <p className="lede">A gradient is a fill that changes color across space.</p>
        <p><code>linear</code> runs along the line from <code>startPoint</code> to <code>endPoint</code>. <code>radial</code> spreads out from <code>startPoint</code> in a circle that reaches full size at <code>endPoint</code>. Stops are <code>[position, color]</code>, with positions from 0 (start) to 1 (end).</p>
        <P name="gradients" label="A linear and a radial gradient" rows={24} />
        <p>Transparency has its own list. <code>alphaStops: [[0, 1], [1, 0]]</code> fades from opaque to clear, independently of the color stops.</p>
        <Callout kind="agent">
          <p>Points are in the shape group's coordinates. Animate stops with <code>{'"keys": [{ "t", "colorStops", "alphaStops?", "ease?" }]'}</code>. <code>gradientStroke</code> takes the same fields plus the stroke's width and caps.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'repeaters',
    title: 'Repeaters',
    group: 'Effects',
    blurb: 'Copy a shape many times, each a little different.',
    body: () => (
      <Prose className="article">
        <p className="lede">A <b>repeater</b> stamps copies of the shapes above it. Each copy gets one more dose of a transform than the one before.</p>
        <p>One petal, twelve copies, each rotated 30° more than the last: a flower. Change <code>copies</code> to 6 and <code>rotation</code> to 60, or give the repeater a <code>position</code> to make a fan instead of a ring.</p>
        <P name="repeater" label="A flower made from twelve rotated petals" rows={18} />
        <Callout kind="agent">
          <p>Repeater fields: <code>copies</code>, <code>offset</code>, <code>composite</code> (<code>above</code> | <code>below</code>), <code>startOpacity</code>, <code>endOpacity</code>, and transform fields (<code>position scale rotation anchor</code>) applied cumulatively per copy.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'shaping-paths',
    title: 'Shaping paths',
    group: 'Effects',
    blurb: 'Zig zag, offset, pucker & bloat, twist.',
    body: () => (
      <Prose className="article">
        <p className="lede">A <b>modifier</b> reshapes the paths above it before they are painted. So the order in the list is shape, modifier, paint.</p>
        <P name="shapers" label="Four shapes: one zig zagging, one growing, one puckering and bloating, one twisting" rows={20} />
        <SimpleTable>
          <thead><tr><th>Type</th><th>Does</th><th>Checked against lottie-web</th></tr></thead>
          <tbody>
            <tr><td><code>zigZag</code></td><td><code>ridges</code> points per segment, <code>size</code> high; <code>corner</code> or <code>smooth</code></td><td>pixel comparison</td></tr>
            <tr><td><code>offsetPath</code></td><td>grows or shrinks by <code>amount</code>; <code>join</code> and <code>miterLimit</code> for the corners</td><td>pixel comparison</td></tr>
            <tr><td><code>puckerBloat</code></td><td>positive bloats into petals, negative puckers into points</td><td>pixel comparison</td></tr>
            <tr><td><code>twist</code></td><td>turns by <code>angle</code> at <code>center</code>, less further out</td><td>no: lottie-web has none, and it is not checked against After Effects</td></tr>
          </tbody>
        </SimpleTable>
        <Callout kind="trap" title="Not in the Rust runtime yet">
          <p>The Rust runtime refuses files that use these, merge paths, mask feather, box text or text on a path, and says why, instead of drawing them wrong.</p>
        </Callout>
        <Callout kind="agent">
          <p><code>{'{ "type": "zigZag", "size", "ridges", "point" }'}</code>, <code>{'{ "type": "offsetPath", "amount", "join", "miterLimit" }'}</code>, <code>{'{ "type": "puckerBloat", "amount" }'}</code>, <code>{'{ "type": "twist", "angle", "center" }'}</code>. Each acts on the shapes above it.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'merge-paths',
    title: 'Merging paths',
    group: 'Effects',
    blurb: 'Add, subtract and intersect shapes.',
    body: () => (
      <Prose className="article">
        <p className="lede"><code>mergePaths</code> combines the paths above it into one outline, which a fill or stroke then paints as a single shape.</p>
        <P name="merge-paths" label="A disc with a moving bite taken out of it" rows={18} />
        <p>The <code>mode</code> is <code>merge</code> (keep every path, as one), <code>add</code>, <code>subtract</code> (the first shape in the list minus the rest), <code>intersect</code> or <code>exclude</code> (where an odd number overlap).</p>
        <Callout kind="trap" title="How far to trust it">
          <p>lottie-web does not draw merge paths, so this is not checked against a reference or against After Effects, including which shape <code>subtract</code> starts from. Curves become fine polygons, and the work grows with the square of the number of edges: keep merges to a few shapes. A merge over one shape costs nothing, and one whose shapes have not changed since the last frame is not recomputed.</p>
        </Callout>
        <Callout kind="agent">
          <p><code>{'{ "type": "mergePaths", "mode": "subtract" }'}</code> goes after the shapes and before the paint. Preview the result.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'text-layout',
    title: 'Box text and text on a path',
    group: 'Effects',
    blurb: 'Paragraphs that wrap, words that follow a curve.',
    body: () => (
      <Prose className="article">
        <p className="lede">Text normally starts at a point and runs on. Give it a box and it wraps; give it a path and it follows.</p>
        <Heading level={2}>Box text</Heading>
        <p>A document with <code>boxSize</code> and <code>boxPosition</code> (its top left corner) breaks lines at spaces to fit the width. <code>justify</code> aligns within the box.</p>
        <P name="box-text" label="A paragraph wrapped inside a box" rows={16} />
        <Heading level={2}>Text on a path</Heading>
        <p>A text layer's <code>path</code> names one of its own masks. Set that mask's mode to <code>none</code> so it guides the text without cutting it.</p>
        <Code lang="json" code={`{
  "type": "text",
  "documents": [{ "text": "round and round", "font": "Display", "size": 20, "fill": "#2748d6" }],
  "masks": [{ "mode": "none", "path": { "closed": false, "points": [
    { "p": [20, 120], "out": [40, -60] }, { "p": [180, 120], "in": [-40, -60] }
  ] } }],
  "path": { "mask": 0, "firstMargin": 0, "perpendicular": true }
}`} />
        <p><code>firstMargin</code> slides the text along (animate it to make text travel), <code>reverse</code> runs the path backwards, <code>perpendicular</code> turns each letter with the curve, and <code>forceAlignment</code> spreads the letters along it.</p>
        <Callout kind="trap" title="Text on a path needs glyph outlines">
          <p>It works with fonts whose letter shapes are in the file, as Lottie exports them. Text drawn with a browser font, like the box above, wraps but does not follow a path. <code>lastMargin</code> is stored but has no effect, as in lottie-web.</p>
        </Callout>
        <Callout kind="agent">
          <p><code>boxSize</code> and <code>boxPosition</code> are on a document; <code>path</code> is on the layer. A positive <code>baselineShift</code> moves text up. Compared with lottie-web, box text differs only by one pixel after the first line, which lottie-web adds and this player does not.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'expressions',
    title: 'Expressions',
    group: 'Dynamic',
    blurb: 'A property computed by a little program, every frame.',
    body: () => (
      <Prose className="article">
        <p className="lede">Keyframes say what to do at specific moments. An <b>expression</b> is a tiny program that decides a value at <em>every</em> moment.</p>
        <p>The ball below has no keyframes at all. Its position comes from a formula: start from the resting <code>value</code>, then add waves driven by <code>time</code> (in seconds). Two different speeds (4 and 8) make a figure-eight.</p>
        <P name="expressions" label="A ball tracing a figure eight from a formula" rows={18} />
        <Code lang="ts" code={`$bm_rt = [value[0] + Math.cos(time * 4) * 50,
          value[1] + Math.sin(time * 8) * 30];`} />
        <p>The result goes in <code>$bm_rt</code>. You can read other layers too: <code>thisComp.layer("sun").transform.position</code> follows another layer's position, live.</p>
        <Callout kind="trap" title="Only for files you trust">
          <p>Expressions are JavaScript. Run them only for files you wrote or trust. Players accept <code>expressions: false</code> to skip them, and <code>npx ygga --bake</code> converts expressions to plain keyframes so the file runs no code at all.</p>
        </Callout>
        <Callout kind="agent">
          <p><code>{'expressions: [{ path, source }]'}</code> on a layer. <code>path</code> is a property path such as <code>transform.position</code>, <code>transform.rotation</code>, <code>shapes/#0/#1.color</code>. The dialect is After Effects' (as exported by Lottie): assign <code>$bm_rt</code>; <code>value</code>, <code>time</code>, <code>thisComp</code>, <code>thisLayer</code>, <code>effect()</code>, <code>wiggle()</code>, <code>loopOut()</code>, <code>valueAtTime()</code>.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'overrides',
    title: 'Controlling an animation from code',
    group: 'Dynamic',
    blurb: 'Sliders, state and data driving properties. Live.',
    body: () => (
      <Prose className="article">
        <p className="lede">An animation doesn't have to play on its own. Your app can reach in and set any property: from a slider, from the weather, from a score.</p>
        <p>These are <b>overrides</b>: a map of layer, then property path, then value. The sliders below drive the parenting example from the earlier lesson.</p>
        <Knobs />
        <Code
          lang="ts"
          code={`<YggAnimation src="/orbit.yggab" autoplay loop overrides={{
  'sun-pivot': { 'transform.rotation': spin },
  planet:      { 'transform.position': [reach, 0] },
  moon:        { 'shapes/#1.color': '#2748d6' },
}} />`}
        />
        <p>A value can also be a function of what the property would have been: <code>(base, {'{ frame, time }'}) =&gt; base + wobble</code>. An override wins over an expression, which wins over keyframes. Changing the object redraws immediately; nothing is rebuilt.</p>
        <Callout kind="agent">
          <p>Layers are addressed by <code>id</code> or <code>name</code>. Paths: <code>transform.position|anchor|scale|rotation|opacity|skew</code>, <code>shapes/#i/#j.color|opacity|size|position|path|width</code>, <code>masks/#i.path|opacity|expansion</code>, <code>text.text|size|fill</code>, <code>camera.zoom|lookAt</code>. The same API exists on the core player: <code>setOverrides()</code> and <code>read()</code>.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'frameworks',
    title: 'In your framework',
    group: 'Dynamic',
    blurb: 'React, Vue, Svelte and Solid bindings, and a tag for everything else.',
    body: () => (
      <Prose className="article">
        <p className="lede">Vue, Svelte, Solid and React have their own bindings. Everything else can write a tag: <code>ygg-animation/element</code> defines <code>&lt;ygg-animation&gt;</code>. The demo below is that tag.</p>
        <ElementDemo />
        <p>Pick yours:</p>
        <FrameworkTabs />
        <p>The tag and the Vue, Svelte and Solid bindings run on the same controller, so the settings below mean the same in each. In the bindings they are props or options with the same names, and you give <code>overrides</code> or an in-memory <code>animation</code> the same way.</p>
        <Heading level={2}>What you can set</Heading>
        <SimpleTable>
          <thead><tr><th>Setting</th><th>Does</th></tr></thead>
          <tbody>
            <tr><td><code>src</code></td><td>The file: <code>.yggab</code>, <code>.yggabz</code> or <code>.ygga</code>. A file that is not an animation is an <code>error</code> event with a message.</td></tr>
            <tr><td><code>autoplay</code>, <code>loop</code></td><td>Start playing; repeat. <code>loop="3"</code> repeats three times. People who prefer reduced motion get a still frame instead of autoplay.</td></tr>
            <tr><td><code>speed</code>, <code>fit</code></td><td>Playback rate; <code>contain</code>, <code>cover</code>, <code>fill</code> or <code>none</code>.</td></tr>
            <tr><td><code>marker</code></td><td>The named range from the file to play. It starts with <code>autoplay</code> or <code>play()</code>.</td></tr>
            <tr><td><code>segment</code>, <code>direction</code></td><td>Frames to play, as in <code>segment="30 90"</code>; <code>direction="-1"</code> plays backwards.</td></tr>
            <tr><td><code>image-base</code></td><td>Where the file's external images are, if not beside the page. From script, the properties <code>images</code> and <code>imageLoader</code> replace or fetch them.</td></tr>
            <tr><td><code>expressions</code>, <code>cache</code></td><td><code>expressions="false"</code> plays keyframes only; <code>cache</code> (how to honour <code>ygga --optimize</code> marks) is <code>exact</code>, <code>fast</code> or <code>false</code>.</td></tr>
            <tr><td><code>label</code></td><td>The accessible name. Without one the canvas is silent to screen readers.</td></tr>
          </tbody>
        </SimpleTable>
        <p>From script, on the element: the properties <code>animation</code> (an animation already in memory), <code>overrides</code> (as in the last lesson), <code>player</code> and <code>ready</code>; the methods <code>play()</code>, <code>pause()</code>, <code>stop()</code>, <code>seek(frame)</code>, <code>playMarker(name)</code> and <code>read(layer, path)</code>; the events <code>ready</code>, <code>loop</code>, <code>complete</code> and <code>error</code>. It pauses itself while scrolled out of view, and the canvas is <code>::part(canvas)</code> if you need to style it.</p>
        <Callout kind="agent">
          <p>Every import is safe on a server. Vue: <code>YggAnimation</code> emits <code>ready</code>, <code>loop</code>, <code>complete</code>, <code>frame</code>, <code>error</code>; a template ref has the methods. Svelte: <code>use:ygg</code> takes <code>onReady</code>, <code>onLoop</code>, <code>onComplete</code>, <code>onFrame</code>, <code>onError</code> and <code>onController</code>; pass a new object to change anything. Solid 2: the same callbacks as props. <code>loop</code> is off unless you set it.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'performance',
    title: 'Speed, caching and file size',
    group: 'Dynamic',
    blurb: 'Why it plays smoothly, and the knobs you have.',
    body: () => (
      <Prose className="article">
        <p className="lede">An animation that stutters is worse than none. The player does a few things to stay smooth, and you can help it.</p>
        <Heading level={2}>Static layers are drawn once</Heading>
        <p>Often most of a scene doesn't move: a background, a logo, a frame. The player works out which layers are static, and, using a cost model tuned offline on real hardware (nothing is measured while it plays), decides whether it's cheaper to redraw them or to keep a picture of them and reuse it. A background that never changes costs almost nothing after the first frame.</p>
        <Heading level={2}>Expressions can be baked</Heading>
        <p>Expressions are flexible but run code every frame. Run <code>npx ygga --bake anim.ygga</code> and each one is sampled into plain keyframes: slightly bigger file, zero code at runtime. Run live, the expression-heavy files we benchmark take about the same frame time as lottie-web's.</p>
        <Heading level={2}>Three file formats</Heading>
        <SimpleTable>
          <thead><tr><th>Format</th><th>What it is</th><th>Use it for</th></tr></thead>
          <tbody>
            <tr><td><code>.ygga</code></td><td>text, written and read by people and agents</td><td>authoring, reviewing diffs, sharing</td></tr>
            <tr><td><code>.yggab</code></td><td>compact binary (FlatBuffers)</td><td>shipping; about a quarter of the equivalent Lottie JSON's bytes before compression</td></tr>
            <tr><td><code>.yggabz</code></td><td>the binary, gzipped</td><td>serving over a network; across a set of real files, about half the size of the equivalent <code>.lottie</code> (under half on the largest files, a few KB larger on the smallest)</td></tr>
          </tbody>
        </SimpleTable>
        <Callout kind="agent">
          <p>Author in <code>.ygga</code>, ship <code>.yggab</code>. <code>npx ygga --check file.ygga</code> validates; <code>npx ygga file.ygga</code> builds the binary; <code>npx ygga --text file.yggab</code> goes back; <code>npx ygga --optimize file.yggab</code> marks still layers to cache. Player options: <code>cache</code> (<code>'exact'</code> default, <code>'fast'</code>, <code>false</code>), <code>subframes</code>, <code>dpr</code>.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'mixing',
    title: 'Mixing vector art, your UI and shaders',
    group: 'Beyond 2D',
    blurb: 'Three kinds of content in one stack, under one camera.',
    body: () => (
      <Prose className="article">
        <p className="lede">An animation can hold more than vector art. Leave a place in the stack for a real component, another for a WebGPU shader, and keep drawing above and below them.</p>
        <MixDemo />
        <p>That is one <code>.ygga</code> file: a background, a floor and a ring, a slot for the card, a GPU slot for the shader, a dot in front, and a camera. The card is ordinary React; the file only says where it goes.</p>
        <Heading level={2}>Three kinds of content</Heading>
        <SimpleTable>
          <thead><tr><th>Kind</th><th>Who draws it</th><th>What the camera does to it</th></tr></thead>
          <tbody>
            <tr><td>Vector layers</td><td>the player, on 2D canvases</td><td>warps each tilted layer into perspective</td></tr>
            <tr><td>Element slot</td><td>the browser: your components</td><td>places the box with a CSS 3D transform; it stays interactive</td></tr>
            <tr><td>GPU slot</td><td>your WebGPU code</td><td>hands your shader the same view and projection</td></tr>
          </tbody>
        </SimpleTable>
        <Heading level={2}>The stack</Heading>
        <p>List order is paint order, top first, as for any layers. With 3D layers next to each other, depth decides instead, and your content trades places with the art as the camera goes round.</p>
        <p>The pieces stay separate surfaces. Art can paint over your component, but cannot blur, tint or sample it, and a shader cannot read what is under it.</p>
        <Heading level={2}>What it costs</Heading>
        <p>A file with no slots and no 3D layers starts no WebGL or WebGPU and plays on one canvas. With slots, the player adds at most one canvas below, between and above them.</p>
        <p><Link href="/learn/three-d">Cameras and depth →</Link>{' · '}<Link href="/learn/slots">Components →</Link>{' · '}<Link href="/learn/gpu-slots">Shaders →</Link></p>
      </Prose>
    ),
  },
  {
    slug: 'three-d',
    title: '3D layers and cameras',
    group: 'Beyond 2D',
    blurb: 'Give layers depth, then move the viewpoint.',
    body: () => (
      <Prose className="article">
        <p className="lede">Layers are flat sheets. Give them depth and a camera, and the sheets can stand at different distances, tilt, and pass each other.</p>
        <P name="camera" label="Three shapes and a floor, seen by a camera that swings from side to side" rows={26} />
        <Heading level={2}>Depth is opt-in</Heading>
        <p>A layer with <code>"threeD": true</code> takes <code>positionZ</code>, <code>rotationX</code> and <code>rotationY</code>. Positive z is away from you. Layers without it stay flat on the screen, like the red frame above: right for titles and controls.</p>
        <Heading level={2}>The camera is a layer</Heading>
        <p>A <code>camera</code> layer sits at its position and looks forward, or at its <code>lookAt</code> point. A layer at distance <code>zoom</code> from it draws at its own size. Parent it to a 3D null and turn the null to orbit, as above. With no camera, 3D layers are seen straight on.</p>
        <Heading level={2}>Order follows depth</Heading>
        <p>3D layers next to each other in the list paint farthest first. A 2D layer between them splits them into two groups. Layers are flat, so two that cross are not cut into each other, and none turns to face the camera by itself.</p>
        <Callout kind="agent">
          <p>Put the camera at the centre with <code>positionZ</code> = -<code>zoom</code> and layers at z 0 look as they would in 2D. Overrides drive it like any layer: <code>transform.position</code>, <code>transform.positionZ</code>, <code>camera.zoom</code>, <code>camera.lookAt</code>. Each composition has its own camera. Lottie 3D layers and cameras import.</p>
        </Callout>
        <p>While its content holds still, a tilted layer is drawn once and only re-angled as the camera moves. Art that animates while tilted is redrawn every frame, so keep large tilted layers still where you can.</p>
      </Prose>
    ),
  },
  {
    slug: 'slots',
    title: 'Your components in the stack',
    group: 'Beyond 2D',
    blurb: 'Real UI between the layers, in any binding.',
    body: () => (
      <Prose className="article">
        <p className="lede">A slot is a layer you fill. With art A, a slot and art C, your content paints over A and under C, and moves, turns and fades with the slot layer.</p>
        <Code lang="ts" code={`{ "type": "slot", "name": "card", "width": 320, "height": 200, "position": [480, 260] }`} />
        <Heading level={2}>Components</Heading>
        <p>In React, map slot names to content. State, events and context work as usual, and it stays mounted while its layer is out of sight.</p>
        <Code
          lang="ts"
          code={`<YggAnimation src="/anim.yggab" autoplay slots={{ card: <Chart /> }} style={{ width: 640 }} />`}
        />
        <p>Vue takes named templates, Solid a <code>slots</code> prop, Svelte children marked <code>data-slot</code>, and the <code>&lt;ygg-animation&gt;</code> tag children with a <code>slot</code> attribute. Without a framework, give <code>createPlayer</code> an empty element and fill each box in <code>player.slots</code>.</p>
        <Heading level={2}>What a slot can't do</Heading>
        <ul>
          <li>A slot has no masks, matte or blend mode, and nothing in the animation can read or filter your content.</li>
          <li>Art never blocks the pointer, even where it covers your content.</li>
          <li>On a plain canvas the file plays with its slots empty.</li>
          <li>A precomp with its own camera can't hold a slot.</li>
        </ul>
        <Callout kind="agent">
          <p>Slots work inside precomps. A precomp used twice gives two boxes that share a <code>name</code> and differ in <code>path</code> (<code>left/card</code>). Lay content out in composition units: the box is <code>width</code> × <code>height</code> CSS pixels before the layer's transform.</p>
        </Callout>
      </Prose>
    ),
  },
  {
    slug: 'gpu-slots',
    title: 'Shaders and WebGPU scenes',
    group: 'Beyond 2D',
    blurb: 'A layer your own GPU code draws.',
    body: () => (
      <Prose className="article">
        <p className="lede">A slot with <code>"kind": "gpu"</code> is drawn by your WebGPU code, in its place among the layers.</p>
        <Code lang="ts" code={`{ "type": "slot", "kind": "gpu", "name": "glow", "width": 240, "height": 240, "position": [320, 60] }`} />
        <Heading level={2}>A fragment shader</Heading>
        <p><code>shaderSlot</code> fills the box with one. Make it once, outside any render function.</p>
        <Code
          lang="ts"
          code={`import { shaderSlot } from 'ygg-animation';

const glow = shaderSlot(\`@fragment fn fs(in: VertexOut) -> @location(0) vec4f {
  let a = 0.5 + 0.5 * sin(slot.time * 3.0 + in.uv.x * 6.0);
  return vec4f(in.uv * a, a, a);   // premultiplied alpha
}\`, { params: () => [intensity] });   // up to 16 numbers, in slot.params

<YggStage gpu={{ glow }} />`}
        />
        <p>The shader gets <code>in.uv</code> across the box and a uniform named <code>slot</code>: <code>time</code> in seconds, <code>frame</code>, <code>size</code>, <code>resolution</code>, <code>model</code>, <code>view</code>, <code>projection</code> and <code>params</code>.</p>
        <Heading level={2}>A whole scene</Heading>
        <p>For your own geometry, passes or compute, write the content yourself. It sets up once and returns what draws a frame.</p>
        <Code
          lang="ts"
          code={`const scene: GpuSlotContent = ({ device, format }) => {
  const pipeline = makePipeline(device, format);
  return ({ encoder, target, projection, view, model, time }) => {
    // projection * view * model puts layer-space points where the slot layer is
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: target, loadOp: 'clear', storeOp: 'store' }],
    });
    // ... draw
    pass.end();
  };
};`}
        />
        <ul>
          <li>Draw from the <code>time</code> you are given, not the clock, so seeking works.</li>
          <li>The box places your drawing and does not clip it.</li>
          <li>Players share one device, or take yours with <code>gpuDevice</code>.</li>
          <li>Without WebGPU, or if a draw fails, the slot stays empty, <code>onGpuError</code> says why and the rest plays on. Tried in Chromium on Linux.</li>
        </ul>
        <Callout kind="agent">
          <p>The <code>gpu</code> map is keyed by slot name or path: a prop on <code>YggStage</code> and the Vue and Solid components, an option of the Svelte action and <code>createPlayer(element, ...)</code>, a property on the element.</p>
        </Callout>
      </Prose>
    ),
  },
];

export const lessonGroups = Array.from(new Set(lessons.map((l) => l.group)));
