/**
 * Generates 10 test Lottie JSON files and converts each to .yggab
 * Run: npx tsx src/testdata/generate-samples.ts
 */
import { snapPaths } from './grid.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertLottieToYgganim } from '../convert/lottie-converter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.resolve(__dirname, '../../samples');

// ─── Helpers ──────────────────────────────────────────────────────────────

function ks(
  opts: {
    p?: [number, number];
    a?: [number, number];
    s?: [number, number];
    r?: number;
    o?: number;
  } = {},
) {
  return {
    a: { a: 0, k: opts.a ?? [0, 0] },
    p: { a: 0, k: opts.p ?? [0, 0] },
    s: { a: 0, k: opts.s ?? [100, 100] },
    r: { a: 0, k: opts.r ?? 0 },
    o: { a: 0, k: opts.o ?? 100 },
  };
}

function shapeLayer(
  ind: number,
  shapes: unknown[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ty: 4,
    ind,
    nm: `Layer ${ind}`,
    ip: 0,
    op: 60,
    st: 0,
    ks: ks({ p: [50, 50] }),
    shapes,
    ...extra,
  };
}

function rectShape(x: number, y: number, w: number, h: number, r = 0) {
  return {
    ty: 'rc',
    p: { a: 0, k: [x, y] },
    s: { a: 0, k: [w, h] },
    r: { a: 0, k: r },
  };
}

function ellipseShape(x: number, y: number, w: number, h: number) {
  return {
    ty: 'el',
    p: { a: 0, k: [x, y] },
    s: { a: 0, k: [w, h] },
  };
}

function fill(r: number, g: number, b: number, a = 1, opacity = 100) {
  return {
    ty: 'fl',
    c: { a: 0, k: [r, g, b, a] },
    o: { a: 0, k: opacity },
    r: 1,
  };
}

function stroke(
  r: number,
  g: number,
  b: number,
  width: number,
  opts: { lc?: number; lj?: number } = {},
) {
  return {
    ty: 'st',
    c: { a: 0, k: [r, g, b, 1] },
    o: { a: 0, k: 100 },
    w: { a: 0, k: width },
    lc: opts.lc ?? 1,
    lj: opts.lj ?? 1,
    ml: 4,
  };
}

function group(items: unknown[], transform?: Record<string, unknown>) {
  const it = [...items];
  if (transform) {
    it.push({ ty: 'tr', ...transform });
  } else {
    it.push({
      ty: 'tr',
      p: { a: 0, k: [0, 0] },
      a: { a: 0, k: [0, 0] },
      s: { a: 0, k: [100, 100] },
      r: { a: 0, k: 0 },
      o: { a: 0, k: 100 },
    });
  }
  return { ty: 'gr', it };
}

function bezierEasing(
  outX: number,
  outY: number,
  inX: number,
  inY: number,
) {
  return { o: { x: outX, y: outY }, i: { x: inX, y: inY } };
}

const linear = bezierEasing(0, 0, 1, 1);
const easeIn = bezierEasing(0.42, 0, 1, 1);
const easeOut = bezierEasing(0, 0, 0.58, 1);
const easeInOut = bezierEasing(0.42, 0, 0.58, 1);

// ─── Animation generators ────────────────────────────────────────────────

function animatedTransform() {
  return {
    nm: 'Animated Transform',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      {
        ty: 4,
        ind: 1,
        nm: 'Animated Rect',
        ip: 0,
        op: 60,
        st: 0,
        ks: {
          a: { a: 0, k: [0, 0] },
          p: {
            a: 1,
            k: [
              { t: 0, s: [20, 50], ...easeInOut },
              { t: 30, s: [80, 50], ...easeInOut },
              { t: 60, s: [20, 50] },
            ],
          },
          s: {
            a: 1,
            k: [
              { t: 0, s: [100, 100], ...easeInOut },
              { t: 30, s: [150, 50], ...easeInOut },
              { t: 60, s: [100, 100] },
            ],
          },
          r: {
            a: 1,
            k: [
              { t: 0, s: [0], ...linear },
              { t: 60, s: [360] },
            ],
          },
          o: {
            a: 1,
            k: [
              { t: 0, s: [100], ...easeIn },
              { t: 30, s: [40], ...easeOut },
              { t: 60, s: [100] },
            ],
          },
        },
        shapes: [group([rectShape(0, 0, 30, 30, 4), fill(0.3, 0.6, 1)])],
      },
    ],
  };
}

function colorAnimation() {
  return {
    nm: 'Color Animation',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      {
        ty: 4,
        ind: 1,
        nm: 'Color Circle',
        ip: 0,
        op: 60,
        st: 0,
        ks: ks({ p: [50, 50] }),
        shapes: [
          group([
            ellipseShape(0, 0, 60, 60),
            {
              ty: 'fl',
              c: {
                a: 1,
                k: [
                  { t: 0, s: [1, 0, 0, 1], ...easeInOut },
                  { t: 20, s: [0, 1, 0, 1], ...easeInOut },
                  { t: 40, s: [0, 0, 1, 1], ...easeInOut },
                  { t: 60, s: [1, 0, 0, 1] },
                ],
              },
              o: { a: 0, k: 100 },
              r: 1,
            },
          ]),
        ],
      },
    ],
  };
}

function multiLayer() {
  return {
    nm: 'Multi-Layer Hierarchy',
    w: 150,
    h: 150,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      // Parent: slow rotation at center
      {
        ty: 3,
        ind: 1,
        nm: 'Parent Null',
        ip: 0,
        op: 60,
        st: 0,
        ks: {
          a: { a: 0, k: [0, 0] },
          p: { a: 0, k: [75, 75] },
          s: { a: 0, k: [100, 100] },
          r: {
            a: 1,
            k: [
              { t: 0, s: [0], ...linear },
              { t: 60, s: [360] },
            ],
          },
          o: { a: 0, k: 100 },
        },
      },
      // Child 1: orbiting circle
      {
        ty: 4,
        ind: 2,
        nm: 'Orbiter 1',
        parent: 1,
        ip: 0,
        op: 60,
        st: 0,
        ks: ks({ p: [40, 0] }),
        shapes: [group([ellipseShape(0, 0, 20, 20), fill(1, 0.3, 0.3)])],
      },
      // Child 2: another orbiter offset
      {
        ty: 4,
        ind: 3,
        nm: 'Orbiter 2',
        parent: 1,
        ip: 0,
        op: 60,
        st: 0,
        ks: ks({ p: [-40, 0] }),
        shapes: [group([ellipseShape(0, 0, 15, 15), fill(0.3, 1, 0.3)])],
      },
      // Grandchild: parented to child 1
      {
        ty: 4,
        ind: 4,
        nm: 'Grandchild',
        parent: 2,
        ip: 0,
        op: 60,
        st: 0,
        ks: ks({ p: [20, 0] }),
        shapes: [group([ellipseShape(0, 0, 8, 8), fill(1, 1, 0.3)])],
      },
    ],
  };
}

function strokeStyles() {
  const lineY = (i: number) => 15 + i * 25;
  return {
    nm: 'Stroke Styles',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 30,
    layers: [
      {
        ty: 4,
        ind: 1,
        nm: 'Strokes',
        ip: 0,
        op: 30,
        st: 0,
        ks: ks(),
        shapes: [
          // Butt cap
          group([
            {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  v: [[15, lineY(0)], [85, lineY(0)]],
                  i: [[0, 0], [0, 0]],
                  o: [[0, 0], [0, 0]],
                  c: false,
                },
              },
            },
            stroke(1, 0.3, 0.3, 6, { lc: 1, lj: 1 }),
          ]),
          // Round cap
          group([
            {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  v: [[15, lineY(1)], [85, lineY(1)]],
                  i: [[0, 0], [0, 0]],
                  o: [[0, 0], [0, 0]],
                  c: false,
                },
              },
            },
            stroke(0.3, 1, 0.3, 6, { lc: 2, lj: 2 }),
          ]),
          // Square cap
          group([
            {
              ty: 'sh',
              ks: {
                a: 0,
                k: {
                  v: [[15, lineY(2)], [85, lineY(2)]],
                  i: [[0, 0], [0, 0]],
                  o: [[0, 0], [0, 0]],
                  c: false,
                },
              },
            },
            stroke(0.3, 0.3, 1, 6, { lc: 3, lj: 3 }),
          ]),
        ],
      },
    ],
  };
}

function blendModes() {
  // 4 layers: 3 overlapping circles over a cyan background with multiply/screen/overlay
  return {
    nm: 'Blend Modes',
    w: 150,
    h: 150,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      // Multiply circle (red)
      shapeLayer(2, [
        group([ellipseShape(0, 0, 80, 80), fill(1, 0.2, 0.2)]),
      ], { ks: ks({ p: [55, 55] }), bm: 1 }),
      // Screen circle (green)
      shapeLayer(3, [
        group([ellipseShape(0, 0, 80, 80), fill(0.2, 1, 0.2)]),
      ], { ks: ks({ p: [95, 55] }), bm: 2 }),
      // Overlay circle (blue)
      shapeLayer(4, [
        group([ellipseShape(0, 0, 80, 80), fill(0.2, 0.2, 1)]),
      ], { ks: ks({ p: [75, 90] }), bm: 3 }),
      // Background (last = bottom: Lottie draws the first layer on top)
      shapeLayer(1, [
        group([rectShape(0, 0, 150, 150), fill(0, 0.8, 0.8)]),
      ], { ks: ks({ p: [75, 75] }) }),
    ],
  };
}

function alphaMatte() {
  // Circle matte source clips a rectangle target
  // In Lottie: the layer ABOVE is the matte source, the layer with tt is the target
  return {
    nm: 'Alpha Matte',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      // Matte source (circle) — must be directly above the target
      {
        ty: 4,
        ind: 1,
        nm: 'Matte Source',
        td: 1,
        ip: 0,
        op: 60,
        st: 0,
        ks: ks({ p: [50, 50] }),
        shapes: [group([ellipseShape(0, 0, 60, 60), fill(1, 1, 1)])],
      },
      // Target (colored rect) with alpha matte (tt=1)
      {
        ty: 4,
        ind: 2,
        nm: 'Matte Target',
        ip: 0,
        op: 60,
        st: 0,
        tt: 1,
        ks: ks({ p: [50, 50] }),
        shapes: [group([rectShape(0, 0, 80, 80), fill(1, 0.3, 0.5)])],
      },
      // Background for reference
      shapeLayer(3, [
        group([rectShape(0, 0, 100, 100), fill(0.15, 0.15, 0.2)]),
      ], { ks: ks({ p: [50, 50] }) }),
    ],
  };
}

function lumaMatte() {
  // Gradient matte source + target with tt=3 (luma matte)
  return {
    nm: 'Luma Matte',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      // Matte source: gradient from white to black (luma varies)
      {
        ty: 4,
        ind: 1,
        nm: 'Luma Matte Source',
        td: 1,
        ip: 0,
        op: 60,
        st: 0,
        ks: ks({ p: [50, 50] }),
        shapes: [
          group([
            rectShape(0, 0, 100, 100),
            {
              ty: 'gf',
              t: 1,
              s: { a: 0, k: [-50, 0] },
              e: { a: 0, k: [50, 0] },
              g: {
                p: 2,
                k: { a: 0, k: [0, 1, 1, 1, 1, 0, 0, 0] },
              },
              o: { a: 0, k: 100 },
              r: 1,
            },
          ]),
        ],
      },
      // Target with luma matte (tt=3)
      {
        ty: 4,
        ind: 2,
        nm: 'Luma Target',
        ip: 0,
        op: 60,
        st: 0,
        tt: 3,
        ks: ks({ p: [50, 50] }),
        shapes: [group([rectShape(0, 0, 100, 100), fill(0.2, 0.6, 1)])],
      },
      // Background
      shapeLayer(3, [
        group([rectShape(0, 0, 100, 100), fill(0.1, 0.1, 0.15)]),
      ], { ks: ks({ p: [50, 50] }) }),
    ],
  };
}

function complexPaths() {
  // Animated bezier path morphing between a triangle and a rounded shape
  const triangle = {
    v: [[50, 10], [90, 80], [10, 80]],
    i: [[0, 0], [0, 0], [0, 0]],
    o: [[0, 0], [0, 0], [0, 0]],
    c: true,
  };
  const rounded = {
    v: [[50, 5], [95, 75], [5, 75]],
    i: [[-20, 10], [15, 15], [-15, -10]],
    o: [[20, 10], [10, -15], [-10, 15]],
    c: true,
  };
  return {
    nm: 'Complex Paths',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      {
        ty: 4,
        ind: 1,
        nm: 'Morphing Path',
        ip: 0,
        op: 60,
        st: 0,
        ks: ks({ p: [0, 0] }),
        shapes: [
          group([
            {
              ty: 'sh',
              ks: {
                a: 1,
                k: [
                  { t: 0, s: [triangle], ...easeInOut },
                  { t: 30, s: [rounded], ...easeInOut },
                  { t: 60, s: [triangle] },
                ],
              },
            },
            fill(0.8, 0.4, 1),
            stroke(1, 1, 1, 2, { lc: 2 }),
          ]),
        ],
      },
    ],
  };
}

function nestedPrecomps() {
  // Precomp within precomp (2 levels deep)
  return {
    nm: 'Nested Precomps',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      // Main layer references outer precomp
      {
        ty: 0,
        ind: 1,
        nm: 'Outer Precomp Layer',
        ip: 0,
        op: 60,
        st: 0,
        refId: 'comp_outer',
        // Precomp layers clip to their w x h box, like every After Effects export.
        w: 100,
        h: 100,
        ks: ks({ p: [50, 50], a: [50, 50] }),
      },
    ],
    assets: [
      {
        id: 'comp_outer',
        layers: [
          // This references the inner precomp
          {
            ty: 0,
            ind: 1,
            nm: 'Inner Precomp Ref',
            ip: 0,
            op: 60,
            st: 0,
            refId: 'comp_inner',
            w: 100,
            h: 100,
            ks: ks({ p: [50, 50], a: [50, 50] }),
          },
          // Extra shape in outer
          {
            ty: 4,
            ind: 2,
            nm: 'Outer Ring',
            ip: 0,
            op: 60,
            st: 0,
            ks: ks({ p: [50, 50] }),
            shapes: [
              group([
                ellipseShape(0, 0, 80, 80),
                stroke(0.5, 0.5, 1, 3, { lc: 2 }),
              ]),
            ],
          },
        ],
      },
      {
        id: 'comp_inner',
        layers: [
          {
            ty: 4,
            ind: 1,
            nm: 'Inner Circle',
            ip: 0,
            op: 60,
            st: 0,
            ks: {
              a: { a: 0, k: [0, 0] },
              p: { a: 0, k: [50, 50] },
              s: {
                a: 1,
                k: [
                  { t: 0, s: [100, 100], ...easeInOut },
                  { t: 30, s: [60, 60], ...easeInOut },
                  { t: 60, s: [100, 100] },
                ],
              },
              r: { a: 0, k: 0 },
              o: { a: 0, k: 100 },
            },
            shapes: [
              group([ellipseShape(0, 0, 40, 40), fill(1, 0.6, 0.2)]),
            ],
          },
        ],
      },
    ],
  };
}

function easingCurves() {
  // 4 circles moving L→R: linear, ease-in, ease-out, ease-in-out
  function movingCircle(
    ind: number,
    yPos: number,
    easing: { o: { x: number; y: number }; i: { x: number; y: number } },
    color: [number, number, number],
  ) {
    return {
      ty: 4,
      ind,
      nm: `Easing ${ind}`,
      ip: 0,
      op: 60,
      st: 0,
      ks: {
        a: { a: 0, k: [0, 0] },
        p: {
          a: 1,
          k: [
            { t: 0, s: [15, yPos], ...easing },
            { t: 50, s: [85, yPos] },
          ],
        },
        s: { a: 0, k: [100, 100] },
        r: { a: 0, k: 0 },
        o: { a: 0, k: 100 },
      },
      shapes: [group([ellipseShape(0, 0, 16, 16), fill(...color)])],
    };
  }

  return {
    nm: 'Easing Curves',
    w: 100,
    h: 100,
    fr: 30,
    ip: 0,
    op: 60,
    layers: [
      movingCircle(1, 15, linear, [1, 0.3, 0.3]),
      movingCircle(2, 38, easeIn, [0.3, 1, 0.3]),
      movingCircle(3, 62, easeOut, [0.3, 0.3, 1]),
      movingCircle(4, 85, easeInOut, [1, 1, 0.3]),
    ],
  };
}

// ─── Generate all ─────────────────────────────────────────────────────────

const animations: Array<{ name: string; generate: () => unknown }> = [
  { name: 'animated-transform', generate: animatedTransform },
  { name: 'color-animation', generate: colorAnimation },
  { name: 'multi-layer', generate: multiLayer },
  { name: 'stroke-styles', generate: strokeStyles },
  { name: 'blend-modes', generate: blendModes },
  { name: 'alpha-matte', generate: alphaMatte },
  { name: 'luma-matte', generate: lumaMatte },
  { name: 'complex-paths', generate: complexPaths },
  { name: 'nested-precomps', generate: nestedPrecomps },
  { name: 'easing-curves', generate: easingCurves },
];

console.log('Generating test animations...\n');

const rows: Array<{ name: string; jsonSize: number; yggaSize: number }> = [];

for (const { name, generate } of animations) {
  const json = snapPaths(generate());
  const jsonStr = JSON.stringify(json, null, 2);
  const jsonPath = path.join(samplesDir, `${name}.json`);
  fs.writeFileSync(jsonPath, jsonStr);

  const binary = convertLottieToYgganim(json as never);
  const yggaPath = path.join(samplesDir, `${name}.yggab`);
  fs.writeFileSync(yggaPath, binary);

  rows.push({ name, jsonSize: jsonStr.length, yggaSize: binary.length });
}

// Print summary table
const pad = (s: string, n: number) => s.padEnd(n);
const rpad = (s: string, n: number) => s.padStart(n);

console.log(
  `${pad('File', 24)} ${rpad('JSON', 10)} ${rpad('YGGANIM', 10)} ${rpad('Ratio', 8)} ${rpad('Savings', 10)}`,
);
console.log('─'.repeat(66));

for (const { name, jsonSize, yggaSize } of rows) {
  const ratio = yggaSize / jsonSize;
  const savings = ((1 - ratio) * 100).toFixed(1);
  console.log(
    `${pad(name + '.json', 24)} ${rpad((jsonSize / 1024).toFixed(1) + ' KB', 10)} ${rpad((yggaSize / 1024).toFixed(1) + ' KB', 10)} ${rpad(ratio.toFixed(2) + 'x', 8)} ${rpad(savings + '%', 10)}`,
  );
}

console.log(`\nGenerated ${rows.length * 2} files (${rows.length} JSON + ${rows.length} yggab)`);
