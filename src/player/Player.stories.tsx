import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ComparisonStory } from './story-helpers.js';

// ─── Stories ─────────────────────────────────────────────────────────────

const meta: Meta = {
  title: 'Player/Lottie Comparisons',
  parameters: {
    layout: 'centered',
  },
};

export default meta;

// --- Original 5 samples ---

export const Shapes: StoryObj = {
  render: () => <ComparisonStory filename="shapes" />,
};

export const Gradients: StoryObj = {
  render: () => <ComparisonStory filename="gradients" />,
};

export const Masks: StoryObj = {
  render: () => <ComparisonStory filename="masks" />,
};

export const Precomps: StoryObj = {
  render: () => <ComparisonStory filename="precomps" />,
};

export const TrimPath: StoryObj = {
  render: () => <ComparisonStory filename="trim-path" />,
};

// --- 10 generated samples ---

export const AnimatedTransform: StoryObj = {
  render: () => <ComparisonStory filename="animated-transform" />,
};

export const ColorAnimation: StoryObj = {
  render: () => <ComparisonStory filename="color-animation" />,
};

export const MultiLayer: StoryObj = {
  render: () => <ComparisonStory filename="multi-layer" />,
};

export const StrokeStyles: StoryObj = {
  render: () => <ComparisonStory filename="stroke-styles" />,
};

export const BlendModes: StoryObj = {
  render: () => <ComparisonStory filename="blend-modes" />,
};

export const AlphaMatte: StoryObj = {
  render: () => <ComparisonStory filename="alpha-matte" />,
};

export const LumaMatte: StoryObj = {
  render: () => <ComparisonStory filename="luma-matte" />,
};

export const ComplexPaths: StoryObj = {
  render: () => <ComparisonStory filename="complex-paths" />,
};

export const NestedPrecomps: StoryObj = {
  render: () => <ComparisonStory filename="nested-precomps" />,
};

export const EasingCurves: StoryObj = {
  render: () => <ComparisonStory filename="easing-curves" />,
};
