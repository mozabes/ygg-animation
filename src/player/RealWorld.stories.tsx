import React from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { ComparisonStory, type ComparisonProps } from './story-helpers.js';

/**
 * Real After Effects exports (the lottie-web test suite, MIT), as opposed to the small generated
 * samples. These are what the benchmarks in bench/ run on: `npm run bench:size`, `bench:parse`,
 * `bench:render`. Each one is also checked pixel for pixel against lottie-web's SVG renderer with
 * `node scripts/compare-file.mjs samples/real/<name>.json`.
 */
const meta: Meta = {
  title: 'Player/Real-world (lottie-web test suite)',
  parameters: { layout: 'centered' },
};
export default meta;

const real = (filename: string, size: [number, number], note: string, extra: Partial<ComparisonProps> = {}): StoryObj => ({
  render: () => <ComparisonStory folder="real" filename={filename} size={size} note={note} {...extra} />,
});


export const Bodymovin = real('bodymovin', [1820, 275], 'bodymovin: 1820×275, 10 layers, 23 image assets, 103 frames (bodymovin 5.9.6). ygga matches lottie-web.', { maxWidth: 700 });
export const Bacon = real('bacon', [1920, 1080], 'bacon: 1920×1080, 5 layers, 4 assets, 140 frames (4.8.0). Matches lottie-web.');
export const BmRonda = real('bm_ronda', [1920, 1080], 'bm_ronda: 1920×1080, 13 layers, 15 assets, 371 frames (4.4.11). Mattes and masks. Matches lottie-web.');
export const Monster = real('monster', [1280, 1024], 'monster: 1280×1024, 96 layers, 292 frames, 4.6 MB of JSON (4.0.3, old format). Many masks; 117 expressions that only link colors. Matches lottie-web.');
export const Navidad = real('navidad', [1920, 1080], 'navidad: 1920×1080, 15 layers, 15 assets, 125 frames (3.1.6, old format). Matches lottie-web.');
export const Dalek = real('dalek', [1920, 1080], 'dalek: 1920×1080, 46 layers, 290 frames (3.1.6, old format). Masks on most layers. Matches lottie-web.');
export const Adrock = real('adrock', [690, 913], 'adrock: 690×913, 29 layers, 20 frames (4.0.0, old format: 0–255 colors). Matches lottie-web.');
export const Banner = real('banner', [970, 250], 'banner: 970×250, 603 frames. Text layers with per-character animators. Matches lottie-web except "COLLABORATIVE LIVE" / "CODING ENVIRONMENT", which use randomized ranges (lottie-web picks them with Math.random).', { maxWidth: 600 });
export const Starfish = real('starfish', [800, 600], 'starfish: 800×600, 301 frames. Expressions: a path built from null layers, overshoot, loopOut. Matches lottie-web.');
export const Lights = real('lights', [800, 600], 'lights: 800×600, 300 frames. Expressions: bulbs trace a path (pointOnPath, tangentOnPath). Matches lottie-web within about 1%.');
export const Ripple = real('ripple', [800, 600], 'ripple: 800×600, 361 frames. Expressions: trace path, loopOut, layer positions. Matches lottie-web.');
