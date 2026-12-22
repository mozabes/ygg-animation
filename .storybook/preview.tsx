import type { Preview } from '@storybook/react-vite';

const preview: Preview = {
  parameters: {
    options: {
      storySort: {
        order: ['Player', ['Feature Set', 'Images', 'Property Overrides', 'Lottie Comparisons', 'Real-world']],
      },
    },
    layout: 'centered',
    backgrounds: {
      options: {
        dark: { name: 'dark', value: '#1a1a2e' },
        light: { name: 'light', value: '#ffffff' },
      },
    },
  },
  initialGlobals: { backgrounds: { value: 'dark' } },
};

export default preview;
