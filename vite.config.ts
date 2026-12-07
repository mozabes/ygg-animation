/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import path from 'path';
import { fileURLToPath } from 'node:url';

const dirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [],
  // `npm run dev` serves the comparison harness (index.html + harness/).
  server: { port: 5186, strictPort: true },
  build: {
    lib: {
      entry: {
        index: path.resolve(dirname, 'src/index.ts'),
        react: path.resolve(dirname, 'src/react.ts'),
        element: path.resolve(dirname, 'src/element.ts'),
        vue: path.resolve(dirname, 'src/vue.ts'),
        solid: path.resolve(dirname, 'src/solid.ts'),
        svelte: path.resolve(dirname, 'src/svelte.ts'),
      },
      formats: ['es'],
    },
    sourcemap: true,
    minify: true,
    rollupOptions: {
      external: ['flatbuffers', 'react', 'react-dom', 'react/jsx-runtime', 'vue', 'solid-js', '@solidjs/web'],
    },
  },
  test: {
    environment: 'node',
  },
});
