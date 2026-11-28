import React, { useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { convertLottieToYgganim } from '../convert/lottie-converter.js';
import { PlayerProvider, YggCanvas, PlayerControls } from './PlayerContext.js';

// ─── Helpers ──────────────────────────────────────────────────────────────

/* eslint-disable @typescript-eslint/no-explicit-any */

function staticProp(value: number | number[]) {
  return { a: 0, k: value };
}

function animProp(keyframes: any[]) {
  return { a: 1, k: keyframes };
}

function ks(opts: {
  p?: [number, number];
  a?: [number, number];
  s?: [number, number];
  r?: number;
  o?: number;
} = {}) {
  return {
    a: staticProp(opts.a ?? [0, 0]),
    p: staticProp(opts.p ?? [0, 0]),
    s: staticProp(opts.s ?? [100, 100]),
    r: staticProp(opts.r ?? 0),
    o: staticProp(opts.o ?? 100),
  };
}

function shapeLayer(ind: number, shapes: any[], extra: Record<string, any> = {}) {
  return { ty: 4, ind, nm: `Layer ${ind}`, ip: 0, op: 60, st: 0, ks: ks({ p: [50, 50] }), shapes, ...extra };
}

function group(items: any[], transform?: Record<string, any>) {
  const it = [...items];
  if (transform) {
    it.push({ ty: 'tr', ...transform });
  } else {
    it.push({ ty: 'tr', ...ks() });
  }
  return { ty: 'gr', it };
}

function rectShape(x: number, y: number, w: number, h: number, r = 0) {
  return { ty: 'rc', p: staticProp([x, y]), s: staticProp([w, h]), r: staticProp(r) };
}

function ellipseShape(x: number, y: number, w: number, h: number) {
  return { ty: 'el', p: staticProp([x, y]), s: staticProp([w, h]) };
}

function pathShape(vertices: number[][], inTangents: number[][], outTangents: number[][], closed: boolean) {
  return {
    ty: 'sh',
    ks: { a: 0, k: { v: vertices, i: inTangents, o: outTangents, c: closed } },
  };
}

function fill(r: number, g: number, b: number, a = 1, opacity = 100) {
  return { ty: 'fl', c: staticProp([r, g, b, a]), o: staticProp(opacity), r: 1 };
}

function fillEvenOdd(r: number, g: number, b: number, a = 1, opacity = 100) {
  return { ty: 'fl', c: staticProp([r, g, b, a]), o: staticProp(opacity), r: 2 };
}

function stroke(r: number, g: number, b: number, width: number, opts: { lc?: number; lj?: number } = {}) {
  return { ty: 'st', c: staticProp([r, g, b, 1]), o: staticProp(100), w: staticProp(width), lc: opts.lc ?? 1, lj: opts.lj ?? 1, ml: 4 };
}

function lottieAnim(w: number, h: number, layers: any[], extra: Record<string, any> = {}) {
  return { nm: 'Test', w, h, fr: 30, ip: 0, op: 60, layers, ...extra };
}

const linearEasing = { o: { x: 0, y: 0 }, i: { x: 1, y: 1 } };
const easeInOut = { o: { x: 0.42, y: 0 }, i: { x: 0.58, y: 1 } };

// ─── Feature story wrapper ──────────────────────────────────────────────

function FeatureStory({ json }: { json: any }) {
  const data = useMemo(() => convertLottieToYgganim(json), [json]);

  return (
    <PlayerProvider data={data}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <YggCanvas />
        <PlayerControls />
      </div>
    </PlayerProvider>
  );
}

// ─── Meta ────────────────────────────────────────────────────────────────

const meta: Meta = {
  title: 'Player/Feature Set',
  parameters: { layout: 'centered' },
};

export default meta;

// ═══════════════════════════════════════════════════════════════════════════
// GEOMETRY
// ═══════════════════════════════════════════════════════════════════════════

export const Rect: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([rectShape(0, 0, 60, 40, 8), fill(0.3, 0.6, 1)])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const Ellipse: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([ellipseShape(0, 0, 60, 40), fill(1, 0.4, 0.3)])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const CubicBezier: StoryObj = {
  render: () => {
    // Curved triangle
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([
        pathShape(
          [[50, 15], [85, 75], [15, 75]],
          [[-15, -10], [10, 10], [-10, 5]],
          [[15, -10], [15, -5], [-15, 10]],
          true,
        ),
        fill(0.6, 0.3, 1),
      ])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const OpenPath: StoryObj = {
  render: () => {
    // S-curve
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([
        pathShape(
          [[15, 80], [50, 60], [50, 40], [85, 20]],
          [[0, 0], [-20, 0], [0, 0], [0, 0]],
          [[0, 0], [0, 0], [20, 0], [0, 0]],
          false,
        ),
        stroke(0.3, 1, 0.5, 4, { lc: 2 }),
      ])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// STYLES
// ═══════════════════════════════════════════════════════════════════════════

export const FillColor: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([rectShape(0, 0, 60, 60), fill(1, 0.8, 0.2)])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const FillEvenOdd: StoryObj = {
  render: () => {
    // Two overlapping rects — EvenOdd creates a hole where they overlap
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([
        rectShape(-10, 0, 50, 50),
        rectShape(10, 0, 50, 50),
        fillEvenOdd(0.2, 0.8, 0.6),
      ])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const StrokeColor: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([ellipseShape(0, 0, 60, 60), stroke(1, 0.3, 0.3, 4)])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const StrokeWidth: StoryObj = {
  render: () => {
    // Thin (2px) and thick (8px) side by side
    const json = lottieAnim(150, 100, [
      shapeLayer(1, [
        group([ellipseShape(0, 0, 40, 40), stroke(0.3, 0.6, 1, 2)], ks({ p: [-25, 0] })),
        group([ellipseShape(0, 0, 40, 40), stroke(0.3, 0.6, 1, 8)], ks({ p: [25, 0] })),
      ], { ks: ks({ p: [75, 50] }) }),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const StrokeCaps: StoryObj = {
  render: () => {
    const makeLine = (y: number, lc: number, color: [number, number, number]) =>
      group([
        pathShape([[20, y], [80, y]], [[0, 0], [0, 0]], [[0, 0], [0, 0]], false),
        stroke(...color, 8, { lc }),
      ]);
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [
        makeLine(25, 1, [1, 0.3, 0.3]),   // butt
        makeLine(50, 2, [0.3, 1, 0.3]),   // round
        makeLine(75, 3, [0.3, 0.3, 1]),   // square
      ], { ks: ks() }),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const StrokeJoins: StoryObj = {
  render: () => {
    const makeAngle = (x: number, lj: number, color: [number, number, number]) =>
      group([
        pathShape(
          [[x - 15, 70], [x, 30], [x + 15, 70]],
          [[0, 0], [0, 0], [0, 0]],
          [[0, 0], [0, 0], [0, 0]],
          false,
        ),
        stroke(...color, 6, { lj }),
      ]);
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [
        makeAngle(20, 1, [1, 0.3, 0.3]),   // miter
        makeAngle(50, 2, [0.3, 1, 0.3]),   // round
        makeAngle(80, 3, [0.3, 0.3, 1]),   // bevel
      ], { ks: ks() }),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const LinearGradientFill: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([
        rectShape(0, 0, 70, 70),
        {
          ty: 'gf', t: 1,
          s: staticProp([-35, 0]),
          e: staticProp([35, 0]),
          g: { p: 2, k: { a: 0, k: [0, 1, 0, 0, 1, 0, 0, 1] } },
          o: staticProp(100), r: 1,
        },
      ])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const RadialGradientFill: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([
        ellipseShape(0, 0, 70, 70),
        {
          ty: 'gf', t: 2,
          s: staticProp([0, 0]),
          e: staticProp([35, 0]),
          g: { p: 2, k: { a: 0, k: [0, 1, 1, 0, 1, 0.2, 0, 0.8] } },
          o: staticProp(100), r: 1,
        },
      ])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const GradientStroke: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [group([
        ellipseShape(0, 0, 60, 60),
        {
          ty: 'gs', t: 1,
          s: staticProp([-30, 0]),
          e: staticProp([30, 0]),
          g: { p: 2, k: { a: 0, k: [0, 0, 1, 0, 1, 1, 0, 1] } },
          o: staticProp(100),
          w: staticProp(6),
          lc: 2, lj: 2, ml: 4,
        },
      ])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// TRANSFORMS
// ═══════════════════════════════════════════════════════════════════════════

export const Position: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'Moving', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([0, 0]),
          p: animProp([
            { t: 0, s: [20, 50], ...linearEasing },
            { t: 30, s: [80, 50], ...linearEasing },
            { t: 60, s: [20, 50] },
          ]),
          s: staticProp([100, 100]),
          r: staticProp(0),
          o: staticProp(100),
        },
        shapes: [group([ellipseShape(0, 0, 20, 20), fill(0.3, 0.8, 1)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const Rotation: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'Rotating', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([0, 0]),
          p: staticProp([50, 50]),
          s: staticProp([100, 100]),
          r: animProp([
            { t: 0, s: [0], ...linearEasing },
            { t: 60, s: [360] },
          ]),
          o: staticProp(100),
        },
        shapes: [group([rectShape(0, 0, 40, 25, 4), fill(1, 0.5, 0.2)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const Scale: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'Scaling', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([0, 0]),
          p: staticProp([50, 50]),
          s: animProp([
            { t: 0, s: [50, 50], ...easeInOut },
            { t: 30, s: [150, 150], ...easeInOut },
            { t: 60, s: [50, 50] },
          ]),
          r: staticProp(0),
          o: staticProp(100),
        },
        shapes: [group([ellipseShape(0, 0, 30, 30), fill(0.6, 1, 0.3)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const Opacity: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'Fading', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([0, 0]),
          p: staticProp([50, 50]),
          s: staticProp([100, 100]),
          r: staticProp(0),
          o: animProp([
            { t: 0, s: [100], ...easeInOut },
            { t: 30, s: [10], ...easeInOut },
            { t: 60, s: [100] },
          ]),
        },
        shapes: [group([rectShape(0, 0, 50, 50), fill(1, 0.3, 0.6)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const Anchor: StoryObj = {
  render: () => {
    // Anchor offset from center — rotation pivots around corner
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'Anchored', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([20, 15]),
          p: staticProp([50, 50]),
          s: staticProp([100, 100]),
          r: animProp([
            { t: 0, s: [0], ...linearEasing },
            { t: 60, s: [360] },
          ]),
          o: staticProp(100),
        },
        shapes: [group([rectShape(0, 0, 40, 30), fill(0.8, 0.4, 1)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const ParentChild: StoryObj = {
  render: () => {
    const json = lottieAnim(120, 120, [
      // Parent null rotating at center
      {
        ty: 3, ind: 1, nm: 'Parent', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([0, 0]),
          p: staticProp([60, 60]),
          s: staticProp([100, 100]),
          r: animProp([
            { t: 0, s: [0], ...linearEasing },
            { t: 60, s: [360] },
          ]),
          o: staticProp(100),
        },
      },
      // Child orbiting
      {
        ty: 4, ind: 2, nm: 'Child', parent: 1, ip: 0, op: 60, st: 0,
        ks: ks({ p: [35, 0] }),
        shapes: [group([ellipseShape(0, 0, 18, 18), fill(1, 0.4, 0.3)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// ANIMATION
// ═══════════════════════════════════════════════════════════════════════════

export const LinearEasing: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'Linear', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([0, 0]),
          p: animProp([
            { t: 0, s: [15, 50], ...linearEasing },
            { t: 60, s: [85, 50] },
          ]),
          s: staticProp([100, 100]),
          r: staticProp(0),
          o: staticProp(100),
        },
        shapes: [group([ellipseShape(0, 0, 16, 16), fill(1, 0.3, 0.3)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const BezierEasing: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'EaseInOut', ip: 0, op: 60, st: 0,
        ks: {
          a: staticProp([0, 0]),
          p: animProp([
            { t: 0, s: [15, 50], ...easeInOut },
            { t: 60, s: [85, 50] },
          ]),
          s: staticProp([100, 100]),
          r: staticProp(0),
          o: staticProp(100),
        },
        shapes: [group([ellipseShape(0, 0, 16, 16), fill(0.3, 0.3, 1)])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const ColorKeyframes: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'ColorAnim', ip: 0, op: 60, st: 0,
        ks: ks({ p: [50, 50] }),
        shapes: [group([
          ellipseShape(0, 0, 60, 60),
          {
            ty: 'fl',
            c: animProp([
              { t: 0, s: [1, 0, 0, 1], ...easeInOut },
              { t: 20, s: [0, 1, 0, 1], ...easeInOut },
              { t: 40, s: [0, 0, 1, 1], ...easeInOut },
              { t: 60, s: [1, 0, 0, 1] },
            ]),
            o: staticProp(100),
            r: 1,
          },
        ])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

export const PathMorph: StoryObj = {
  render: () => {
    const triangle = { v: [[50, 15], [85, 75], [15, 75]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]], c: true };
    const rounded = { v: [[50, 10], [90, 75], [10, 75]], i: [[-15, 10], [10, 10], [-10, -5]], o: [[15, 10], [10, -5], [-10, 10]], c: true };
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'Morph', ip: 0, op: 60, st: 0,
        ks: ks(),
        shapes: [group([
          {
            ty: 'sh',
            ks: animProp([
              { t: 0, s: [triangle], ...easeInOut },
              { t: 30, s: [rounded], ...easeInOut },
              { t: 60, s: [triangle] },
            ]),
          },
          fill(0.8, 0.4, 1),
        ])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// COMPOSITING
// ═══════════════════════════════════════════════════════════════════════════

export const BlendMultiply: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      // Cyan background
      shapeLayer(1, [group([rectShape(0, 0, 100, 100), fill(0, 0.8, 0.8)])]),
      // Red circle with multiply
      shapeLayer(2, [group([ellipseShape(0, 0, 60, 60), fill(1, 0.2, 0.2)])], { bm: 1 }),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const BlendScreen: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      // Dark background
      shapeLayer(1, [group([rectShape(0, 0, 100, 100), fill(0.1, 0.1, 0.15)])]),
      // Dark circle with screen
      shapeLayer(2, [group([ellipseShape(0, 0, 60, 60), fill(0.5, 0.3, 0.7)])], { bm: 2 }),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const AlphaMatte: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      // Matte source (circle)
      shapeLayer(1, [group([ellipseShape(0, 0, 50, 50), fill(1, 1, 1)])]),
      // Target (rect) with alpha matte
      shapeLayer(2, [group([rectShape(0, 0, 70, 70), fill(1, 0.3, 0.5)])], { tt: 1 }),
      // Background
      shapeLayer(3, [group([rectShape(0, 0, 100, 100), fill(0.15, 0.15, 0.2)])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const LumaMatte: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      // Gradient matte source
      shapeLayer(1, [group([
        rectShape(0, 0, 100, 100),
        {
          ty: 'gf', t: 1,
          s: staticProp([-50, 0]),
          e: staticProp([50, 0]),
          g: { p: 2, k: { a: 0, k: [0, 1, 1, 1, 1, 0, 0, 0] } },
          o: staticProp(100), r: 1,
        },
      ])]),
      // Target with luma matte
      shapeLayer(2, [group([rectShape(0, 0, 100, 100), fill(0.2, 0.6, 1)])], { tt: 3 }),
      // Background
      shapeLayer(3, [group([rectShape(0, 0, 100, 100), fill(0.1, 0.1, 0.15)])]),
    ]);
    return <FeatureStory json={json} />;
  },
};

// ═══════════════════════════════════════════════════════════════════════════
// STRUCTURE
// ═══════════════════════════════════════════════════════════════════════════

export const Group: StoryObj = {
  render: () => {
    // Group with its own transform (offset + rotation)
    const json = lottieAnim(100, 100, [
      shapeLayer(1, [
        group(
          [rectShape(0, 0, 30, 30), fill(0.3, 0.8, 0.5)],
          {
            a: staticProp([0, 0]),
            p: staticProp([-15, 0]),
            s: staticProp([100, 100]),
            r: staticProp(0),
            o: staticProp(100),
          },
        ),
        group(
          [rectShape(0, 0, 30, 30), fill(0.8, 0.3, 0.5)],
          {
            a: staticProp([0, 0]),
            p: staticProp([15, 0]),
            s: staticProp([100, 100]),
            r: staticProp(45),
            o: staticProp(100),
          },
        ),
      ]),
    ]);
    return <FeatureStory json={json} />;
  },
};

export const Precomp: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 0, ind: 1, nm: 'Precomp Ref', ip: 0, op: 60, st: 0,
        refId: 'comp_a',
        ks: ks({ p: [50, 50] }),
      },
    ], {
      assets: [{
        id: 'comp_a',
        layers: [
          {
            ty: 4, ind: 1, nm: 'Inner', ip: 0, op: 60, st: 0,
            ks: ks(),
            shapes: [group([ellipseShape(0, 0, 50, 50), fill(1, 0.6, 0.2)])],
          },
        ],
      }],
    });
    return <FeatureStory json={json} />;
  },
};

export const TrimPath: StoryObj = {
  render: () => {
    const json = lottieAnim(100, 100, [
      {
        ty: 4, ind: 1, nm: 'TrimPath', ip: 0, op: 60, st: 0,
        ks: ks({ p: [50, 50] }),
        shapes: [group([
          ellipseShape(0, 0, 60, 60),
          stroke(0.3, 0.8, 1, 4, { lc: 2 }),
          {
            ty: 'tm',
            s: animProp([
              { t: 0, s: [0], ...linearEasing },
              { t: 60, s: [0] },
            ]),
            e: animProp([
              { t: 0, s: [0], ...linearEasing },
              { t: 30, s: [100], ...linearEasing },
              { t: 60, s: [100] },
            ]),
            o: staticProp(0),
            m: 1,
          },
        ])],
      },
    ]);
    return <FeatureStory json={json} />;
  },
};
